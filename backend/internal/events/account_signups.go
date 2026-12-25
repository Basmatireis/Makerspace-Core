package events

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// The Account… methods serve a visitor signed in on the website. Such a principal has no permissions: it reaches only
// its own signups, and takes only what people without an account can take on the public page.

// maxPastAccountSignups bounds the past signups of AccountSignups.
const maxPastAccountSignups = 20

// AccountSignup is something the visitor signed up for: a registration, or a helper's place in a shift.
type AccountSignup struct {
	ID, EventID uuid.UUID
	// AttendanceID is set for a registration, RequirementID for a helper's place.
	AttendanceID, ShiftID, RequirementID *uuid.UUID
	// PublicID is nil while the event has no public page.
	PublicID             *string
	EventTitle           string
	EventTitleEn         *string
	Location, LocationEn *string
	EventColor           string
	EventStatus          EventStatus
	// Name is that of the programme item or shift; nil for the whole event.
	Name, NameEn, Position *string
	// StartsAt and EndsAt are nil while nothing public of the event has a time.
	StartsAt, EndsAt *time.Time
	// Cancelled: the event, programme item or shift does not take place.
	Cancelled bool
	CanCancel bool
}

// AccountSignups returns the principal's own signups: those not over yet, earliest first, and the last past ones,
// latest first.
func (s *Service) AccountSignups(
	ctx context.Context,
	principal authorization.Principal,
) (upcoming, past []AccountSignup, err error) {
	rows, err := eventsdb.New(s.pool).ListOwnEventSignups(
		ctx,
		eventsdb.ListOwnEventSignupsParams{PersonID: principal.PersonID},
	)
	if err != nil {
		return nil, nil, err
	}
	now := time.Now().UTC()
	for _, row := range rows {
		signup := accountSignupFromRow(row, now)
		switch {
		case !signup.over(now):
			upcoming = append(upcoming, signup)
		case len(past) < maxPastAccountSignups:
			past = append(past, signup)
		}
	}
	slices.Reverse(upcoming)
	return upcoming, past, nil
}

func (s *Service) accountSignup(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
) (AccountSignup, error) {
	rows, err := eventsdb.New(s.pool).ListOwnEventSignups(
		ctx,
		eventsdb.ListOwnEventSignupsParams{PersonID: principal.PersonID, SignupID: &id},
	)
	if err != nil {
		return AccountSignup{}, err
	}
	if len(rows) == 0 {
		return AccountSignup{}, apperror.NotFound
	}
	return accountSignupFromRow(rows[0], time.Now().UTC()), nil
}

func accountSignupFromRow(row eventsdb.ListOwnEventSignupsRow, now time.Time) AccountSignup {
	event, status := row.Event, EventStatus(row.Event.Status)
	signup := AccountSignup{
		ID: row.ID, EventID: event.ID, AttendanceID: row.AttendanceID, ShiftID: row.ShiftID, RequirementID: row.RequirementID,
		EventTitle: event.Name, Location: event.PublicLocation, LocationEn: event.PublicLocationEn,
		EventColor: displayColor(event.ID, event.Color), EventStatus: status,
		Name: optional.Trimmed(&row.ItemName), NameEn: optional.Trimmed(&row.ItemNameEn),
		Position:  optional.Trimmed(&row.PositionName),
		Cancelled: row.ItemCancelled || status == EventStatusCancelled,
	}
	if row.HasTimes {
		signup.StartsAt, signup.EndsAt = optional.Of(row.StartsAt.UTC()), optional.Of(row.EndsAt.UTC())
	}
	if event.PublicTitle != nil {
		signup.EventTitle, signup.EventTitleEn = *event.PublicTitle, event.PublicTitleEn
	}
	if event.IsPublic {
		signup.PublicID = &event.PublicID
	}
	if location := optional.Trimmed(&row.ItemLocation); location != nil {
		signup.Location, signup.LocationEn = location, optional.Trimmed(&row.ItemLocationEn)
	}
	signup.CanCancel = !status.Closed() && !signup.Cancelled && !signup.over(now)
	return signup
}

func (a AccountSignup) over(now time.Time) bool {
	return a.EventStatus == EventStatusCompleted || (a.EndsAt != nil && !a.EndsAt.After(now))
}

// AccountRegister registers the principal as an attendee with the name of their account.
func (s *Service) AccountRegister(
	ctx context.Context,
	principal authorization.Principal,
	publicID string,
	attendanceID uuid.UUID,
	requestID *uuid.UUID,
) (AccountSignup, error) {
	q := eventsdb.New(s.pool)
	event, err := publicEventRow(ctx, q, publicID)
	if err != nil {
		return AccountSignup{}, err
	}
	person, err := q.GetEventPerson(ctx, principal.PersonID)
	if errors.Is(err, pgx.ErrNoRows) {
		return AccountSignup{}, apperror.NotFound
	}
	if err != nil {
		return AccountSignup{}, err
	}
	attendee, err := s.createAttendee(ctx, &principal, event.ID, attendanceID, attendeeRecord{
		personID: &principal.PersonID, firstName: person.FirstName, lastName: person.LastName,
		source: AttendeeSourceMember, publicFlow: true,
	}, requestID)
	if err != nil {
		return AccountSignup{}, err
	}
	return s.accountSignup(ctx, principal, attendee.ID)
}

// AccountJoin takes a helper's place in a shift for the principal.
func (s *Service) AccountJoin(
	ctx context.Context,
	principal authorization.Principal,
	publicID string,
	shiftID, requirementID uuid.UUID,
	requestID *uuid.UUID,
) (AccountSignup, error) {
	event, err := publicEventRow(ctx, eventsdb.New(s.pool), publicID)
	if err != nil {
		return AccountSignup{}, err
	}
	assignment, err := s.join(ctx, principal, event.ID, shiftID, requirementID, true, requestID)
	if err != nil {
		return AccountSignup{}, err
	}
	return s.accountSignup(ctx, principal, assignment.AssignmentID)
}

// AccountCancel ends one of the principal's own signups; anyone else's is reported as missing.
func (s *Service) AccountCancel(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) error {
	signup, err := s.accountSignup(ctx, principal, id)
	if err != nil {
		return err
	}
	if !signup.CanCancel {
		return apperror.Conflicting("signup_closed", "This signup can no longer be cancelled")
	}
	if signup.RequirementID != nil {
		return s.leave(ctx, principal, signup.EventID, id, nil, requestID)
	}
	return s.cancelAttendee(ctx, principal, signup.EventID, id, true, requestID)
}

// publicEventRow is the event of a public page; like the page it needs a public title.
func publicEventRow(ctx context.Context, q *eventsdb.Queries, publicID string) (eventsdb.Event, error) {
	event, err := q.GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && event.PublicTitle == nil) {
		return eventsdb.Event{}, apperror.NotFound
	}
	return event, err
}
