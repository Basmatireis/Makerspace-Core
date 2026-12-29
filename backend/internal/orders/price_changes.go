package orders

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/orders/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// PriceChangeKind is how a price change turns the price before it into what is charged.
type PriceChangeKind string

const (
	ChangePercentOff   PriceChangeKind = "percent_off"
	ChangeAmountOff    PriceChangeKind = "amount_off"
	ChangeFixed        PriceChangeKind = "fixed"
	ChangePercentExtra PriceChangeKind = "percent_extra"
	ChangeAmountExtra  PriceChangeKind = "amount_extra"
)

// PriceChange is a discount, an extra charge or a fixed amount on one order item or on the total of an order.
type PriceChange struct {
	Kind   PriceChangeKind `json:"kind"`
	Value  string          `json:"value"`
	Reason string          `json:"reason"`
}

// PriceChangeInput sets the change of an item or of the total; without a change it takes the current one away.
type PriceChangeInput struct {
	ExpectedVersion int64        `json:"expectedVersion"`
	Change          *PriceChange `json:"change"`
}

// PricingGroupInput sets the group an order pays as; without one the order pays as its customer.
type PricingGroupInput struct {
	ExpectedVersion int64      `json:"expectedVersion"`
	PricingGroupID  *uuid.UUID `json:"pricingGroupId"`
}

// storedChange is a price change as the database keeps it; the zero value means no change.
type storedChange struct {
	kind   *string
	value  pgtype.Numeric
	reason *string
}

var (
	hundred         = decimal.NewFromInt(100)
	maxExtraPercent = decimal.NewFromInt(1000)
	amountLimit     = decimal.New(1, 18)
)

func parseChange(change *PriceChange) (storedChange, error) {
	if change == nil {
		return storedChange{}, nil
	}
	value, err := parseAmount(change.Value, 2, change.Kind != ChangeFixed)
	if err != nil {
		return storedChange{}, err
	}
	switch change.Kind {
	case ChangePercentOff:
		if value.GreaterThan(hundred) {
			return storedChange{}, apperror.Invalid("A discount is at most 100 percent")
		}
	case ChangePercentExtra:
		if value.GreaterThan(maxExtraPercent) {
			return storedChange{}, apperror.Invalid("An extra charge is at most 1000 percent")
		}
	case ChangeAmountOff, ChangeAmountExtra, ChangeFixed:
	default:
		return storedChange{}, apperror.Invalid("Invalid price change")
	}
	reason := strings.TrimSpace(change.Reason)
	if reason == "" || utf8.RuneCountInString(reason) > 500 {
		return storedChange{}, apperror.Invalid("A price change needs a reason of at most 500 characters")
	}
	kind := string(change.Kind)
	return storedChange{kind: &kind, value: numeric(value), reason: &reason}, nil
}

func (c storedChange) view() *PriceChange {
	if c.kind == nil || c.reason == nil {
		return nil
	}
	return &PriceChange{Kind: PriceChangeKind(*c.kind), Value: d(c.value).String(), Reason: *c.reason}
}

// apply returns the price after the change, in cents and never negative. The SQL function price_after_change does
// the same for queries and for the integrity check of finalized orders.
func (c storedChange) apply(base decimal.Decimal) decimal.Decimal {
	result := base
	if c.kind != nil {
		value := d(c.value)
		switch PriceChangeKind(*c.kind) {
		case ChangePercentOff:
			result = base.Mul(hundred.Sub(value)).Div(hundred)
		case ChangeAmountOff:
			result = base.Sub(value)
		case ChangeFixed:
			result = value
		case ChangePercentExtra:
			result = base.Mul(hundred.Add(value)).Div(hundred)
		case ChangeAmountExtra:
			result = base.Add(value)
		}
	}
	return decimal.Max(result, decimal.Zero).Round(2)
}

func orderChange(o db.Order) storedChange {
	return storedChange{kind: o.ChangeKind, value: o.ChangeValue, reason: o.ChangeReason}
}

// baseAmount is what an item costs before its change.
func baseAmount(quantity, unitPrice pgtype.Numeric) decimal.Decimal {
	return d(quantity).Mul(d(unitPrice)).Round(2)
}

// changeLabel names a change on documents for the customer. The reason stays inside the makerspace.
func changeLabel(change *PriceChange) string {
	switch change.Kind {
	case ChangePercentOff:
		return change.Value + " % off"
	case ChangeAmountOff:
		return "EUR " + decimalOr(change.Value).StringFixed(2) + " off"
	case ChangePercentExtra:
		return change.Value + " % extra"
	case ChangeAmountExtra:
		return "EUR " + decimalOr(change.Value).StringFixed(2) + " extra"
	case ChangeFixed:
		return "Fixed price"
	}
	return ""
}

