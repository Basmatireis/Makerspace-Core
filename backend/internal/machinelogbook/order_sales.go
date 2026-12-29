package machinelogbook

import (
	"bytes"
	"context"
	"errors"
	"sort"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

// SaleArticle is what an order needs to know about an article it sells. UnitPrice is the article's sale price
// in the customer's pricing group (per Unit); nil when that group has none. CountLabel names the piece of a piece
// article and is what the order item shows instead of the unit.
type SaleArticle struct {
	ID               uuid.UUID
	Name, Unit       string
	CountLabel       *string
	Kind             MaterialKind
	Active           bool
	UnitPrice        *string
	PricingGroupName string
}

// Buyer is who an order is priced for: its customer, or the pricing group staff chose for the order.
type Buyer struct {
	PersonID, OrganizationID, PricingGroupID *uuid.UUID
}

// SaleSource returns an article for an order item using the caller's transaction, with its price for the buyer.
// Reading it requires inventory.read.
func (s *Service) SaleSource(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	id uuid.UUID,
	buyer Buyer,
) (SaleArticle, error) {
	if err := require(p, authorization.InventoryRead); err != nil {
		return SaleArticle{}, err
	}
	q := machinelogbookdb.New(tx)
	row, err := q.GetMaterial(ctx, id)
	if err != nil {
		return SaleArticle{}, noRows(err)
	}
	if row.DeletedAt.Valid {
		return SaleArticle{}, apperror.NotFound
	}
	article := SaleArticle{
		ID:         row.ID,
		Name:       row.Name,
		Unit:       row.Unit,
		CountLabel: row.CountLabel,
		Kind:       MaterialKind(row.MaterialKind),
		Active:     row.Active,
	}
	group, err := resolvePricingGroup(ctx, q, buyer.PersonID, buyer.OrganizationID, buyer.PricingGroupID)
	if err != nil {
		var appErr *apperror.Error
		if errors.As(err, &appErr) {
			return article, nil
		}
		return SaleArticle{}, err
	}
	article.PricingGroupName = group.Name
	price, err := articlePrice(ctx, q, id, group.ID)
	if err != nil {
		return SaleArticle{}, err
	}
	if price != nil {
		text := price.String()
		article.UnitPrice = &text
	}
	return article, nil
}

func articlePrice(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	materialID, groupID uuid.UUID,
) (*decimal.Decimal, error) {
	prices, err := q.ListMaterialPrices(ctx, []string{materialID.String()})
	if err != nil {
		return nil, err
	}
	for _, price := range prices {
		if price.PricingGroupID == groupID && price.Rate.Valid {
			rate := decimalFromNumeric(price.Rate)
			return &rate, nil
		}
	}
	return nil, nil
}

// ArticlePrice is the sale price of an article for a buyer, per unit of the article; nil without one. The caller
// authorized the order it is for.
func ArticlePrice(ctx context.Context, tx pgx.Tx, materialID uuid.UUID, buyer Buyer) (*decimal.Decimal, error) {
	q := machinelogbookdb.New(tx)
	group, err := resolvePricingGroup(ctx, q, buyer.PersonID, buyer.OrganizationID, buyer.PricingGroupID)
	if err != nil {
		var refused *apperror.Error
		if errors.As(err, &refused) {
			return nil, nil
		}
		return nil, err
	}
	return articlePrice(ctx, q, materialID, group.ID)
}

// StockSale is the loose stock of one article sold by one order item.
type StockSale struct {
	MaterialID, OrderItemID uuid.UUID
	Quantity                decimal.Decimal
}

// SellFromStock books one order_sale ledger row per sale at the current
// weighted-average cost and only from unassigned (loose) stock. Orders have
// already authorized the operation, so inventory.consume is not required. The
// balances are locked in ascending id order; if any article lacks loose stock
// the whole call fails with 409 insufficient_stock and the caller rolls back.
func (s *Service) SellFromStock(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	sales []StockSale,
	requestID *uuid.UUID,
) error {
	if len(sales) == 0 {
		return nil
	}
	sorted := append([]StockSale(nil), sales...)
	sort.SliceStable(
		sorted,
		func(i, j int) bool { return bytes.Compare(sorted[i].MaterialID[:], sorted[j].MaterialID[:]) < 0 },
	)
	q := machinelogbookdb.New(tx)
	materialIDs := make([]uuid.UUID, 0, len(sorted))
	for _, sale := range sorted {
		materialIDs = append(materialIDs, sale.MaterialID)
	}
	if err := lockMaterials(ctx, q, materialIDs...); err != nil {
		return err
	}
	for _, sale := range sorted {
		current, err := q.GetMaterialForUpdate(ctx, sale.MaterialID)
		if err != nil {
			return noRows(err)
		}
		allocated, err := q.AllocatedMaterialQuantity(ctx, sale.MaterialID)
		if err != nil {
			return err
		}
		quantity, value := decimalFromNumeric(current.Quantity), decimalFromNumeric(current.InventoryValue)
		available := decimal.Max(quantity.Sub(decimalFromNumeric(allocated)), decimal.Zero)
		if available.LessThan(sale.Quantity) {
			e := apperror.Conflicting("insufficient_stock", "Loose stock does not cover the sold quantity")
			e.Details["materialId"] = sale.MaterialID.String()
			e.Details["available"] = available.String()
			return e
		}
		average := decimalFromNumeric(current.AverageUnitCost)
		delta := sale.Quantity.Mul(average).Round(6)
		if sale.Quantity.Equal(quantity) || delta.GreaterThan(value) {
			delta = value
		}
		itemID := sale.OrderItemID
		if _, err = s.applyInventoryMutation(
			ctx,
			tx,
			q,
			p,
			sale.MaterialID,
			anyInventoryVersion,
			inventoryMutation{
				Kind:          InventoryOrderSale,
				QuantityDelta: sale.Quantity.Neg(),
				UnitCost:      average,
				ValueDelta:    delta.Neg(),
				OccurredAt:    s.now().UTC(),
				OrderItemID:   &itemID,
			},
			requestID,
		); err != nil {
			return err
		}
	}
	return nil
}

// RestockOrderSale returns what an order item sold to loose stock: the same
// quantity and the same inventory value the sale removed. Items without a sale
// row (never finalized) are skipped.
func (s *Service) RestockOrderSale(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	orderItemID uuid.UUID,
	requestID *uuid.UUID,
) error {
	q := machinelogbookdb.New(tx)
	sale, err := q.GetOrderItemSaleTransaction(ctx, &orderItemID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}
	done, err := q.OrderItemHasSaleReversal(ctx, &orderItemID)
	if err != nil || done {
		return err
	}
	if err = lockMaterials(ctx, q, sale.MaterialID); err != nil {
		return err
	}
	_, err = s.applyInventoryMutation(
		ctx,
		tx,
		q,
		p,
		sale.MaterialID,
		anyInventoryVersion,
		inventoryMutation{
			Kind:          InventoryOrderSaleReversal,
			QuantityDelta: decimalFromNumeric(sale.QuantityDelta).Neg(),
			UnitCost:      decimalFromNumeric(sale.UnitAcquisitionCost),
			ValueDelta:    decimalFromNumeric(sale.InventoryValueDelta).Neg(),
			OccurredAt:    s.now().UTC(),
			OrderItemID:   &orderItemID,
		},
		requestID,
	)
	return err
}
