package machinelogbook

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// MaxRebookedPrints is how many prints one request moves to another spool.
const MaxRebookedPrints = 50

// SpoolPrint is a run whose material is booked on a spool.
type SpoolPrint struct {
	RunID                  uuid.UUID
	RunDisplayID           string
	FileName               *string
	JobID                  *uuid.UUID
	JobDisplayID           *string
	MachineName, QuantityG string
	PrintedAt              time.Time
}

// ListSpoolPrints lists the latest prints whose material is booked on the spool now. It names runs next to inventory
// data, so it needs the read permission of both.
func (s *Service) ListSpoolPrints(ctx context.Context, p authorization.Principal, spoolID uuid.UUID) ([]SpoolPrint, error) {
	for _, permission := range []authorization.Permission{authorization.InventoryRead, authorization.MachineJobsRead} {
		if err := require(p, permission); err != nil {
			return nil, err
		}
	}
	q := machinelogbookdb.New(s.pool)
	if _, err := q.GetFilamentSpool(ctx, spoolID); err != nil {
		return nil, noRows(err)
	}
	rows, err := q.ListSpoolPrints(ctx, spoolID)
	if err != nil {
		return nil, err
	}
	prints := make([]SpoolPrint, 0, len(rows))
	for _, row := range rows {
		prints = append(prints, SpoolPrint{
			RunID: row.RunID, RunDisplayID: row.RunDisplayID, FileName: row.FileName, JobID: row.JobID,
			JobDisplayID: row.JobDisplayID, MachineName: row.MachineName, QuantityG: decimalString(row.QuantityG),
			PrintedAt: row.PrintedAt,
		})
	}
	return prints, nil
}

// RebookSpoolPrints moves what the runs used from one spool to another: the stock of both spools is corrected with
// compensating entries and the jobs are priced again. Finalized orders stay. Either all prints move or none.
func (s *Service) RebookSpoolPrints(
	ctx context.Context,
	p authorization.Principal,
	spoolID, targetID uuid.UUID,
	runIDs []uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.MachineJobsEdit); err != nil {
		return err
	}
	if spoolID == targetID {
		return apperror.Invalid("choose another spool")
	}
	if len(runIDs) == 0 || len(runIDs) > MaxRebookedPrints {
		return apperror.Invalid("choose between 1 and 50 prints")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	target, err := q.GetFilamentSpool(ctx, targetID)
	if err != nil {
		return noRows(err)
	}
	ordered, err := q.ListRunsInLockOrder(ctx, runIDs)
	if err != nil {
		return err
	}
	if len(ordered) != len(runIDs) {
		return apperror.NotFound
	}
	if err = lockRunsInOrder(ctx, tx, ordered); err != nil {
		return err
	}
	for _, runID := range ordered {
		if err = s.rebookRun(ctx, tx, q, p, runID, spoolID, target, requestID); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Service) rebookRun(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	runID, spoolID uuid.UUID,
	target machinelogbookdb.GetFilamentSpoolRow,
	requestID *uuid.UUID,
) error {
	run, err := q.GetRunForUpdate(ctx, runID)
	if err != nil {
		return noRows(err)
	}
	if run.State != nil && RunState(*run.State) == RunStateReplaced {
		return apperror.Conflicting("run_replaced", "A replaced run cannot be changed")
	}
	active, err := q.ListActiveRunUsagesForUpdate(ctx, runID)
	if err != nil {
		return err
	}
	moved := usagesOfSpool(active, &spoolID)
	if len(moved) == 0 {
		return apperror.Conflicting("print_not_on_spool", "The material of a chosen print is not booked on this spool any more")
	}
	replacements := make([]parsedUsage, 0, len(moved))
	for _, usage := range moved {
		replacements = append(replacements, parsedUsage{
			MaterialID:     &target.MaterialID,
			SpoolID:        &target.ID,
			Ownership:      string(OwnershipMakerspace),
			QuantityBasis:  usage.QuantityBasis,
			Quantity:       decimalFromNumeric(usage.Quantity),
			UsageID:        ids.New(),
			StaffCorrected: true,
		})
	}
	process, err := machineProcess(ctx, q, run.MachineID)
	if err != nil {
		return err
	}
	if err = requireMaterialsForProcess(ctx, q, process.ID, replacements, nil); err != nil {
		return err
	}
	if err = s.replaceRunUsages(ctx, tx, q, p, runID, moved, replacements, s.now().UTC(), requestID); err != nil {
		return err
	}
	updated, err := q.BumpRunVersion(ctx, machinelogbookdb.BumpRunVersionParams{ID: runID, ExpectedVersion: run.Version})
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.StaleWrite
	}
	if err != nil {
		return err
	}
	return s.finishRunChange(
		ctx, tx, q, p, updated, "machine_run.usages_rebooked", []string{"usages", "inventory"}, requestID,
	)
}
