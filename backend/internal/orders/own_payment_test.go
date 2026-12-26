package orders

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func ownPayment(total string, orders []uuid.UUID, jobs []uuid.UUID, payments ...PaymentInput) OwnPaymentInput {
	return OwnPaymentInput{
		OperationKey:  ids.New(),
		OrderIDs:      orders,
		JobIDs:        jobs,
		Payments:      payments,
		ExpectedTotal: total,
	}
}

func TestPayOwnSettlesOrdersAndJobsInOneTransaction(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	member := f.principal(t, memberPermissions...)
	first := f.personOrder(t, member.PersonID, "12.50")
	partly := f.pay(t, f.personOrder(t, member.PersonID, "5"), "cash", "2")
	jobA := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 30)
	jobB := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "failed", 20)

	balanceOrders, e := f.s.OwnUnpaidOrders(ctx, member)
	if e == nil {
		// Someone else who may read orders sees the same balance of the person.
		seen, seenErr := f.s.UnpaidOrdersOf(ctx, f.principal(t, authorization.OrdersRead), member.PersonID)
		if seenErr != nil || len(seen) != len(balanceOrders) || len(seen) == 0 {
			t.Fatalf("unpaid orders seen by another reader = %+v, %v", seen, seenErr)
		}
	}
	if e != nil {
		t.Fatal(e)
	}
	unbilled, e := f.jobs.OwnUnbilledJobs(ctx, member)
	if e != nil {
		t.Fatal(e)
	}
	if len(balanceOrders) != 2 || len(unbilled) != 2 || unbilled[0].Price.StringFixed(2) != "10.00" {
		t.Fatalf("balance before = %+v / %+v", balanceOrders, unbilled)
	}

	// 12.50 + 3.00 + 2 × 10.00 = 35.50: 8.00 cash, the rest on one card slip that spans two orders.
	card := receipt("card", "27.50")
	input := ownPayment(
		"35.50",
		[]uuid.UUID{partly.ID, first.ID},
		[]uuid.UUID{jobB.ID, jobA.ID},
		receipt("cash", "8"),
		card,
	)
	result, e := f.s.PayOwn(ctx, member, input, nil)
	if e != nil {
		t.Fatal(e)
	}
	if result.Total != "35.50" || result.CreatedOrderID == nil || len(result.Orders) != 3 {
		t.Fatalf("result = %+v", result)
	}
	created, e := f.s.Get(ctx, f.p, *result.CreatedOrderID)
	if e != nil {
		t.Fatal(e)
	}
	if created.Status != OrderFinalized || created.Customer == nil || created.Customer.ID != member.PersonID ||
		len(created.Items) != 2 || created.TotalAmount != "20.00" || created.SettlementState != SettlementPaid {
		t.Fatalf("created order = %+v", created)
	}
	if created.CreatedBy == nil || created.CreatedBy.ID != member.PersonID {
		t.Fatalf("created by = %+v, want the paying person", created.CreatedBy)
	}
	for _, id := range []uuid.UUID{first.ID, partly.ID} {
		o, e := f.s.Get(ctx, f.p, id)
		if e != nil {
			t.Fatal(e)
		}
		if o.SettlementState != SettlementPaid || o.OutstandingAmount != "0.00" {
			t.Fatalf("order %s not paid in full: %+v", o.Reference, o)
		}
	}

	// Every receipt settles one order and is recorded by the paying person; the card slip is split into parts.
	var receipts, cardParts, byOthers int
	var cardTotal string
	if e = f.pool.QueryRow(
		ctx,
		`SELECT count(*), count(*) FILTER (WHERE method='card'), count(*) FILTER (WHERE actor_account_id<>$1),
		        COALESCE(sum(amount) FILTER (WHERE method='card'),0)::text
		 FROM payments WHERE id IN (SELECT payment_id FROM payment_allocations WHERE operation_id=$2)`,
		member.AccountID,
		input.OperationKey,
	).Scan(&receipts, &cardParts, &byOthers, &cardTotal); e != nil {
		t.Fatal(e)
	}
	if receipts < 3 || cardParts < 2 || byOthers != 0 || cardTotal != "27.50" {
		t.Fatalf("receipts=%d card parts=%d by others=%d card total=%s", receipts, cardParts, byOthers, cardTotal)
	}
	var audited int
	if e = f.pool.QueryRow(
		ctx,
		`SELECT count(*) FROM audit_events WHERE actor_account_id=$1 AND action IN ('order.created','order.finalized','payment.recorded')`,
		member.AccountID,
	).Scan(&audited); e != nil {
		t.Fatal(e)
	}
	if audited != 2+receipts {
		t.Fatalf("audit events = %d, want order.created, order.finalized and one payment.recorded per receipt", audited)
	}

	// Nothing is left to pay, and a retry returns the recorded result without paying twice.
	balanceOrders, _ = f.s.OwnUnpaidOrders(ctx, member)
	unbilled, _ = f.jobs.OwnUnbilledJobs(ctx, member)
	if len(balanceOrders) != 0 || len(unbilled) != 0 {
		t.Fatalf("balance after = %+v / %+v", balanceOrders, unbilled)
	}
	retry, e := f.s.PayOwn(ctx, member, input, nil)
	if e != nil || retry.Total != "35.50" || retry.CreatedOrderID == nil || *retry.CreatedOrderID != *result.CreatedOrderID ||
		len(retry.Orders) != 3 {
		t.Fatalf("retry = %+v, %v", retry, e)
	}

	// The same card slip cannot be recorded again.
	again := f.personOrder(t, member.PersonID, "4")
	if _, e = f.s.PayOwn(ctx, member, ownPayment("4.00", []uuid.UUID{again.ID}, nil, PaymentInput{
		Method: "card", Amount: "4", OccurredAt: time.Now(), ExternalSource: card.ExternalSource,
		ExternalReference: card.ExternalReference,
	}), nil); !apperror.IsCode(e, "already_exists") {
		t.Fatalf("reused card slip: %v", e)
	}
}

