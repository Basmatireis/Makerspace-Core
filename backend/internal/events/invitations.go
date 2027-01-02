package events

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// MaxInvitationTargets limits the people and the roles of one invitation, each.
const MaxInvitationTargets = 200

// MaxInvitationExclusions limits the people left out of one invitation.
const MaxInvitationExclusions = 1000

// InvitationNotifier raises the notification event of new invitations inside the caller's transaction.
type InvitationNotifier interface {
	EventInvited(ctx context.Context, tx pgx.Tx, invitation notifyrules.EventInvitation) error
}

// WithNotifications gives the service the event source that tells invited people.
func (s *Service) WithNotifications(notifier InvitationNotifier) *Service {
	s.notifier = notifier
	return s
}

// InvitationResponse is an invited person's answer.
type InvitationResponse string

const (
	InvitationPending  InvitationResponse = "pending"
	InvitationAccepted InvitationResponse = "accepted"
	InvitationDeclined InvitationResponse = "declined"
)

// Invitation is one person invited to one registration; RoleID and RoleName are set when the person was reached
// through a role. RespondedAt is when they registered or declined.
type Invitation struct {
	ID           uuid.UUID
	AttendanceID uuid.UUID
	PersonID     uuid.UUID
	FirstName    string
	LastName     string
	RoleID       *uuid.UUID
	RoleName     *string
	Response     InvitationResponse
	RespondedAt  *time.Time
	CreatedAt    time.Time
	identity.Details
}

// InvitationInput names the registration, the people and the roles to invite and an optional message for them.
// ExcludedPersonIDs are left out although they hold one of the roles or are named.
type InvitationInput struct {
	AttendanceID      uuid.UUID
	PersonIDs         []uuid.UUID
	RoleIDs           []uuid.UUID
	ExcludedPersonIDs []uuid.UUID
	Message           *string
}

// InvitationResult counts the people newly invited, those who already were, and the role holders left out because
// they cannot see events.
type InvitationResult struct {
	Invited        int
	AlreadyInvited int
	WithoutAccess  int
}

// Invitee is someone an invitation would reach.
type Invitee struct {
	PersonID  uuid.UUID
	FirstName string
	LastName  string
	identity.Details
}

// InvitationPreview is what sending an invitation now would do: the people newly invited, by name, and how many are
// left out because they already were invited or, as role holders, cannot see events.
type InvitationPreview struct {
	People         []Invitee
	AlreadyInvited int
	WithoutAccess  int
}

// canInvite reports whether the principal plans or staffs events and may therefore invite people and see who is
// invited.
func canInvite(principal authorization.Principal) bool {
	return principal.Has(authorization.EventsManage) || principal.Has(authorization.EventsStaffingManage)
}

// ListInvitations lists who is invited to the event, by name.
func (s *Service) ListInvitations(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
) ([]Invitation, error) {
	if !canInvite(principal) {
		return nil, apperror.PermissionDenied
	}
	q := eventsdb.New(s.pool)
	if _, err := visibleEvent(ctx, q, principal, eventID); err != nil {
		return nil, err
	}
	rows, err := q.ListEventInvitations(ctx, eventID)
	if err != nil {
		return nil, err
	}
	personIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		personIDs = append(personIDs, row.PersonID)
	}
	details, err := identity.Describe(ctx, s.pool, principal, personIDs)
	if err != nil {
		return nil, err
	}
	result := make([]Invitation, 0, len(rows))
	for _, row := range rows {
		item := Invitation{
			ID: row.ID, AttendanceID: row.AttendanceID, PersonID: row.PersonID, FirstName: row.FirstName,
			LastName: row.LastName, RoleID: row.RoleID, RoleName: row.RoleName, Response: InvitationPending,
			CreatedAt: row.CreatedAt, Details: details[row.PersonID],
		}
		switch {
		case row.AcceptedAt.Valid:
			item.Response, item.RespondedAt = InvitationAccepted, &row.AcceptedAt.Time
		case row.DeclinedAt.Valid:
			item.Response, item.RespondedAt = InvitationDeclined, &row.DeclinedAt.Time
		}
		result = append(result, item)
	}
	return result, nil
}

