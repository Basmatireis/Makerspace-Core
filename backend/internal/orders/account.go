package orders

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/orders/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// AccountOrdersLimit is how many finished orders the visitor's account on the website lists.
const AccountOrdersLimit = 50

// AccountOrderState says what an order means for the person who pays it.
type AccountOrderState string

// The states of an order in the visitor's account.
const (
	AccountOrderOpen     AccountOrderState = "open"
	AccountOrderInvoiced AccountOrderState = "invoiced"
	AccountOrderPaid     AccountOrderState = "paid"
	AccountOrderReversed AccountOrderState = "reversed"
)

// AccountOrderItem is one line of an AccountOrder.
type AccountOrderItem struct {
	Description, Quantity, Unit, Amount string
	JobID                               *uuid.UUID
}

// AccountOrder is an order as its customer sees it in their account on the website.
type AccountOrder struct {
	ID                uuid.UUID
	Reference         string
	CreatedAt         time.Time
	State             AccountOrderState
	Total, OpenAmount string
	Items             []AccountOrderItem
}

func accountOrder(o Order) AccountOrder {
	open := ownBalanceAmount(o)
	result := AccountOrder{
		ID: o.ID, Reference: o.Reference, CreatedAt: o.CreatedAt, State: AccountOrderPaid, Total: o.NetCharge,
		OpenAmount: open.StringFixed(2), Items: []AccountOrderItem{},
	}
	switch {
	case o.Status == OrderReversed:
		result.State = AccountOrderReversed
	case open.IsPositive():
		result.State = AccountOrderOpen
	case o.ActiveExternalRequestID != nil && o.OutstandingAmount != "0.00":
		result.State = AccountOrderInvoiced
	}
	for _, item := range o.Items {
		if item.RemovedAt == nil {
			result.Items = append(result.Items, AccountOrderItem{
				Description: item.Description, Quantity: item.Quantity, Unit: item.Unit, Amount: item.Amount,
				JobID: item.SourceMachineJobID,
			})
		}
	}
	return result
}

// AccountOrders returns the principal's open orders and the latest finished ones. Everybody may see their own, so it
// needs no permission; orders of an organization are never among them.
func (s *Service) AccountOrders(ctx context.Context, p authorization.Principal) (open, finished []AccountOrder, err error) {
	return s.accountOrders(ctx, p, AccountOrdersLimit)
}

// AccountOpenOrders returns only the principal's open orders.
func (s *Service) AccountOpenOrders(ctx context.Context, p authorization.Principal) ([]AccountOrder, error) {
	open, _, err := s.accountOrders(ctx, p, 0)
	return open, err
}

func (s *Service) accountOrders(
	ctx context.Context, p authorization.Principal, recentLimit int32,
) (open, finished []AccountOrder, err error) {
	if p.PersonID == uuid.Nil {
		return nil, nil, apperror.PermissionDenied
	}
	q := db.New(s.pool)
	orderIDs, err := q.ListOwnUnpaidOrderIDs(ctx, &p.PersonID)
	if err != nil {
		return nil, nil, err
	}
	if recentLimit > 0 {
		recent, err := q.ListOwnRecentOrderIDs(ctx, db.ListOwnRecentOrderIDsParams{
			PersonID: &p.PersonID, PageLimit: recentLimit,
		})
		if err != nil {
			return nil, nil, err
		}
		orderIDs = append(orderIDs, recent...)
	}
	open, finished = []AccountOrder{}, []AccountOrder{}
	seen := map[uuid.UUID]bool{}
	for _, id := range orderIDs {
		if seen[id] {
			continue
		}
		seen[id] = true
		o, err := s.load(ctx, q, id)
		if err != nil {
			return nil, nil, err
		}
		if o.Customer == nil || o.Customer.Kind != CustomerPerson || o.Customer.ID != p.PersonID {
			continue
		}
		if order := accountOrder(o); order.State == AccountOrderOpen {
			open = append(open, order)
		} else {
			finished = append(finished, order)
		}
	}
	return open, finished, nil
}

// AccountOrderOfJob returns the principal's order that charges the job, or nil.
func (s *Service) AccountOrderOfJob(ctx context.Context, p authorization.Principal, jobID uuid.UUID) (*AccountOrder, error) {
	if p.PersonID == uuid.Nil {
		return nil, apperror.PermissionDenied
	}
	q := db.New(s.pool)
	ids, err := q.ListAccountOrderIDsOfJob(ctx, db.ListAccountOrderIDsOfJobParams{PersonID: p.PersonID, JobID: jobID})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	o, err := s.load(ctx, q, ids[0])
	if err != nil {
		return nil, err
	}
	order := accountOrder(o)
	return &order, nil
}

// AccountOpenAmount sums what open orders and jobs still cost.
func AccountOpenAmount(orders []AccountOrder, jobPrices []string) string {
	total := decimal.Zero
	add := func(amount string) {
		if value, err := decimal.NewFromString(amount); err == nil {
			total = total.Add(value)
		}
	}
	for _, order := range orders {
		add(order.OpenAmount)
	}
	for _, price := range jobPrices {
		add(price)
	}
	return total.StringFixed(2)
}
