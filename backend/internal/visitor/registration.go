package visitor

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	visitordb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitor/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	// EmailCodeTTL is how long a registration code stays valid.
	EmailCodeTTL = 10 * time.Minute
	// emailCodeMaxAttempts wrong entries end a code; the column check caps the counter at the same value.
	emailCodeMaxAttempts = 5
	// emailCodeDigestKind separates registration codes from account challenges under the same HMAC key.
	emailCodeDigestKind = "visitor_enrollment_email"
	// RegistrationCodeFailureBudget wrong registration codes for one address within RegistrationCodeFailureWindow,
	// across all kiosks and codes, refuse every further code for that address until the window has passed, as the
	// same budget does for an account's emailed codes.
	RegistrationCodeFailureBudget = 10
	// RegistrationCodeFailureWindow matches the 24-hour interval in the RegistrationCodeFailures query.
	RegistrationCodeFailureWindow = 24 * time.Hour
	// registrationCodeFailureAction keys the budget in auth_rate_limits; the address enters only as an HMAC digest.
	registrationCodeFailureAction = "visitor_registration_code_failure"
)

var errEmailVerificationRequired = apperror.New(
	http.StatusConflict,
	"email_verification_required",
	"Confirm the email address with the mailed code before completing enrollment",
)

// PrepareRegistration mails a registration code to an address that is no account's login email, for the kiosk where
// it was typed. The kiosk must still take visitor registrations and the address must be able to receive mail on the
// internet; otherwise nothing is sent. There is one pending registration per kiosk and address: a new request
// replaces its code. It runs after the kiosk was answered, so it returns errors only for the log.
func (s *Service) PrepareRegistration(
	ctx context.Context,
	deviceID uuid.UUID,
	display, normalized string,
	requestID *uuid.UUID,
) error {
	if _, _, err := security.NormalizeMailboxEmail(normalized); err != nil || s.notifier == nil {
		return nil //nolint:nilerr // an address that cannot be registered silently gets nothing
	}
	code, err := security.NewNumericCode()
	if err != nil {
		return err
	}
	expiresAt := time.Now().UTC().Add(EmailCodeTTL)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := visitordb.New(tx)
	allowed, err := queries.IsDeviceTypeAllowed(ctx, deviceID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (allowed == nil || !*allowed)) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := queries.LockRegistrationAddress(ctx, visitordb.LockRegistrationAddressParams{
		ManagedDeviceID: deviceID.String(), EmailNormalized: normalized,
	}); err != nil {
		return err
	}
	// Any login email, also a disabled identity's, is an account: that person checks in instead.
	if taken, err := queries.LoginEmailTaken(ctx, normalized); err != nil || taken {
		return err
	}
	codeExpiry := pgtype.Timestamptz{Time: expiresAt, Valid: true}
	var contextID uuid.UUID
	pending, err := queries.GetPendingRegistrationForUpdate(ctx, visitordb.GetPendingRegistrationForUpdateParams{
		ManagedDeviceID: deviceID, EmailNormalized: normalized,
	})
	switch {
	case err == nil:
		contextID = pending.ID
		if err := queries.ReplaceRegistrationCode(ctx, visitordb.ReplaceRegistrationCodeParams{
			ID: contextID, EmailDisplay: &display, EmailCodeExpiresAt: codeExpiry,
			EmailCodeDigest: security.ChallengeDigest(s.config.ChallengeHMACKey, emailCodeDigestKind, contextID, code),
		}); err != nil {
			return err
		}
	case errors.Is(err, pgx.ErrNoRows):
		contextID = ids.New()
		// Nobody holds these tokens; confirming the code replaces both before the context can be used.
		_, tokenDigest, err := security.NewOpaqueToken()
		if err != nil {
			return err
		}
		_, csrfDigest, err := security.NewOpaqueToken()
		if err != nil {
			return err
		}
		if err := queries.CreatePreparedRegistration(ctx, visitordb.CreatePreparedRegistrationParams{
			ID: contextID, ManagedDeviceID: deviceID, TokenDigest: tokenDigest, CsrfDigest: csrfDigest,
			ExpiresAt: expiresAt, EmailDisplay: &display, EmailNormalized: &normalized, EmailCodeExpiresAt: codeExpiry,
			EmailCodeDigest: security.ChallengeDigest(s.config.ChallengeHMACKey, emailCodeDigestKind, contextID, code),
		}); err != nil {
			return err
		}
	default:
		return err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		Action: "visitor_enrollment.email_code_sent", ResourceType: "visitor_enrollment_context",
		ResourceID: &contextID, RequestID: requestID,
	}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	deliveryErr := s.notifier.SendRegistrationEmailCode(ctx, display, code, expiresAt)
	if deliveryErr == nil {
		return nil
	}
	// Nobody received this code; withdraw it unless a newer one replaced it meanwhile.
	_ = visitordb.New(s.pool).ClearEnrollmentEmailCode(
		context.WithoutCancel(ctx),
		visitordb.ClearEnrollmentEmailCodeParams{
			ID:              contextID,
			EmailCodeDigest: security.ChallengeDigest(s.config.ChallengeHMACKey, emailCodeDigestKind, contextID, code),
		},
	)
	if !errors.Is(deliveryErr, mailservice.ErrDisabled) {
		slog.WarnContext(ctx, "registration email code delivery failed", "enrollment_context_id", contextID.String())
	}
	return nil
}

