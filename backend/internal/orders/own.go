package orders

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/orders/db"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// OwnRecentOrdersLimit is how many of the latest orders the personal dashboard lists.
const OwnRecentOrdersLimit = 5

// OwnOrder is an order of the principal as customer, reduced to what the personal dashboard shows.
type OwnOrder struct {
	ID                uuid.UUID
	Reference         string
	Status            OrderStatus
	CreatedAt         time.Time
	ItemSummary       string
	ItemCount         int
	NetCharge         string
	OutstandingAmount string
	SettlementState   SettlementState
	// Invoiced orders are settled by their external (wiRef) invoice, not by a payment.
	Invoiced bool
	Payable  bool
}

// ownBalanceAmount is the portion of a person's order included in their open balance.
func ownBalanceAmount(o Order) decimal.Decimal {
	if o.Status != OrderFinalized && (o.Status != OrderDraft || o.ReplacesOrderReference != nil) {
		return decimal.Zero
	}
	if o.ActiveExternalRequestID != nil {
		return decimal.Zero
	}
	outstanding, err := decimal.NewFromString(o.OutstandingAmount)
	if err != nil || !outstanding.IsPositive() {
		return decimal.Zero
	}
	return outstanding
}

func ownOrder(o Order, p authorization.Principal) OwnOrder {
	payable := ownBalanceAmount(o).IsPositive()
	if payable && o.Status == OrderDraft {
		payable = p.Has(authorization.OrdersFinalize) &&
			p.Has(authorization.PaymentsRead) && p.Has(authorization.PaymentsRecord)
	}
	result := OwnOrder{
		ID:                o.ID,
		Reference:         o.Reference,
		Status:            o.Status,
		CreatedAt:         o.CreatedAt,
		NetCharge:         o.NetCharge,
		OutstandingAmount: o.OutstandingAmount,
		SettlementState:   o.SettlementState,
		Invoiced:          o.ActiveExternalRequestID != nil,
		Payable:           payable,
	}
	for _, item := range o.Items {
		if item.RemovedAt != nil {
			continue
		}
		if result.ItemCount == 0 {
			result.ItemSummary = item.Description
		}
		result.ItemCount++
	}
	return result
}

func (s *Service) ownOrders(
	ctx context.Context,
	q *db.Queries,
	p authorization.Principal,
	personID uuid.UUID,
	orderIDs []uuid.UUID,
) ([]OwnOrder, error) {
	result := make([]OwnOrder, 0, len(orderIDs))
	for _, id := range orderIDs {
		o, err := s.load(ctx, q, id)
		if err != nil {
			return nil, err
		}
		if o.Customer != nil && o.Customer.Kind == CustomerPerson && o.Customer.ID == personID {
			result = append(result, ownOrder(o, p))
		}
	}
	return result, nil
}

// OwnUnpaidOrders lists the principal's own orders with an outstanding balance, newest first.
func (s *Service) OwnUnpaidOrders(ctx context.Context, p authorization.Principal) ([]OwnOrder, error) {
	return s.UnpaidOrdersOf(ctx, p, p.PersonID)
}

// UnpaidOrdersOf lists a person's orders with an outstanding balance, newest first.
func (s *Service) UnpaidOrdersOf(
	ctx context.Context,
	p authorization.Principal,
	personID uuid.UUID,
) ([]OwnOrder, error) {
	if err := require(p, authorization.OrdersRead); err != nil {
		return nil, err
	}
	q := db.New(s.pool)
	orderIDs, err := q.ListOwnUnpaidOrderIDs(ctx, &personID)
	if err != nil {
		return nil, err
	}
	return s.ownOrders(ctx, q, p, personID, orderIDs)
}

// OwnRecentOrders lists the principal's latest finalized or reversed orders, newest first.
func (s *Service) OwnRecentOrders(ctx context.Context, p authorization.Principal) ([]OwnOrder, error) {
	return s.RecentOrdersOf(ctx, p, p.PersonID)
}

// RecentOrdersOf lists a person's latest finalized or reversed orders, newest first.
func (s *Service) RecentOrdersOf(
	ctx context.Context,
	p authorization.Principal,
	personID uuid.UUID,
) ([]OwnOrder, error) {
	if err := require(p, authorization.OrdersRead); err != nil {
		return nil, err
	}
	q := db.New(s.pool)
	orderIDs, err := q.ListOwnRecentOrderIDs(
		ctx,
		db.ListOwnRecentOrderIDsParams{PersonID: &personID, PageLimit: OwnRecentOrdersLimit},
	)
	if err != nil {
		return nil, err
	}
	return s.ownOrders(ctx, q, p, personID, orderIDs)
}