// invitationTargets returns the distinct people and roles to invite.
func invitationTargets(input InvitationInput) (people, roles []uuid.UUID, err error) {
	people, roles = uniqueIDs(input.PersonIDs), uniqueIDs(input.RoleIDs)
	if len(people)+len(roles) == 0 {
		return nil, nil, apperror.Invalid("Pick people or roles to invite")
	}
	if len(people) > MaxInvitationTargets || len(roles) > MaxInvitationTargets {
		return nil, nil, apperror.Invalid("Invite at most 200 people and 200 roles at once")
	}
	return people, roles, nil
}

// checkInvitable refuses invitations to events that are closed or not confirmed yet.
func checkInvitable(event eventsdb.Event) error {
	if EventStatus(event.Status).Closed() {
		return eventReadOnly()
	}
	if EventStatus(event.Status) != EventStatusConfirmed {
		return apperror.Invalid("Confirm the event before inviting people")
	}
	return nil
}

func invalidInvitationTarget() error {
	return apperror.Invalid("Pick a registration of this event to invite people to")
}

// reachedPeople is who an invitation reaches: each person once, in order, with the role they are reached through (nil
// when named; a person also named directly counts as invited by name), and how many role holders are left out because
// they have no enabled account that may read events.
type reachedPeople struct {
	order         []uuid.UUID
	through       map[uuid.UUID]*uuid.UUID
	withoutAccess int
}

// reachInvitees resolves the named people and the holders of the roles. Inviting and its preview share it, so the
// number shown before sending is the number sent.
func reachInvitees(ctx context.Context, q *eventsdb.Queries, people, roles []uuid.UUID) (reachedPeople, error) {
	reached := reachedPeople{order: make([]uuid.UUID, 0, len(people)), through: map[uuid.UUID]*uuid.UUID{}}
	if len(people) > 0 {
		found, err := q.ListInvitablePeopleByIDs(ctx, uuidStrings(people))
		if err != nil {
			return reachedPeople{}, err
		}
		if len(found) != len(people) {
			return reachedPeople{}, apperror.Invalid("Only people with an account that can see events can be invited")
		}
	}
	for _, person := range people {
		reached.through[person] = nil
		reached.order = append(reached.order, person)
	}
	if len(roles) == 0 {
		return reached, nil
	}
	count, err := q.CountInvitableRolesByIDs(ctx, uuidStrings(roles))
	if err != nil {
		return reachedPeople{}, err
	}
	if int(count) != len(roles) {
		return reachedPeople{}, apperror.Invalid("A role to invite does not exist or is the master role")
	}
	holders, err := q.ListPeopleWithRoles(ctx, uuidStrings(roles))
	if err != nil {
		return reachedPeople{}, err
	}
	everyone, err := q.CountPeopleWithRoles(ctx, uuidStrings(roles))
	if err != nil {
		return reachedPeople{}, err
	}
	reached.withoutAccess = int(everyone) - len(holders)
	for _, holder := range holders {
		if _, seen := reached.through[holder.PersonID]; seen {
			continue
		}
		role := holder.RoleID
		reached.through[holder.PersonID] = &role
		reached.order = append(reached.order, holder.PersonID)
	}
	return reached, nil
}

