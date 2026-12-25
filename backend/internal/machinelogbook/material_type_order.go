package machinelogbook

import (
	"context"
	"errors"
	"slices"
	"strconv"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// SetMaterialTypeOrder puts the material types into the given order, which has to name each of them once. The
// inventory, the price list and the website list them in it.
func (s *Service) SetMaterialTypeOrder(
	ctx context.Context,
	p authorization.Principal,
	order []uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := machinelogbookdb.New(tx)
		existing, err := q.LockMaterialTypes(ctx)
		if err != nil {
			return err
		}
		if !sameTypes(existing, order) {
			return apperror.Conflicting(
				"material_type_order_outdated",
				"The order must name every material type once; reload the types and try again",
			)
		}
		if err = q.SetMaterialTypeOrder(ctx, uuidStrings(order)); err != nil {
			return databaseError(err)
		}
		return audit.Write(ctx, tx, withActor(audit.Event{
			Action: "material_type.reordered", ResourceType: "material_type", RequestID: requestID,
			ChangedFields: []string{"position"},
		}, p))
	})
}

func sameTypes(a, b []uuid.UUID) bool {
	compare := func(x, y uuid.UUID) int { return slices.Compare(x[:], y[:]) }
	return slices.Equal(slices.SortedFunc(slices.Values(a), compare), slices.SortedFunc(slices.Values(b), compare))
}

// SplitMaterialTypeVariant makes a variant a material type of its own. The new type takes over the kind, unit,
// processes and place on the website of the old one, the articles of the variant and what they cost: the rates of the
// variant, else those of the old type. Jobs keep the prices they were calculated with.
func (s *Service) SplitMaterialTypeVariant(
	ctx context.Context,
	p authorization.Principal,
	typeID, variantID uuid.UUID,
	name string,
	requestID *uuid.UUID,
) (MaterialType, error) {
	if err := require(p, authorization.InventoryArticlesManage); err != nil {
		return MaterialType{}, err
	}
	var result MaterialType
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := machinelogbookdb.New(tx)
		source, err := lockVariantType(ctx, q, typeID)
		if err != nil {
			return err
		}
		// Articles before the variant, like a rename; the list is read again once the variant is locked.
		if _, err = q.ListMaterialsOfVariantForUpdate(ctx, &variantID); err != nil {
			return err
		}
		variant, err := q.GetMaterialTypeVariantForUpdate(
			ctx,
			machinelogbookdb.GetMaterialTypeVariantForUpdateParams{ID: variantID, MaterialTypeID: typeID},
		)
		if err != nil {
			return noRows(err)
		}
		processIDs, err := materialTypeProcesses(ctx, q, []uuid.UUID{typeID})
		if err != nil {
			return err
		}
		created, err := s.createMaterialTypeTx(
			ctx, tx, p, name, MaterialKind(source.Kind), source.Unit, processIDs[typeID],
			MaterialTypeOptions{MachineUse: &source.MachineUse}, requestID,
		)
		if err != nil {
			return err
		}
		if err = q.PlaceMaterialTypeBeside(
			ctx, machinelogbookdb.PlaceMaterialTypeBesideParams{ID: created.ID, OtherID: typeID},
		); err != nil {
			return databaseError(err)
		}
		articles, err := moveVariantArticles(ctx, q, source, variant, created)
		if err != nil {
			return err
		}
		rates, err := moveVariantRates(ctx, q, variant, created.ID)
		if err != nil {
			return err
		}
		if err = copyVariantWebsite(ctx, q, variant, created.ID); err != nil {
			return err
		}
		if _, err = q.DeleteMaterialTypeVariant(ctx, variantID); err != nil {
			return databaseError(err)
		}
		if err = writeAuditWithMetadata(
			ctx, tx, p, "material_type.variant_split", "material_type", typeID, requestID, []string{"variants"},
			map[string]any{
				"variantId":         variantID.String(),
				"newTypeId":         created.ID.String(),
				"countArticles":     strconv.Itoa(articles),
				"countPricingRules": strconv.Itoa(rates),
			},
		); err != nil {
			return err
		}
		row, err := q.GetMaterialType(ctx, created.ID)
		if err != nil {
			return err
		}
		result, err = loadMaterialType(ctx, q, row)
		return err
	})
	return result, err
}

