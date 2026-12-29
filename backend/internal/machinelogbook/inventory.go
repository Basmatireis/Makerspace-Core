package machinelogbook

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

func stockState(quantity decimal.Decimal, threshold pgtype.Numeric) StockState {
	if quantity.IsZero() {
		return StockEmpty
	}
	if threshold.Valid && quantity.LessThanOrEqual(decimalFromNumeric(threshold)) {
		return StockLow
	}
	return StockInStock
}

// materialAttention flags an article whose stock is at or below its low-stock threshold.
func materialAttention(quantity decimal.Decimal, threshold pgtype.Numeric, unit string) []Attention {
	items := []Attention{}
	if threshold.Valid && quantity.LessThanOrEqual(decimalFromNumeric(threshold)) {
		items = append(items, Attention{
			Code: AttentionLowStock,
			Message: fmt.Sprintf(
				"Low stock: %s %s left, minimum %s %s",
				quantity.String(), unit, decimalFromNumeric(threshold).String(), unit,
			),
		})
	}
	return items
}

func materialFromGet(row machinelogbookdb.GetMaterialRow) Material {
	q := decimalFromNumeric(row.Quantity)
	assigned := decimalFromNumeric(row.AssignedQuantity)
	return Material{
		ID:                 row.ID,
		DisplayID:          row.DisplayID,
		Name:               row.Name,
		Kind:               MaterialKind(row.MaterialKind),
		Variant:            row.Variant,
		VariantID:          row.VariantID,
		Manufacturer:       row.Manufacturer,
		PackageSize:        nullableDecimal(row.PackageSize),
		CountLabel:         row.CountLabel,
		StorageLocation:    row.StorageLocation,
		Notes:              row.Notes,
		MaterialTypeID:     row.MaterialTypeID,
		MaterialTypeName:   row.MaterialTypeName,
		MaterialTypeCode:   row.MaterialTypeCode,
		MachineUse:         row.MachineUse,
		ColorName:          row.ColorName,
		ColorHex:           row.ColorHex,
		Unit:               row.Unit,
		Active:             row.Active,
		LowStockThreshold:  nullableDecimal(row.LowStockThreshold),
		FilamentDiameterMM: nullableDecimal(row.DiameterMm),
		Quantity:           q.String(),
		AssignedQuantity:   assigned.String(),
		UnassignedQuantity: q.Sub(assigned).String(),
		InventoryValue:     decimalString(row.InventoryValue),
		AverageUnitCost:    decimalString(row.AverageUnitCost),
		RecentConsumption:  decimalString(row.RecentConsumption),
		StockState:         stockState(q, row.LowStockThreshold),
		Prices:             []MaterialPrice{},
		Attention:          materialAttention(q, row.LowStockThreshold, row.Unit),
		Version:            row.Version,
		InventoryVersion:   row.InventoryVersion,
		CreatedAt:          row.CreatedAt,
		UpdatedAt:          row.UpdatedAt,
		deleted:            row.DeletedAt.Valid,
	}
}

func materialFromList(row machinelogbookdb.ListMaterialsRow) Material {
	return materialFromGet(machinelogbookdb.GetMaterialRow(row))
}

// attachMaterialPrices fills the sale prices per pricing group and the last purchase of the given articles.
func attachMaterialPrices(ctx context.Context, q *machinelogbookdb.Queries, items []Material) error {
	if len(items) == 0 {
		return nil
	}
	materialIDs := make([]string, 0, len(items))
	purchased := make([]uuid.UUID, 0, len(items))
	index := make(map[uuid.UUID]int, len(items))
	for i := range items {
		purchased = append(purchased, items[i].ID)
		materialIDs = append(materialIDs, items[i].ID.String())
		index[items[i].ID] = i
	}
	rows, err := q.ListMaterialPrices(ctx, materialIDs)
	if err != nil {
		return fmt.Errorf("list material prices: %w", err)
	}
	for _, row := range rows {
		i := index[row.MaterialID]
		items[i].Prices = append(items[i].Prices, MaterialPrice{
			PricingGroupID:   row.PricingGroupID,
			PricingGroupName: row.PricingGroupName,
			Rate:             decimalString(row.Rate),
			Source:           MaterialPriceSource(row.Source),
			PricingRuleID:    row.PricingRuleID,
		})
	}
	purchases, err := q.ListLastPurchases(ctx, purchased)
	if err != nil {
		return fmt.Errorf("list last purchases: %w", err)
	}
	for _, row := range purchases {
		items[index[row.MaterialID]].LastPurchase = &LastPurchase{
			UnitCost: decimalString(row.UnitAcquisitionCost), OccurredAt: row.OccurredAt.UTC(),
		}
	}
	return nil
}

// loadMaterial reads an article with its prices; articles in the recycle bin are read too.
func (s *Service) loadMaterial(ctx context.Context, q *machinelogbookdb.Queries, id uuid.UUID) (Material, error) {
	row, err := q.GetMaterial(ctx, id)
	if err != nil {
		return Material{}, noRows(err)
	}
	items := []Material{materialFromGet(row)}
	if err = attachMaterialPrices(ctx, q, items); err != nil {
		return Material{}, err
	}
	return items[0], nil
}

// MaterialInput is the editable part of an article. Unit is optional and may be any unit of the material type's
// dimension (filament: grams): a new article defaults to the type's unit, an updated one keeps its unit. CountLabel
// is only valid for piece articles. An empty Name is generated for filament and consumables.
type MaterialInput struct {
	Name                                          string
	MaterialTypeID                                uuid.UUID
	Unit                                          *string
	ColorName, ColorHex                           *string
	Variant, Manufacturer, StorageLocation, Notes *string
	PackageSize                                   *string
	CountLabel                                    *string
	LowStockThreshold                             *string
	FilamentDiameterMM                            *string
	Active                                        bool
	ExpectedVersion                               int64
}

