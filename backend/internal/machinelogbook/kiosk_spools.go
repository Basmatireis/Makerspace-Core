package machinelogbook

import (
	"context"
	"strconv"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// KioskMaxSpoolNetWeightG is the largest net weight of a spool registered on a kiosk.
const KioskMaxSpoolNetWeightG = 100_000

// KioskSpoolInput is a spool registered in a kiosk's staff area: the article, the net weight of the full spool in
// grams and, when the printer read one, the spool's tag.
type KioskSpoolInput struct {
	MaterialID uuid.UUID
	NetWeightG int
	Identifier *NewSpoolIdentifier
}

// KioskFilamentArticles lists the articles a spool can be registered for (active filament articles with a diameter)
// and the active filament material types, for the kiosk's New spool and its recipient's own filament.
func (s *Service) KioskFilamentArticles(ctx context.Context, p authorization.Principal) (KioskMaterialCatalog, error) {
	if _, err := kioskPrincipal(p, authorization.InventoryRead); err != nil {
		return KioskMaterialCatalog{}, err
	}
	types, err := s.ListMaterialTypes(ctx, p)
	if err != nil {
		return KioskMaterialCatalog{}, err
	}
	catalog := KioskMaterialCatalog{Materials: []Material{}, Spools: []KioskSpool{}, MaterialTypes: []KioskMaterialType{}}
	filament := map[uuid.UUID]bool{}
	for _, item := range types {
		if !item.Active || item.Kind != KindFilament {
			continue
		}
		filament[item.ID] = true
		catalog.MaterialTypes = append(catalog.MaterialTypes, KioskMaterialType{ID: item.ID, Name: item.Name, Unit: item.Unit})
	}
	for page := 1; ; page++ {
		items, total, _, err := s.ListMaterials(ctx, p, "", nil, "", "", page, kioskCatalogPageSize)
		if err != nil {
			return KioskMaterialCatalog{}, err
		}
		for _, item := range items {
			if item.Active && !item.deleted && filament[item.MaterialTypeID] && item.FilamentDiameterMM != nil {
				catalog.Materials = append(catalog.Materials, item)
			}
		}
		if len(items) < kioskCatalogPageSize || int64(page*kioskCatalogPageSize) >= total {
			break
		}
	}
	return catalog, nil
}

// KioskCreateSpoolTx registers a spool inside the caller's transaction, like CreateFilamentSpool with the kiosk as
// the audit actor. The kiosk shows no prices, so it never asks for one: the filament comes from the article's loose
// stock when that covers the net weight, and is otherwise booked as a purchase at the article's average unit cost,
// which keeps that cost unchanged. Staff correct the purchase in the app when it was dearer or cheaper.
func (s *Service) KioskCreateSpoolTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	input KioskSpoolInput,
	requestID *uuid.UUID,
) (KioskSpool, error) {
	if _, err := kioskPrincipal(p, authorization.FilamentSpoolsManage); err != nil {
		return KioskSpool{}, err
	}
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return KioskSpool{}, err
	}
	if input.MaterialID == uuid.Nil {
		return KioskSpool{}, apperror.Invalid("materialId is required")
	}
	if input.NetWeightG < 1 || input.NetWeightG > KioskMaxSpoolNetWeightG {
		return KioskSpool{}, apperror.Invalid("netWeightG must be between 1 and 100000")
	}
	var identifiers []NewSpoolIdentifier
	if input.Identifier != nil {
		identifiers = []NewSpoolIdentifier{*input.Identifier}
	}
	identifiers, err := validateNewIdentifiers(identifiers)
	if err != nil {
		return KioskSpool{}, err
	}
	// The kiosk asks for the net weight of the full spool, which already contains what earlier prints used.
	earlier, err := s.lockEarlierPrints(ctx, tx, identifiers)
	if err != nil {
		return KioskSpool{}, err
	}
	q := machinelogbookdb.New(tx)
	material, err := q.GetMaterialForUpdate(ctx, input.MaterialID)
	if err != nil {
		return KioskSpool{}, noRows(err)
	}
	detail, err := q.GetMaterial(ctx, input.MaterialID)
	if err != nil {
		return KioskSpool{}, err
	}
	if !detail.Active {
		return KioskSpool{}, apperror.Conflicting("material_inactive", "This material is no longer in use")
	}
	weight := decimal.NewFromInt(int64(input.NetWeightG))
	unassigned := decimalFromNumeric(material.Quantity).Sub(decimalFromNumeric(detail.AssignedQuantity))
	values := spoolValues{weight: weight, tare: pgtype.Numeric{}, earlier: earlier}
	spoolInput := FilamentSpoolInput{
		MaterialID:               input.MaterialID,
		InitialNetWeightG:        strconv.Itoa(input.NetWeightG),
		StockMode:                StockModeExistingStock,
		OccurredAt:               time.Now().UTC(),
		ExpectedInventoryVersion: material.InventoryVersion,
		Identifiers:              identifiers,
	}
	if unassigned.LessThan(weight) {
		values.price = decimalFromNumeric(material.AverageUnitCost).Mul(weight).Round(2)
		price := values.price.StringFixed(2)
		spoolInput.StockMode, spoolInput.TotalPrice = StockModeNewAcquisition, &price
	}
	spool, err := s.createFilamentSpoolTx(ctx, tx, p, spoolInput, values, requestID)
	if err != nil {
		return KioskSpool{}, err
	}
	remaining, err := q.GetSpoolRemaining(ctx, spool.ID)
	if err != nil {
		return KioskSpool{}, err
	}
	return KioskSpool{
		ID:                spool.ID,
		MaterialID:        spool.MaterialID,
		DisplayID:         spool.DisplayID,
		RemainingQuantity: decimalFromNumeric(remaining).String(),
	}, nil
}