func TestPayOwnPaysOnlyTheSelection(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	member := f.principal(t, memberPermissions...)
	paid := f.personOrder(t, member.PersonID, "7")
	kept := f.personOrder(t, member.PersonID, "3")
	job := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 5)

	result, e := f.s.PayOwn(ctx, member, ownPayment("7.00", []uuid.UUID{paid.ID}, nil, receipt("cash", "7")), nil)
	if e != nil {
		t.Fatal(e)
	}
	if result.CreatedOrderID != nil || len(result.Orders) != 1 || result.Orders[0].OrderID != paid.ID {
		t.Fatalf("result = %+v", result)
	}
	left, _ := f.s.OwnUnpaidOrders(ctx, member)
	jobs, _ := f.jobs.OwnUnbilledJobs(ctx, member)
	if len(left) != 1 || left[0].ID != kept.ID || len(jobs) != 1 || jobs[0].ID != job.ID {
		t.Fatalf("left = %+v / %+v", left, jobs)
	}

	// Paying only the job puts it on an order; orders alone need no order-writing permission.
	payer := f.principal(t, authorization.OrdersRead, authorization.PaymentsRead, authorization.PaymentsRecord)
	payerOrder := f.personOrder(t, payer.PersonID, "2")
	if _, e = f.s.PayOwn(ctx, payer, ownPayment("2.00", []uuid.UUID{payerOrder.ID}, nil, receipt("cash", "2")), nil); e != nil {
		t.Fatalf("paying an own order without order permissions: %v", e)
	}
	payerJob := f.personJob(t, payer.PersonID, f.person, uuid.Nil, "", "successful", 3)
	if _, e = f.s.PayOwn(ctx, payer, ownPayment("10.00", nil, []uuid.UUID{payerJob.ID}, receipt("cash", "10")), nil); !apperror.IsCode(
		e,
		"permission_denied",
	) {
		t.Fatalf("jobs without orders.write/finalize: %v", e)
	}
	jobOnly, e := f.s.PayOwn(ctx, member, ownPayment("10.00", nil, []uuid.UUID{job.ID}, receipt("cash", "10")), nil)
	if e != nil || jobOnly.CreatedOrderID == nil || len(jobOnly.Orders) != 1 {
		t.Fatalf("job only = %+v, %v", jobOnly, e)
	}
}

