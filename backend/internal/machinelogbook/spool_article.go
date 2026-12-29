package machinelogbook

import (
	"context"
	"errors"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

// ChangeSpoolArticle gives a spool the article it really holds. The label and every booking of a spool belong to its
// article, so a new spool takes over: it gets the remaining filament and the prints of the old one, its identifiers and
// its slot, and the old one is archived empty. It answers with the new spool.
func (s *Service) ChangeSpoolArticle(
	ctx context.Context,
	p authorization.Principal,
	spoolID, materialID uuid.UUID,
	expectedVersion int64,
	requestID *uuid.UUID,
) (FilamentSpool, error) {
	for _, permission := range []authorization.Permission{
		authorization.FilamentSpoolsManage, authorization.InventoryCorrect, authorization.MachineJobsEdit,
	} {
		if err := require(p, permission); err != nil {
			return FilamentSpool{}, err
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return FilamentSpool{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	current, err := q.GetFilamentSpool(ctx, spoolID)
	if err != nil {
		return FilamentSpool{}, noRows(err)
	}
	if current.MaterialID == materialID {
		return FilamentSpool{}, apperror.Invalid("the spool has this article already")
	}
	// Runs before materials before spools, like every other operation.
	runs, err := q.ListRunsOnSpool(ctx, spoolID)
	if err != nil {
		return FilamentSpool{}, err
	}
	runIDs := make([]uuid.UUID, 0, len(runs))
	total := decimal.Zero
	for _, run := range runs {
		runIDs = append(runIDs, run.RunID)
		total = total.Add(decimalFromNumeric(run.Quantity))
	}
	if err = lockRunsInOrder(ctx, tx, runIDs); err != nil {
		return FilamentSpool{}, err
	}
	if err = lockMaterials(ctx, q, current.MaterialID, materialID); err != nil {
		return FilamentSpool{}, err
	}
	old, ref, remaining, err := s.lockConsumableSpool(ctx, q, spoolID)
	if err != nil {
		return FilamentSpool{}, err
	}
	if old.Version != expectedVersion {
		return FilamentSpool{}, apperror.StaleWrite
	}
	total = total.Add(decimal.Max(remaining, decimal.Zero))
	next, err := s.takeOverSpool(ctx, tx, q, p, old, materialID, total, requestID)
	if err != nil {
		return FilamentSpool{}, err
	}
	target, err := q.GetFilamentSpool(ctx, next)
	if err != nil {
		return FilamentSpool{}, err
	}
	for _, runID := range runIDs {
		if err = s.rebookRun(ctx, tx, q, p, runID, spoolID, target, requestID); err != nil {
			return FilamentSpool{}, err
		}
	}
	if err = s.archiveReplacedSpool(ctx, tx, q, p, ref, target.DisplayID, requestID); err != nil {
		return FilamentSpool{}, err
	}
	if err = writeAudit(
		ctx, tx, p, "filament_spool.article_changed", "filament_spool", next, requestID,
		[]string{"materialId", "displayId", "identifiers", "mounted", "inventory"},
	); err != nil {
		return FilamentSpool{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return FilamentSpool{}, err
	}
	return s.loadSpool(ctx, machinelogbookdb.New(s.pool), next)
}

// takeOverSpool creates the spool of the right article with everything the old one held since it came, valued at what
// that filament costs on average, and gives it the identifiers and the slot of the old one.
func (s *Service) takeOverSpool(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	old machinelogbookdb.FilamentSpool,
	materialID uuid.UUID,
	quantity decimal.Decimal,
	requestID *uuid.UUID,
) (uuid.UUID, error) {
	material, err := q.GetMaterial(ctx, materialID)
	if err != nil {
		return uuid.Nil, noRows(err)
	}
	if err = checkSpoolMaterial(material); err != nil {
		return uuid.Nil, err
	}
	wrong, err := q.GetMaterialForUpdate(ctx, old.MaterialID)
	if err != nil {
		return uuid.Nil, noRows(err)
	}
	label, err := nextSpoolLabel(ctx, q, spoolLabelPrefix(material.MaterialTypeCode, material.Variant, material.ColorName))
	if err != nil {
		return uuid.Nil, err
	}
	next, err := q.CreateFilamentSpool(ctx, machinelogbookdb.CreateFilamentSpoolParams{
		ID: ids.New(), DisplayID: label, MaterialID: materialID, InitialNetWeightG: old.InitialNetWeightG,
		TareWeightG: old.TareWeightG, AcquiredOn: old.AcquiredOn, AcquisitionReference: old.AcquisitionReference,
		StorageLocation: old.StorageLocation, Notes: old.Notes,
	})
	if err != nil {
		return uuid.Nil, databaseError(err)
	}
	if err = q.MoveSpoolIdentifiers(ctx, machinelogbookdb.MoveSpoolIdentifiersParams{
		ToSpoolID: next.ID, FromSpoolID: old.ID,
	}); err != nil {
		return uuid.Nil, err
	}
	now := s.now().UTC()
	slotID, err := q.GetOpenSpoolMountForUpdate(ctx, old.ID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, err
	}
	if err == nil {
		if _, err = q.UnmountFilamentSpool(ctx, machinelogbookdb.UnmountFilamentSpoolParams{
			UnmountedAt: now, ActorAccountID: accountPointer(p), SpoolID: &old.ID,
		}); err != nil {
			return uuid.Nil, err
		}
		if err = q.MountSpoolInFreedSlot(ctx, machinelogbookdb.MountSpoolInFreedSlotParams{
			ID: ids.New(), SlotID: slotID, SpoolID: &next.ID, ActorAccountID: accountPointer(p),
		}); err != nil {
			return uuid.Nil, databaseError(err)
		}
	}
	if quantity.IsPositive() {
		cost, reason := decimalFromNumeric(wrong.AverageUnitCost), "other"
		note := "Was " + old.DisplayID
		ref := spoolRef{SpoolID: next.ID, SpoolDisplayID: next.DisplayID, MaterialID: materialID}
		if _, err = s.applyInventoryMutation(ctx, tx, q, p, materialID, anyInventoryVersion, inventoryMutation{
			Kind: InventoryAdjustment, QuantityDelta: quantity, UnitCost: cost, ValueDelta: quantity.Mul(cost),
			OccurredAt: now, Reason: &reason, Note: &note, Spool: &ref, SkipAudit: true,
		}, requestID); err != nil {
			return uuid.Nil, err
		}
	}
	return next.ID, nil
}

// archiveReplacedSpool writes off what the replaced spool has on record, now that its prints are gone, and archives it.
func (s *Service) archiveReplacedSpool(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	ref spoolRef,
	newLabel string,
	requestID *uuid.UUID,
) error {
	row, err := q.GetSpoolRemaining(ctx, ref.SpoolID)
	if err != nil {
		return err
	}
	now := s.now().UTC()
	if left := decimalFromNumeric(row); left.IsPositive() {
		material, materialErr := q.GetMaterialForUpdate(ctx, ref.MaterialID)
		if materialErr != nil {
			return noRows(materialErr)
		}
		average, reason, note := decimalFromNumeric(material.AverageUnitCost), "other", "Is "+newLabel+" now"
		if _, err = s.applyInventoryMutation(ctx, tx, q, p, ref.MaterialID, anyInventoryVersion, inventoryMutation{
			Kind: InventoryAdjustment, QuantityDelta: left.Neg(), UnitCost: average, ValueDelta: left.Mul(average).Neg(),
			OccurredAt: now, Reason: &reason, Note: &note, Spool: &ref, SkipAudit: true,
		}, requestID); err != nil {
			return err
		}
	}
	outcome := string(SpoolRetiredEmpty)
	_, err = q.RetireFilamentSpool(ctx, machinelogbookdb.RetireFilamentSpoolParams{
		ArchivedAt: pgTimestamp(now), RetiredOutcome: &outcome, RetiredQuantity: numericFromDecimal(decimal.Zero),
		RetiredBy: accountPointer(p), ID: ref.SpoolID,
	})
	return databaseError(err)
}

// AcceptSpoolReading remembers that a spool is right although a printer reads another filament from its tag; nil
// forgets it.
func (s *Service) AcceptSpoolReading(
	ctx context.Context,
	p authorization.Principal,
	spoolID uuid.UUID,
	reading *string,
	expectedVersion int64,
	requestID *uuid.UUID,
) (FilamentSpool, error) {
	if err := require(p, authorization.FilamentSpoolsManage); err != nil {
		return FilamentSpool{}, err
	}
	if reading = optional.Trimmed(reading); reading != nil && utf8.RuneCountInString(*reading) > 200 {
		return FilamentSpool{}, apperror.Invalid("reading is too long")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return FilamentSpool{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	if _, err = q.GetFilamentSpool(ctx, spoolID); err != nil {
		return FilamentSpool{}, noRows(err)
	}
	if _, err = q.AcceptSpoolReading(ctx, machinelogbookdb.AcceptSpoolReadingParams{
		Reading: reading, ID: spoolID, ExpectedVersion: expectedVersion,
	}); errors.Is(err, pgx.ErrNoRows) {
		return FilamentSpool{}, apperror.StaleWrite
	} else if err != nil {
		return FilamentSpool{}, databaseError(err)
	}
	if err = writeAudit(
		ctx, tx, p, "filament_spool.reading_accepted", "filament_spool", spoolID, requestID, []string{"acceptedReading"},
	); err != nil {
		return FilamentSpool{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return FilamentSpool{}, err
	}
	return s.loadSpool(ctx, machinelogbookdb.New(s.pool), spoolID)
}
