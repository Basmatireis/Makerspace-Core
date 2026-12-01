package manageddevices

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	manageddevicesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// The unlocked staff area of a kiosk ends StaffUnlockIdleTimeout after its last use, and at the latest
// StaffUnlockAbsoluteLifetime after the unlock. The kiosk asks "Are you still there?" well before the idle timeout.
const (
	StaffUnlockIdleTimeout      = 120 * time.Second
	StaffUnlockAbsoluteLifetime = 30 * time.Minute

	// At most staffUnlockAttemptsPerWindow PIN attempts per kiosk in staffUnlockAttemptWindow pass the in-memory
	// limit; a right PIN starts over. The persistent back-off in pin_login_throttles applies on top.
	staffUnlockAttemptsPerWindow = 5
	staffUnlockAttemptWindow     = 15 * time.Minute
	// staffPINMaxBackoff is the longest persistent back-off (RecordKioskStaffPINFailure).
	staffPINMaxBackoff = 5 * time.Minute

	staffThrottleDimension = "kiosk_staff_device"
)

// StaffUnlock is a new unlock of a kiosk's staff area. Token is the opaque value for the kiosk's cookie; only its
// digest is stored.
type StaffUnlock struct {
	Token     string
	ExpiresAt time.Time
}

// StaffSession is a live unlock of a kiosk's staff area and the principal its operations run as.
type StaffSession struct {
	UnlockID  uuid.UUID
	ExpiresAt time.Time
	Principal authorization.Principal
}

func notAKiosk() error {
	return apperror.New(
		http.StatusForbidden,
		"device_not_kiosk",
		"This managed device is not configured as an entrance kiosk",
	)
}

func staffToolsDisabled() error {
	return apperror.New(
		http.StatusForbidden,
		"kiosk_staff_disabled",
		"Staff tools are not enabled on this kiosk",
	)
}

func staffLocked() error {
	return apperror.New(http.StatusUnauthorized, "kiosk_staff_locked", "Unlock the staff area with the kiosk's staff PIN")
}

func staffPINInvalid() error {
	return apperror.New(http.StatusUnauthorized, "kiosk_staff_pin_invalid", "The staff PIN is not correct")
}

func staffPINRateLimited(retryAfter time.Duration) error {
	return apperror.RateLimited("login_rate_limited", "Too many wrong PINs; try again later", retryAfter)
}

// hashStaffPIN validates and hashes a new staff PIN. It returns nil for no change and for a removed PIN.
func (s *Service) hashStaffPIN(change *StaffPINChange) (*string, error) {
	if change == nil || change.Clear {
		return nil, nil
	}
	if err := security.ValidatePIN(change.PIN); err != nil {
		return nil, apperror.InvalidField("staffPin must contain 6 to 12 digits")
	}
	hash, err := security.HashPIN(s.pinPepper, change.PIN)
	if err != nil {
		return nil, err
	}
	return &hash, nil
}

type staffToolsState struct {
	enabled    bool
	pinHash    *string
	pinChanged bool
}

// nextStaffTools applies a settings update to the stored staff tools of a device. Staff tools need a PIN and a
// kiosk: asking for them without either is refused, and a device that stops being a kiosk loses them.
func nextStaffTools(
	current manageddevicesdb.ManagedDevice,
	settings DeviceSettings,
	newPINHash *string,
) (staffToolsState, error) {
	state := staffToolsState{enabled: current.StaffToolsEnabled, pinHash: current.StaffPinHash}
	if settings.StaffPIN != nil {
		// Removing a PIN that does not exist changes nothing.
		state.pinChanged = !settings.StaffPIN.Clear || current.StaffPinHash != nil
		state.pinHash = newPINHash
	}
	if settings.StaffToolsEnabled != nil {
		state.enabled = *settings.StaffToolsEnabled
		if state.enabled && !settings.KioskEnabled {
			return staffToolsState{}, apperror.New(
				http.StatusUnprocessableEntity,
				"kiosk_staff_requires_kiosk",
				"Staff tools are available only on an entrance kiosk",
			)
		}
	} else if !settings.KioskEnabled {
		state.enabled = false
	}
	if state.enabled && state.pinHash == nil {
		return staffToolsState{}, apperror.New(
			http.StatusUnprocessableEntity,
			"kiosk_staff_pin_required",
			"Set a staff PIN before enabling staff tools",
		)
	}
	return state, nil
}