// totalChangeLabel names the line that a change of the total adds to a document.
func totalChangeLabel(difference decimal.Decimal) string {
	if difference.IsNegative() {
		return "Discount on the total"
	}
	return "Extra charge on the total"
}

// totalChange is what the change of the total adds to the items of an order, negative for a discount.
func totalChange(total string, items []OrderItem) decimal.Decimal {
	sum := decimal.Zero
	for _, item := range items {
		if item.RemovedAt == nil {
			sum = sum.Add(decimalOr(item.Amount))
		}
	}
	return decimalOr(total).Sub(sum)
}

// editDraft runs one change of a draft order in a transaction and returns the order after it.
func (s *Service) editDraft(
	ctx context.Context,
	id uuid.UUID,
	expectedVersion int64,
	edit func(tx pgx.Tx, q *db.Queries, o db.Order) error,
) (Order, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Order{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	o, err := q.LockOrder(ctx, id)
	if err != nil {
		return Order{}, databaseError(err)
	}
	if err = checkVersion(o, expectedVersion); err != nil {
		return Order{}, err
	}
	if err = draft(o); err != nil {
		return Order{}, err
	}
	if err = edit(tx, q, o); err != nil {
		return Order{}, databaseError(err)
	}
	result, err := s.view(ctx, tx, id)
	if err != nil {
		return result, err
	}
	return result, databaseError(tx.Commit(ctx))
}

func requirePriceChange(p authorization.Principal) error {
	return require(p, authorization.OrdersRead, authorization.OrdersWrite, authorization.MachineJobsOverridePrice)
}

// SetItemPriceChange sets or takes away the price change of one item of a draft order.
func (s *Service) SetItemPriceChange(
	ctx context.Context,
	p authorization.Principal,
	id, itemID uuid.UUID,
	input PriceChangeInput,
	requestID *uuid.UUID,
) (Order, error) {
	if err := requirePriceChange(p); err != nil {
		return Order{}, err
	}
	change, err := parseChange(input.Change)
	if err != nil {
		return Order{}, err
	}
	return s.editDraft(ctx, id, input.ExpectedVersion, func(tx pgx.Tx, q *db.Queries, o db.Order) error {
		item, err := activeItem(ctx, q, id, itemID)
		if err != nil {
			return err
		}
		amount := change.apply(baseAmount(item.Quantity, item.UnitPrice))
		if amount.GreaterThanOrEqual(amountLimit) {
			return apperror.Invalid("Item amount exceeds supported precision")
		}
		if err = q.SetItemPrice(ctx, db.SetItemPriceParams{
			ID:                    item.ID,
			UnitPrice:             item.UnitPrice,
			Amount:                numeric(amount),
			ChangeKind:            change.kind,
			ChangeValue:           change.value,
			ChangeReason:          change.reason,
			SourceJobVersion:      item.SourceJobVersion,
			SourceBillingRevision: item.SourceBillingRevision,
			MachineJobSnapshot:    item.MachineJobSnapshot,
		}); err != nil {
			return err
		}
		if err = q.BumpOrder(ctx, id); err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "order.price_changed", "order", id, requestID, "items", "priceChange")
	})
}

// SetPriceChange sets or takes away the price change of the total of a draft order.
func (s *Service) SetPriceChange(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input PriceChangeInput,
	requestID *uuid.UUID,
) (Order, error) {
	if err := requirePriceChange(p); err != nil {
		return Order{}, err
	}
	change, err := parseChange(input.Change)
	if err != nil {
		return Order{}, err
	}
	return s.editDraft(ctx, id, input.ExpectedVersion, func(tx pgx.Tx, q *db.Queries, _ db.Order) error {
		if err := q.SetOrderPriceChange(ctx, db.SetOrderPriceChangeParams{
			ID: id, ChangeKind: change.kind, ChangeValue: change.value, ChangeReason: change.reason,
		}); err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "order.price_changed", "order", id, requestID, "totalAmount", "priceChange")
	})
}

