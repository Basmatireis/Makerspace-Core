package auth

import (
	"context"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
)

// freshMethodAuthentication is how recent a normal sign-in must be to change the own sign-in methods or staff PIN.
const freshMethodAuthentication = 10 * time.Minute

// SetOwnKioskStaffPIN sets or replaces the staff PIN of the signed-in account. The PIN only opens the staff area of
// an entrance kiosk; it signs in nowhere. Only a person whose PIN would open the staff area may set one, so a PIN
// never sits ready for a permission granted later without a fresh choice.
func (s *Service) SetOwnKioskStaffPIN(
	ctx context.Context,
	principal authorization.Principal,
	pin string,
	requestID *uuid.UUID,
) error {
	if !principal.HoldsMasterRole && !principal.Has(authorization.KioskStaffUnlock) {
		return apperror.PermissionDenied
	}
	if !authorization.MayUseKioskStaffPIN(principal) {
		return apperror.New(
			http.StatusForbidden,
			"kiosk_staff_privilege_subset",
			"A staff PIN needs kiosk_staff.unlock and every permission the kiosk staff area holds",
		)
	}
	if !principal.HasFreshAssurance(authorization.AssuranceNormal, freshMethodAuthentication, time.Now()) {
		return apperror.New(
			http.StatusForbidden,
			"fresh_authentication_required",
			"Fresh normal authentication is required",
		)
	}
	digest, err := security.KioskStaffPINDigest(s.config.PINPepper, pin)
	if err != nil {
		return validationError("pin must contain 6 to 12 digits")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	if _, err := queries.GetAccountForAuthentication(ctx, principal.AccountID); err != nil {
		return err
	}
	if err := queries.UpsertKioskStaffPIN(
		ctx, authdb.UpsertKioskStaffPINParams{AccountID: principal.AccountID, PinDigest: digest},
	); err != nil {
		return err
	}
	actor := principal.AccountID
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor,
		Action:         "account.kiosk_staff_pin_set",
		ResourceType:   "account",
		ResourceID:     &actor,
		RequestID:      requestID,
		ChangedFields:  []string{"kioskStaffPin"},
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// RemoveOwnKioskStaffPIN removes the staff PIN of the signed-in account. It only takes authority away, so it needs
// nothing beyond the session; removing a PIN that is not set changes nothing and writes no event.
func (s *Service) RemoveOwnKioskStaffPIN(
	ctx context.Context,
	principal authorization.Principal,
	requestID *uuid.UUID,
) error {
	if principal.AccountID == uuid.Nil {
		return apperror.Unauthenticated
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	removed, err := queries.DeleteKioskStaffPIN(ctx, principal.AccountID)
	if err != nil {
		return err
	}
	if removed == 0 {
		return nil
	}
	actor := principal.AccountID
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor,
		Action:         "account.kiosk_staff_pin_removed",
		ResourceType:   "account",
		ResourceID:     &actor,
		RequestID:      requestID,
		ChangedFields:  []string{"kioskStaffPin"},
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// KioskStaffPINSet reports whether an account has a staff PIN.
func (s *Service) KioskStaffPINSet(ctx context.Context, accountID uuid.UUID) (bool, error) {
	return authdb.New(s.pool).KioskStaffPINSet(ctx, accountID)
}
