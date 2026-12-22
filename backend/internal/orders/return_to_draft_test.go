package orders

import (
	"context"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

type recordedNotices struct {
	created, returned []uuid.UUID
}

func (n *recordedNotices) OrderCreated(_ context.Context, _ pgx.Tx, id uuid.UUID) error {
	n.created = append(n.created, id)
	return nil
}

func (n *recordedNotices) OrderReturnedToDraft(_ context.Context, _ pgx.Tx, id uuid.UUID) error {
	n.returned = append(n.returned, id)
	return nil
}

func (*recordedNotices) PaymentRecorded(context.Context, pgx.Tx, uuid.UUID, uuid.UUID) error {
	return nil
}

func (*recordedNotices) CashCountDifference(context.Context, pgx.Tx, uuid.UUID) error { return nil }

func (*recordedNotices) InvoiceRequestStatus(context.Context, pgx.Tx, uuid.UUID) error { return nil }

func (f *fixture) returnToDraft(p authorization.Principal, o Order) (Order, error) {
	return f.s.Command(context.Background(), p, o.ID, cmd(o), OrderActionReturnDraft, nil)
}

// jobItem adds a finished job of the fixture's machine to the draft.
func (f *fixture) jobItem(t *testing.T, o Order) (Order, uuid.UUID) {
	t.Helper()
	start := time.Now().UTC().Add(-time.Hour)
	job, e := f.jobs.CreateManualJob(t.Context(), f.p, machinelogbook.JobInput{
		MachineID:        f.machine,
		StartsAt:         start,
		EndsAt:           start.Add(time.Hour),
		Customer:         machinelogbook.PartyReference{Kind: "organization", ID: f.organization},
		OperatorPersonID: f.person,
		Outcome:          "successful",
	}, &f.request)
	if e != nil {
		t.Fatal(e)
	}
	o, e = f.s.ChangeItem(t.Context(), f.p, o.ID, uuid.Nil, OrderItemInput{
		Kind:               ItemMachineJob,
		MachineJobID:       job.ID,
		ExpectedJobVersion: job.Version,
		ExpectedVersion:    o.Version,
	}, ItemActionAdd, &f.request)
	if e != nil {
		t.Fatal(e)
	}
	return o, job.ID
}

func (f *fixture) claims(t *testing.T, order uuid.UUID) int {
	t.Helper()
	var n int
	if e := f.pool.QueryRow(t.Context(), `SELECT count(*) FROM order_job_claims c JOIN order_items i ON i.id=c.order_item_id
		WHERE i.order_id=$1`, order).Scan(&n); e != nil {
		t.Fatal(e)
	}
	return n
}

func refused(t *testing.T, code string, o Order, e error) {
	t.Helper()
	if !apperror.IsCode(e, code) {
		t.Fatalf("expected %s: %v", code, e)
	}
	if o.CanReturnToDraft {
		t.Fatalf("order offered return to draft although %s", code)
	}
}

func TestReturnToDraftRestocksReleasesAndKeepsTheReference(t *testing.T) {
	f := newFixture(t)
	notices := &recordedNotices{}
	f.s.WithNotifications(notices)
	ctx := t.Context()
	material := f.article(t, optional.Of("3"), "7", "10")
	o := f.addArticle(t, f.emptyDraft(t), material, "3", "")
	o, _ = f.jobItem(t, o)
	o, e := f.s.Command(ctx, f.p, o.ID, cmd(o), OrderActionFinalize, nil)
	if e != nil {
		t.Fatal(e)
	}
	if !o.CanReturnToDraft || o.CustomerName == nil || f.claims(t, o.ID) != 1 {
		t.Fatalf("finalized order: %+v", o)
	}
	if q, _ := f.balance(t, material); q != "4.000000" {
		t.Fatal(q)
	}

	back, e := f.returnToDraft(f.p, o)
	if e != nil {
		t.Fatal(e)
	}
	if back.Status != OrderDraft || back.Reference != o.Reference || back.CanReturnToDraft ||
		back.Version != o.Version+1 || back.TotalAmount != o.TotalAmount {
		t.Fatalf("returned order: %+v", back)
	}
	if q, v := f.balance(t, material); q != "7.000000" || v != "10.000000" {
		t.Fatalf("restock: %s %s", q, v)
	}
	if f.claims(t, o.ID) != 0 {
		t.Fatal("job claim kept")
	}
	var snapshots int
	if e = f.pool.QueryRow(ctx, "SELECT count(*) FROM order_customer_snapshots WHERE order_id=$1", o.ID).
		Scan(&snapshots); e != nil || snapshots != 0 {
		t.Fatalf("customer snapshot kept: %d %v", snapshots, e)
	}
	var finalizedAt *time.Time
	var stored string
	if e = f.pool.QueryRow(ctx, "SELECT finalized_at, total_amount::text FROM orders WHERE id=$1", o.ID).
		Scan(&finalizedAt, &stored); e != nil || finalizedAt != nil || stored != "0.00" {
		t.Fatalf("finalization data kept: %v %s %v", finalizedAt, stored, e)
	}
	var audits int
	if e = f.pool.QueryRow(ctx, "SELECT count(*) FROM audit_events WHERE action='order.returned_to_draft' AND resource_id=$1", o.ID).
		Scan(&audits); e != nil || audits != 1 {
		t.Fatalf("audit events: %d %v", audits, e)
	}
	if len(notices.created) != 1 || len(notices.returned) != 1 || notices.returned[0] != o.ID {
		t.Fatalf("notifications: %+v", notices)
	}
	// The unchanged draft is sold again, and a later reversal restocks the second sale.
	o, e = f.s.Command(ctx, f.p, back.ID, cmd(back), OrderActionFinalize, nil)
	if e != nil {
		t.Fatal(e)
	}
	if q, _ := f.balance(t, material); q != "4.000000" || f.claims(t, o.ID) != 1 || o.Reference != back.Reference {
		t.Fatalf("finalized again: %s %+v", q, o)
	}
	if _, e = f.s.Command(ctx, f.p, o.ID, OrderCommand{OperationKey: ids.New(), ExpectedVersion: o.Version, Reason: "Returned"},
		OrderActionReverse, nil); e != nil {
		t.Fatal(e)
	}
	if q, v := f.balance(t, material); q != "7.000000" || v != "10.000000" {
		t.Fatalf("reversal after second sale: %s %s", q, v)
	}
	if f.ledger(t, material, "order_sale") != 2 || f.ledger(t, material, "order_sale_reversal") != 2 {
		t.Fatal("ledger pairs")
	}
}

func TestReturnToDraftNeedsOrdersReverse(t *testing.T) {
	f := newFixture(t)
	o := f.finalized(t, "10")
	finalizer := f.principal(t, authorization.OrdersRead, authorization.OrdersWrite, authorization.OrdersFinalize)
	if _, e := f.returnToDraft(finalizer, o); !apperror.IsCode(e, "permission_denied") {
		t.Fatalf("finalize permission sufficed: %v", e)
	}
	if _, e := f.returnToDraft(f.principal(t, authorization.OrdersReverse), o); !apperror.IsCode(e, "permission_denied") {
		t.Fatalf("orders.read not required: %v", e)
	}
	back, e := f.returnToDraft(f.principal(t, authorization.OrdersRead, authorization.OrdersReverse), o)
	if e != nil || back.Status != OrderDraft {
		t.Fatalf("reverser refused: %v", e)
	}
}

func TestReturnToDraftRefusesPaidBilledAndReplacedOrders(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()

	draft := f.draft(t, true, "10")
	_, e := f.returnToDraft(f.p, draft)
	refused(t, "order_not_finalized", draft, e)

	paid := f.pay(t, f.finalized(t, "10"), "cash", "10")
	_, e = f.returnToDraft(f.p, paid)
	refused(t, "payment_reconciliation_required", paid, e)

	partial := f.pay(t, f.finalized(t, "10"), "cash", "4")
	_, e = f.returnToDraft(f.p, partial)
	refused(t, "payment_reconciliation_required", partial, e)

	billed := f.finalized(t, "10")
	r := f.newRequest(t, f.p, billed)
	billed, _ = f.s.Get(ctx, f.p, billed.ID)
	_, e = f.returnToDraft(f.p, billed)
	refused(t, "external_reconciliation_required", billed, e)
	f.ok(t, f.p, r, "cancel", func(c *InvoiceRequestCommand) { c.Reason = "wrong order" })
	if billed, _ = f.s.Get(ctx, f.p, billed.ID); !billed.CanReturnToDraft {
		t.Fatal("cancelled invoice request still blocks")
	}
	if _, e = f.returnToDraft(f.p, billed); e != nil {
		t.Fatal(e)
	}

	original := f.finalized(t, "10")
	next, e := f.s.Command(ctx, f.p, original.ID, cmd(original), OrderActionReplacements, nil)
	if e != nil {
		t.Fatal(e)
	}
	original, _ = f.s.Get(ctx, f.p, original.ID)
	_, e = f.returnToDraft(f.p, original)
	refused(t, "replacement_chain", original, e)
	replace := cmd(original)
	replace.ReplacementOrderID, replace.ExpectedReplacementVersion, replace.Reason = next.ID, next.Version, "Correction"
	next, e = f.s.Command(ctx, f.p, original.ID, replace, OrderActionReplace, nil)
	if e != nil {
		t.Fatal(e)
	}
	_, e = f.returnToDraft(f.p, next)
	refused(t, "replacement_chain", next, e)
	original, _ = f.s.Get(ctx, f.p, original.ID)
	_, e = f.returnToDraft(f.p, original)
	refused(t, "order_not_finalized", original, e)
}

// The orders trigger refuses the transition on its own, whatever the application does.
func TestReturnToDraftTriggerGuardsTheTransition(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	back := "UPDATE orders SET status='draft',finalized_at=NULL,total_amount=0 WHERE id=$1"

	paid := f.pay(t, f.finalized(t, "10"), "cash", "4")
	if _, e := f.pool.Exec(ctx, "DELETE FROM order_customer_snapshots WHERE order_id=$1", paid.ID); e != nil {
		t.Fatal(e)
	}
	if _, e := f.pool.Exec(ctx, back, paid.ID); e == nil {
		t.Fatal("paid order returned to draft")
	}

	o := f.finalized(t, "10")
	if _, e := f.pool.Exec(ctx, back, o.ID); e == nil {
		t.Fatal("customer snapshot kept on a draft")
	}
	if _, e := f.pool.Exec(ctx, "DELETE FROM order_customer_snapshots WHERE order_id=$1", o.ID); e != nil {
		t.Fatal(e)
	}
	if _, e := f.pool.Exec(ctx, "UPDATE orders SET status='draft' WHERE id=$1", o.ID); e == nil {
		t.Fatal("finalized_at kept on a draft")
	}
	if _, e := f.pool.Exec(ctx, "UPDATE orders SET status='draft',finalized_at=NULL,reference=reference||'0' WHERE id=$1", o.ID); e == nil {
		t.Fatal("reference changed on return to draft")
	}
	if _, e := f.pool.Exec(ctx, back, o.ID); e != nil {
		t.Fatal(e)
	}
}

// Sales and restocks of one order item alternate; a second sale needs a restock in between.
func TestOrderItemSalesAlternateWithRestocks(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	material := f.article(t, optional.Of("3"), "7", "10")
	o := f.addArticle(t, f.emptyDraft(t), material, "1", "")
	if _, e := f.s.Command(ctx, f.p, o.ID, cmd(o), OrderActionFinalize, nil); e != nil {
		t.Fatal(e)
	}
	sale := []machinelogbook.StockSale{{MaterialID: material, OrderItemID: o.Items[0].ID, Quantity: decimal.NewFromInt(1)}}
	sell := func() error {
		tx, e := f.pool.Begin(ctx)
		if e != nil {
			t.Fatal(e)
		}
		defer func() { _ = tx.Rollback(ctx) }()
		if e = f.jobs.SellFromStock(ctx, tx, f.p, sale, nil); e != nil {
			return e
		}
		return tx.Commit(ctx)
	}
	if e := sell(); e == nil {
		t.Fatal("order item sold twice without a restock")
	}
	if f.ledger(t, material, "order_sale") != 1 {
		t.Fatal("ledger changed")
	}
}

// A retry with the same operation key returns the first result without restocking twice; other fields are refused.
func TestReturnToDraftRetryAndExtraFields(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	material := f.article(t, optional.Of("3"), "7", "10")
	o := f.addArticle(t, f.emptyDraft(t), material, "3", "")
	o, e := f.s.Command(ctx, f.p, o.ID, cmd(o), OrderActionFinalize, nil)
	if e != nil {
		t.Fatal(e)
	}
	extra := cmd(o)
	extra.Reason = "Typo"
	if _, e = f.s.Command(ctx, f.p, o.ID, extra, OrderActionReturnDraft, nil); !apperror.IsCode(e, "validation_failed") {
		t.Fatalf("reason accepted: %v", e)
	}
	input := cmd(o)
	first, e := f.s.Command(ctx, f.p, o.ID, input, OrderActionReturnDraft, nil)
	if e != nil {
		t.Fatal(e)
	}
	again, e := f.s.Command(ctx, f.p, o.ID, input, OrderActionReturnDraft, nil)
	if e != nil || again.Version != first.Version || again.Status != OrderDraft {
		t.Fatalf("retry: %v %+v", e, again)
	}
	if f.ledger(t, material, "order_sale_reversal") != 1 {
		t.Fatal("retry restocked twice")
	}
	if q, _ := f.balance(t, material); q != "7.000000" {
		t.Fatal(q)
	}
}

// A sale moved to the inventory recycle bin already gave its stock back: returning to draft does not restock it
// again, the order can be finalized again, and the binned sale cannot be restored next to the new one.
func TestReturnToDraftWithASaleInTheRecycleBin(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	material := f.article(t, optional.Of("3"), "7", "10")
	o := f.addArticle(t, f.emptyDraft(t), material, "3", "")
	o, e := f.s.Command(ctx, f.p, o.ID, cmd(o), OrderActionFinalize, nil)
	if e != nil {
		t.Fatal(e)
	}
	var sale uuid.UUID
	var version int64
	if e = f.pool.QueryRow(ctx, `SELECT t.id, b.version FROM inventory_transactions t JOIN material_balances b ON b.material_id=t.material_id
		WHERE t.order_item_id=$1 AND t.kind='order_sale'`, o.Items[0].ID).Scan(&sale, &version); e != nil {
		t.Fatal(e)
	}
	if e = f.jobs.DeleteInventoryTransaction(ctx, f.p, sale, version, nil); e != nil {
		t.Fatal(e)
	}
	back, e := f.returnToDraft(f.p, o)
	if e != nil {
		t.Fatal(e)
	}
	if q, _ := f.balance(t, material); q != "7.000000" || f.ledger(t, material, "order_sale_reversal") != 0 {
		t.Fatalf("binned sale restocked again: %s", q)
	}
	if _, e = f.s.Command(ctx, f.p, back.ID, cmd(back), OrderActionFinalize, nil); e != nil {
		t.Fatal(e)
	}
	if q, _ := f.balance(t, material); q != "4.000000" {
		t.Fatal(q)
	}
	if e = f.jobs.RestoreInventoryTransaction(ctx, f.p, sale, nil); e == nil {
		t.Fatal("binned sale restored next to the new sale")
	}
}
