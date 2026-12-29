package orders

import (
	"context"
	"errors"
	"sort"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/orders/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

func customerReference(o db.Order) *OrderCustomer {
	if o.CustomerPersonID != nil {
		return &OrderCustomer{Kind: CustomerPerson, ID: *o.CustomerPersonID}
	}
	if o.CustomerOrganizationID != nil {
		return &OrderCustomer{Kind: CustomerOrganization, ID: *o.CustomerOrganizationID}
	}
	return nil
}

func (s *Service) finalize(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	o db.Order,
	requestID *uuid.UUID,
) (db.Order, error) {
	if err := require(p, authorization.OrdersFinalize); err != nil {
		return o, err
	}
	if err := draft(o); err != nil {
		return o, err
	}
	q := db.New(tx)
	items, err := q.ListItems(ctx, o.ID)
	if err != nil {
		return o, err
	}
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i].SourceMachineJobID, items[j].SourceMachineJobID
		if a == nil {
			return false
		}
		if b == nil {
			return true
		}
		return a.String() < b.String()
	})
	count := 0
	total := decimal.Zero
	var sales []machinelogbook.StockSale
	for _, i := range items {
		if i.RemovedAt.Valid {
			continue
		}
		count++
		total = total.Add(d(i.Amount))
		if OrderItemKind(i.Kind) == ItemInventory {
			if i.SourceMaterialID == nil {
				return o, apperror.Conflicting("source_unavailable", "The sold article is unavailable")
			}
			sales = append(
				sales,
				machinelogbook.StockSale{MaterialID: *i.SourceMaterialID, OrderItemID: i.ID, Quantity: d(i.Quantity)},
			)
		}
		if i.SourceMachineJobID != nil {
			job, e := s.jobs.ChargeSource(ctx, tx, p, *i.SourceMachineJobID)
			if e != nil {
				return o, e
			}
			if i.SourceBillingRevision == nil || job.BillingRevision != *i.SourceBillingRevision {
				return o, apperror.Conflicting(
					"source_snapshot_stale",
					"Refresh the changed job snapshot before finalization",
				)
			}
			claim, e := q.GetJobClaim(ctx, job.ID)
			if e == nil && claim.OrderID != o.ID {
				return o, apperror.Conflicting("job_already_ordered", "Job still belongs to another order")
			}
			if errors.Is(e, pgx.ErrNoRows) {
				if e = q.ClaimJob(ctx, db.ClaimJobParams{MachineJobID: job.ID, OrderItemID: i.ID}); e != nil {
					return o, databaseError(e)
				}
			} else if e != nil {
				return o, e
			}
		}
	}
	if count == 0 {
		return o, apperror.Invalid("An order requires at least one item")
	}
	total = orderChange(o).apply(total)
	if total.GreaterThanOrEqual(amountLimit) {
		return o, apperror.Invalid("Order total exceeds supported precision")
	}
	c := customerReference(o)
	if CustomerKind(o.CustomerKind) != CustomerAnonymous {
		if c == nil {
			return o, apperror.Conflicting("customer_unavailable", "Choose a current customer before finalizing")
		}
		_, _, _, name, kind, e := s.validateCustomer(ctx, q, c)
		if e != nil {
			return o, e
		}
		if e = q.CaptureCustomer(
			ctx,
			db.CaptureCustomerParams{OrderID: o.ID, DisplayName: name, OrganizationKind: kind},
		); e != nil {
			return o, e
		}
	}
	if err = s.jobs.SellFromStock(ctx, tx, p, sales, requestID); err != nil {
		return o, err
	}
	if err = q.TransitionOrder(
		ctx,
		db.TransitionOrderParams{ID: o.ID, Status: string(OrderFinalized), TotalAmount: numeric(total)},
	); err != nil {
		return o, databaseError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"order.finalized",
		"order",
		o.ID,
		requestID,
		"status",
		"totalAmount",
		"customerSnapshot",
	); err != nil {
		return o, err
	}
	if s.notices != nil {
		if err = s.notices.OrderCreated(ctx, tx, o.ID); err != nil {
			return o, err
		}
	}
	return q.GetOrder(ctx, o.ID)
}

