package auth

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// RememberedSessionLifetime ends a session that stays signed in however often it is used.
const RememberedSessionLifetime = 90 * 24 * time.Hour

type deviceLabelContextKey struct{}

// WithDeviceLabel names the browser and system of the request in the application's own words, so that a person
// recognizes the sessions of their account. The raw User-Agent never enters auth.
func WithDeviceLabel(ctx context.Context, label *string) context.Context {
	return context.WithValue(ctx, deviceLabelContextKey{}, label)
}

func deviceLabelFromContext(ctx context.Context) *string {
	value, _ := ctx.Value(deviceLabelContextKey{}).(*string)
	return value
}

// Device is a browser an account is signed in with, or one that only still shows its push notifications.
type Device struct {
	ID         uuid.UUID
	Name       *string
	SignedIn   bool
	Current    bool
	Remembered bool
	Push       bool
	SignedInAt time.Time
	LastUsedAt time.Time
}

// SharedDevice refuses what belongs on a person's own device only.
func SharedDevice() error {
	return apperror.Conflicting("shared_device", "This is a shared device of the makerspace. Use your own phone or computer.")
}

// RememberedDays is how many days after the last use a person can stay signed in on their own device, as the default
// session policy says; nil when it is not offered.
func (s *Service) RememberedDays(ctx context.Context) (*int32, error) {
	days, err := authdb.New(s.pool).GetRememberedDays(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return days, err
}

// RememberSession keeps the caller's session on this device for longer. It asks for a recent sign-in, so that nobody
// turns a session left open for a moment into one that lasts for months.
func (s *Service) RememberSession(
	ctx context.Context,
	principal authorization.Principal,
	requestID *uuid.UUID,
) (Session, error) {
	if managedDeviceFromContext(ctx) != nil {
		return Session{}, SharedDevice()
	}
	if err := requireFreshAuthentication(principal, authorization.AssuranceNormal); err != nil {
		return Session{}, err
	}
	days, err := s.RememberedDays(ctx)
	if err != nil {
		return Session{}, err
	}
	if days == nil {
		return Session{}, apperror.Conflicting("stay_signed_in_off", "Staying signed in is not offered here.")
	}
	var session Session
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		row, err := authdb.New(tx).RememberSession(ctx, authdb.RememberSessionParams{
			ID: principal.SessionID, IdleTimeoutSeconds: *days * int32(24*time.Hour/time.Second),
			AbsoluteExpiresAt: time.Now().UTC().Add(RememberedSessionLifetime),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperror.Unauthenticated
		}
		if err != nil {
			return err
		}
		session = Session{ID: principal.SessionID, IdleExpiresAt: row.IdleExpiresAt,
			AbsoluteExpiry: row.AbsoluteExpiresAt, PostSessionDestination: row.PostSessionDestination}
		return audit.Write(ctx, tx, audit.Event{
			ActorAccountID: &principal.AccountID, Action: "auth.session_remembered", ResourceType: "session",
			ResourceID: &principal.SessionID, RequestID: requestID,
		})
	})
	return session, err
}

// OwnDevices lists where the caller is signed in, most recently used first.
func (s *Service) OwnDevices(ctx context.Context, principal authorization.Principal) ([]Device, error) {
	rows, err := authdb.New(s.pool).ListOwnDevices(ctx, principal.AccountID)
	if err != nil {
		return nil, err
	}
	devices := make([]Device, 0, len(rows))
	for _, row := range rows {
		name := row.DeviceLabel
		if row.ManagedDeviceName != nil {
			name = row.ManagedDeviceName
		}
		devices = append(devices, Device{
			ID: row.ID, Name: name, SignedIn: row.SignedIn, Current: row.ID == principal.SessionID,
			Remembered: row.Remembered, Push: row.Push, SignedInAt: row.CreatedAt, LastUsedAt: row.LastSeenAt,
		})
	}
	return devices, nil
}

// RemoveOwnDevice ends one of the caller's other sessions, which takes its push notifications along, or the push
// notifications of a browser whose session had expired.
func (s *Service) RemoveOwnDevice(
	ctx context.Context,
	principal authorization.Principal,
	deviceID uuid.UUID,
	requestID *uuid.UUID,
) error {
	if deviceID == principal.SessionID {
		return apperror.Conflicting("current_session", "This is the device you are using. Sign out instead.")
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		queries := authdb.New(tx)
		resource := "session"
		removed, err := queries.RevokeOwnSession(ctx, authdb.RevokeOwnSessionParams{
			ID: deviceID, AccountID: principal.AccountID,
		})
		if err != nil {
			return err
		}
		if removed == 0 {
			resource = "push_subscription"
			if removed, err = queries.DeleteOwnPushSubscription(ctx, authdb.DeleteOwnPushSubscriptionParams{
				ID: deviceID, AccountID: principal.AccountID,
			}); err != nil {
				return err
			}
		}
		if removed == 0 {
			return apperror.NotFound
		}
		return audit.Write(ctx, tx, audit.Event{
			ActorAccountID: &principal.AccountID, Action: "auth.device_removed", ResourceType: resource,
			ResourceID: &deviceID, RequestID: requestID,
		})
	})
}