// PreviewInvitation tells who Invite would invite with the same input, without inviting or telling anyone. It refuses
// what Invite refuses.
func (s *Service) PreviewInvitation(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
	input InvitationInput,
) (InvitationPreview, error) {
	if !canInvite(principal) {
		return InvitationPreview{}, apperror.PermissionDenied
	}
	people, roles, err := invitationTargets(input)
	if err != nil {
		return InvitationPreview{}, err
	}
	q := eventsdb.New(s.pool)
	event, err := visibleEvent(ctx, q, principal, eventID)
	if err != nil {
		return InvitationPreview{}, err
	}
	if err = checkInvitable(event); err != nil {
		return InvitationPreview{}, err
	}
	if _, err = q.GetAttendanceTarget(ctx, eventsdb.GetAttendanceTargetParams{
		ID: input.AttendanceID, EventID: eventID,
	}); errors.Is(err, pgx.ErrNoRows) {
		return InvitationPreview{}, invalidInvitationTarget()
	} else if err != nil {
		return InvitationPreview{}, err
	}
	reached, err := reachInvitees(ctx, q, people, roles)
	if err != nil {
		return InvitationPreview{}, err
	}
	rows, err := q.ListUninvitedPeople(ctx, eventsdb.ListUninvitedPeopleParams{
		Ids: uuidStrings(reached.order), AttendanceID: input.AttendanceID,
	})
	if err != nil {
		return InvitationPreview{}, err
	}
	personIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		personIDs = append(personIDs, row.ID)
	}
	details, err := identity.Describe(ctx, s.pool, principal, personIDs)
	if err != nil {
		return InvitationPreview{}, err
	}
	preview := InvitationPreview{
		People: make([]Invitee, 0, len(rows)), AlreadyInvited: len(reached.order) - len(rows),
		WithoutAccess: reached.withoutAccess,
	}
	for _, row := range rows {
		preview.People = append(preview.People, Invitee{
			PersonID: row.ID, FirstName: row.FirstName, LastName: row.LastName, Details: details[row.ID],
		})
	}
	return preview, nil
}