type validatedMaterial struct {
	name                                          string
	colorName, colorHex                           *string
	variant, manufacturer, storageLocation, notes *string
	countLabel                                    *string
	threshold, packageSize                        pgtype.Numeric
}

// Length limits of the article fields, matching the database checks.
const (
	maxArticleNameLength     = 150
	maxVariantLength         = 80
	maxCountLabelLength      = 20
	maxManufacturerLength    = 150
	maxStorageLocationLength = 200
	maxArticleNotesLength    = 2000
	maxPurchaseReference     = 200
)

// defaultFilamentDiameter is the diameter of a filament article that does not
// name one.
const defaultFilamentDiameter = "1.75"

// maxFilamentDiameterMM bounds the filament diameter in millimetres.
const maxFilamentDiameterMM = 10

func validateMaterial(in MaterialInput) (validatedMaterial, error) {
	var v validatedMaterial
	var err error
	v.name = strings.TrimSpace(in.Name)
	if utf8.RuneCountInString(v.name) > maxArticleNameLength {
		return v, apperror.Invalid("name is limited to 150 characters")
	}
	if in.MaterialTypeID == uuid.Nil {
		return v, apperror.Invalid("materialTypeId is required")
	}
	if v.colorName, v.colorHex, err = validateColor(in.ColorName, in.ColorHex); err != nil {
		return v, err
	}
	if v.variant, err = validateOptionalText(in.Variant, "variant", maxVariantLength); err != nil {
		return v, err
	}
	if v.manufacturer, err = validateOptionalText(in.Manufacturer, "manufacturer", maxManufacturerLength); err != nil {
		return v, err
	}
	if v.storageLocation, err = validateOptionalText(
		in.StorageLocation,
		"storageLocation",
		maxStorageLocationLength,
	); err != nil {
		return v, err
	}
	if v.notes, err = validateOptionalText(in.Notes, "notes", maxArticleNotesLength); err != nil {
		return v, err
	}
	if v.countLabel, err = validateOptionalText(in.CountLabel, "countLabel", maxCountLabelLength); err != nil {
		return v, err
	}
	if v.countLabel != nil && utf8.RuneCountInString(*v.countLabel) > maxCountLabelLength {
		return v, apperror.Invalid("countLabel must be at most 20 characters")
	}
	if v.threshold, err = pgNullableNumeric(in.LowStockThreshold, false); err != nil {
		return v, err
	}
	if v.threshold.Valid && decimalFromNumeric(v.threshold).IsNegative() {
		return v, apperror.Invalid("lowStockThreshold must be non-negative")
	}
	if v.packageSize, err = pgNullableNumeric(in.PackageSize, true); err != nil {
		return v, apperror.Invalid("packageSize must be positive")
	}
	return v, nil
}

// articleName is the name entered by staff or, for filament and consumables,
// "<Type> <Variant> · <Colour> · <Manufacturer>" without the missing parts.
func articleName(kind MaterialKind, typeName string, v validatedMaterial) (string, error) {
	name := v.name
	if name == "" {
		if kind == KindPart {
			return "", apperror.Invalid("name is required for parts")
		}
		head := typeName
		if v.variant != nil {
			head += " " + *v.variant
		}
		parts := []string{head}
		if v.colorName != nil {
			parts = append(parts, *v.colorName)
		}
		if v.manufacturer != nil {
			parts = append(parts, *v.manufacturer)
		}
		name = strings.Join(parts, " · ")
	}
	if utf8.RuneCountInString(name) > maxArticleNameLength {
		return "", apperror.Invalid("the article name is limited to 150 characters")
	}
	return name, nil
}

func materialNameTaken(id uuid.UUID) error {
	e := apperror.Conflicting("material_name_conflict", "An article with this name already exists")
	if id != uuid.Nil {
		e.Details["materialId"] = id.String()
	}
	return e
}

// ensureMaterialNameFree refuses a name another article already uses (ignoring
// case) and points at that article.
func ensureMaterialNameFree(ctx context.Context, q *machinelogbookdb.Queries, name string, self uuid.UUID) error {
	id, err := q.FindMaterialByName(ctx, name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if id == self {
		return nil
	}
	return materialNameTaken(id)
}

func materialWriteError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "materials_name_ci_idx" {
		return materialNameTaken(uuid.Nil)
	}
	return databaseError(err)
}

// resolveDiameter decides the stored filament diameter: filament articles
// always have one (1.75 mm by default), other kinds none. An unchanged diameter
// of a legacy non-filament article is tolerated and dropped.
func resolveDiameter(kind MaterialKind, requested, legacy *string) (pgtype.Numeric, error) {
	if kind != KindFilament {
		if requested == nil {
			return pgtype.Numeric{}, nil
		}
		given, err := parseDecimal(*requested, true)
		if err != nil || legacy == nil || !given.Equal(decimal.RequireFromString(*legacy)) {
			return pgtype.Numeric{}, apperror.Invalid("filamentDiameterMm is only valid for filament articles")
		}
		return pgtype.Numeric{}, nil
	}
	value := defaultFilamentDiameter
	if requested != nil {
		value = *requested
	}
	diameter, err := parseDecimal(value, true)
	if err != nil || diameter.GreaterThan(decimal.NewFromInt(maxFilamentDiameterMM)) {
		return pgtype.Numeric{}, apperror.Invalid("filamentDiameterMm must be positive and at most 10")
	}
	return numericFromDecimal(diameter), nil
}