// moveVariantArticles moves the articles of a variant (deleted ones included) to the type made from it. A generated
// name follows the new type, a typed one stays.
func moveVariantArticles(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	source machinelogbookdb.MaterialType,
	variant machinelogbookdb.MaterialTypeVariant,
	target MaterialType,
) (int, error) {
	articles, err := q.ListMaterialsOfVariantForUpdate(ctx, &variant.ID)
	if err != nil {
		return 0, err
	}
	for _, article := range articles {
		if err = pinSnapshotRates(ctx, q, article.ID, source.ID, &variant.ID, article.Name, article.Unit); err != nil {
			return 0, err
		}
		name := article.Name
		parts := validatedMaterial{variant: &variant.Name, colorName: article.ColorName, manufacturer: article.Manufacturer}
		if generated, genErr := articleName(target.Kind, source.Name, parts); genErr == nil && generated == article.Name {
			parts.variant = nil
			if next, nextErr := articleName(target.Kind, target.Name, parts); nextErr == nil {
				name = next
			}
		}
		if err = q.MoveVariantMaterialToType(ctx, machinelogbookdb.MoveVariantMaterialToTypeParams{
			MaterialTypeID: target.ID, Name: name, ID: article.ID,
		}); err != nil {
			return 0, materialWriteError(err)
		}
	}
	return len(articles), nil
}

// moveVariantRates gives the type made from a variant its rates, and returns how many there are.
func moveVariantRates(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	variant machinelogbookdb.MaterialTypeVariant,
	targetID uuid.UUID,
) (int, error) {
	moved, err := q.MovePricingRulesOfVariantToType(ctx, machinelogbookdb.MovePricingRulesOfVariantToTypeParams{
		MaterialTypeID: &targetID, VariantID: &variant.ID,
	})
	if err != nil {
		return 0, databaseError(err)
	}
	inherited, err := q.ListTypeRatesMissingInType(ctx, machinelogbookdb.ListTypeRatesMissingInTypeParams{
		MaterialTypeID: &variant.MaterialTypeID, OtherTypeID: &targetID,
	})
	if err != nil {
		return 0, err
	}
	for _, rule := range inherited {
		if _, err = q.CreatePricingRule(ctx, machinelogbookdb.CreatePricingRuleParams{
			ID:             ids.New(),
			PricingGroupID: rule.PricingGroupID,
			Kind:           rule.Kind,
			MaterialTypeID: &targetID,
			MaterialUnit:   rule.MaterialUnit,
			Rate:           rule.Rate,
		}); err != nil {
			return 0, databaseError(err)
		}
	}
	_, err = q.DeleteInactivePricingRulesOfVariant(ctx, variant.ID)
	return int(moved) + len(inherited), databaseError(err)
}

func copyVariantWebsite(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	variant machinelogbookdb.MaterialTypeVariant,
	targetID uuid.UUID,
) error {
	return errors.Join(
		q.CopyWebsiteGroupOfType(ctx, machinelogbookdb.CopyWebsiteGroupOfTypeParams{
			ID: targetID, FromTypeID: variant.MaterialTypeID,
		}),
		q.CopyWebsiteNameOfVariantToType(ctx, machinelogbookdb.CopyWebsiteNameOfVariantToTypeParams{
			ID: targetID, VariantID: variant.ID,
		}),
	)
}

// pinSnapshotRates keeps the price of jobs that used an article when the article moves to another type or variant. Their
// snapshots name the type or variant the article had, so each gets an entry of the article itself with the same rate.
func pinSnapshotRates(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	materialID, typeID uuid.UUID,
	variantID *uuid.UUID,
	name, unit string,
) error {
	snapshots, err := q.ListActiveSnapshotsUsingMaterial(ctx, &materialID)
	if err != nil {
		return err
	}
	usage := machinelogbookdb.ListRunUsagesForRunsRow{
		MaterialID: &materialID, MaterialTypeID: &typeID, VariantID: variantID, Unit: unit,
	}
	for _, snapshotID := range snapshots {
		rules, err := q.ListPricingSnapshotRules(ctx, snapshotID)
		if err != nil {
			return err
		}
		rule := snapshotRuleFor(rules, usage)
		if rule == nil || rule.MaterialID != nil {
			continue
		}
		if _, err = q.InsertPricingSnapshotRule(ctx, machinelogbookdb.InsertPricingSnapshotRuleParams{
			ID:             ids.New(),
			SnapshotID:     snapshotID,
			SourceRuleID:   rule.SourceRuleID,
			Kind:           string(PricingRuleStockArticle),
			Label:          name,
			Selector:       snapshotSelectorText(name),
			MaterialTypeID: rule.MaterialTypeID,
			MaterialID:     &materialID,
			Unit:           rule.Unit,
			Rate:           rule.Rate,
			Missing:        rule.Missing,
		}); err != nil {
			return databaseError(err)
		}
	}
	return nil
}
