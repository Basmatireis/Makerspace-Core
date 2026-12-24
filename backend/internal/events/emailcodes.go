package events

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// emailCodeTTL is how long a code that confirms an e-mail address for a signup stays valid.
	emailCodeTTL = 15 * time.Minute
	// emailCodeMaxAttempts wrong entries end a code.
	emailCodeMaxAttempts = 5
	emailCodeKind        = "event_signup_email"
)

// Mailer sends the e-mails of the events feature: the codes that confirm an address for a signup without an account.
type Mailer interface {
	Send(ctx context.Context, message mail.Message) error
}

// WithMailer sets how codes are mailed; without one, signups that need a confirmed address are unavailable.
func (s *Service) WithMailer(mailer Mailer) *Service {
	s.mailer = mailer
	return s
}

// RequestEmailCode mails a one-time code to an address, for a helper signup or a registration on the public page of
// an event without an account. It answers the same whether or not anything on the page takes such signups, so it
// tells nothing about the event beyond its public page.
func (s *Service) RequestEmailCode(ctx context.Context, publicID string, caller Caller, email string) error {
	display, normalized, err := security.NormalizeEmail(email)
	if err != nil {
		return apperror.Invalid("email is invalid")
	}
	if !s.limiter.allow(caller, publicID, &normalized) {
		return apperror.RateLimited("signup_rate_limited", "Too many signup attempts", signupRateWindow)
	}
	q := eventsdb.New(s.pool)
	event, err := q.GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && event.PublicTitle == nil) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if s.mailer == nil {
		return apperror.New(http.StatusServiceUnavailable, "mail_unavailable", "E-mail delivery is not available")
	}
	// Codes are only mailed while the page takes signups at all (helper signup switched on, or a registration open to
	// people without an account); otherwise the answer is the same, but nothing is sent.
	if !event.IsPublic || EventStatus(event.Status) != EventStatusConfirmed {
		return nil
	}
	if !event.PublicSignupEnabled {
		open, err := hasPublicRegistration(ctx, q, event.ID)
		if err != nil || !open {
			return err
		}
	}
	code, err := security.NewNumericCode()
	if err != nil {
		return err
	}
	if err = q.DeleteStaleEventEmailCodes(ctx); err != nil {
		return err
	}
	if err = q.CreateEventEmailCode(ctx, eventsdb.CreateEventEmailCodeParams{
		ID:              ids.New(),
		EventID:         event.ID,
		EmailNormalized: normalized,
		CodeDigest:      s.emailCodeDigest(event.ID, normalized, code),
		ExpiresAt:       time.Now().UTC().Add(emailCodeTTL),
	}); err != nil {
		return err
	}
	title := *event.PublicTitle
	if err = s.mailer.Send(ctx, mail.Message{
		To:      display,
		Subject: fmt.Sprintf("Your code for %s: %s", title, code),
		Text: fmt.Sprintf(
			"Enter this code on the page of %s to confirm your e-mail address:\n\n%s\n\n"+
				"The code is valid for %d minutes. If you did not ask for it, ignore this e-mail.\n",
			title, code, int(emailCodeTTL/time.Minute),
		),
	}); err != nil {
		return apperror.New(http.StatusServiceUnavailable, "mail_unavailable", "The code could not be sent")
	}
	return nil
}

func (s *Service) emailCodeDigest(eventID uuid.UUID, normalized, code string) []byte {
	return security.ChallengeDigest(s.cfg.ChallengeHMACKey, emailCodeKind+"\x00"+normalized, eventID, code)
}

// checkEmailCode confirms that the code is the latest valid one mailed to the address for the event and uses it up in
// the same transaction, so one code never confirms two signups. A wrong code counts against the code in its own
// transaction, so the count survives the failed request. It returns the code's ID for releaseEmailCode when the
// signup it confirmed fails after all.
func (s *Service) checkEmailCode(ctx context.Context, eventID uuid.UUID, normalized string, code *string) (uuid.UUID, error) {
	invalid := apperror.New(http.StatusUnprocessableEntity, "email_code_invalid", "The code is wrong or has expired")
	if code == nil || !security.IsNumericCode(strings.TrimSpace(*code)) {
		return uuid.Nil, invalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	row, err := q.GetLatestEventEmailCodeForUpdate(
		ctx,
		eventsdb.GetLatestEventEmailCodeForUpdateParams{EventID: eventID, EmailNormalized: normalized},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, invalid
	}
	if err != nil {
		return uuid.Nil, err
	}
	if row.Attempts >= emailCodeMaxAttempts {
		return uuid.Nil, invalid
	}
	expected := s.emailCodeDigest(eventID, normalized, strings.TrimSpace(*code))
	if subtle.ConstantTimeCompare(expected, row.CodeDigest) != 1 {
		if err = q.IncrementEventEmailCodeAttempts(ctx, row.ID); err != nil {
			return uuid.Nil, err
		}
		if err = tx.Commit(ctx); err != nil {
			return uuid.Nil, err
		}
		return uuid.Nil, invalid
	}
	if err = q.ConsumeEventEmailCode(ctx, row.ID); err != nil {
		return uuid.Nil, err
	}
	return row.ID, tx.Commit(ctx)
}

// releaseEmailCode makes a code usable again when the signup it confirmed was refused, so the person can retry
// without a new mail. The code keeps its expiry and attempts.
func (s *Service) releaseEmailCode(ctx context.Context, id uuid.UUID) {
	_ = eventsdb.New(s.pool).ReleaseEventEmailCode(ctx, id)
}

// hasPublicRegistration reports whether the event has a listed registration that people without an account may use.
func hasPublicRegistration(ctx context.Context, q *eventsdb.Queries, eventID uuid.UUID) (bool, error) {
	rows, err := q.ListEventAttendance(ctx, eventID)
	if err != nil {
		return false, err
	}
	for _, row := range rows {
		if row.IsPublic && PublicSignup(row.PublicSignup) != PublicSignupNone {
			return true, nil
		}
	}
	return false, nil
}