// articleUnit decides the unit of an article: the requested one, else fallback. It has to measure the dimension of
// the material type, and filament articles are counted in grams.
func articleUnit(materialType machinelogbookdb.MaterialType, requested *string, fallback string) (string, error) {
	unit := fallback
	if requested != nil {
		unit = *requested
	}
	if !validUnit(MaterialUnit(unit)) {
		return "", apperror.Invalid("invalid material unit")
	}
	if !sameDimension(unit, materialType.Unit) || (MaterialKind(materialType.Kind) == KindFilament && unit != string(UnitGram)) {
		return "", apperror.New(
			http.StatusUnprocessableEntity,
			"material_unit_mismatch",
			"The material unit must measure the same dimension as its material type",
		)
	}
	return unit, nil
}

// checkCountLabel allows a count label on piece articles only.
func checkCountLabel(unit string, label *string) error {
	if label != nil && unit != string(UnitPiece) {
		return apperror.Invalid("countLabel is only valid for piece articles")
	}
	return nil
}

func (s *Service) GetMaterial(ctx context.Context, p authorization.Principal, id uuid.UUID) (Material, error) {
	if err := require(p, authorization.InventoryRead); err != nil {
		return Material{}, err
	}
	material, err := s.loadMaterial(ctx, machinelogbookdb.New(s.pool), id)
	if err != nil {
		return Material{}, err
	}
	if material.deleted {
		return Material{}, apperror.NotFound
	}
	return material, nil
}

func (s *Service) ListMaterials(
	ctx context.Context,
	p authorization.Principal,
	search string,
	materialTypeID *uuid.UUID,
	kind MaterialKind,
	state StockState,
	page, pageSize int,
) ([]Material, int64, string, error) {
	if err := require(p, authorization.InventoryRead); err != nil {
		return nil, 0, "", err
	}
	offset, limit, err := pageBounds(page, pageSize)
	if err != nil {
		return nil, 0, "", err
	}
	if state != "" && state != StockEmpty && state != StockLow && state != StockInStock {
		return nil, 0, "", apperror.Invalid("invalid stock state")
	}
	if kind != "" && !validMaterialKind(kind) {
		return nil, 0, "", apperror.Invalid("invalid material kind")
	}
	q := machinelogbookdb.New(s.pool)
	params := machinelogbookdb.ListMaterialsParams{
		Search:         strings.TrimSpace(search),
		MaterialTypeID: materialTypeID,
		Kind:           string(kind),
		StockState:     string(state),
		PageOffset:     offset,
		PageLimit:      limit,
	}
	rows, err := q.ListMaterials(ctx, params)
	if err != nil {
		return nil, 0, "", err
	}
	total, err := q.CountMaterials(
		ctx,
		machinelogbookdb.CountMaterialsParams{
			Search:         params.Search,
			MaterialTypeID: params.MaterialTypeID,
			Kind:           params.Kind,
			StockState:     params.StockState,
		},
	)
	if err != nil {
		return nil, 0, "", err
	}
	value, err := q.TotalInventoryValue(ctx)
	if err != nil {
		return nil, 0, "", err
	}
	items := make([]Material, 0, len(rows))
	for _, row := range rows {
		items = append(items, materialFromList(row))
	}
	if err = attachMaterialPrices(ctx, q, items); err != nil {
		return nil, 0, "", err
	}
	return items, total, decimalString(value), nil
}

func (s *Service) CreateMaterial(
	ctx context.Context,
	p authorization.Principal,
	in MaterialInput,
	requestID *uuid.UUID,
) (Material, error) {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return Material{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Material{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	id, err := s.createMaterialTx(ctx, tx, p, in, requestID)
	if err != nil {
		return Material{}, err
	}
	material, err := s.loadMaterial(ctx, machinelogbookdb.New(tx), id)
	if err != nil {
		return Material{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Material{}, err
	}
	return material, nil
}

// CreateMaterialTx is CreateMaterial inside the caller's transaction; it returns the new article's ID. The
// configuration import uses it.
func (s *Service) CreateMaterialTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	in MaterialInput,
	requestID *uuid.UUID,
) (uuid.UUID, error) {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return uuid.Nil, err
	}
	return s.createMaterialTx(ctx, tx, p, in, requestID)
}

// createMaterialTx creates an article with its balance inside the caller's
// transaction. The caller checked the permission.
func (s *Service) createMaterialTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	in MaterialInput,
	requestID *uuid.UUID,
) (uuid.UUID, error) {
	v, err := validateMaterial(in)
	if err != nil {
		return uuid.Nil, err
	}
	q := machinelogbookdb.New(tx)
	materialType, err := resolveMaterialType(ctx, q, in.MaterialTypeID, true)
	if err != nil {
		return uuid.Nil, err
	}
	unit, err := articleUnit(materialType, in.Unit, materialType.Unit)
	if err != nil {
		return uuid.Nil, err
	}
	if err = checkCountLabel(unit, v.countLabel); err != nil {
		return uuid.Nil, err
	}
	variantID, variantName, err := articleVariant(ctx, tx, p, materialType, v.variant, requestID)
	if err != nil {
		return uuid.Nil, err
	}
	v.variant = variantName
	kind := MaterialKind(materialType.Kind)
	name, err := articleName(kind, materialType.Name, v)
	if err != nil {
		return uuid.Nil, err
	}
	diameter, err := resolveDiameter(kind, in.FilamentDiameterMM, nil)
	if err != nil {
		return uuid.Nil, err
	}
	if err = ensureMaterialNameFree(ctx, q, name, uuid.Nil); err != nil {
		return uuid.Nil, err
	}
	sequence, err := q.NextMaterialSequence(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	id := ids.New()
	_, err = q.CreateMaterial(
		ctx,
		machinelogbookdb.CreateMaterialParams{
			ID:                id,
			DisplayID:         fmt.Sprintf("A-%04d", sequence),
			Name:              name,
			MaterialTypeID:    materialType.ID,
			ColorName:         v.colorName,
			ColorHex:          v.colorHex,
			Unit:              unit,
			LowStockThreshold: v.threshold,
			Variant:           v.variant,
			VariantID:         variantID,
			Manufacturer:      v.manufacturer,
			PackageSize:       v.packageSize,
			CountLabel:        v.countLabel,
			StorageLocation:   v.storageLocation,
			Notes:             v.notes,
		},
	)
	if err != nil {
		return uuid.Nil, materialWriteError(err)
	}
	if _, err = q.CreateMaterialBalance(ctx, id); err != nil {
		return uuid.Nil, err
	}
	if diameter.Valid {
		if _, err = q.UpsertMaterialFilamentProperties(
			ctx,
			machinelogbookdb.UpsertMaterialFilamentPropertiesParams{MaterialID: id, DiameterMm: diameter},
		); err != nil {
			return uuid.Nil, err
		}
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"material.created",
		"material",
		id,
		requestID,
		[]string{
			"name", "materialTypeId", "colorName", "colorHex", "unit", "lowStockThreshold",
			"variant", "manufacturer", "packageSize", "countLabel", "storageLocation", "notes",
		},
	); err != nil {
		return uuid.Nil, err
	}
	return id, nil
}

func (s *Service) UpdateMaterial(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	in MaterialInput,
	requestID *uuid.UUID,
) (Material, error) {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return Material{}, err
	}
	var result Material
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) (err error) {
		result, err = s.UpdateMaterialTx(ctx, tx, p, id, in, requestID)
		return err
	})
	return result, err
}