func (s *Service) reverse(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	o db.Order,
	reason string,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.OrdersReverse); err != nil {
		return err
	}
	if OrderStatus(o.Status) != OrderFinalized {
		return apperror.Conflicting("order_not_finalized", "Only finalized orders can be reversed")
	}
	reason = strings.TrimSpace(reason)
	if reason == "" || len(reason) > 500 {
		return apperror.Invalid("Reversal reason is required")
	}
	q := db.New(tx)
	r, e := q.LatestRequest(ctx, &o.ID)
	if e != nil && !errors.Is(e, pgx.ErrNoRows) {
		return e
	}
	if e == nil && InvoiceState(r.State) != InvoiceCancelled {
		return apperror.Conflicting(
			"external_reconciliation_required",
			"Cancel or reconcile the active external invoice request first",
		)
	}
	balance, err := q.SumAllocations(ctx, &o.ID)
	if err != nil {
		return err
	}
	if !d(balance).IsZero() {
		return apperror.Conflicting(
			"payment_reconciliation_required",
			"Refund/correct payments or transfer them to a replacement first",
		)
	}
	n, err := q.NextAdjustmentReference(ctx)
	if err != nil {
		return err
	}
	adj := ids.New()
	if err = q.InsertAdjustment(
		ctx,
		db.InsertAdjustmentParams{
			ID:             adj,
			Reference:      reference("A", n),
			OrderID:        &o.ID,
			OrderReference: o.Reference,
			Amount:         o.TotalAmount,
			Reason:         reason,
			ActorAccountID: &p.AccountID,
		},
	); err != nil {
		return err
	}
	items, err := q.ListItems(ctx, o.ID)
	if err != nil {
		return err
	}
	for _, i := range items {
		if !i.RemovedAt.Valid {
			if err = q.InsertAdjustmentItems(
				ctx,
				db.InsertAdjustmentItemsParams{
					ID:                   ids.New(),
					AdjustmentID:         adj,
					OriginalOrderItemID:  &i.ID,
					OriginalItemPosition: i.Position,
					Amount:               i.Amount,
				},
			); err != nil {
				return err
			}
		}
	}
	sold := []db.ListItemsRow{}
	for _, i := range items {
		if !i.RemovedAt.Valid && OrderItemKind(i.Kind) == ItemInventory {
			sold = append(sold, i)
		}
	}
	// Same lock order as finalization: ascending article id.
	sort.SliceStable(sold, func(a, b int) bool {
		x, y := sold[a].SourceMaterialID, sold[b].SourceMaterialID
		if x == nil || y == nil {
			return y == nil && x != nil
		}
		return x.String() < y.String()
	})
	for _, i := range sold {
		if err = s.jobs.RestockOrderSale(ctx, tx, p, i.ID, requestID); err != nil {
			return err
		}
	}
	if err = q.ReleaseOrderClaims(ctx, o.ID); err != nil {
		return err
	}
	if err = q.TransitionOrder(
		ctx,
		db.TransitionOrderParams{ID: o.ID, Status: string(OrderReversed), TotalAmount: o.TotalAmount},
	); err != nil {
		return err
	}
	return writeAudit(ctx, tx, p, "order.reversed", "order", o.ID, requestID, "status", "adjustments")
}

