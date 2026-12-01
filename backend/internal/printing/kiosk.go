package printing

import (
	"context"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/google/uuid"
)

// The slot operations of a kiosk's unlocked staff area. They run as the kiosk (no person) and refuse every other
// principal, so a staff session never reaches them through the kiosk's routes or the other way round.

func requireKiosk(p authorization.Principal) error {
	if !p.KioskStaff || p.Device == nil {
		return apperror.PermissionDenied
	}
	return nil
}

// KioskMount mounts an inventory spool in a slot. With replace the slot's current mount and the spool's mount in
// another slot end first, in the same transaction.
func (s *Service) KioskMount(
	ctx context.Context,
	p authorization.Principal,
	slotID, spoolID uuid.UUID,
	replace bool,
	requestID *uuid.UUID,
) error {
	if err := requireKiosk(p); err != nil {
		return err
	}
	if err := requireMount(p); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err = s.mountSpool(ctx, tx, p, slotID, spoolID, replace, requestID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// KioskMountOwnFilament records the recipient's own filament in a slot. The label is kept as the filament's colour
// text, so the app shows it where it shows the colour of customer filament.
func (s *Service) KioskMountOwnFilament(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
	label *string,
	materialTypeID *uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := requireKiosk(p); err != nil {
		return err
	}
	label = optional.Trimmed(label)
	if label == nil && materialTypeID == nil {
		return apperror.Invalid("label or materialTypeId is required")
	}
	if label != nil && utf8.RuneCountInString(*label) > MaxCustomerColorNameLength {
		return apperror.Invalid("label must be at most 80 characters")
	}
	_, err := s.MountCustomerFilament(ctx, p, slotID, materialTypeID, label, requestID)
	return err
}

// KioskUnmount ends what a slot holds, a spool or the recipient's own filament.
func (s *Service) KioskUnmount(ctx context.Context, p authorization.Principal, slotID uuid.UUID, requestID *uuid.UUID) error {
	if err := requireKiosk(p); err != nil {
		return err
	}
	_, err := s.Unmount(ctx, p, slotID, requestID)
	return err
}