// UpdateMaterialTx is UpdateMaterial inside the caller's transaction; the configuration import uses it.
func (s *Service) UpdateMaterialTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	id uuid.UUID,
	in MaterialInput,
	requestID *uuid.UUID,
) (Material, error) {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return Material{}, err
	}
	if in.ExpectedVersion < 1 {
		return Material{}, apperror.Invalid("expectedVersion must be positive")
	}
	v, err := validateMaterial(in)
	if err != nil {
		return Material{}, err
	}
	q := machinelogbookdb.New(tx)
	current, err := q.GetMaterialForUpdate(ctx, id)
	if err != nil {
		return Material{}, noRows(err)
	}
	if current.DeletedAt.Valid {
		return Material{}, apperror.NotFound
	}
	if current.Version != in.ExpectedVersion {
		return Material{}, apperror.StaleWrite
	}
	// A deactivated type stays valid for the materials that already use it.
	materialType, err := resolveMaterialType(ctx, q, in.MaterialTypeID, in.MaterialTypeID != current.MaterialTypeID)
	if err != nil {
		return Material{}, err
	}
	if in.MaterialTypeID != current.MaterialTypeID {
		oldType, typeErr := resolveMaterialType(ctx, q, current.MaterialTypeID, false)
		if typeErr != nil {
			return Material{}, typeErr
		}
		if oldType.Kind != materialType.Kind {
			return Material{}, apperror.Conflicting(
				"material_kind_change",
				"An article cannot move to a material type of another kind",
			)
		}
	}
	unit, err := updatedArticleUnit(ctx, q, id, current, materialType, in.Unit)
	if err != nil {
		return Material{}, err
	}
	// Staying within the dimension converts the article's quantities below; the threshold and package size follow
	// unless the request changed them, in which case they already are in the new unit.
	converted := unit != current.Unit && sameDimension(current.Unit, unit)
	if converted {
		v.threshold = followUnit(v.threshold, current.LowStockThreshold, current.Unit, unit)
		v.packageSize = followUnit(v.packageSize, current.PackageSize, current.Unit, unit)
	}
	if err = checkCountLabel(unit, v.countLabel); err != nil {
		return Material{}, err
	}
	// The variant name is resolved in the article's (possibly new) type.
	variantID, variantName, err := articleVariant(ctx, tx, p, materialType, v.variant, requestID)
	if err != nil {
		return Material{}, err
	}
	v.variant = variantName
	if materialType.ID != current.MaterialTypeID || !sameUUID(variantID, current.VariantID) {
		if err = pinSnapshotRates(ctx, q, id, current.MaterialTypeID, current.VariantID, current.Name, current.Unit); err != nil {
			return Material{}, err
		}
	}
	kind := MaterialKind(materialType.Kind)
	name, err := articleName(kind, materialType.Name, v)
	if err != nil {
		return Material{}, err
	}
	detail, err := q.GetMaterial(ctx, id)
	if err != nil {
		return Material{}, err
	}
	diameter, err := resolveDiameter(kind, in.FilamentDiameterMM, nullableDecimal(detail.DiameterMm))
	if err != nil {
		return Material{}, err
	}
	if err = ensureMaterialNameFree(ctx, q, name, id); err != nil {
		return Material{}, err
	}
	_, err = q.UpdateMaterial(
		ctx,
		machinelogbookdb.UpdateMaterialParams{
			Name:              name,
			MaterialTypeID:    materialType.ID,
			ColorName:         v.colorName,
			ColorHex:          v.colorHex,
			Unit:              unit,
			Active:            in.Active,
			LowStockThreshold: v.threshold,
			Variant:           v.variant,
			VariantID:         variantID,
			Manufacturer:      v.manufacturer,
			PackageSize:       v.packageSize,
			CountLabel:        v.countLabel,
			StorageLocation:   v.storageLocation,
			Notes:             v.notes,
			ID:                id,
			ExpectedVersion:   in.ExpectedVersion,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Material{}, apperror.StaleWrite
	}
	if err != nil {
		return Material{}, materialWriteError(err)
	}
	if converted {
		if err = convertArticleUnit(ctx, q, id, current.Unit, unit); err != nil {
			return Material{}, err
		}
	}
	if diameter.Valid {
		if _, err = q.UpsertMaterialFilamentProperties(
			ctx,
			machinelogbookdb.UpsertMaterialFilamentPropertiesParams{MaterialID: id, DiameterMm: diameter},
		); err != nil {
			return Material{}, err
		}
	} else if err = q.DeleteMaterialFilamentProperties(ctx, id); err != nil {
		return Material{}, err
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"material.updated",
		"material",
		id,
		requestID,
		[]string{
			"name", "materialTypeId", "colorName", "colorHex", "unit", "active", "lowStockThreshold",
			"variant", "manufacturer", "packageSize", "countLabel", "storageLocation", "notes",
		},
	); err != nil {
		return Material{}, err
	}
	if converted {
		if err = writeAudit(
			ctx, tx, p, "material.unit_converted", "material", id, requestID,
			[]string{"unit", "quantity", "packageSize", "lowStockThreshold", "stockArticleRate", "runUsages"},
		); err != nil {
			return Material{}, err
		}
	}
	return s.loadMaterial(ctx, q, id)
}