func (s *Service) Command(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input OrderCommand,
	action OrderAction,
	requestID *uuid.UUID,
) (Order, error) {
	perm := authorization.OrdersFinalize
	if action == OrderActionCancel || action == OrderActionReplacements || action == OrderActionDiscard {
		perm = authorization.OrdersWrite
	}
	if action == OrderActionReverse || action == OrderActionReplace {
		perm = authorization.OrdersReverse
	}
	if err := require(p, authorization.OrdersRead, perm); err != nil {
		return Order{}, err
	}
	if len(input.Reversals) > 0 {
		if err := require(p, authorization.PaymentsRead, authorization.PaymentsReverse); err != nil {
			return Order{}, err
		}
	}
	if len(input.Payments) > 0 || action == OrderActionCheckout {
		if err := require(p, authorization.PaymentsRead, authorization.PaymentsRecord); err != nil {
			return Order{}, err
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Order{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	kind := "order." + action
	old, hash, err := beginOperation(ctx, q, p, input.OperationKey, string(kind), struct {
		ID    uuid.UUID
		Input OrderCommand
	}{id, input})
	if err != nil {
		return Order{}, err
	}
	if old != nil {
		if old.OrderID == nil {
			return Order{}, apperror.Conflicting("operation_expired", "Operation result is unavailable")
		}
		return s.load(ctx, q, *old.OrderID)
	}
	// Replace and discard touch an original and its replacement draft: linked is the other order of the pair, and
	// both are locked in id order so the two commands cannot deadlock each other.
	var o, linked db.Order
	if action == OrderActionReplace || action == OrderActionDiscard {
		other := input.ReplacementOrderID
		if action == OrderActionDiscard {
			row, e := q.GetOrder(ctx, id)
			if e != nil {
				return Order{}, databaseError(e)
			}
			if row.ReplacesOrderID == nil {
				return Order{}, apperror.Conflicting(
					"order_not_replacement",
					"Only replacement drafts can be discarded; cancel other drafts",
				)
			}
			other = *row.ReplacesOrderID
		}
		if other == uuid.Nil {
			return Order{}, apperror.Invalid("Replacement order is required")
		}
		ids := []uuid.UUID{id, other}
		sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })
		for _, key := range ids {
			row, e := q.LockOrder(ctx, key)
			if e != nil {
				return Order{}, databaseError(e)
			}
			if key == id {
				o = row
			} else {
				linked = row
			}
		}
	} else {
		o, err = q.LockOrder(ctx, id)
		if err != nil {
			return Order{}, databaseError(err)
		}
	}
	if err = checkVersion(o, input.ExpectedVersion); err != nil {
		return Order{}, err
	}
	resultID := id
	switch action {
	case OrderActionCancel:
		if o.ReplacesOrderID != nil && OrderStatus(o.Status) == OrderDraft {
			return Order{}, apperror.Conflicting(
				"replacement_discard_required",
				"Discard a replacement draft instead of cancelling it",
			)
		}
		if err = draft(o); err == nil {
			err = q.ReleaseOrderClaims(ctx, id)
		}
		if err == nil {
			err = q.TransitionOrder(
				ctx,
				db.TransitionOrderParams{ID: id, Status: string(OrderCancelled), TotalAmount: o.TotalAmount},
			)
		}
		if err == nil {
			err = writeAudit(ctx, tx, p, "order.cancelled", "order", id, requestID, "status")
		}
	case OrderActionFinalize, OrderActionCheckout:
		if o.ReplacesOrderReference != nil {
			return Order{}, apperror.Conflicting(
				"replacement_commit_required",
				"Finalize replacements through their original order",
			)
		}
		o, err = s.finalize(ctx, tx, p, o, requestID)
		if err == nil {
			for _, payment := range input.Payments {
				if _, err = s.receipt(ctx, tx, p, o, payment, input.OperationKey, requestID); err != nil {
					break
				}
			}
		}
		if err == nil {
			err = s.checkAnonymous(ctx, q, o)
		}
	case OrderActionReverse:
		for _, r := range input.Reversals {
			if err = s.reverseReceipt(ctx, tx, p, o, r, input.OperationKey, requestID); err != nil {
				break
			}
		}
		if err == nil {
			err = s.reverse(ctx, tx, p, o, input.Reason, requestID)
		}
	case OrderActionReplacements:
		if OrderStatus(o.Status) != OrderFinalized && OrderStatus(o.Status) != OrderReversed {
			return Order{}, apperror.Conflicting(
				"order_not_finalized",
				"Replacement requires finalized or reversed original",
			)
		}
		if _, e := q.CommittedReplacement(ctx, &id); e == nil {
			return Order{}, apperror.Conflicting(
				"order_already_replaced",
				"This order already has a committed replacement",
			)
		} else if !errors.Is(e, pgx.ErrNoRows) {
			return Order{}, e
		}
		// The original is locked, so a concurrent start waits here and then sees this draft.
		if open, e := q.OpenReplacement(ctx, &id); e == nil {
			return Order{}, apperror.Conflicting(
				"replacement_in_progress",
				"Replacement "+open.Reference+" is already in progress; continue or discard it",
			)
		} else if !errors.Is(e, pgx.ErrNoRows) {
			return Order{}, e
		}
		var next db.Order
		next, err = s.create(
			ctx,
			tx,
			p,
			OrderDraftInput{Customer: customerReference(o)},
			&o,
			requestID,
		)
		if err == nil {
			items, e := q.ListItems(ctx, id)
			err = e
			for _, i := range items {
				if err != nil {
					break
				}
				if i.RemovedAt.Valid {
					continue
				}
				v := OrderItemInput{
					Kind:        OrderItemKind(i.Kind),
					Description: i.Description,
					Quantity:    d(i.Quantity).String(),
					Unit:        i.Unit,
					UnitPrice:   d(i.UnitPrice).String(),
					change:      itemChange(i),
				}
				if OrderItemKind(i.Kind) == ItemInventory {
					if i.SourceMaterialID == nil {
						err = apperror.Conflicting(
							"source_unavailable",
							"The sold article is unavailable; add a manual replacement item explicitly",
						)
						break
					}
					v.MaterialID = *i.SourceMaterialID
				}
				if i.SourceMachineJobID != nil {
					job, e := s.jobs.ChargeSource(ctx, tx, p, *i.SourceMachineJobID)
					if e != nil {
						err = e
						break
					}
					v.MachineJobID = job.ID
					v.ExpectedJobVersion = job.Version
				} else if OrderItemKind(i.Kind) == ItemMachineJob {
					err = apperror.Conflicting(
						"source_unavailable",
						"The original job is unavailable; add a manual replacement item explicitly",
					)
					break
				}
				_, err = s.insertItem(ctx, tx, p, next, v, requestID)
			}
			resultID = next.ID
		}
	case OrderActionDiscard:
		if err = draft(o); err != nil {
			return Order{}, err
		}
		if o.ReplacesOrderID == nil || *o.ReplacesOrderID != linked.ID {
			return Order{}, apperror.Conflicting("order_not_replacement", "Only replacement drafts can be discarded")
		}
		// The draft never had a financial effect: deleting it removes its items and job claims with it.
		var deleted int64
		if deleted, err = q.DeleteDraftOrder(ctx, id); err == nil && deleted != 1 {
			err = apperror.Conflicting("order_not_draft", "Only draft orders may be discarded")
		}
		if err == nil {
			err = q.BumpOrder(ctx, linked.ID)
		}
		if err == nil {
			err = writeAudit(ctx, tx, p, "order.replacement_discarded", "order", linked.ID, requestID, "replacement")
		}
		resultID = linked.ID
	case OrderActionReplace:
		replacement := linked
		if err = require(
			p,
			authorization.OrdersFinalize,
			authorization.PaymentsRead,
			authorization.PaymentsRecord,
		); err != nil {
			return Order{}, err
		}
		if err = checkVersion(replacement, input.ExpectedReplacementVersion); err != nil {
			return Order{}, err
		}
		if err = draft(replacement); err != nil {
			return Order{}, err
		}
		if replacement.ReplacesOrderID == nil || *replacement.ReplacesOrderID != id {
			return Order{}, apperror.Invalid("Replacement is not linked to this original")
		}
		if OrderStatus(o.Status) != OrderFinalized && OrderStatus(o.Status) != OrderReversed {
			return Order{}, apperror.Conflicting("order_not_finalized", "Original is no longer replaceable")
		}
		r, e := q.LatestRequest(ctx, &id)
		if e == nil && InvoiceState(r.State) != InvoiceCancelled {
			return Order{}, apperror.Conflicting("external_reconciliation_required", "Resolve external invoicing first")
		}
		if e != nil && !errors.Is(e, pgx.ErrNoRows) {
			return Order{}, e
		}
		for _, rev := range input.Reversals {
			if err = s.reverseReceipt(ctx, tx, p, o, rev, input.OperationKey, requestID); err != nil {
				return Order{}, err
			}
		}
		receipts, e := q.ActiveReceipts(ctx, &id)
		if e != nil {
			return Order{}, e
		}
		paid := decimal.Zero
		for _, payment := range receipts {
			if PaymentMethod(payment.Method) == PaymentExternal {
				return Order{}, apperror.Conflicting(
					"external_reconciliation_required",
					"External payments cannot be carried forward",
				)
			}
			paid = paid.Add(d(payment.Amount))
		}
		preview, e := s.load(ctx, q, replacement.ID)
		if e != nil {
			return Order{}, e
		}
		newTotal, e := parseAmount(preview.TotalAmount, 2, false)
		if e != nil {
			return Order{}, e
		}
		if paid.GreaterThan(newTotal) {
			return Order{}, apperror.Conflicting(
				"payment_exceeds_outstanding",
				"Reverse whole receipts explicitly before replacing with a lower total",
			)
		}
		for _, payment := range receipts {
			if err = s.allocate(ctx, q, p, payment, o, d(payment.Amount).Neg(), input.OperationKey); err != nil {
				return Order{}, err
			}
		}
		if OrderStatus(o.Status) == OrderFinalized {
			if err = s.reverse(ctx, tx, p, o, input.Reason, requestID); err != nil {
				return Order{}, err
			}
		} else {
			if err = q.BumpOrder(ctx, id); err != nil {
				return Order{}, err
			}
		}
		replacement, err = s.finalize(ctx, tx, p, replacement, requestID)
		if err != nil {
			return Order{}, err
		}
		for _, payment := range receipts {
			if err = s.allocate(ctx, q, p, payment, replacement, d(payment.Amount), input.OperationKey); err != nil {
				return Order{}, err
			}
			if err = writeAudit(
				ctx,
				tx,
				p,
				"payment.reallocated",
				"payment",
				payment.ID,
				requestID,
				"allocations",
			); err != nil {
				return Order{}, err
			}
		}
		for _, payment := range input.Payments {
			if _, err = s.receipt(ctx, tx, p, replacement, payment, input.OperationKey, requestID); err != nil {
				return Order{}, err
			}
		}
		if err = s.checkAnonymous(ctx, q, replacement); err != nil {
			return Order{}, err
		}
		if err = writeAudit(ctx, tx, p, "order.replaced", "order", id, requestID, "replacement"); err != nil {
			return Order{}, err
		}
		resultID = replacement.ID
	default:
		return Order{}, apperror.Invalid("Unsupported order action")
	}
	if err != nil {
		return Order{}, databaseError(err)
	}
	if err = finishOperation(ctx, q, p, input.OperationKey, string(kind), hash, &resultID, nil); err != nil {
		return Order{}, err
	}
	result, err := s.view(ctx, tx, resultID)
	if err != nil {
		return result, err
	}
	return result, databaseError(tx.Commit(ctx))
}