// SetPricingGroup sets the group a draft order pays as and prices its jobs and articles with it. Without a group the
// order pays as its customer again.
func (s *Service) SetPricingGroup(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input PricingGroupInput,
	requestID *uuid.UUID,
) (Order, error) {
	if err := requirePriceChange(p); err != nil {
		return Order{}, err
	}
	return s.editDraft(ctx, id, input.ExpectedVersion, func(tx pgx.Tx, q *db.Queries, before db.Order) error {
		after, err := q.SetOrderPricingGroup(ctx, db.SetOrderPricingGroupParams{ID: id, PricingGroupID: input.PricingGroupID})
		if err != nil {
			return err
		}
		if err = s.repriceArticles(ctx, tx, before, after); err != nil {
			return err
		}
		items, err := q.ListItems(ctx, id)
		if err != nil {
			return err
		}
		for _, item := range items {
			if item.RemovedAt.Valid || item.SourceMachineJobID == nil {
				continue
			}
			// Locks the job and refuses one whose runs go on, like adding it does.
			if _, err = s.jobs.ChargeSource(ctx, tx, p, *item.SourceMachineJobID); err != nil {
				return err
			}
			job, err := s.jobs.PriceJobAs(ctx, tx, p, *item.SourceMachineJobID, buyer(after), requestID)
			if err != nil {
				return err
			}
			charge, err := jobCharge(job)
			if err != nil {
				return err
			}
			if err = s.storeCharge(ctx, q, item.ID, charge, itemChange(item)); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx, p, "order.pricing_group_changed", "order", id, requestID, "pricingGroup", "items")
	})
}

func activeItem(ctx context.Context, q *db.Queries, orderID, itemID uuid.UUID) (db.OrderItem, error) {
	item, err := q.GetItem(ctx, db.GetItemParams{ID: itemID, OrderID: orderID})
	if err != nil {
		return item, databaseError(err)
	}
	if item.RemovedAt.Valid {
		return item, apperror.Conflicting("item_removed", "Item has already been removed")
	}
	return item, nil
}

func itemChange(item db.ListItemsRow) storedChange {
	return storedChange{kind: item.ChangeKind, value: item.ChangeValue, reason: item.ChangeReason}
}

// buyer is who an order is priced for.
func buyer(o db.Order) machinelogbook.Buyer {
	return machinelogbook.Buyer{
		PersonID: o.CustomerPersonID, OrganizationID: o.CustomerOrganizationID, PricingGroupID: o.PricingGroupID,
	}
}

// storeCharge writes a new price of an item and keeps its change.
func (s *Service) storeCharge(
	ctx context.Context,
	q *db.Queries,
	itemID uuid.UUID,
	charge db.InsertItemParams,
	change storedChange,
) error {
	return q.SetItemPrice(ctx, db.SetItemPriceParams{
		ID:                    itemID,
		UnitPrice:             charge.UnitPrice,
		Amount:                numeric(change.apply(baseAmount(charge.Quantity, charge.UnitPrice))),
		ChangeKind:            change.kind,
		ChangeValue:           change.value,
		ChangeReason:          change.reason,
		SourceJobVersion:      charge.SourceJobVersion,
		SourceBillingRevision: charge.SourceBillingRevision,
		MachineJobSnapshot:    charge.MachineJobSnapshot,
	})
}

// repriceArticles moves the articles of a draft from the prices of one buyer to those of another. An article whose
// price was entered by hand, or that has no price for the new buyer, keeps its price.
func (s *Service) repriceArticles(ctx context.Context, tx pgx.Tx, before, after db.Order) error {
	q := db.New(tx)
	items, err := q.ListItems(ctx, after.ID)
	if err != nil {
		return err
	}
	for _, item := range items {
		if item.RemovedAt.Valid || item.SourceMaterialID == nil {
			continue
		}
		old, err := machinelogbook.ArticlePrice(ctx, tx, *item.SourceMaterialID, buyer(before))
		if err != nil {
			return err
		}
		next, err := machinelogbook.ArticlePrice(ctx, tx, *item.SourceMaterialID, buyer(after))
		if err != nil {
			return err
		}
		if old == nil || next == nil || !old.Equal(d(item.UnitPrice)) || next.Equal(*old) {
			continue
		}
		if err = s.storeCharge(
			ctx, q, item.ID, db.InsertItemParams{Quantity: item.Quantity, UnitPrice: numeric(*next)}, itemChange(item),
		); err != nil {
			return err
		}
	}
	return nil
}

// view loads an order for the order page: a draft also names the group its customer pays as.
func (s *Service) view(ctx context.Context, conn db.DBTX, id uuid.UUID) (Order, error) {
	v, err := s.load(ctx, db.New(conn), id)
	if err != nil || v.Status != OrderDraft {
		return v, err
	}
	var person, organization *uuid.UUID
	if v.Customer != nil && v.Customer.Kind == CustomerPerson {
		person = &v.Customer.ID
	} else if v.Customer != nil {
		organization = &v.Customer.ID
	}
	_, name, _, err := machinelogbook.ResolvePricingGroup(ctx, conn, person, organization, nil)
	var refused *apperror.Error
	if errors.As(err, &refused) {
		return v, nil
	}
	if err != nil {
		return v, err
	}
	v.AutomaticPricingGroupName = &name
	return v, nil
}