// updatedArticleUnit decides the unit an update leaves the article in. Without a requested unit the article keeps its
// unit while that still measures the dimension of its type. An article that moves to a type of another dimension
// takes the unit of that type, which is only possible while it holds no stock and no spools: nothing can be
// converted between dimensions.
func updatedArticleUnit(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	id uuid.UUID,
	current machinelogbookdb.GetMaterialForUpdateRow,
	materialType machinelogbookdb.MaterialType,
	requested *string,
) (string, error) {
	fallback := current.Unit
	if requested == nil && !sameDimension(current.Unit, materialType.Unit) {
		fallback = materialType.Unit
	}
	unit, err := articleUnit(materialType, requested, fallback)
	if err != nil {
		return "", err
	}
	if sameDimension(current.Unit, unit) {
		return unit, nil
	}
	if !decimalFromNumeric(current.Quantity).IsZero() {
		return "", apperror.Conflicting("material_unit_in_use", "Material unit cannot change while stock exists")
	}
	spoolCount, err := q.CountMaterialSpools(ctx, id)
	if err != nil {
		return "", err
	}
	if spoolCount > 0 {
		return "", apperror.Conflicting(
			"material_unit_in_use",
			"Material unit cannot change while filament spools exist",
		)
	}
	return unit, nil
}

// followUnit converts a stored quantity setting (threshold, package size) to the new unit when the request left it as
// it was; a changed value is taken as given.
func followUnit(requested, stored pgtype.Numeric, from, to string) pgtype.Numeric {
	if !sameDimension(from, to) || !requested.Valid || !stored.Valid ||
		!decimalFromNumeric(requested).Equal(decimalFromNumeric(stored)) {
		return requested
	}
	return numericFromDecimal(convertQuantity(decimalFromNumeric(requested), from, to))
}

// convertArticleUnit expresses everything an article counts in its new unit: ledger quantities and unit costs
// (values stay), the balance, the article's run usages and its stock_article rates. Historical pricing snapshots and
// order items keep the unit they were captured in.
func convertArticleUnit(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	id uuid.UUID,
	oldUnit, newUnit string,
) error {
	if !sameDimension(oldUnit, newUnit) {
		return nil
	}
	if err := q.EnableInventoryUnitConversion(ctx); err != nil {
		return err
	}
	if err := q.ConvertMaterialLedgerUnit(
		ctx,
		machinelogbookdb.ConvertMaterialLedgerUnitParams{OldUnit: oldUnit, NewUnit: newUnit, MaterialID: id},
	); err != nil {
		return databaseError(err)
	}
	if err := q.DisableInventoryUnitConversion(ctx); err != nil {
		return err
	}
	if err := q.ConvertMaterialBalanceUnit(
		ctx,
		machinelogbookdb.ConvertMaterialBalanceUnitParams{OldUnit: oldUnit, NewUnit: newUnit, MaterialID: id},
	); err != nil {
		return databaseError(err)
	}
	if err := q.ConvertMaterialRunUsagesUnit(
		ctx,
		machinelogbookdb.ConvertMaterialRunUsagesUnitParams{OldUnit: oldUnit, NewUnit: newUnit, MaterialID: &id},
	); err != nil {
		return databaseError(err)
	}
	return databaseError(q.ConvertStockArticleRulesUnit(
		ctx,
		machinelogbookdb.ConvertStockArticleRulesUnitParams{OldUnit: oldUnit, NewUnit: newUnit, MaterialID: &id},
	))
}