// authorizeStaffToolsGrant applies the privilege-subset rule to staff tools: whoever switches them on, or sets or
// changes the PIN that unlocks them, hands the kiosk's staff area every permission in
// authorization.KioskStaffPermissions, so they must be master or hold all of them. Switching staff tools off and
// removing the PIN only take authority away and need nothing beyond managed_devices.manage.
func authorizeStaffToolsGrant(
	principal authorization.Principal,
	current manageddevicesdb.ManagedDevice,
	settings DeviceSettings,
	next staffToolsState,
) error {
	enabling := next.enabled && !current.StaffToolsEnabled
	settingPIN := settings.StaffPIN != nil && !settings.StaffPIN.Clear
	if (!enabling && !settingPIN) || principal.Master {
		return nil
	}
	for _, permission := range authorization.KioskStaffPermissions() {
		if !principal.Has(permission) {
			return apperror.New(
				http.StatusForbidden,
				"kiosk_staff_privilege_subset",
				"Enabling kiosk staff tools or setting their PIN needs every permission the staff area holds",
			)
		}
	}
	return nil
}

// staffThrottleKey keys the persistent PIN back-off of one kiosk; like the sign-in throttle keys it is an HMAC, so
// the table names no device in clear.
func (s *Service) staffThrottleKey(deviceID uuid.UUID) []byte {
	mac := hmac.New(sha256.New, s.pinPepper)
	_, _ = io.WriteString(mac, staffThrottleDimension)
	_, _ = mac.Write([]byte{0})
	_, _ = io.WriteString(mac, deviceID.String())
	return mac.Sum(nil)
}