func TestPayOwnRefusesWhatIsNotTheCallersToPay(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	member := f.principal(t, memberPermissions...)
	other := f.principal(t, memberPermissions...)
	own := f.personOrder(t, member.PersonID, "5")
	othersOrder := f.personOrder(t, other.PersonID, "5")
	othersJob := f.personJob(t, other.PersonID, member.PersonID, uuid.Nil, "", "successful", 4)
	ownJob := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 3)
	invoiced := f.personOrder(t, member.PersonID, "6")
	f.newRequest(t, f.actors(t).staff, invoiced)
	paidOff := f.pay(t, f.personOrder(t, member.PersonID, "1"), "cash", "1")
	onOrder := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 2)
	draft, e := f.s.Create(ctx, f.p, OrderDraftInput{
		Customer: &OrderCustomer{Kind: CustomerPerson, ID: member.PersonID},
	}, nil)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = f.s.ChangeItem(ctx, f.p, draft.ID, uuid.Nil, OrderItemInput{
		Kind: ItemMachineJob, MachineJobID: onOrder.ID, ExpectedJobVersion: onOrder.Version, ExpectedVersion: draft.Version,
	}, "add", nil); e != nil {
		t.Fatal(e)
	}

	cases := map[string]struct {
		input OwnPaymentInput
		code  string
	}{
		"another person's order": {ownPayment("10.00", []uuid.UUID{own.ID, othersOrder.ID}, nil, receipt("cash", "10")), "order_not_payable"},
		"unknown order":          {ownPayment("5.00", []uuid.UUID{ids.New()}, nil, receipt("cash", "5")), "order_not_payable"},
		"invoiced order":         {ownPayment("6.00", []uuid.UUID{invoiced.ID}, nil, receipt("cash", "6")), "order_not_payable"},
		"paid order":             {ownPayment("1.00", []uuid.UUID{paidOff.ID}, nil, receipt("cash", "1")), "order_not_payable"},
		"another person's job":   {ownPayment("15.00", []uuid.UUID{own.ID}, []uuid.UUID{othersJob.ID}, receipt("cash", "15")), "job_not_payable"},
		"job already on order":   {ownPayment("10.00", nil, []uuid.UUID{onOrder.ID}, receipt("cash", "10")), "job_not_payable"},
		"stale total":            {ownPayment("14.00", []uuid.UUID{own.ID}, []uuid.UUID{ownJob.ID}, receipt("cash", "14")), "payment_total_changed"},
		"payments short":         {ownPayment("15.00", []uuid.UUID{own.ID}, []uuid.UUID{ownJob.ID}, receipt("cash", "14")), "payment_total_mismatch"},
		"payments over":          {ownPayment("5.00", []uuid.UUID{own.ID}, nil, receipt("cash", "4"), receipt("cash", "2")), "payment_total_mismatch"},
		"external payment":       {ownPayment("5.00", []uuid.UUID{own.ID}, nil, receipt("external", "5")), "validation_failed"},
		"nothing selected":       {ownPayment("5.00", nil, nil, receipt("cash", "5")), "validation_failed"},
		"repeated order":         {ownPayment("10.00", []uuid.UUID{own.ID, own.ID}, nil, receipt("cash", "10")), "validation_failed"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			if _, e := f.s.PayOwn(ctx, member, c.input, nil); !apperror.IsCode(e, c.code) {
				t.Fatalf("got %v, want %s", e, c.code)
			}
		})
	}
	// Failed attempts left nothing behind: the own order and job are still open, the other person's too.
	left, _ := f.s.OwnUnpaidOrders(ctx, member)
	jobs, _ := f.jobs.OwnUnbilledJobs(ctx, member)
	othersLeft, _ := f.s.OwnUnpaidOrders(ctx, other)
	if len(left) != 2 || left[0].ID != draft.ID || left[1].ID != own.ID ||
		len(jobs) != 1 || jobs[0].ID != ownJob.ID || len(othersLeft) != 1 {
		t.Fatalf("after refusals: own=%+v jobs=%+v others=%+v", left, jobs, othersLeft)
	}
	var count int
	if e = f.pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE actor_account_id=$1`, member.AccountID).Scan(&count); e != nil || count != 0 {
		t.Fatalf("refused payments recorded %d receipts: %v", count, e)
	}

	withoutRecord := f.principal(t, authorization.OrdersRead, authorization.PaymentsRead)
	if _, e = f.s.PayOwn(ctx, withoutRecord, ownPayment("5.00", []uuid.UUID{own.ID}, nil, receipt("cash", "5")), nil); !apperror.IsCode(
		e,
		"permission_denied",
	) {
		t.Fatalf("payment without payments.record: %v", e)
	}
}

func TestPayOwnFinalizesExistingDraftsAndPaysThemInFull(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	member := f.principal(t, memberPermissions...)
	job := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 3)
	onDraft := f.personJob(t, member.PersonID, f.person, uuid.Nil, "", "successful", 2)
	article := f.article(t, nil, "3", "3")
	draft := f.addArticle(t, f.personDraft(t, member.PersonID, "0.50"), article, "1", "2")
	draft, err := f.s.ChangeItem(ctx, f.p, draft.ID, uuid.Nil, OrderItemInput{
		Kind: ItemMachineJob, MachineJobID: onDraft.ID, ExpectedJobVersion: onDraft.Version, ExpectedVersion: draft.Version,
	}, "add", nil)
	if err != nil {
		t.Fatal(err)
	}
	second := f.personDraft(t, member.PersonID, "7.50")
	balance, err := f.s.OwnUnpaidOrders(ctx, member)
	if err != nil || len(balance) != 2 || balance[1].ID != draft.ID || balance[1].Status != OrderDraft ||
		balance[1].OutstandingAmount != "12.50" || !balance[1].Payable {
		t.Fatalf("unpaid orders = %+v, %v", balance, err)
	}
	unbilled, err := f.jobs.OwnUnbilledJobs(ctx, member)
	if err != nil || len(unbilled) != 1 || unbilled[0].ID != job.ID {
		t.Fatalf("unbilled jobs = %+v, %v", unbilled, err)
	}

	selected := []uuid.UUID{second.ID, draft.ID}
	jobs := []uuid.UUID{job.ID}
	for _, tc := range []struct {
		expected, payment, code string
	}{
		{"29.00", "29", "payment_total_changed"},
		{"30.00", "29", "payment_total_mismatch"},
	} {
		_, err = f.s.PayOwn(ctx, member, ownPayment(tc.expected, selected, jobs, receipt("cash", tc.payment)), nil)
		wantCode(t, err, tc.code)
		for _, id := range selected {
			current, err := f.s.Get(ctx, f.p, id)
			if err != nil || current.Status != OrderDraft || len(current.Allocations) != 0 {
				t.Fatalf("failed payment changed draft %s: %+v, %v", id, current, err)
			}
		}
		if quantity, _ := f.balance(t, article); quantity != "3.000000" {
			t.Fatalf("failed payment changed stock to %s", quantity)
		}
	}

	input := ownPayment("30.00", selected, jobs, receipt("cash", "30"))
	result, err := f.s.PayOwn(ctx, member, input, nil)
	if err != nil || result.Total != "30.00" || result.CreatedOrderID == nil || len(result.Orders) != 3 {
		t.Fatalf("payment = %+v, %v", result, err)
	}
	for _, id := range selected {
		current, err := f.s.Get(ctx, f.p, id)
		if err != nil || current.Status != OrderFinalized || current.SettlementState != SettlementPaid ||
			current.OutstandingAmount != "0.00" || len(current.Allocations) != 1 {
			t.Fatalf("paid draft %s = %+v, %v", id, current, err)
		}
	}
	retry, err := f.s.PayOwn(ctx, member, input, nil)
	if err != nil || retry.Total != result.Total || len(retry.Orders) != len(result.Orders) {
		t.Fatalf("retry = %+v, %v", retry, err)
	}
	var audited int
	err = f.pool.QueryRow(ctx, `SELECT count(*) FROM audit_events WHERE actor_account_id=$1 AND action='order.finalized'`,
		member.AccountID).Scan(&audited)
	if err != nil || audited != 3 {
		t.Fatalf("finalization audit events = %d, %v", audited, err)
	}
	if quantity, _ := f.balance(t, article); quantity != "2.000000" || f.ledger(t, article, "order_sale") != 1 {
		t.Fatalf("stock after payment and retry = %s, want one sale", quantity)
	}
	balance, err = f.s.OwnUnpaidOrders(ctx, member)
	if err != nil || len(balance) != 0 {
		t.Fatalf("balance after payment = %+v, %v", balance, err)
	}
}

func TestPayOwnRequiresFinalizeForOrdinaryDrafts(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	payer := f.principal(t, authorization.OrdersRead, authorization.PaymentsRead, authorization.PaymentsRecord)
	draft := f.personDraft(t, payer.PersonID, "5")
	zero := f.personDraft(t, payer.PersonID, "0")
	original := f.personOrder(t, payer.PersonID, "8")
	replacement, err := f.s.Command(ctx, f.p, original.ID, cmd(original), OrderActionReplacements, nil)
	if err != nil {
		t.Fatal(err)
	}
	balance, err := f.s.OwnUnpaidOrders(ctx, payer)
	if err != nil || len(balance) != 2 || balance[0].ID != original.ID || balance[1].ID != draft.ID || balance[1].Payable {
		t.Fatalf("balance = %+v, %v; want original and draft only, with the draft unavailable to this payer", balance, err)
	}
	_, err = f.s.PayOwn(ctx, payer, ownPayment("5.00", []uuid.UUID{draft.ID}, nil, receipt("cash", "5")), nil)
	wantCode(t, err, "permission_denied")
	other := f.principal(t, memberPermissions...)
	_, err = f.s.PayOwn(ctx, other, ownPayment("5.00", []uuid.UUID{draft.ID}, nil, receipt("cash", "5")), nil)
	wantCode(t, err, "order_not_payable")

	// Finishing an existing draft needs finalize permission. Write permission is only needed when adding jobs.
	if _, err := f.pool.Exec(ctx, `INSERT INTO role_permission_grants(id, role_id, permission_id)
		SELECT $1, role_id, $2 FROM person_roles WHERE person_id=$3 AND role_id IN (
			SELECT id FROM roles WHERE system_key IS NULL)`, ids.New(), authorization.OrdersFinalize, payer.PersonID); err != nil {
		t.Fatal(err)
	}
	payer, err = authorization.LoadPermissionsFrom(ctx, f.pool, payer)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []uuid.UUID{zero.ID, replacement.ID} {
		_, err := f.s.PayOwn(ctx, payer, ownPayment("8.00", []uuid.UUID{id}, nil, receipt("cash", "8")), nil)
		wantCode(t, err, "order_not_payable")
	}
	result, err := f.s.PayOwn(ctx, payer, ownPayment("5.00", []uuid.UUID{draft.ID}, nil, receipt("cash", "5")), nil)
	if err != nil || result.Total != "5.00" || result.CreatedOrderID != nil || len(result.Orders) != 1 ||
		result.Orders[0].OrderID != draft.ID {
		t.Fatalf("draft payment = %+v, %v", result, err)
	}
}
