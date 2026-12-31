package events

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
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

// Mailer sends the e-mails of the events feature to people without an account: codes and signup confirmations.
type Mailer interface {
	SendMail(ctx context.Context, to string, mail notifications.Mail) error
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
	title := caller.Language.text(event.PublicTitle, event.PublicTitleEn)
	if err = s.mailer.SendMail(ctx, display, emailCodeMail(caller.Language, title, displayColor(event.ID, event.Color), code)); err != nil {
		return apperror.New(http.StatusServiceUnavailable, "mail_unavailable", "The code could not be sent")
	}
	return nil
}

func (s *Service) emailCodeDigest(eventID uuid.UUID, normalized, code string) []byte {
	return security.ChallengeDigest(s.cfg.ChallengeHMACKey, emailCodeKind+"\x00"+normalized, eventID, code)
}

// Accounts signs visitors in on the website; it is the auth service.
type Accounts interface {
	LoginWithConfirmedEmail(ctx context.Context, tx pgx.Tx, normalized string, requestID *uuid.UUID) (*auth.WebsiteLogin, error)
	RecordConfirmationFailure(ctx context.Context, tx pgx.Tx, normalized string, requestID *uuid.UUID) error
}

// WithAccounts connects the accounts that codes can sign in; without them every signup is one without an account.
func (s *Service) WithAccounts(accounts Accounts) *Service {
	s.accounts = accounts
	return s
}

// SignInWithEmailCode signs the visitor in on the website when the address that the code confirms is the login email
// of an account. Signups for this event made with the address but without an account then belong to the account, so
// that nobody takes a second place. Without such an account it returns nil and the code stays valid.
func (s *Service) SignInWithEmailCode(
	ctx context.Context,
	publicID string,
	caller Caller,
	email, code string,
	requestID *uuid.UUID,
) (*auth.Session, error) {
	_, normalized, err := security.NormalizeEmail(email)
	if err != nil {
		return nil, apperror.Invalid("email is invalid")
	}
	// Counted apart from the signups: one signup without an account asks here first.
	if !s.limiter.allow(caller, "sign-in\x00"+publicID, &normalized) {
		return nil, apperror.RateLimited("signup_rate_limited", "Too many signup attempts", signupRateWindow)
	}
	event, err := publicEventRow(ctx, eventsdb.New(s.pool), publicID)
	if err != nil {
		return nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	// The Event lock comes first, as in every signup.
	if event, err = q.GetEventForUpdate(ctx, event.ID); err != nil {
		return nil, err
	}
	if _, err = s.useEmailCode(ctx, tx, event.ID, normalized, &code, requestID); err != nil || s.accounts == nil {
		return nil, err
	}
	login, err := s.accounts.LoginWithConfirmedEmail(ctx, tx, normalized, requestID)
	if err != nil || login == nil {
		return nil, err
	}
	if !EventStatus(event.Status).Closed() {
		if err = linkSignups(ctx, tx, event.ID, login.PersonID, normalized, requestID); err != nil {
			return nil, err
		}
	}
	return &login.Session, tx.Commit(ctx)
}

// linkSignups gives the person the active signups for the event that were made with their address, but without an
// account. A place the person holds twice stays as it is. The names stay as entered and the private links keep working.
func linkSignups(
	ctx context.Context,
	tx pgx.Tx,
	eventID, personID uuid.UUID,
	normalized string,
	requestID *uuid.UUID,
) error {
	q := eventsdb.New(tx)
	if _, err := q.LockPersonForEventAssignment(ctx, personID); err != nil {
		return databaseError(err)
	}
	attendees, err := q.LinkEventAttendeesToPerson(ctx, eventsdb.LinkEventAttendeesToPersonParams{
		PersonID: personID, EventID: eventID, EmailNormalized: normalized,
	})
	if err != nil {
		return databaseError(err)
	}
	assignments, err := q.LinkEventAssignmentsToPerson(ctx, eventsdb.LinkEventAssignmentsToPersonParams{
		PersonID: personID, EventID: eventID, EmailNormalized: normalized,
	})
	if err != nil {
		return databaseError(err)
	}
	for resource, linked := range map[string][]uuid.UUID{"event_attendee": attendees, "event_assignment": assignments} {
		for _, id := range linked {
			if err := eventAudit(ctx, tx, nil, resource+".linked", resource, id, requestID, []string{"personId"},
				map[string]any{"eventId": eventID.String()}); err != nil {
				return err
			}
		}
	}
	return nil
}

// checkEmailCode confirms that the code is the latest valid one mailed to the address for the event and uses it up in
// the same transaction, so one code never confirms two signups. A wrong code counts against the code in its own
// transaction, so the count survives the failed request. It returns the code's ID for releaseEmailCode when the
// signup it confirmed fails after all.
func (s *Service) checkEmailCode(
	ctx context.Context,
	eventID uuid.UUID,
	normalized string,
	code *string,
	requestID *uuid.UUID,
) (uuid.UUID, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	id, err := s.useEmailCode(ctx, tx, eventID, normalized, code, requestID)
	if err != nil {
		return uuid.Nil, err
	}
	return id, tx.Commit(ctx)
}

// useEmailCode is checkEmailCode inside tx. A wrong code is counted and committed here, so the caller's transaction is
// finished in that case.
func (s *Service) useEmailCode(
	ctx context.Context,
	tx pgx.Tx,
	eventID uuid.UUID,
	normalized string,
	code *string,
	requestID *uuid.UUID,
) (uuid.UUID, error) {
	invalid := apperror.New(http.StatusUnprocessableEntity, "email_code_invalid", "The code is wrong or has expired")
	if code == nil || !security.IsNumericCode(strings.TrimSpace(*code)) {
		return uuid.Nil, invalid
	}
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
		// Also a signup without an account may be a guess at the code of somebody who has one.
		if s.accounts != nil {
			if err = s.accounts.RecordConfirmationFailure(ctx, tx, normalized, requestID); err != nil {
				return uuid.Nil, err
			}
		}
		if err = tx.Commit(ctx); err != nil {
			return uuid.Nil, err
		}
		return uuid.Nil, invalid
	}
	if err = q.ConsumeEventEmailCode(ctx, row.ID); err != nil {
		return uuid.Nil, err
	}
	return row.ID, nil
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
