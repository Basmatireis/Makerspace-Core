package printerconnectors

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func reportChanged() error {
	return apperror.Conflicting("report_changed", "The printer reports something else now")
}

// KioskKeepSlotSpool keeps the spool mounted in a slot although the printer reports something else: the slot shows no
// mismatch for exactly this report until the mount changes or the printer reports something else.
func (s *Service) KioskKeepSlotSpool(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
	reportKey string,
	requestID *uuid.UUID,
) error {
	if err := requireKioskStaff(
		p, authorization.PrinterSlotsAssign, authorization.MachinesRead, authorization.InventoryRead,
	); err != nil {
		return err
	}
	now := time.Now().UTC()
	view, err := s.kioskView(ctx, now)
	if err != nil {
		return err
	}
	slot := view.slot(slotID)
	if slot == nil {
		return apperror.NotFound
	}
	if slot.Condition != KioskSlotMismatch || slot.Report == nil || slot.Report.Key != reportKey ||
		slot.assignmentID == nil {
		return reportChanged()
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.LockPrinterSlot(ctx, slotID); err != nil {
		return err
	}
	// The mount must still be the one the mismatch was shown for.
	mount, err := q.LockOpenMountForSlot(ctx, slotID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && mount.ID != *slot.assignmentID) {
		return reportChanged()
	}
	if err != nil {
		return err
	}
	if err = q.UpsertSlotReportDismissal(ctx, db.UpsertSlotReportDismissalParams{
		SlotID:       slotID,
		AssignmentID: mount.ID,
		ReportKey:    reportKey,
		DismissedAt:  now,
	}); err != nil {
		return err
	}
	if err = audit.Write(ctx, tx, audit.ByPrincipal(audit.Event{
		Action:        "printer_slot.report_kept",
		ResourceType:  "printer_slot",
		ResourceID:    &slotID,
		RequestID:     requestID,
		ChangedFields: []string{"keptReport"},
	}, p)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// KioskCreateSpool registers a spool and mounts it in an empty slot (with Replace in place of what the slot holds) in
// one transaction; without a SlotID it only registers the spool. With WithDetectedTag the spool
// gets the tag the printer reports in that slot right now (its tray UUID, otherwise the chip UID), so the kiosk never
// types or chooses an identifier itself.
func (s *Service) KioskCreateSpool(
	ctx context.Context,
	p authorization.Principal,
	input KioskNewSpool,
	requestID *uuid.UUID,
) (machinelogbook.KioskSpool, error) {
	if err := requireKioskStaff(
		p,
		authorization.FilamentSpoolsManage,
		authorization.InventoryArticlesManage,
		authorization.PrinterSlotsAssign,
		authorization.MachinesRead,
		authorization.InventoryRead,
	); err != nil {
		return machinelogbook.KioskSpool{}, err
	}
	var identifier *machinelogbook.NewSpoolIdentifier
	if input.SlotID == nil {
		// Registered only, for example for storage: there is no slot to read a tag from or to empty.
		if input.WithDetectedTag || input.Replace {
			return machinelogbook.KioskSpool{}, apperror.Invalid("withDetectedTag and replace need a slotId")
		}
	} else {
		view, err := s.kioskView(ctx, time.Now().UTC())
		if err != nil {
			return machinelogbook.KioskSpool{}, err
		}
		slot := view.slot(*input.SlotID)
		if slot == nil {
			return machinelogbook.KioskSpool{}, apperror.NotFound
		}
		if slot.assignmentID != nil && !input.Replace {
			return machinelogbook.KioskSpool{}, apperror.Conflicting(
				"slot_occupied",
				"Unmount the current spool before mounting another",
			)
		}
		if input.WithDetectedTag {
			if slot.Report == nil || slot.Report.identifier == nil || slot.Report.Spool != nil {
				return machinelogbook.KioskSpool{}, apperror.Conflicting(
					"tag_not_detected",
					"The printer reports no new tag in this slot",
				)
			}
			identifier = slot.Report.identifier
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return machinelogbook.KioskSpool{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	spool, err := s.logbook.KioskCreateSpoolTx(ctx, tx, p, machinelogbook.KioskSpoolInput{
		MaterialID: input.MaterialID,
		NetWeightG: input.NetWeightG,
		Identifier: identifier,
	}, requestID)
	if err != nil {
		return machinelogbook.KioskSpool{}, err
	}
	if input.SlotID != nil {
		if err = s.printing.MountSpoolTx(ctx, tx, p, *input.SlotID, spool.ID, input.Replace, requestID); err != nil {
			return machinelogbook.KioskSpool{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return machinelogbook.KioskSpool{}, err
	}
	return spool, nil
}