// UnlockStaff checks the staff PIN of a kiosk and, when it is right, opens its staff area. presentedToken is the
// unlock the kiosk still holds, if any; it is replaced.
func (s *Service) UnlockStaff(
	ctx context.Context,
	device DeviceContext,
	pin, presentedToken string,
	requestID *uuid.UUID,
) (StaffUnlock, error) {
	if !device.KioskEnabled {
		return StaffUnlock{}, notAKiosk()
	}
	q := manageddevicesdb.New(s.pool)
	stored, err := q.GetKioskStaffSettings(ctx, device.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return StaffUnlock{}, apperror.Unauthenticated
	}
	if err != nil {
		return StaffUnlock{}, err
	}
	if !stored.StaffToolsEnabled || stored.StaffPinHash == nil {
		return StaffUnlock{}, staffToolsDisabled()
	}
	throttleKey := s.staffThrottleKey(device.ID)
	blocked, err := q.KioskStaffPINThrottleBlocked(ctx, throttleKey)
	if err != nil {
		return StaffUnlock{}, err
	}
	if blocked {
		return StaffUnlock{}, staffPINRateLimited(staffPINMaxBackoff)
	}
	// The in-memory limit is atomic, so parallel guesses cannot all pass before the first failure is recorded.
	limitKey := device.ID.String()
	if !s.staffUnlocks.Take(limitKey, s.now()) {
		return StaffUnlock{}, staffPINRateLimited(staffUnlockAttemptWindow)
	}

	// The slow hash runs before the transaction and without any lock.
	if !security.VerifyPIN(s.pinPepper, *stored.StaffPinHash, pin) {
		if err := q.RecordKioskStaffPINFailure(ctx, throttleKey); err != nil {
			return StaffUnlock{}, err
		}
		deviceID := device.ID
		if err := audit.Write(ctx, s.pool, audit.Event{
			ActorType:     audit.ActorDevice,
			ActorDeviceID: &deviceID,
			Action:        "kiosk_staff.unlock_failed",
			ResourceType:  "managed_device",
			ResourceID:    &deviceID,
			RequestID:     requestID,
		}); err != nil {
			return StaffUnlock{}, err
		}
		return StaffUnlock{}, staffPINInvalid()
	}

	token, digest, err := security.NewOpaqueToken()
	if err != nil {
		return StaffUnlock{}, err
	}
	now := s.now().UTC()
	absolute := now.Add(StaffUnlockAbsoluteLifetime)
	expires := now.Add(StaffUnlockIdleTimeout)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return StaffUnlock{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	txq := manageddevicesdb.New(tx)
	locked, err := txq.GetKioskStaffSettingsForUpdate(ctx, device.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return StaffUnlock{}, apperror.Unauthenticated
	}
	if err != nil {
		return StaffUnlock{}, err
	}
	// The PIN or the switch may have changed between the check and the lock.
	if !locked.TerminalEnabled || !locked.StaffToolsEnabled || locked.StaffPinHash == nil ||
		*locked.StaffPinHash != *stored.StaffPinHash {
		return StaffUnlock{}, staffToolsDisabled()
	}
	if _, err = txq.DeleteExpiredKioskStaffUnlocks(ctx, now); err != nil {
		return StaffUnlock{}, err
	}
	if presentedToken != "" {
		if _, err = txq.DeleteKioskStaffUnlock(ctx, manageddevicesdb.DeleteKioskStaffUnlockParams{
			TokenDigest: security.DigestToken(presentedToken), ManagedDeviceID: device.ID,
		}); err != nil {
			return StaffUnlock{}, err
		}
	}
	row, err := txq.CreateKioskStaffUnlock(ctx, manageddevicesdb.CreateKioskStaffUnlockParams{
		ID:                ids.New(),
		ManagedDeviceID:   device.ID,
		TokenDigest:       digest,
		CreatedAt:         now,
		ExpiresAt:         expires,
		AbsoluteExpiresAt: absolute,
	})
	if err != nil {
		return StaffUnlock{}, databaseError(err)
	}
	deviceID := device.ID
	if err = audit.Write(ctx, tx, audit.Event{
		ActorType:     audit.ActorDevice,
		ActorDeviceID: &deviceID,
		Action:        "kiosk_staff.unlocked",
		ResourceType:  "managed_device",
		ResourceID:    &deviceID,
		RequestID:     requestID,
	}); err != nil {
		return StaffUnlock{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return StaffUnlock{}, err
	}
	_ = q.ClearKioskStaffPINThrottle(ctx, throttleKey)
	s.staffUnlocks.Reset(limitKey)
	return StaffUnlock{Token: token, ExpiresAt: row.ExpiresAt.UTC()}, nil
}

// AuthenticateStaff is the guard of every operation in a kiosk's staff area: the request must carry the credential
// of a kiosk with staff tools and a live unlock of that same kiosk. Each use extends the unlock by the idle timeout,
// never past its absolute end. The result's principal is the device with exactly the kiosk staff permissions.
func (s *Service) AuthenticateStaff(ctx context.Context, device DeviceContext, token string) (StaffSession, error) {
	if !device.KioskEnabled {
		return StaffSession{}, notAKiosk()
	}
	if !device.StaffToolsEnabled {
		return StaffSession{}, staffToolsDisabled()
	}
	if decoded, err := base64.RawURLEncoding.DecodeString(token); err != nil || len(decoded) != 32 {
		return StaffSession{}, staffLocked()
	}
	now := s.now().UTC()
	row, err := manageddevicesdb.New(s.pool).TouchKioskStaffUnlock(ctx, manageddevicesdb.TouchKioskStaffUnlockParams{
		Now:             now,
		IdleExpiresAt:   now.Add(StaffUnlockIdleTimeout),
		TokenDigest:     security.DigestToken(token),
		ManagedDeviceID: device.ID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return StaffSession{}, staffLocked()
	}
	if err != nil {
		return StaffSession{}, err
	}
	return StaffSession{
		UnlockID:  row.ID,
		ExpiresAt: row.ExpiresAt.UTC(),
		Principal: authorization.KioskStaffPrincipal(authorization.ManagedDevice{
			ID:             device.ID,
			Name:           device.Name,
			DeviceTypeID:   device.DeviceTypeID,
			DeviceTypeName: device.DeviceTypeName,
			ExpiresAt:      device.ExpiresAt,
		}),
	}, nil
}

// LockStaff ends the kiosk's unlock named by token, if it belongs to this device. Locking twice, or without an
// unlock, is not an error.
func (s *Service) LockStaff(ctx context.Context, device DeviceContext, token string, requestID *uuid.UUID) error {
	if token == "" {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	deleted, err := manageddevicesdb.New(tx).DeleteKioskStaffUnlock(ctx, manageddevicesdb.DeleteKioskStaffUnlockParams{
		TokenDigest: security.DigestToken(token), ManagedDeviceID: device.ID,
	})
	if err != nil {
		return err
	}
	now := s.now().UTC()
	live := false
	for _, row := range deleted {
		live = live || row.ExpiresAt.After(now)
	}
	if !live {
		return tx.Commit(ctx)
	}
	deviceID := device.ID
	if err = audit.Write(ctx, tx, audit.Event{
		ActorType:     audit.ActorDevice,
		ActorDeviceID: &deviceID,
		Action:        "kiosk_staff.locked",
		ResourceType:  "managed_device",
		ResourceID:    &deviceID,
		RequestID:     requestID,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// DeleteExpiredStaffUnlocks removes the unlocks whose idle or absolute time ran out; the periodic maintenance calls it
// so that ended unlocks do not wait for the kiosk's next unlock.
func (s *Service) DeleteExpiredStaffUnlocks(ctx context.Context) (int64, error) {
	return manageddevicesdb.New(s.pool).DeleteExpiredKioskStaffUnlocks(ctx, s.now().UTC())
}