// Invite invites people to attend: to one registration (the whole event, a programme item or a shift) of a confirmed
// event, by name and everyone who holds one of the roles now. Only people with an
// enabled account that may read events are invited: named people without one are refused, role holders without one
// are left out. People invited before are skipped and not told again; each newly invited person raises
// event_invitation. Excluded people are neither invited nor counted. The message goes out with the notification only and is not stored.
func (s *Service) Invite(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
	input InvitationInput,
	requestID *uuid.UUID,
) (InvitationResult, error) {
	if !canInvite(principal) {
		return InvitationResult{}, apperror.PermissionDenied
	}
	people, roles, err := invitationTargets(input)
	if err != nil {
		return InvitationResult{}, err
	}
	excluded := uniqueIDs(input.ExcludedPersonIDs)
	if len(excluded) > MaxInvitationExclusions {
		return InvitationResult{}, apperror.Invalid("Leave out at most 1000 people at once")
	}
	var message *string
	if input.Message != nil {
		if text := strings.TrimSpace(*input.Message); text != "" {
			if len([]rune(text)) > 500 {
				return InvitationResult{}, apperror.Invalid("message must be at most 500 characters")
			}
			message = &text
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InvitationResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return InvitationResult{}, apperror.NotFound
	}
	if err != nil {
		return InvitationResult{}, err
	}
	if err = checkInvitable(event); err != nil {
		return InvitationResult{}, err
	}
	if _, err = q.GetEventAttendanceForUpdate(ctx, eventsdb.GetEventAttendanceForUpdateParams{
		ID: input.AttendanceID, EventID: eventID,
	}); errors.Is(err, pgx.ErrNoRows) {
		return InvitationResult{}, invalidInvitationTarget()
	} else if err != nil {
		return InvitationResult{}, err
	}
	reached, err := reachInvitees(ctx, q, people, roles)
	if err != nil {
		return InvitationResult{}, err
	}
	through := reached.through
	everybody := len(reached.order)
	order := slices.DeleteFunc(reached.order, func(person uuid.UUID) bool { return slices.Contains(excluded, person) })
	actor := principal.AccountID
	invited := make([]uuid.UUID, 0, len(order))
	byRole := map[uuid.UUID]bool{}
	for _, person := range order {
		_, err := q.InsertEventInvitation(ctx, eventsdb.InsertEventInvitationParams{
			ID: ids.New(), EventID: eventID, AttendanceID: input.AttendanceID, PersonID: person, RoleID: through[person],
			InvitedByAccountID: &actor,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return InvitationResult{}, databaseError(err)
		}
		invited = append(invited, person)
		byRole[person] = through[person] != nil
	}
	result := InvitationResult{
		Invited: len(invited), AlreadyInvited: len(order) - len(invited), WithoutAccess: reached.withoutAccess,
	}
	if err = eventAudit(ctx, tx, &actor, "event_invitations.sent", "event", eventID, requestID, []string{"invitations"},
		map[string]any{
			"attendanceId": input.AttendanceID.String(),
			"countInvited": strconv.Itoa(result.Invited), "countAlreadyInvited": strconv.Itoa(result.AlreadyInvited),
			"countRoles": strconv.Itoa(len(roles)), "countExcluded": strconv.Itoa(everybody - len(order)),
		}); err != nil {
		return InvitationResult{}, err
	}
	if s.notifier != nil && len(invited) > 0 {
		invitation := notifyrules.EventInvitation{
			EventID: eventID, AttendanceID: input.AttendanceID, EventName: event.Name, InviterID: principal.PersonID,
			People: invited, ByRole: byRole, Location: s.location,
			Color: displayColor(event.ID, event.Color),
		}
		switch {
		case event.PageDrawing != nil:
			invitation.Drawing = *event.PageDrawing
		case event.OverviewDrawing != nil:
			invitation.Drawing = *event.OverviewDrawing
		}
		if message != nil {
			invitation.Message = *message
		}
		target, err := q.GetAttendanceTarget(ctx, eventsdb.GetAttendanceTargetParams{
			ID: input.AttendanceID, EventID: eventID,
		})
		if err != nil {
			return InvitationResult{}, err
		}
		switch {
		case target.SessionName != nil:
			invitation.Item = *target.SessionName
			invitation.StartsAt, invitation.EndsAt = &target.SessionStartsAt.Time, &target.SessionEndsAt.Time
		case target.ShiftName != nil:
			invitation.Item = *target.ShiftName
			invitation.StartsAt, invitation.EndsAt = &target.ShiftStartsAt.Time, &target.ShiftEndsAt.Time
		default:
			first, err := q.EventFirstStart(ctx, eventID)
			if err == nil {
				invitation.StartsAt, invitation.EndsAt = &first.StartsAt, &first.EndsAt
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return InvitationResult{}, err
			}
		}
		if err = s.notifier.EventInvited(ctx, tx, invitation); err != nil {
			return InvitationResult{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return InvitationResult{}, err
	}
	return result, nil
}

// DeleteInvitation withdraws one invitation. The person is not told; a registration they made stays.
func (s *Service) DeleteInvitation(
	ctx context.Context,
	principal authorization.Principal,
	eventID, invitationID uuid.UUID,
	requestID *uuid.UUID,
) error {
	if !canInvite(principal) {
		return apperror.PermissionDenied
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := visibleEvent(ctx, q, principal, eventID)
	if err != nil {
		return err
	}
	if EventStatus(event.Status).Closed() {
		return eventReadOnly()
	}
	if _, err = q.DeleteEventInvitation(
		ctx, eventsdb.DeleteEventInvitationParams{ID: invitationID, EventID: eventID},
	); errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	} else if err != nil {
		return err
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event_invitation.deleted", "event_invitation", invitationID, requestID,
		nil, map[string]any{"eventId": eventID.String()}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// DeclineInvitation records that the principal will not attend the registration they were invited to. Someone who is
// registered cancels the registration instead, which counts as declining too.
func (s *Service) DeclineInvitation(
	ctx context.Context,
	principal authorization.Principal,
	eventID, attendanceID uuid.UUID,
	requestID *uuid.UUID,
) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := visibleEvent(ctx, q, principal, eventID)
	if err != nil {
		return err
	}
	if EventStatus(event.Status).Closed() {
		return eventReadOnly()
	}
	registered, err := q.PersonHasActiveAttendee(ctx, eventsdb.PersonHasActiveAttendeeParams{
		AttendanceID: attendanceID, PersonID: &principal.PersonID,
	})
	if err != nil {
		return err
	}
	if registered {
		return apperror.Conflicting("already_registered", "Cancel your registration instead")
	}
	updated, err := q.SetEventInvitationDeclined(ctx, eventsdb.SetEventInvitationDeclinedParams{
		Declined: true, AttendanceID: attendanceID, PersonID: principal.PersonID,
	})
	if err != nil {
		return err
	}
	if updated == 0 {
		return apperror.NotFound
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event_invitation.declined", "event", eventID, requestID, nil,
		map[string]any{"attendanceId": attendanceID.String()}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