func transactionFromRow(row machinelogbookdb.InventoryTransaction) InventoryTransaction {
	return InventoryTransaction{
		ID:                  row.ID,
		MaterialID:          row.MaterialID,
		Kind:                InventoryKind(row.Kind),
		QuantityDelta:       decimalString(row.QuantityDelta),
		UnitAcquisitionCost: decimalString(row.UnitAcquisitionCost),
		InventoryValueDelta: decimalString(row.InventoryValueDelta),
		TotalPurchasePrice:  nullableDecimal(row.TotalPurchasePrice),
		OccurredAt:          row.OccurredAt,
		Supplier:            row.Supplier,
		Note:                row.Note,
		AdjustmentReason:    row.AdjustmentReason,
		Reference:           row.PurchaseReference,
		SpoolID:             row.SpoolID,
		SpoolDisplayID:      row.SpoolDisplayID,
		FromSpoolID:         row.FromSpoolID,
		FromSpoolDisplayID:  row.FromSpoolDisplayID,
		ToSpoolID:           row.ToSpoolID,
		ToSpoolDisplayID:    row.ToSpoolDisplayID,
		TransferQuantity:    nullableDecimal(row.TransferQuantity),
		CreatedAt:           row.CreatedAt,
	}
}
func transactionFromList(row machinelogbookdb.ListInventoryTransactionsRow) InventoryTransaction {
	item := transactionFromRow(
		machinelogbookdb.InventoryTransaction{
			ID:                  row.ID,
			MaterialID:          row.MaterialID,
			Kind:                row.Kind,
			QuantityDelta:       row.QuantityDelta,
			UnitAcquisitionCost: row.UnitAcquisitionCost,
			InventoryValueDelta: row.InventoryValueDelta,
			TotalPurchasePrice:  row.TotalPurchasePrice,
			OccurredAt:          row.OccurredAt,
			Supplier:            row.Supplier,
			Note:                row.Note,
			AdjustmentReason:    row.AdjustmentReason,
			PurchaseReference:   row.PurchaseReference,
			SpoolID:             row.SpoolID,
			SpoolDisplayID:      row.SpoolDisplayID,
			FromSpoolID:         row.FromSpoolID,
			FromSpoolDisplayID:  row.FromSpoolDisplayID,
			ToSpoolID:           row.ToSpoolID,
			ToSpoolDisplayID:    row.ToSpoolDisplayID,
			TransferQuantity:    row.TransferQuantity,
			CreatedAt:           row.CreatedAt,
		},
	)
	item.MachineJobID, item.MachineJobDisplayID = row.MachineJobID, row.MachineJobDisplayID
	item.OrderID, item.OrderReference = row.OrderID, row.OrderReference
	if row.ActorFirstName != nil && row.ActorLastName != nil {
		name := *row.ActorFirstName + " " + *row.ActorLastName
		item.ActorName = &name
	}
	return item
}

func (s *Service) ListMaterialTransactions(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	page, pageSize int,
) ([]InventoryTransaction, int64, error) {
	if err := require(p, authorization.InventoryRead); err != nil {
		return nil, 0, err
	}
	offset, limit, err := pageBounds(page, pageSize)
	if err != nil {
		return nil, 0, err
	}
	q := machinelogbookdb.New(s.pool)
	material, err := q.GetMaterial(ctx, id)
	if err != nil {
		return nil, 0, noRows(err)
	}
	if material.DeletedAt.Valid {
		return nil, 0, apperror.NotFound
	}
	rows, err := q.ListInventoryTransactions(
		ctx,
		machinelogbookdb.ListInventoryTransactionsParams{MaterialID: id, PageOffset: offset, PageLimit: limit},
	)
	if err != nil {
		return nil, 0, err
	}
	total, err := q.CountInventoryTransactions(ctx, id)
	if err != nil {
		return nil, 0, err
	}
	items := make([]InventoryTransaction, 0, len(rows))
	for _, row := range rows {
		items = append(items, transactionFromList(row))
	}
	return items, total, nil
}

// anyInventoryVersion skips the optimistic inventory-version check. Compound
// operations that already hold the balance lock use it for their follow-up
// ledger rows.
const anyInventoryVersion int64 = -1

type inventoryMutation struct {
	Kind                                InventoryKind
	QuantityDelta, UnitCost, ValueDelta decimal.Decimal
	TotalPrice                          *decimal.Decimal
	OccurredAt                          time.Time
	Supplier, Note, Reason              *string
	// Reference is the order or invoice number of a purchase.
	Reference *string
	// SkipAudit leaves the per-movement audit event out; compound operations
	// such as stock receipts write their own single event.
	SkipAudit bool
	UsageID   *uuid.UUID
	// OrderItemID attributes an order sale or its reversal to the sold item.
	OrderItemID *uuid.UUID
	// Spool attributes the movement to a spool.
	Spool *spoolRef
	// KeepSpoolVersion leaves the spool version alone; the caller bumps it once.
	KeepSpoolVersion bool
}

