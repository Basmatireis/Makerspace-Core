package events

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// AttendeeSource says how an attendee was registered.
type AttendeeSource string

const (
	AttendeeSourceMember     AttendeeSource = "member"
	AttendeeSourcePublic     AttendeeSource = "public"
	AttendeeSourceStaffEntry AttendeeSource = "staff_entry"
)

// MaxAttendanceCapacity bounds the places of one registration.
const MaxAttendanceCapacity = 100000

// Training names a training a registration or a position requires.
type Training struct {
	ID   uuid.UUID
	Name string
}

// Attendance is the registration of attendees (not helpers) for a whole event, one programme item (session) or one
// shift. Members register in the app; on the public page people register without an account when PublicSignup
// allows it.
type Attendance struct {
	ID, EventID       uuid.UUID
	SessionID         *uuid.UUID
	ShiftID           *uuid.UUID
	Capacity          *int
	EligibilityMode   EligibilityMode
	Roles             []Role
	Trainings         []Training
	PublicSignup      PublicSignup
	IsPublic          bool
	AttendeeCount     int
	Version           int64
	CreatedAt         time.Time
	UpdatedAt         time.Time
	OwnAttendeeID     *uuid.UUID
	OwnAttendeeVer    int64
	MissingRoles      bool
	MissingTrainings  []string
	Attendees         []Attendee
	AttendeesIncluded bool
	// Invitation is the principal's answer to an invitation to this registration; nil without one. An invitation
	// stands in for the role and training rules, so MissingRoles and MissingTrainings are empty then.
	Invitation *InvitationResponse
}

type AttendanceInput struct {
	SessionID, ShiftID *uuid.UUID
	Capacity           *int
	EligibilityMode    EligibilityMode
	RoleIDs            []uuid.UUID
	TrainingIDs        []uuid.UUID
	PublicSignup       PublicSignup
	IsPublic           bool
}

// Attendee is one registration. Names are shown to people who may see helper names, the e-mail address only to people
// who may see helper contact details.
type Attendee struct {
	ID, EventID, AttendanceID uuid.UUID
	PersonID                  *uuid.UUID
	FirstName, LastName       *string
	Email                     *string
	IsAnonymous               bool
	Source                    AttendeeSource
	Version                   int64
	CreatedAt                 time.Time
}

// AttendeeInput adds an attendee by an organizer: a person, or a name with an e-mail address.
type AttendeeInput struct {
	PersonID            *uuid.UUID
	FirstName, LastName string
	Email               *string
}

// PublicRegistrationInput registers on the public page: a name with a confirmed e-mail address, or anonymously.
type PublicRegistrationInput struct {
	FirstName, LastName string
	Email               *string
	EmailCode           *string
	Anonymous           bool
}

type PublicRegistrationResult struct {
	Attendee      Attendee
	ManagementURL *string
	// ConfirmationSent is whether ManagementURL was also mailed.
	ConfirmationSent bool
}

// PublicAttendance is what the public page shows about a listed registration.
type PublicAttendance struct {
	ID           uuid.UUID
	SessionID    *uuid.UUID
	ShiftID      *uuid.UUID
	Capacity     *int
	FreePlaces   *int
	PublicSignup PublicSignup
	Open         bool
	// Full: it would take registrations without an account, but no place is left.
	Full bool
}

func canManageAttendees(principal authorization.Principal) bool {
	return principal.Has(authorization.EventsStaffingManage) || principal.Has(authorization.EventsAssign)
}