// StartRegistration confirms a registration code prepared at this kiosk. On success the address counts as verified
// and the context gets fresh context and CSRF tokens (the prepared ones were never handed out), the normal enrollment
// lifetime and the Lab Rules version in effect now. A wrong code counts against the code; five end it. Wrong codes
// also count against the address: RegistrationCodeFailureBudget of them within RegistrationCodeFailureWindow refuse
// every code for it, the right one included. Every reason the code cannot be used answers invalid credentials, as a
// wrong check-in code does.
func (s *Service) StartRegistration(
	ctx context.Context,
	deviceID uuid.UUID,
	email, code string,
	requestID *uuid.UUID,
) (attendance.Registration, error) {
	_, normalized, err := security.NormalizeEmail(email)
	if err != nil {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	code = strings.TrimSpace(code)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return attendance.Registration{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := visitordb.New(tx)
	pending, err := queries.GetPendingRegistrationForUpdate(ctx, visitordb.GetPendingRegistrationForUpdateParams{
		ManagedDeviceID: deviceID, EmailNormalized: normalized,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	if err != nil {
		return attendance.Registration{}, err
	}
	if pending.EmailCodeDigest == nil || !pending.EmailCodeExpiresAt.Valid ||
		!pending.EmailCodeExpiresAt.Time.After(time.Now().UTC()) || pending.EmailCodeAttempts >= emailCodeMaxAttempts {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	budgetKey := s.registrationBudgetKey(normalized)
	failures, err := queries.RegistrationCodeFailures(ctx, visitordb.RegistrationCodeFailuresParams{
		Action: registrationCodeFailureAction, KeyDigest: budgetKey,
	})
	if err != nil {
		return attendance.Registration{}, err
	}
	if failures >= RegistrationCodeFailureBudget {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	want := security.ChallengeDigest(s.config.ChallengeHMACKey, emailCodeDigestKind, pending.ID, code)
	if !security.IsNumericCode(code) || !hmac.Equal(want, pending.EmailCodeDigest) {
		if err := queries.RecordEnrollmentEmailCodeFailure(ctx, pending.ID); err != nil {
			return attendance.Registration{}, err
		}
		if err := queries.RecordRegistrationCodeFailure(ctx, visitordb.RecordRegistrationCodeFailureParams{
			Action: registrationCodeFailureAction, KeyDigest: budgetKey,
		}); err != nil {
			return attendance.Registration{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return attendance.Registration{}, err
		}
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	// The address may have become a login email since the code was mailed; that person checks in instead.
	if taken, err := queries.LoginEmailTaken(ctx, normalized); err != nil {
		return attendance.Registration{}, err
	} else if taken {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	token, tokenDigest, err := security.NewOpaqueToken()
	if err != nil {
		return attendance.Registration{}, err
	}
	csrf, csrfDigest, err := security.NewOpaqueToken()
	if err != nil {
		return attendance.Registration{}, err
	}
	expiresAt := time.Now().UTC().Add(enrollmentTTL)
	started, err := queries.StartRegistration(ctx, visitordb.StartRegistrationParams{
		ID: pending.ID, TokenDigest: tokenDigest, CsrfDigest: csrfDigest, ExpiresAt: expiresAt,
	})
	if err != nil {
		return attendance.Registration{}, err
	}
	if started != 1 {
		return attendance.Registration{}, apperror.InvalidCredentials
	}
	if err := audit.Write(ctx, tx, audit.Event{
		Action: "visitor_enrollment.email_verified", ResourceType: "visitor_enrollment_context",
		ResourceID: &pending.ID, RequestID: requestID,
	}); err != nil {
		return attendance.Registration{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return attendance.Registration{}, err
	}
	return attendance.Registration{ContextToken: token, CSRFToken: csrf, ExpiresAt: expiresAt}, nil
}

// registrationBudgetKey is the HMAC digest that stands for a normalized address in the wrong-code budget.
func (s *Service) registrationBudgetKey(normalized string) []byte {
	mac := hmac.New(sha256.New, s.config.ChallengeHMACKey)
	_, _ = io.WriteString(mac, registrationCodeFailureAction)
	_, _ = mac.Write([]byte{0})
	_, _ = io.WriteString(mac, normalized)
	return mac.Sum(nil)
}

func errIdentifierExists() error {
	return apperror.New(
		http.StatusConflict,
		"authentication_identifier_exists",
		"This email address already belongs to an Account; check in instead",
	)
}