func (s *Service) applyInventoryMutation(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	m inventoryMutation,
	requestID *uuid.UUID,
) (InventoryMutationResult, error) {
	current, err := q.GetMaterialForUpdate(ctx, id)
	if err != nil {
		return InventoryMutationResult{}, noRows(err)
	}
	if expected != anyInventoryVersion && current.InventoryVersion != expected {
		return InventoryMutationResult{}, apperror.StaleWrite
	}
	// Direct stock movements of an article in the bin are refused; compound operations (job reversals) may
	// still book against it.
	if current.DeletedAt.Valid && expected != anyInventoryVersion {
		return InventoryMutationResult{}, errMaterialInBin
	}
	expected = current.InventoryVersion
	oldQuantity := decimalFromNumeric(current.Quantity)
	oldValue := decimalFromNumeric(current.InventoryValue)
	newQuantity := oldQuantity.Add(m.QuantityDelta)
	newValue := oldValue.Add(m.ValueDelta)
	if newQuantity.IsNegative() {
		return InventoryMutationResult{}, apperror.Conflicting("insufficient_stock", "Inventory would become negative")
	}
	var spoolVersion int64
	if m.Spool != nil {
		spool, spoolErr := q.GetFilamentSpoolForUpdate(ctx, m.Spool.SpoolID)
		if spoolErr != nil {
			return InventoryMutationResult{}, noRows(spoolErr)
		}
		if spool.MaterialID != id {
			return InventoryMutationResult{}, apperror.Conflicting(
				"spool_material_mismatch",
				"Spool does not belong to the selected material",
			)
		}
		if SpoolLifecycle(spool.Lifecycle) != SpoolActive {
			return InventoryMutationResult{}, apperror.Conflicting("spool_not_consumable", "The spool is retired")
		}
		remaining, remainingErr := q.GetSpoolRemaining(ctx, spool.ID)
		if remainingErr != nil {
			return InventoryMutationResult{}, remainingErr
		}
		if decimalFromNumeric(remaining).Add(m.QuantityDelta).IsNegative() {
			return InventoryMutationResult{}, apperror.Conflicting(
				"insufficient_spool_stock",
				"Spool inventory would become negative",
			)
		}
		spoolVersion = spool.Version
	} else if m.QuantityDelta.IsNegative() {
		allocated, allocationErr := q.AllocatedMaterialQuantity(ctx, id)
		if allocationErr != nil {
			return InventoryMutationResult{}, allocationErr
		}
		if newQuantity.LessThan(decimalFromNumeric(allocated)) {
			return InventoryMutationResult{}, apperror.Conflicting(
				"insufficient_unassigned_stock",
				"Unassigned material inventory would become negative",
			)
		}
	}
	if newValue.IsNegative() {
		if newValue.Abs().LessThan(decimal.RequireFromString("0.000000001")) {
			newValue = decimal.Zero
		} else {
			return InventoryMutationResult{}, apperror.Conflicting(
				"invalid_inventory_value",
				"Inventory value would become negative",
			)
		}
	}
	average := decimalFromNumeric(current.AverageUnitCost)
	if newQuantity.IsPositive() {
		average = newValue.Div(newQuantity)
	}
	balance, err := q.UpdateMaterialBalance(
		ctx,
		machinelogbookdb.UpdateMaterialBalanceParams{
			Quantity:        numericFromDecimal(newQuantity),
			InventoryValue:  numericFromDecimal(newValue),
			AverageUnitCost: numericFromDecimal(average),
			MaterialID:      id,
			ExpectedVersion: expected,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return InventoryMutationResult{}, apperror.StaleWrite
	}
	if err != nil {
		return InventoryMutationResult{}, err
	}
	total := pgtype.Numeric{}
	if m.TotalPrice != nil {
		total = numericFromDecimal(*m.TotalPrice)
	}
	actor := accountPointer(p)
	var ledger machinelogbookdb.InventoryTransaction
	if m.Spool != nil {
		ledger, err = q.InsertSpoolInventoryTransaction(
			ctx,
			machinelogbookdb.InsertSpoolInventoryTransactionParams{
				ID:                  ids.New(),
				MaterialID:          id,
				Kind:                string(m.Kind),
				QuantityDelta:       numericFromDecimal(m.QuantityDelta),
				UnitAcquisitionCost: numericFromDecimal(m.UnitCost),
				InventoryValueDelta: numericFromDecimal(m.ValueDelta),
				TotalPurchasePrice:  total,
				OccurredAt:          m.OccurredAt.UTC(),
				Supplier:            optional.Trimmed(m.Supplier),
				Note:                optional.Trimmed(m.Note),
				AdjustmentReason:    m.Reason,
				RunUsageID:          m.UsageID,
				ActorAccountID:      actor,
				PurchaseReference:   optional.Trimmed(m.Reference),
				SpoolID:             &m.Spool.SpoolID,
				SpoolDisplayID:      &m.Spool.SpoolDisplayID,
			},
		)
	} else {
		ledger, err = q.InsertInventoryTransaction(
			ctx,
			machinelogbookdb.InsertInventoryTransactionParams{
				ID:                  ids.New(),
				MaterialID:          id,
				Kind:                string(m.Kind),
				QuantityDelta:       numericFromDecimal(m.QuantityDelta),
				UnitAcquisitionCost: numericFromDecimal(m.UnitCost),
				InventoryValueDelta: numericFromDecimal(m.ValueDelta),
				TotalPurchasePrice:  total,
				OccurredAt:          m.OccurredAt.UTC(),
				Supplier:            optional.Trimmed(m.Supplier),
				Note:                optional.Trimmed(m.Note),
				AdjustmentReason:    m.Reason,
				RunUsageID:          m.UsageID,
				ActorAccountID:      actor,
				PurchaseReference:   optional.Trimmed(m.Reference),
				OrderItemID:         m.OrderItemID,
			},
		)
	}
	if err != nil {
		return InventoryMutationResult{}, databaseError(err)
	}
	if m.Spool != nil && !m.KeepSpoolVersion {
		if _, err = q.BumpFilamentSpoolVersion(
			ctx,
			machinelogbookdb.BumpFilamentSpoolVersionParams{ID: m.Spool.SpoolID, ExpectedVersion: spoolVersion},
		); err != nil {
			return InventoryMutationResult{}, err
		}
	}
	if !m.SkipAudit {
		if err = writeAudit(
			ctx,
			tx,
			p,
			"inventory."+string(m.Kind),
			"material",
			id,
			requestID,
			[]string{"quantity", "inventoryValue", "inventoryVersion"},
		); err != nil {
			return InventoryMutationResult{}, err
		}
	}
	material, err := s.loadMaterial(ctx, q, id)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	material.InventoryVersion = balance.Version
	return InventoryMutationResult{Material: material, Transaction: transactionFromRow(ledger)}, nil
}

func (s *Service) AddPurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	quantity, totalPrice string,
	occurredAt time.Time,
	supplier, reference, note *string,
	requestID *uuid.UUID,
) (InventoryMutationResult, error) {
	if err := require(p, authorization.InventoryReceive); err != nil {
		return InventoryMutationResult{}, err
	}
	qty, err := parseDecimal(quantity, true)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	price, err := parseDecimal(totalPrice, false)
	if err != nil || price.IsNegative() {
		return InventoryMutationResult{}, apperror.Invalid("totalPrice must be non-negative")
	}
	if occurredAt.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("occurredAt is required")
	}
	reference, err = validateOptionalText(reference, "reference", maxPurchaseReference)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	result, err := s.applyInventoryMutation(
		ctx,
		tx,
		machinelogbookdb.New(tx),
		p,
		id,
		expected,
		inventoryMutation{
			Kind:          InventoryPurchase,
			QuantityDelta: qty,
			UnitCost:      price.Div(qty),
			ValueDelta:    price,
			TotalPrice:    &price,
			OccurredAt:    occurredAt,
			Supplier:      supplier,
			Reference:     reference,
			Note:          note,
		},
		requestID,
	)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InventoryMutationResult{}, err
	}
	return result, nil
}