// ListAttendance lists the registrations of an event the principal may read, with the principal's own registration and
// what they miss to register. Attendees are listed for people who may see helper names.
func (s *Service) ListAttendance(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
) ([]Attendance, error) {
	q := eventsdb.New(s.pool)
	if _, err := visibleEvent(ctx, q, principal, eventID); err != nil {
		return nil, err
	}
	rows, err := q.ListEventAttendance(ctx, eventID)
	if err != nil {
		return nil, err
	}
	roles, err := q.ListEventAttendanceRoles(
		ctx,
		eventsdb.ListEventAttendanceRolesParams{PersonID: principal.PersonID, EventID: eventID},
	)
	if err != nil {
		return nil, err
	}
	trainings, err := q.ListEventAttendanceTrainings(
		ctx,
		eventsdb.ListEventAttendanceTrainingsParams{PersonID: principal.PersonID, EventID: eventID},
	)
	if err != nil {
		return nil, err
	}
	attendees, err := q.ListEventAttendees(ctx, eventID)
	if err != nil {
		return nil, err
	}
	showNames, showEmail := canSeeHelperNames(principal), canViewPII(principal)
	result := make([]Attendance, 0, len(rows))
	index := map[uuid.UUID]int{}
	for _, row := range rows {
		item := attendanceFromRow(eventsdb.EventAttendance{
			ID: row.ID, EventID: row.EventID, SessionID: row.SessionID, ShiftID: row.ShiftID, Capacity: row.Capacity,
			EligibilityMode: row.EligibilityMode, PublicSignup: row.PublicSignup, IsPublic: row.IsPublic,
			Version: row.Version, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		})
		item.AttendeeCount = int(row.AttendeeCount)
		item.AttendeesIncluded = showNames
		index[row.ID] = len(result)
		result = append(result, item)
	}
	heldRole := map[uuid.UUID]bool{}
	for _, role := range roles {
		item := &result[index[role.AttendanceID]]
		item.Roles = append(item.Roles, Role{ID: role.RoleID, Name: role.Name})
		heldRole[role.AttendanceID] = heldRole[role.AttendanceID] || role.Held
	}
	for _, training := range trainings {
		item := &result[index[training.AttendanceID]]
		item.Trainings = append(item.Trainings, Training{ID: training.TrainingID, Name: training.Name})
		if !training.Held {
			item.MissingTrainings = append(item.MissingTrainings, training.Name)
		}
	}
	for i := range result {
		result[i].MissingRoles = result[i].EligibilityMode == EligibilityRoles && !heldRole[result[i].ID]
	}
	invitations, err := q.ListPersonEventInvitations(ctx, eventsdb.ListPersonEventInvitationsParams{
		EventID: eventID, PersonID: principal.PersonID,
	})
	if err != nil {
		return nil, err
	}
	for _, invitation := range invitations {
		position, ok := index[invitation.AttendanceID]
		if !ok {
			continue
		}
		item := &result[position]
		response := InvitationPending
		if invitation.DeclinedAt.Valid {
			response = InvitationDeclined
		}
		item.Invitation = &response
		item.MissingRoles, item.MissingTrainings = false, nil
	}
	for _, row := range attendees {
		position, ok := index[row.AttendanceID]
		if !ok {
			continue
		}
		item := &result[position]
		if row.PersonID != nil && *row.PersonID == principal.PersonID {
			id := row.ID
			item.OwnAttendeeID = &id
			item.OwnAttendeeVer = int64(row.Version)
			if item.Invitation != nil {
				accepted := InvitationAccepted
				item.Invitation = &accepted
			}
		}
		if !showNames {
			continue
		}
		attendee := Attendee{
			ID: row.ID, EventID: row.EventID, AttendanceID: row.AttendanceID, PersonID: row.PersonID,
			IsAnonymous: row.IsAnonymous, Source: AttendeeSource(row.Source), Version: int64(row.Version),
			CreatedAt: row.CreatedAt,
		}
		if !row.IsAnonymous {
			attendee.FirstName, attendee.LastName = row.FirstNameSnapshot, row.LastNameSnapshot
			if row.PersonFirstName != nil {
				attendee.FirstName, attendee.LastName = row.PersonFirstName, row.PersonLastName
			}
			if showEmail {
				attendee.Email = row.EmailSnapshot
				if row.PersonID != nil {
					attendee.Email = row.PersonEmail
				}
			}
		}
		item.Attendees = append(item.Attendees, attendee)
	}
	return result, nil
}

