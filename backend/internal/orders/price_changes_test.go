package orders

import (
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func change(kind PriceChangeKind, value string) *PriceChange {
	return &PriceChange{Kind: kind, Value: value, Reason: "Test"}
}

func (f *fixture) changeItem(t *testing.T, o Order, item int, c *PriceChange) Order {
	t.Helper()
	o, err := f.s.SetItemPriceChange(
		t.Context(), f.p, o.ID, o.Items[item].ID, PriceChangeInput{ExpectedVersion: o.Version, Change: c}, &f.request,
	)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func (f *fixture) changeTotal(t *testing.T, o Order, c *PriceChange) Order {
	t.Helper()
	o, err := f.s.SetPriceChange(
		t.Context(), f.p, o.ID, PriceChangeInput{ExpectedVersion: o.Version, Change: c}, &f.request,
	)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// The Go calculation and the SQL function of the integrity check must agree.
func TestPriceChangeCalculation(t *testing.T) {
	f := newFixture(t)
	for _, c := range []struct {
		base  string
		kind  PriceChangeKind
		value string
		want  string
	}{
		{"3.33", ChangePercentOff, "15", "2.83"},
		{"3.33", ChangePercentOff, "50", "1.67"},
		{"3.33", ChangePercentOff, "100", "0"},
		{"3.33", ChangeAmountOff, "1", "2.33"},
		{"3.33", ChangeAmountOff, "100", "0"},
		{"3.33", ChangeFixed, "7.5", "7.5"},
		{"3.33", ChangeFixed, "0", "0"},
		{"3.33", ChangePercentExtra, "50", "5"},
		{"3.33", ChangeAmountExtra, "0.67", "4"},
	} {
		stored, err := parseChange(change(c.kind, c.value))
		if err != nil {
			t.Fatal(err)
		}
		base, want := decimal.RequireFromString(c.base), decimal.RequireFromString(c.want)
		if got := stored.apply(base); !got.Equal(want) {
			t.Fatalf("%+v: %s", c, got)
		}
		var sql string
		if err = f.pool.QueryRow(
			t.Context(), "SELECT price_after_change($1::numeric,$2,$3::numeric)::text", c.base, string(c.kind), c.value,
		).Scan(&sql); err != nil || !decimal.RequireFromString(sql).Equal(want) {
			t.Fatalf("%+v: SQL %s %v", c, sql, err)
		}
	}
	for _, invalid := range []*PriceChange{
		change(ChangePercentOff, "0"), change(ChangePercentOff, "100.01"), change(ChangeAmountOff, "0"),
		change(ChangeAmountExtra, "0"), change(ChangePercentExtra, "1000.5"), change(ChangeFixed, "-1"),
		change(ChangeFixed, "1.005"), change("multiplier", "2"), {Kind: ChangeFixed, Value: "1", Reason: "  "},
		{Kind: ChangeFixed, Value: "1", Reason: strings.Repeat("ä", 501)},
	} {
		if _, err := parseChange(invalid); !apperror.IsCode(err, "validation_failed") {
			t.Fatalf("%+v accepted: %v", invalid, err)
		}
	}
}

func TestPriceChangesOfItemsAndTotal(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	o := f.draft(t, true, "20")
	o, err := f.s.ChangeItem(ctx, f.p, o.ID, uuid.Nil, OrderItemInput{
		Kind: ItemManual, Description: "Advice", Quantity: "0.5", Unit: "h", UnitPrice: "20", ExpectedVersion: o.Version,
	}, ItemActionAdd, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	o = f.changeItem(t, o, 0, change(ChangePercentOff, "25"))
	if i := o.Items[0]; i.BaseAmount != "20.00" || i.Amount != "15.00" || i.Change == nil || i.Change.Value != "25" ||
		o.TotalAmount != "25.00" {
		t.Fatalf("%+v", o)
	}
	// Items first, then the total: 15 + 10 = 25, 10 % off is 22.50.
	o = f.changeTotal(t, o, change(ChangePercentOff, "10"))
	if o.ItemsAmount != "25.00" || o.TotalAmount != "22.50" || o.OutstandingAmount != "22.50" || o.Change == nil {
		t.Fatalf("%+v", o)
	}
	// Editing an item keeps its change.
	o, err = f.s.ChangeItem(ctx, f.p, o.ID, o.Items[0].ID, OrderItemInput{
		Kind: ItemManual, Description: "Item", Quantity: "1", Unit: "piece", UnitPrice: "40", ExpectedVersion: o.Version,
	}, "update", &f.request)
	if err != nil || o.TotalAmount != "36.00" {
		t.Fatalf("%v %+v", err, o)
	}
	unpaid, err := f.s.UnpaidOrdersOf(ctx, f.p, f.person)
	if err != nil {
		t.Fatal(err)
	}
	for _, own := range unpaid {
		if own.ID == o.ID && own.NetCharge != "36.00" {
			t.Fatalf("%+v", own)
		}
	}
	o, err = f.s.Command(ctx, f.p, o.ID, OrderCommand{OperationKey: ids.New(), ExpectedVersion: o.Version}, OrderActionFinalize, &f.request)
	if err != nil || o.TotalAmount != "36.00" || o.Change == nil {
		t.Fatalf("%v %+v", err, o)
	}
	data := receiptData(o, nil, nil, "")
	lines, _ := data["items"].([]map[string]any)
	if last := lines[len(lines)-1]; len(lines) != 3 || last["description"] != "Discount on the total" || last["detail"] != "10 % off" {
		t.Fatalf("%+v", lines)
	}
	if _, err = f.s.SetPriceChange(
		ctx, f.p, o.ID, PriceChangeInput{ExpectedVersion: o.Version}, nil,
	); !apperror.IsCode(err, "order_not_draft") {
		t.Fatal(err)
	}
	// A replacement starts with the same changes.
	next, err := f.s.Command(ctx, f.p, o.ID, OrderCommand{OperationKey: ids.New(), ExpectedVersion: o.Version}, OrderActionReplacements, &f.request)
	if err != nil || next.TotalAmount != "36.00" {
		t.Fatalf("%v %+v", err, next)
	}
	next = f.changeTotal(t, next, nil)
	if next.TotalAmount != "40.00" || next.Change != nil {
		t.Fatalf("%+v", next)
	}
	// Taking the change away also works for an item, and the audit trail names the change without its reason.
	for i, item := range next.Items {
		if item.Change != nil {
			next = f.changeItem(t, next, i, nil)
		}
	}
	if next.TotalAmount != "50.00" {
		t.Fatalf("%+v", next)
	}
	var events int
	if err = f.pool.QueryRow(
		ctx, "SELECT count(*) FROM audit_events WHERE action='order.price_changed' AND request_id=$1", f.request,
	).Scan(&events); err != nil || events != 4 {
		t.Fatal(events, err)
	}
}

func TestPriceChangesNeedTheirPermission(t *testing.T) {
	f := newFixture(t)
	o := f.draft(t, true, "10")
	for _, p := range []authorization.Principal{
		f.principal(t, authorization.OrdersRead, authorization.OrdersWrite),
		f.principal(t, authorization.OrdersRead, authorization.MachineJobsOverridePrice),
	} {
		input := PriceChangeInput{ExpectedVersion: o.Version, Change: change(ChangeFixed, "1")}
		if _, err := f.s.SetPriceChange(t.Context(), p, o.ID, input, nil); !apperror.IsCode(err, "permission_denied") {
			t.Fatal(err)
		}
		if _, err := f.s.SetItemPriceChange(t.Context(), p, o.ID, o.Items[0].ID, input, nil); !apperror.IsCode(err, "permission_denied") {
			t.Fatal(err)
		}
		if _, err := f.s.SetPricingGroup(
			t.Context(), p, o.ID, PricingGroupInput{ExpectedVersion: o.Version}, nil,
		); !apperror.IsCode(err, "permission_denied") {
			t.Fatal(err)
		}
	}
	if _, err := f.s.SetPriceChange(
		t.Context(), f.p, o.ID, PriceChangeInput{ExpectedVersion: o.Version + 1}, nil,
	); !apperror.IsCode(err, "stale_write") {
		t.Fatal(err)
	}
}

func TestOrderPaysAsAnotherGroup(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	group, err := f.jobs.CreatePricingGroup(ctx, f.p, "Partner "+ids.New().String(), nil, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	normal := "2.50"
	material := f.article(t, &normal, "100", "100")
	job := f.endedJob(t)
	if _, err = f.jobs.CreateStockArticlePricingRule(ctx, f.p, group.ID, material, "2", nil); err != nil {
		t.Fatal(err)
	}
	if _, err = f.jobs.CreatePricingRule(
		ctx, f.p, group.ID, "machine_runtime", &job.Machine.Process.ID, nil, nil, "1", nil,
	); err != nil {
		t.Fatal(err)
	}
	o := f.draftFor(t, &OrderCustomer{Kind: CustomerPerson, ID: f.person})
	if o.AutomaticPricingGroupName == nil || *o.AutomaticPricingGroupName == group.Name {
		t.Fatalf("%+v", o.AutomaticPricingGroupName)
	}
	o = f.addArticle(t, o, material, "4", "")
	o = f.addArticle(t, o, material, "1", "9")
	o, err = f.s.ChangeItem(ctx, f.p, o.ID, uuid.Nil, OrderItemInput{
		Kind: ItemMachineJob, MachineJobID: job.ID, ExpectedJobVersion: job.Version, ExpectedVersion: o.Version,
	}, ItemActionAdd, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	before := o
	o = f.changeItem(t, o, 0, change(ChangePercentOff, "50"))
	o, err = f.s.SetPricingGroup(ctx, f.p, o.ID, PricingGroupInput{ExpectedVersion: o.Version, PricingGroupID: &group.ID}, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	// The article follows the group and keeps its change, the price entered by hand stays, the job is priced again.
	if o.Items[0].BaseAmount != "8.00" || o.Items[0].Amount != "4.00" || o.Items[1].Amount != "9.00" ||
		o.Items[2].Snapshot.Pricing.PricingGroupName != group.Name || o.Items[2].Amount == before.Items[2].Amount ||
		o.Items[2].SourceChanged {
		t.Fatalf("%+v", o.Items)
	}
	o, err = f.s.SetPricingGroup(ctx, f.p, o.ID, PricingGroupInput{ExpectedVersion: o.Version}, &f.request)
	if err != nil || o.Items[0].BaseAmount != "10.00" || o.Items[2].Amount != before.Items[2].Amount || o.PricingGroupID != nil {
		t.Fatalf("%v %+v", err, o.Items)
	}
	if _, err = f.s.Command(
		ctx, f.p, o.ID, OrderCommand{OperationKey: ids.New(), ExpectedVersion: o.Version}, OrderActionFinalize, &f.request,
	); err != nil {
		t.Fatal(err)
	}
}