func (s *Service) RecordConsumption(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	quantity string,
	occurredAt time.Time,
	disposal bool,
	reason, note *string,
	requestID *uuid.UUID,
) (InventoryMutationResult, error) {
	if err := require(p, authorization.InventoryConsume); err != nil {
		return InventoryMutationResult{}, err
	}
	if disposal {
		if err := require(p, authorization.InventoryCorrect); err != nil {
			return InventoryMutationResult{}, err
		}
	}
	qty, err := parseDecimal(quantity, true)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	if occurredAt.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("occurredAt is required")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	current, err := q.GetMaterialForUpdate(ctx, id)
	if err != nil {
		return InventoryMutationResult{}, noRows(err)
	}
	if current.InventoryVersion != expected {
		return InventoryMutationResult{}, apperror.StaleWrite
	}
	average := decimalFromNumeric(current.AverageUnitCost)
	kind := InventoryManualConsumption
	if disposal {
		kind = InventoryDisposal
	}
	result, err := s.applyInventoryMutation(
		ctx,
		tx,
		q,
		p,
		id,
		expected,
		inventoryMutation{
			Kind:          kind,
			QuantityDelta: qty.Neg(),
			UnitCost:      average,
			ValueDelta:    qty.Mul(average).Neg(),
			OccurredAt:    occurredAt,
			Reason:        optional.Trimmed(reason),
			Note:          note,
		},
		requestID,
	)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InventoryMutationResult{}, err
	}
	return result, nil
}

func (s *Service) CorrectStock(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	physicalQuantity string,
	acquisitionUnitCost *string,
	occurredAt time.Time,
	reason string,
	note *string,
	requestID *uuid.UUID,
) (InventoryMutationResult, error) {
	if err := require(p, authorization.InventoryCorrect); err != nil {
		return InventoryMutationResult{}, err
	}
	physical, err := parseDecimal(physicalQuantity, false)
	if err != nil || physical.IsNegative() {
		return InventoryMutationResult{}, apperror.Invalid("physicalQuantity must be non-negative")
	}
	if occurredAt.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("occurredAt is required")
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return InventoryMutationResult{}, apperror.Invalid("reason is required")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	current, err := q.GetMaterialForUpdate(ctx, id)
	if err != nil {
		return InventoryMutationResult{}, noRows(err)
	}
	if current.InventoryVersion != expected {
		return InventoryMutationResult{}, apperror.StaleWrite
	}
	old := decimalFromNumeric(current.Quantity)
	delta := physical.Sub(old)
	if delta.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("physicalQuantity equals current stock")
	}
	average := decimalFromNumeric(current.AverageUnitCost)
	unitCost := average
	if delta.IsPositive() && average.IsZero() {
		if acquisitionUnitCost == nil {
			return InventoryMutationResult{}, apperror.Invalid(
				"acquisitionUnitCost is required for positive stock without an average cost",
			)
		}
		unitCost, err = parseDecimal(*acquisitionUnitCost, false)
		if err != nil || unitCost.IsNegative() {
			return InventoryMutationResult{}, apperror.Invalid("acquisitionUnitCost must be non-negative")
		}
	}
	valueDelta := delta.Mul(unitCost)
	result, err := s.applyInventoryMutation(
		ctx,
		tx,
		q,
		p,
		id,
		expected,
		inventoryMutation{
			Kind:          InventoryAdjustment,
			QuantityDelta: delta,
			UnitCost:      unitCost,
			ValueDelta:    valueDelta,
			OccurredAt:    occurredAt,
			Reason:        &reason,
			Note:          note,
		},
		requestID,
	)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InventoryMutationResult{}, err
	}
	return result, nil
}

func (s *Service) MarkEmpty(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	occurredAt time.Time,
	note *string,
	requestID *uuid.UUID,
) (InventoryMutationResult, error) {
	if err := require(p, authorization.InventoryCorrect); err != nil {
		return InventoryMutationResult{}, err
	}
	if occurredAt.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("occurredAt is required")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	current, err := q.GetMaterialForUpdate(ctx, id)
	if err != nil {
		return InventoryMutationResult{}, noRows(err)
	}
	if current.InventoryVersion != expected {
		return InventoryMutationResult{}, apperror.StaleWrite
	}
	qty := decimalFromNumeric(current.Quantity)
	if qty.IsZero() {
		return InventoryMutationResult{}, apperror.Invalid("material is already empty")
	}
	value := decimalFromNumeric(current.InventoryValue)
	average := decimalFromNumeric(current.AverageUnitCost)
	reason := "mark_empty"
	result, err := s.applyInventoryMutation(
		ctx,
		tx,
		q,
		p,
		id,
		expected,
		inventoryMutation{
			Kind:          InventoryAdjustment,
			QuantityDelta: qty.Neg(),
			UnitCost:      average,
			ValueDelta:    value.Neg(),
			OccurredAt:    occurredAt,
			Reason:        &reason,
			Note:          note,
		},
		requestID,
	)
	if err != nil {
		return InventoryMutationResult{}, err
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"inventory.mark_empty",
		"material",
		id,
		requestID,
		[]string{"quantity", "inventoryValue", "inventoryVersion"},
	); err != nil {
		return InventoryMutationResult{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InventoryMutationResult{}, err
	}
	return result, nil
}