// CreateAttendance lets the event, a programme item or a shift take attendee registrations.
func (s *Service) CreateAttendance(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
	input AttendanceInput,
	requestID *uuid.UUID,
) (Attendance, error) {
	if !principal.Has(authorization.EventsManage) {
		return Attendance{}, apperror.PermissionDenied
	}
	input, err := validateAttendanceInput(input)
	if err != nil {
		return Attendance{}, err
	}
	if input.SessionID != nil && input.ShiftID != nil {
		return Attendance{}, apperror.Invalid("a registration belongs to the event, one session or one shift")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Attendance{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Attendance{}, apperror.NotFound
	}
	if err != nil {
		return Attendance{}, err
	}
	if EventStatus(event.Status).Closed() {
		return Attendance{}, eventReadOnly()
	}
	if input.SessionID != nil {
		if _, err = q.GetEventSessionTiming(
			ctx,
			eventsdb.GetEventSessionTimingParams{ID: *input.SessionID, EventID: eventID},
		); errors.Is(err, pgx.ErrNoRows) {
			return Attendance{}, apperror.NotFound
		} else if err != nil {
			return Attendance{}, err
		}
	}
	if input.ShiftID != nil {
		if _, err = q.GetEventShiftTiming(
			ctx,
			eventsdb.GetEventShiftTimingParams{ID: *input.ShiftID, EventID: eventID},
		); errors.Is(err, pgx.ErrNoRows) {
			return Attendance{}, apperror.NotFound
		} else if err != nil {
			return Attendance{}, err
		}
	}
	row, err := q.CreateEventAttendance(ctx, eventsdb.CreateEventAttendanceParams{
		ID: ids.New(), EventID: eventID, SessionID: input.SessionID, ShiftID: input.ShiftID,
		Capacity: capacityParam(input.Capacity), EligibilityMode: string(input.EligibilityMode),
		PublicSignup: string(input.PublicSignup), IsPublic: input.IsPublic,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Attendance{}, apperror.New(
				http.StatusConflict,
				"attendance_exists",
				"This already takes registrations",
			)
		}
		return Attendance{}, databaseError(err)
	}
	if err = replaceAttendanceRules(ctx, q, row.ID, input); err != nil {
		return Attendance{}, err
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event_attendance.created", "event_attendance", row.ID, requestID,
		attendanceAuditFields, map[string]any{"eventId": eventID.String()}); err != nil {
		return Attendance{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Attendance{}, err
	}
	return s.attendanceByID(ctx, principal, eventID, row.ID)
}

// UpdateAttendance changes the rules of a registration. Attendees already registered stay registered.
func (s *Service) UpdateAttendance(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
	input AttendanceInput,
	expectedVersion int64,
	requestID *uuid.UUID,
) (Attendance, error) {
	if !principal.Has(authorization.EventsManage) {
		return Attendance{}, apperror.PermissionDenied
	}
	if err := validateVersion(expectedVersion); err != nil {
		return Attendance{}, err
	}
	input, err := validateAttendanceInput(input)
	if err != nil {
		return Attendance{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Attendance{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Attendance{}, apperror.NotFound
	}
	if err != nil {
		return Attendance{}, err
	}
	if EventStatus(event.Status).Closed() {
		return Attendance{}, eventReadOnly()
	}
	row, err := q.UpdateEventAttendance(ctx, eventsdb.UpdateEventAttendanceParams{
		Capacity: capacityParam(input.Capacity), EligibilityMode: string(input.EligibilityMode),
		PublicSignup: string(input.PublicSignup), IsPublic: input.IsPublic,
		ID: attendanceID, EventID: eventID, ExpectedVersion: int32(expectedVersion),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		if _, lookupErr := q.GetEventAttendanceForUpdate(
			ctx,
			eventsdb.GetEventAttendanceForUpdateParams{ID: attendanceID, EventID: eventID},
		); errors.Is(lookupErr, pgx.ErrNoRows) {
			return Attendance{}, apperror.NotFound
		}
		return Attendance{}, apperror.StaleWrite
	}
	if err != nil {
		return Attendance{}, databaseError(err)
	}
	if err = replaceAttendanceRules(ctx, q, row.ID, input); err != nil {
		return Attendance{}, err
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event_attendance.updated", "event_attendance", row.ID, requestID,
		attendanceAuditFields, map[string]any{"eventId": eventID.String()}); err != nil {
		return Attendance{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Attendance{}, err
	}
	return s.attendanceByID(ctx, principal, eventID, row.ID)
}

// DeleteAttendance stops a registration. It is refused while attendees are registered: they are removed first.
func (s *Service) DeleteAttendance(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
	expectedVersion int64,
	requestID *uuid.UUID,
) error {
	if !principal.Has(authorization.EventsManage) {
		return apperror.PermissionDenied
	}
	if err := validateVersion(expectedVersion); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	row, err := q.GetEventAttendanceForUpdate(
		ctx,
		eventsdb.GetEventAttendanceForUpdateParams{ID: attendanceID, EventID: eventID},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if int64(row.Version) != expectedVersion {
		return apperror.StaleWrite
	}
	count, err := q.CountActiveEventAttendees(ctx, attendanceID)
	if err != nil {
		return err
	}
	if count > 0 {
		return apperror.New(http.StatusConflict, "attendance_has_attendees", "Remove the attendees first")
	}
	if _, err = q.DeleteEventAttendance(ctx, eventsdb.DeleteEventAttendanceParams{
		ID: attendanceID, EventID: eventID, ExpectedVersion: int32(expectedVersion),
	}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return apperror.StaleWrite
		}
		return databaseError(err)
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event_attendance.deleted", "event_attendance", attendanceID, requestID,
		nil, map[string]any{"eventId": eventID.String()}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Register registers the principal as an attendee.
func (s *Service) Register(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
	requestID *uuid.UUID,
) (Attendee, error) {
	if !principal.Has(authorization.EventsSignup) {
		return Attendee{}, apperror.PermissionDenied
	}
	q := eventsdb.New(s.pool)
	if _, err := visibleEvent(ctx, q, principal, eventID); err != nil {
		return Attendee{}, err
	}
	person, err := q.GetEventPerson(ctx, principal.PersonID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Attendee{}, apperror.NotFound
	}
	if err != nil {
		return Attendee{}, err
	}
	personID := principal.PersonID
	return s.createAttendee(ctx, &principal, eventID, attendanceID, attendeeRecord{
		personID: &personID, firstName: person.FirstName, lastName: person.LastName, email: person.Email,
		source: AttendeeSourceMember, checkRules: true,
	}, requestID)
}

// AddAttendee registers someone else, by an organizer. Rules on roles and trainings do not apply, capacity does.
func (s *Service) AddAttendee(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
	input AttendeeInput,
	requestID *uuid.UUID,
) (Attendee, error) {
	if !canManageAttendees(principal) {
		return Attendee{}, apperror.PermissionDenied
	}
	record := attendeeRecord{personID: input.PersonID, source: AttendeeSourceStaffEntry}
	if input.PersonID != nil {
		person, err := eventsdb.New(s.pool).GetEventPerson(ctx, *input.PersonID)
		if errors.Is(err, pgx.ErrNoRows) {
			return Attendee{}, apperror.NotFound
		}
		if err != nil {
			return Attendee{}, err
		}
		record.firstName, record.lastName, record.email = person.FirstName, person.LastName, person.Email
	} else {
		if input.Email == nil || strings.TrimSpace(*input.Email) == "" {
			return Attendee{}, apperror.Invalid("email is required without a person")
		}
		record.firstName, record.lastName, record.email = input.FirstName, input.LastName, input.Email
	}
	return s.createAttendee(ctx, &principal, eventID, attendanceID, record, requestID)
}

// CancelAttendee ends a registration: the principal's own with events.signup, anyone's for organizers.
func (s *Service) CancelAttendee(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendeeID uuid.UUID,
	requestID *uuid.UUID,
) error {
	if !canManageAttendees(principal) && !principal.Has(authorization.EventsSignup) {
		return apperror.PermissionDenied
	}
	return s.cancelAttendee(ctx, principal, eventID, attendeeID, false, requestID)
}

// cancelAttendee is CancelAttendee without its permission check. With accountOnly, for a visitor of the website, it ends
// only the principal's own, also while the published event is a draft again.
func (s *Service) cancelAttendee(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendeeID uuid.UUID,
	accountOnly bool,
	requestID *uuid.UUID,
) error {
	manage := !accountOnly && canManageAttendees(principal)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if EventStatus(event.Status) == EventStatusDraft && (!accountOnly || !event.IsPublic) && !canSeeDrafts(principal) {
		return apperror.NotFound
	}
	row, err := q.GetEventAttendeeForUpdate(ctx, eventsdb.GetEventAttendeeForUpdateParams{ID: attendeeID, EventID: eventID})
	own := err == nil && row.PersonID != nil && *row.PersonID == principal.PersonID
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !manage && !own) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if row.Status != "active" {
		return apperror.Conflict
	}
	if EventStatus(event.Status).Closed() {
		return eventReadOnly()
	}
	actor := principal.AccountID
	if _, err = q.CancelEventAttendee(
		ctx,
		eventsdb.CancelEventAttendeeParams{CancelledByAccountID: &actor, ID: attendeeID},
	); err != nil {
		return databaseError(err)
	}
	action := "event_attendee.removed"
	if own {
		action = "event_attendee.cancelled"
		// Cancelling one's own registration answers an invitation to it with no.
		if _, err = q.SetEventInvitationDeclined(ctx, eventsdb.SetEventInvitationDeclinedParams{
			Declined: true, AttendanceID: row.AttendanceID, PersonID: principal.PersonID,
		}); err != nil {
			return err
		}
	}
	if err = eventAudit(ctx, tx, &actor, action, "event_attendee", attendeeID, requestID, []string{"status"},
		map[string]any{"eventId": eventID.String(), "attendanceId": row.AttendanceID.String()}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// RegisterPublic registers on the public page without an account: with a name and an e-mail address confirmed by a
// code where the registration takes verified signups, or without any details where it takes anonymous ones.
func (s *Service) RegisterPublic(
	ctx context.Context,
	publicID string,
	caller Caller,
	attendanceID uuid.UUID,
	input PublicRegistrationInput,
	requestID *uuid.UUID,
) (PublicRegistrationResult, error) {
	var emailNormalized *string
	if !input.Anonymous {
		if input.Email == nil {
			return PublicRegistrationResult{}, apperror.Invalid("email is required")
		}
		_, normalized, err := security.NormalizeEmail(*input.Email)
		if err != nil {
			return PublicRegistrationResult{}, apperror.Invalid("email is invalid")
		}
		emailNormalized = &normalized
	}
	if !s.limiter.allow(caller, publicID, emailNormalized) {
		return PublicRegistrationResult{}, apperror.RateLimited(
			"signup_rate_limited",
			"Too many signup attempts",
			signupRateWindow,
		)
	}
	q := eventsdb.New(s.pool)
	event, err := q.GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicRegistrationResult{}, apperror.NotFound
	}
	if err != nil {
		return PublicRegistrationResult{}, err
	}
	record := attendeeRecord{source: AttendeeSourcePublic, publicFlow: true}
	if input.Anonymous {
		record.anonymous = true
		attendee, err := s.createAttendee(ctx, nil, event.ID, attendanceID, record, requestID)
		if err != nil {
			return PublicRegistrationResult{}, err
		}
		return PublicRegistrationResult{Attendee: attendee}, nil
	}
	// A registration that takes nobody right now says so before the code is checked.
	attendance, err := q.GetEventAttendance(ctx, eventsdb.GetEventAttendanceParams{ID: attendanceID, EventID: event.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicRegistrationResult{}, signupUnavailable()
	}
	if err != nil {
		return PublicRegistrationResult{}, err
	}
	// A registration's own public signup setting decides; the event's public signup switch is for helpers.
	if !event.IsPublic || !attendance.IsPublic || PublicSignup(attendance.PublicSignup) == PublicSignupNone {
		return PublicRegistrationResult{}, signupUnavailable()
	}
	if listed, listErr := attendanceTargetListed(ctx, q, attendance); listErr != nil {
		return PublicRegistrationResult{}, listErr
	} else if !listed {
		return PublicRegistrationResult{}, signupUnavailable()
	}
	if block, blockErr := attendanceBlock(ctx, q, event, attendance, time.Now().UTC()); blockErr != nil {
		return PublicRegistrationResult{}, blockErr
	} else if block != "" {
		return PublicRegistrationResult{}, signupUnavailable()
	}
	codeID, err := s.checkEmailCode(ctx, event.ID, *emailNormalized, input.EmailCode, requestID)
	if err != nil {
		return PublicRegistrationResult{}, err
	}
	record.firstName, record.lastName, record.email = input.FirstName, input.LastName, input.Email
	rawToken, digest, err := security.NewOpaqueToken()
	if err != nil {
		s.releaseEmailCode(ctx, codeID)
		return PublicRegistrationResult{}, err
	}
	record.tokenDigest = digest
	attendee, err := s.createAttendee(ctx, nil, event.ID, attendanceID, record, requestID)
	if err != nil {
		s.releaseEmailCode(ctx, codeID)
		return PublicRegistrationResult{}, err
	}
	url := s.managementURL(caller, "/events/registration/manage", rawToken)
	sent := s.sendSignupConfirmation(ctx, publicID, caller, signupConfirmation{
		email: *input.Email, managementURL: url, sessionID: attendance.SessionID, shiftID: attendance.ShiftID,
	}, requestID)
	return PublicRegistrationResult{Attendee: attendee, ManagementURL: &url, ConfirmationSent: sent}, nil
}

// CancelPublicRegistration ends a registration made on the public page, by its management token.
func (s *Service) CancelPublicRegistration(ctx context.Context, token string, requestID *uuid.UUID) error {
	digest, err := managementDigest(token)
	if err != nil {
		return apperror.NotFound
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	row, err := q.GetEventAttendeeByTokenForUpdate(ctx, digest)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	event, err := q.GetEventForUpdate(ctx, row.EventID)
	if err != nil {
		return err
	}
	if EventStatus(event.Status).Closed() {
		return eventReadOnly()
	}
	if _, err = q.CancelEventAttendee(ctx, eventsdb.CancelEventAttendeeParams{ID: row.ID}); err != nil {
		return databaseError(err)
	}
	if err = eventAudit(ctx, tx, nil, "event_attendee.cancelled", "event_attendee", row.ID, requestID,
		[]string{"status"}, map[string]any{"eventId": row.EventID.String(), "attendanceId": row.AttendanceID.String()}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// attendanceTargetListed says whether the programme item or shift a registration belongs to is on the public page
// (the event itself always is): a public programme item that is not cancelled, or a public shift that is not
// cancelled.
func attendanceTargetListed(ctx context.Context, q *eventsdb.Queries, attendance eventsdb.EventAttendance) (bool, error) {
	switch {
	case attendance.SessionID != nil:
		session, err := q.GetEventSession(
			ctx,
			eventsdb.GetEventSessionParams{ID: *attendance.SessionID, EventID: attendance.EventID},
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		return session.IsPublic && SessionStatus(session.Status) != SessionStatusCancelled, nil
	case attendance.ShiftID != nil:
		shift, err := q.GetEventShift(ctx, eventsdb.GetEventShiftParams{ID: *attendance.ShiftID, EventID: attendance.EventID})
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		return shift.IsPublic && ShiftStatus(shift.Status) != ShiftStatusCancelled, nil
	default:
		return true, nil
	}
}

// publicAttendance lists the registrations shown on the public page with their free places.
func publicAttendance(
	ctx context.Context,
	q *eventsdb.Queries,
	event eventsdb.Event,
	now time.Time,
) ([]PublicAttendance, error) {
	rows, err := q.ListEventAttendance(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	result := []PublicAttendance{}
	for _, row := range rows {
		if !row.IsPublic {
			continue
		}
		item := PublicAttendance{
			ID: row.ID, SessionID: row.SessionID, ShiftID: row.ShiftID, PublicSignup: PublicSignup(row.PublicSignup),
		}
		if row.Capacity != nil {
			capacity := int(*row.Capacity)
			free := max(capacity-int(row.AttendeeCount), 0)
			item.Capacity, item.FreePlaces = &capacity, &free
		}
		if item.PublicSignup != PublicSignupNone && event.IsPublic {
			block, err := attendanceBlock(ctx, q, event, eventsdb.EventAttendance{
				ID: row.ID, EventID: row.EventID, SessionID: row.SessionID, ShiftID: row.ShiftID,
			}, now)
			if err != nil {
				return nil, err
			}
			hasRoom := item.FreePlaces == nil || *item.FreePlaces > 0
			item.Open, item.Full = block == "" && hasRoom, block == "" && !hasRoom
		}
		result = append(result, item)
	}
	return result, nil
}

type attendeeRecord struct {
	personID            *uuid.UUID
	firstName, lastName string
	email               *string
	anonymous           bool
	source              AttendeeSource
	tokenDigest         []byte
	// checkRules applies the roles and trainings of the registration (a member registering themselves).
	checkRules bool
	// publicFlow is a registration on the public page: it needs a listed registration open to people without an
	// account. Without a person every refusal reads the same.
	publicFlow bool
}

func (s *Service) createAttendee(
	ctx context.Context,
	principal *authorization.Principal,
	eventID, attendanceID uuid.UUID,
	record attendeeRecord,
	requestID *uuid.UUID,
) (Attendee, error) {
	var firstName, lastName, emailDisplay, emailNormalized *string
	if !record.anonymous {
		first, err := cleanRequired(record.firstName, "firstName", 100)
		if err != nil {
			return Attendee{}, err
		}
		last, err := cleanRequired(record.lastName, "lastName", 100)
		if err != nil {
			return Attendee{}, err
		}
		firstName, lastName = &first, &last
		if record.email != nil && strings.TrimSpace(*record.email) != "" {
			display, normalized, err := security.NormalizeEmail(*record.email)
			if err != nil {
				return Attendee{}, apperror.Invalid("email is invalid")
			}
			emailDisplay, emailNormalized = &display, &normalized
		}
		if record.personID == nil && emailNormalized == nil {
			return Attendee{}, apperror.Invalid("email is required")
		}
	}
	refuse := func(code, message string) error {
		if record.publicFlow && record.personID == nil {
			return signupUnavailable()
		}
		return apperror.New(http.StatusConflict, code, message)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Attendee{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Attendee{}, apperror.NotFound
	}
	if err != nil {
		return Attendee{}, err
	}
	attendance, err := q.GetEventAttendanceForUpdate(
		ctx,
		eventsdb.GetEventAttendanceForUpdateParams{ID: attendanceID, EventID: eventID},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		if record.publicFlow {
			return Attendee{}, signupUnavailable()
		}
		return Attendee{}, apperror.NotFound
	}
	if err != nil {
		return Attendee{}, err
	}
	if record.publicFlow {
		mode := PublicSignup(attendance.PublicSignup)
		if !event.IsPublic || !attendance.IsPublic || mode == PublicSignupNone ||
			(record.anonymous && mode != PublicSignupAnonymous) {
			return Attendee{}, signupUnavailable()
		}
		listed, err := attendanceTargetListed(ctx, q, attendance)
		if err != nil {
			return Attendee{}, err
		}
		if !listed {
			return Attendee{}, signupUnavailable()
		}
	}
	if EventStatus(event.Status).Closed() {
		return Attendee{}, refuse("event_read_only", "Event is read-only")
	}
	if EventStatus(event.Status) != EventStatusConfirmed && record.source != AttendeeSourceStaffEntry {
		return Attendee{}, refuse("registration_closed", "Registration is not open")
	}
	block, err := attendanceBlock(ctx, q, event, attendance, time.Now().UTC())
	if err != nil {
		return Attendee{}, err
	}
	if block != "" {
		return Attendee{}, refuse("registration_closed", "Registration is not open")
	}
	if record.checkRules && record.personID != nil {
		// An invitation to this registration stands in for its role and training rules.
		invited, err := q.PersonInvitedToAttendance(ctx, eventsdb.PersonInvitedToAttendanceParams{
			AttendanceID: attendanceID, PersonID: *record.personID,
		})
		if err != nil {
			return Attendee{}, err
		}
		record.checkRules = !invited
	}
	if record.checkRules && record.personID != nil {
		missingRoles, err := q.CountMissingAttendanceRoles(
			ctx,
			eventsdb.CountMissingAttendanceRolesParams{PersonID: *record.personID, AttendanceID: attendanceID},
		)
		if err != nil {
			return Attendee{}, err
		}
		if missingRoles > 0 {
			return Attendee{}, refuse("person_not_eligible", "Person is not eligible for this registration")
		}
		missingTrainings, err := q.CountMissingAttendanceTrainings(
			ctx,
			eventsdb.CountMissingAttendanceTrainingsParams{AttendanceID: attendanceID, PersonID: *record.personID},
		)
		if err != nil {
			return Attendee{}, err
		}
		if missingTrainings > 0 {
			return Attendee{}, refuse("training_missing", "A required training is missing")
		}
	}
	if record.personID != nil {
		exists, err := q.PersonHasActiveAttendee(
			ctx,
			eventsdb.PersonHasActiveAttendeeParams{AttendanceID: attendanceID, PersonID: record.personID},
		)
		if err != nil {
			return Attendee{}, err
		}
		if exists {
			return Attendee{}, refuse("already_registered", "Already registered")
		}
	} else if emailNormalized != nil {
		exists, err := q.EmailHasActiveAttendee(
			ctx,
			eventsdb.EmailHasActiveAttendeeParams{AttendanceID: attendanceID, EmailNormalized: emailNormalized},
		)
		if err != nil {
			return Attendee{}, err
		}
		if exists {
			return Attendee{}, refuse("already_registered", "Already registered")
		}
	}
	if attendance.Capacity != nil {
		count, err := q.CountActiveEventAttendees(ctx, attendanceID)
		if err != nil {
			return Attendee{}, err
		}
		if count >= int64(*attendance.Capacity) {
			return Attendee{}, refuse("registration_full", "Registration is full")
		}
	}
	var creator *uuid.UUID
	if principal != nil {
		creator = &principal.AccountID
	}
	if record.personID != nil {
		// Members are found by their person and their e-mail address is read from it when listed, so no copy is kept.
		emailNormalized, emailDisplay = nil, nil
	}
	row, err := q.CreateEventAttendee(ctx, eventsdb.CreateEventAttendeeParams{
		ID: ids.New(), EventID: eventID, AttendanceID: attendanceID, PersonID: record.personID,
		FirstNameSnapshot: firstName, LastNameSnapshot: lastName,
		EmailSnapshot: emailDisplay, EmailNormalized: emailNormalized, IsAnonymous: record.anonymous,
		Source: string(record.source), ManagementTokenDigest: record.tokenDigest, CreatedByAccountID: creator,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Attendee{}, refuse("already_registered", "Already registered")
		}
		return Attendee{}, databaseError(err)
	}
	if record.personID != nil {
		// Registering answers an invitation with yes, also after declining it first.
		if _, err = q.SetEventInvitationDeclined(ctx, eventsdb.SetEventInvitationDeclinedParams{
			Declined: false, AttendanceID: attendanceID, PersonID: *record.personID,
		}); err != nil {
			return Attendee{}, err
		}
	}
	metadata := map[string]any{"eventId": eventID.String(), "attendanceId": attendanceID.String()}
	if err = eventAudit(ctx, tx, creator, "event_attendee.created", "event_attendee", row.ID, requestID,
		[]string{"attendanceId", "personId", "source"}, metadata); err != nil {
		return Attendee{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Attendee{}, err
	}
	return attendeeFromRow(row), nil
}

// attendanceBlock says why a registration does not take attendees right now, or "" when it does. A registration for
// the whole event closes when its last session ends; one for a session or shift when that ends or is cancelled.
func attendanceBlock(
	ctx context.Context,
	q *eventsdb.Queries,
	event eventsdb.Event,
	attendance eventsdb.EventAttendance,
	now time.Time,
) (string, error) {
	if EventStatus(event.Status) != EventStatusConfirmed {
		return "not_open", nil
	}
	switch {
	case attendance.SessionID != nil:
		session, err := q.GetEventSessionTiming(
			ctx,
			eventsdb.GetEventSessionTimingParams{ID: *attendance.SessionID, EventID: event.ID},
		)
		if err != nil {
			return "", err
		}
		if SessionStatus(session.Status) == SessionStatusCancelled {
			return "cancelled", nil
		}
		if !session.EndsAt.After(now) {
			return "ended", nil
		}
	case attendance.ShiftID != nil:
		shift, err := q.GetEventShiftTiming(
			ctx,
			eventsdb.GetEventShiftTimingParams{ID: *attendance.ShiftID, EventID: event.ID},
		)
		if err != nil {
			return "", err
		}
		switch ShiftStatus(shift.Status) {
		case ShiftStatusCancelled:
			return "cancelled", nil
		case ShiftStatusDraft:
			return "not_open", nil
		}
		if !shift.EndsAt.After(now) {
			return "ended", nil
		}
	default:
		sessions, err := q.ListEventSessions(ctx, event.ID)
		if err != nil {
			return "", err
		}
		var last time.Time
		for _, session := range sessions {
			if SessionStatus(session.Status) != SessionStatusCancelled && session.EndsAt.After(last) {
				last = session.EndsAt
			}
		}
		if last.IsZero() {
			return "not_open", nil
		}
		if !last.After(now) {
			return "ended", nil
		}
	}
	return "", nil
}

func (s *Service) attendanceByID(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
) (Attendance, error) {
	items, err := s.ListAttendance(ctx, principal, eventID)
	if err != nil {
		return Attendance{}, err
	}
	for _, item := range items {
		if item.ID == attendanceID {
			return item, nil
		}
	}
	return Attendance{}, apperror.NotFound
}

var attendanceAuditFields = []string{
	"sessionId", "shiftId", "capacity", "eligibilityMode", "roleIds", "trainingIds", "publicSignup", "isPublic",
}

func validateAttendanceInput(input AttendanceInput) (AttendanceInput, error) {
	if input.Capacity != nil && (*input.Capacity < 1 || *input.Capacity > MaxAttendanceCapacity) {
		return input, apperror.Invalid("capacity must be between 1 and 100000")
	}
	if input.EligibilityMode == "" {
		input.EligibilityMode = EligibilityAnyone
	}
	if input.EligibilityMode != EligibilityAnyone && input.EligibilityMode != EligibilityRoles {
		return input, apperror.Invalid("eligibilityMode is invalid")
	}
	input.RoleIDs = uniqueIDs(input.RoleIDs)
	if input.EligibilityMode == EligibilityRoles && len(input.RoleIDs) == 0 {
		return input, apperror.Invalid("role eligibility requires at least one Role")
	}
	if input.EligibilityMode == EligibilityAnyone {
		input.RoleIDs = nil
	}
	var err error
	if input.PublicSignup, input.IsPublic, err = validatePublicSignup(
		input.PublicSignup,
		input.IsPublic,
		input.EligibilityMode,
	); err != nil {
		return input, err
	}
	input.TrainingIDs = uniqueIDs(input.TrainingIDs)
	if len(input.TrainingIDs) > MaxRequiredTrainings {
		return input, apperror.Invalid("at most 20 trainings can be required")
	}
	if len(input.TrainingIDs) > 0 && input.PublicSignup != PublicSignupNone {
		return input, apperror.Invalid("required trainings need registration with an account")
	}
	return input, nil
}

func replaceAttendanceRules(ctx context.Context, q *eventsdb.Queries, id uuid.UUID, input AttendanceInput) error {
	if err := q.DeleteEventAttendanceRoles(ctx, id); err != nil {
		return err
	}
	for _, roleID := range input.RoleIDs {
		if err := q.AddEventAttendanceRole(
			ctx,
			eventsdb.AddEventAttendanceRoleParams{AttendanceID: id, RoleID: roleID},
		); err != nil {
			return databaseError(err)
		}
	}
	if err := q.DeleteEventAttendanceTrainings(ctx, id); err != nil {
		return err
	}
	if len(input.TrainingIDs) == 0 {
		return nil
	}
	count, err := q.CountExistingTrainings(ctx, uuidStrings(input.TrainingIDs))
	if err != nil {
		return err
	}
	if count != int64(len(input.TrainingIDs)) {
		return apperror.Invalid("a required training does not exist")
	}
	for _, trainingID := range input.TrainingIDs {
		if err := q.AddEventAttendanceTraining(
			ctx,
			eventsdb.AddEventAttendanceTrainingParams{AttendanceID: id, TrainingID: trainingID},
		); err != nil {
			return databaseError(err)
		}
	}
	return nil
}

func capacityParam(value *int) *int32 {
	if value == nil {
		return nil
	}
	capacity := int32(*value)
	return &capacity
}

func attendanceFromRow(row eventsdb.EventAttendance) Attendance {
	item := Attendance{
		ID: row.ID, EventID: row.EventID, SessionID: row.SessionID, ShiftID: row.ShiftID,
		EligibilityMode: EligibilityMode(row.EligibilityMode), PublicSignup: PublicSignup(row.PublicSignup),
		IsPublic: row.IsPublic, Version: int64(row.Version), CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		Roles: []Role{}, Trainings: []Training{}, MissingTrainings: []string{}, Attendees: []Attendee{},
	}
	if row.Capacity != nil {
		capacity := int(*row.Capacity)
		item.Capacity = &capacity
	}
	return item
}

func attendeeFromRow(row eventsdb.EventAttendee) Attendee {
	return Attendee{
		ID: row.ID, EventID: row.EventID, AttendanceID: row.AttendanceID, PersonID: row.PersonID,
		FirstName: row.FirstNameSnapshot, LastName: row.LastNameSnapshot, Email: row.EmailSnapshot,
		IsAnonymous: row.IsAnonymous, Source: AttendeeSource(row.Source), Version: int64(row.Version),
		CreatedAt: row.CreatedAt,
	}
}

// ListTrainings lists the active trainings a position or a registration can require, for people who plan events.
func (s *Service) ListTrainings(ctx context.Context, principal authorization.Principal) ([]Training, error) {
	if !principal.Has(authorization.EventsManage) && !principal.Has(authorization.EventsStaffingManage) {
		return nil, apperror.PermissionDenied
	}
	rows, err := eventsdb.New(s.pool).ListEventTrainings(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]Training, 0, len(rows))
	for _, row := range rows {
		result = append(result, Training{ID: row.ID, Name: row.Name})
	}
	return result, nil
}

func uuidStrings(values []uuid.UUID) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		result = append(result, value.String())
	}
	return result
}
