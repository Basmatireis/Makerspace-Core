package events

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Service) ListAssignments(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
) ([]Assignment, error) {
	if !canViewPII(principal) {
		return nil, apperror.PermissionDenied
	}
	q := eventsdb.New(s.pool)
	if _, err := visibleEvent(ctx, q, principal, eventID); err != nil {
		return nil, err
	}
	rows, err := q.ListEventAssignments(ctx, eventID)
	if err != nil {
		return nil, err
	}
	result := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		result = append(
			result,
			Assignment{
				ID:                            row.ID,
				EventID:                       row.EventID,
				ShiftID:                       row.ShiftID,
				RequirementID:                 row.RequirementID,
				PersonID:                      row.PersonID,
				FirstName:                     row.FirstNameSnapshot,
				LastName:                      row.LastNameSnapshot,
				Email:                         row.EmailSnapshot,
				Source:                        AssignmentSource(row.Source),
				Status:                        AssignmentStatus(row.Status),
				ConflictOverriddenByAccountID: row.ConflictOverriddenByAccountID,
				CancelledAt:                   pgTime(row.CancelledAt),
				PersonalDataErasedAt:          pgTime(row.PersonalDataErasedAt),
				Version:                       int64(row.Version),
				CreatedAt:                     row.CreatedAt,
				UpdatedAt:                     row.UpdatedAt,
			},
		)
	}
	return result, nil
}

func (s *Service) CreateStaffAssignment(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
	input AssignmentInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	if !principal.Has(authorization.EventsAssign) {
		return Assignment{}, apperror.PermissionDenied
	}
	result, _, err := s.createAssignment(ctx, &principal, eventID, input, SourceStaffEntry, false, false, requestID)
	return result, err
}

func (s *Service) CancelAssignment(
	ctx context.Context,
	principal authorization.Principal,
	eventID, id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (Assignment, error) {
	if !principal.Has(authorization.EventsAssign) {
		return Assignment{}, apperror.PermissionDenied
	}
	return s.cancelAssignment(ctx, &principal, nil, eventID, id, expected, requestID)
}

func (s *Service) LinkAssignmentPerson(
	ctx context.Context,
	principal authorization.Principal,
	eventID, id, personID uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (Assignment, error) {
	if !principal.Has(authorization.EventsAssign) {
		return Assignment{}, apperror.PermissionDenied
	}
	if err := validateVersion(expected); err != nil {
		return Assignment{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	if err = requireEventWritable(ctx, q, eventID, false); err != nil {
		return Assignment{}, err
	}
	assignment, err := q.GetEventAssignmentForUpdate(
		ctx,
		eventsdb.GetEventAssignmentForUpdateParams{ID: id, EventID: eventID},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	if int64(assignment.Version) != expected {
		return Assignment{}, apperror.StaleWrite
	}
	if AssignmentStatus(assignment.Status) != AssignmentStatusActive || assignment.PersonalDataErasedAt.Valid {
		return Assignment{}, apperror.Conflict
	}
	shift, req, err := lockAssignmentTarget(ctx, q, eventID, assignment.ShiftID, assignment.RequirementID)
	if err != nil {
		return Assignment{}, err
	}
	if ShiftStatus(shift.Status) == ShiftStatusCancelled {
		return Assignment{}, apperror.New(http.StatusConflict, "shift_cancelled", "Cancelled shifts cannot be linked")
	}
	eligible, err := q.PersonEligibleForEventRequirement(
		ctx,
		eventsdb.PersonEligibleForEventRequirementParams{PersonID: personID, RequirementID: req.ID},
	)
	if err != nil {
		return Assignment{}, err
	}
	if eligible == nil || !*eligible {
		return Assignment{}, apperror.New(
			http.StatusConflict,
			"person_not_eligible",
			"Person is not eligible for this requirement",
		)
	}
	if _, err = q.LockPersonForEventAssignment(ctx, personID); err != nil {
		return Assignment{}, databaseError(err)
	}
	conflicts, err := q.FindPersonEventShiftConflicts(
		ctx,
		eventsdb.FindPersonEventShiftConflictsParams{
			PersonID:            &personID,
			ExcludeAssignmentID: id,
			EndsAt:              shift.EndsAt,
			StartsAt:            shift.StartsAt,
		},
	)
	if err != nil {
		return Assignment{}, err
	}
	if len(conflicts) != 0 {
		return Assignment{}, apperror.New(
			http.StatusConflict,
			"assignment_conflict",
			"Person has an overlapping Event assignment",
		)
	}
	row, err := q.LinkEventAssignmentPerson(
		ctx,
		eventsdb.LinkEventAssignmentPersonParams{PersonID: &personID, ID: id, ExpectedVersion: int32(expected)},
	)
	if err != nil {
		return Assignment{}, databaseError(err)
	}
	actor := principal.AccountID
	if err = audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorAccountID: &actor,
			Action:         "event_assignment.person_linked",
			ResourceType:   "event_assignment",
			ResourceID:     &id,
			RequestID:      requestID,
			ChangedFields:  []string{"personId"},
			Metadata: map[string]any{
				"eventId":  eventID.String(),
				"shiftId":  assignment.ShiftID.String(),
				"personId": personID.String(),
			},
		},
	); err != nil {
		return Assignment{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, err
	}
	return assignmentFromRow(row), nil
}

func (s *Service) MoveAssignment(
	ctx context.Context,
	principal authorization.Principal,
	eventID, id uuid.UUID,
	input AssignmentUpdateInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	if !principal.Has(authorization.EventsAssign) {
		return Assignment{}, apperror.PermissionDenied
	}
	if input.ShiftID == nil || input.RequirementID == nil {
		return Assignment{}, apperror.Invalid("shiftId and requirementId are required")
	}
	return s.moveAssignment(
		ctx,
		&principal,
		nil,
		eventID,
		id,
		*input.ShiftID,
		*input.RequirementID,
		input.ExpectedVersion,
		input.OverrideConflict,
		false,
		requestID,
	)
}

func (s *Service) ListEligibilityRoles(ctx context.Context, principal authorization.Principal) ([]Role, error) {
	if !principal.Has(authorization.EventsStaffingManage) {
		return nil, apperror.PermissionDenied
	}
	rows, err := eventsdb.New(s.pool).ListEventEligibilityRoles(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]Role, 0, len(rows))
	for _, row := range rows {
		result = append(result, Role{ID: row.ID, Name: row.Name})
	}
	return result, nil
}

func (s *Service) FindPeople(
	ctx context.Context,
	principal authorization.Principal,
	search string,
	checkedIn bool,
) ([]PersonOption, error) {
	if !principal.Has(authorization.EventsAssign) && !principal.Has(authorization.EventsManage) ||
		checkedIn && !principal.Has(authorization.AttendanceRead) {
		return nil, apperror.PermissionDenied
	}
	search = strings.TrimSpace(search)
	if len([]rune(search)) > 200 {
		return nil, apperror.Invalid("search is too long")
	}
	params := eventsdb.FindEventPeopleParams{
		Search: search, MatchEmailPart: principal.Has(authorization.PeopleReadAll), CheckedIn: checkedIn, PageLimit: 50,
	}
	if checkedIn {
		params.PageLimit = 200
	}
	rows, err := eventsdb.New(s.pool).FindEventPeople(ctx, params)
	if err != nil {
		return nil, err
	}
	personIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		personIDs = append(personIDs, row.ID)
	}
	details, err := identity.Search(ctx, s.pool, principal, search, personIDs)
	if err != nil {
		return nil, err
	}
	result := make([]PersonOption, 0, len(rows))
	for _, row := range rows {
		item := PersonOption{
			ID: row.ID, FirstName: row.FirstName, LastName: row.LastName, Details: details[row.ID],
		}
		if principal.Has(authorization.EventsAssign) {
			item.Email = row.Email
		}
		result = append(result, item)
	}
	return result, nil
}

func (s *Service) FindAssignmentPersonMatches(
	ctx context.Context,
	principal authorization.Principal,
	eventID, id uuid.UUID,
) ([]PersonOption, error) {
	if !principal.Has(authorization.EventsAssign) {
		return nil, apperror.PermissionDenied
	}
	assignment, err := eventsdb.New(s.pool).
		GetEventAssignment(ctx, eventsdb.GetEventAssignmentParams{ID: id, EventID: eventID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperror.NotFound
	}
	if err != nil {
		return nil, err
	}
	if assignment.EmailNormalized == nil {
		return []PersonOption{}, nil
	}
	return s.personMatches(ctx, principal, *assignment.EmailNormalized)
}

// personMatches lists the people whose address is exactly the one given with a signup.
func (s *Service) personMatches(
	ctx context.Context,
	principal authorization.Principal,
	email string,
) ([]PersonOption, error) {
	rows, err := eventsdb.New(s.pool).FindEventPeopleByExactContact(ctx, email)
	if err != nil {
		return nil, err
	}
	personIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		personIDs = append(personIDs, row.ID)
	}
	details, err := identity.Describe(ctx, s.pool, principal, personIDs)
	if err != nil {
		return nil, err
	}
	result := make([]PersonOption, 0, len(rows))
	for _, row := range rows {
		item := PersonOption{ID: row.ID, FirstName: row.FirstName, LastName: row.LastName, Details: details[row.ID]}
		item.Email = row.Email
		result = append(result, item)
	}
	return result, nil
}

func (s *Service) createAssignment(
	ctx context.Context,
	principal *authorization.Principal,
	eventID uuid.UUID,
	input AssignmentInput,
	source AssignmentSource,
	publicFlow, issueToken bool,
	requestID *uuid.UUID,
) (Assignment, *string, error) {
	firstName, lastName := input.FirstName, input.LastName
	email := input.Email
	if input.PersonID != nil && source != SourceAuthenticatedSelf {
		person, err := eventsdb.New(s.pool).GetEventPerson(ctx, *input.PersonID)
		if errors.Is(err, pgx.ErrNoRows) {
			return Assignment{}, nil, apperror.NotFound
		}
		if err != nil {
			return Assignment{}, nil, err
		}
		firstName, lastName, email = person.FirstName, person.LastName, person.Email
	}
	firstName, err := cleanRequired(firstName, "firstName", 100)
	if err != nil {
		return Assignment{}, nil, err
	}
	lastName, err = cleanRequired(lastName, "lastName", 100)
	if err != nil {
		return Assignment{}, nil, err
	}
	// Members are found by their person; helpers without an account must give an e-mail address.
	emailDisplay, emailNormalized, err := normalizeEmailContact(email)
	if err == nil && emailNormalized == nil && input.PersonID == nil {
		err = apperror.Invalid("email is required")
	}
	if err != nil {
		return Assignment{}, nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, nil, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, nil, err
	}
	if !publicFlow && EventStatus(event.Status).Closed() {
		return Assignment{}, nil, eventReadOnly()
	}
	shift, req, err := lockAssignmentTarget(ctx, q, eventID, input.ShiftID, input.RequirementID)
	if err != nil {
		return Assignment{}, nil, err
	}
	if ShiftStatus(shift.Status) == ShiftStatusCancelled {
		if publicFlow {
			return Assignment{}, nil, signupUnavailable()
		}
		return Assignment{}, nil, apperror.New(
			http.StatusConflict,
			"shift_cancelled",
			"Cancelled shifts cannot receive assignments",
		)
	}
	if publicFlow && !isEffectivePublicSignup(event, shift) {
		return Assignment{}, nil, signupUnavailable()
	}
	// On the public page only listed positions take signups, and without an account only those open to people
	// without one.
	if publicFlow && (!req.IsPublic || (input.PersonID == nil && PublicSignup(req.PublicSignup) == PublicSignupNone)) {
		return Assignment{}, nil, signupUnavailable()
	}
	if publicFlow && input.PersonID != nil {
		missing, missingErr := q.CountMissingEventRequirementTrainings(
			ctx,
			eventsdb.CountMissingEventRequirementTrainingsParams{RequirementID: req.ID, PersonID: *input.PersonID},
		)
		if missingErr != nil {
			return Assignment{}, nil, missingErr
		}
		if missing > 0 {
			return Assignment{}, nil, signupUnavailable()
		}
	}
	if EligibilityMode(req.EligibilityMode) == EligibilityRoles {
		if input.PersonID == nil {
			return Assignment{}, nil, signupUnavailable()
		}
		eligible, eligibilityErr := q.PersonEligibleForEventRequirement(
			ctx,
			eventsdb.PersonEligibleForEventRequirementParams{PersonID: *input.PersonID, RequirementID: req.ID},
		)
		if eligibilityErr != nil {
			return Assignment{}, nil, eligibilityErr
		}
		if eligible == nil || !*eligible {
			if publicFlow {
				return Assignment{}, nil, signupUnavailable()
			}
			return Assignment{}, nil, apperror.New(
				http.StatusConflict,
				"person_not_eligible",
				"Person is not eligible for this requirement",
			)
		}
	}
	count, err := q.CountActiveEventRequirementAssignments(ctx, req.ID)
	if err != nil {
		return Assignment{}, nil, err
	}
	if count >= int64(req.RequiredCount) {
		if publicFlow {
			return Assignment{}, nil, signupUnavailable()
		}
		return Assignment{}, nil, apperror.New(http.StatusConflict, "requirement_full", "Requirement is full")
	}
	conflict := false
	if input.PersonID != nil {
		if _, err = q.LockPersonForEventAssignment(ctx, *input.PersonID); err != nil {
			return Assignment{}, nil, databaseError(err)
		}
		rows, err := q.FindPersonEventShiftConflicts(
			ctx,
			eventsdb.FindPersonEventShiftConflictsParams{
				PersonID:            input.PersonID,
				ExcludeAssignmentID: uuid.Nil,
				EndsAt:              shift.EndsAt,
				StartsAt:            shift.StartsAt,
			},
		)
		if err != nil {
			return Assignment{}, nil, err
		}
		conflict = len(rows) != 0
	} else {
		for _, key := range lockKeys(emailNormalized) {
			if err = q.AdvisoryLockEventContact(ctx, key); err != nil {
				return Assignment{}, nil, err
			}
		}
		rows, err := q.FindContactEventShiftConflicts(
			ctx,
			eventsdb.FindContactEventShiftConflictsParams{
				ExcludeAssignmentID: uuid.Nil,
				EmailNormalized:     emailNormalized,
				EndsAt:              shift.EndsAt,
				StartsAt:            shift.StartsAt,
			},
		)
		if err != nil {
			return Assignment{}, nil, err
		}
		conflict = len(rows) != 0
	}
	var overrideActor *uuid.UUID
	if conflict {
		if publicFlow || !input.OverrideConflict {
			if publicFlow {
				return Assignment{}, nil, signupUnavailable()
			}
			return Assignment{}, nil, apperror.New(
				http.StatusConflict,
				"assignment_conflict",
				"Helper has an overlapping Event assignment",
			)
		}
		if principal == nil || !principal.Has(authorization.EventsAssign) {
			return Assignment{}, nil, apperror.PermissionDenied
		}
		overrideActor = &principal.AccountID
	}
	var rawToken string
	var digest []byte
	if issueToken {
		rawToken, digest, err = security.NewOpaqueToken()
		if err != nil {
			return Assignment{}, nil, err
		}
	}
	var creator *uuid.UUID
	if principal != nil {
		creator = &principal.AccountID
	}
	id := ids.New()
	row, err := q.CreateEventAssignment(
		ctx,
		eventsdb.CreateEventAssignmentParams{
			ID:                            id,
			EventID:                       eventID,
			ShiftID:                       input.ShiftID,
			RequirementID:                 input.RequirementID,
			PersonID:                      input.PersonID,
			FirstNameSnapshot:             &firstName,
			LastNameSnapshot:              &lastName,
			EmailSnapshot:                 emailDisplay,
			EmailNormalized:               emailNormalized,
			Source:                        string(source),
			CreatedByAccountID:            creator,
			ManagementTokenDigest:         digest,
			ConflictOverriddenByAccountID: overrideActor,
		},
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if publicFlow && errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Assignment{}, nil, signupUnavailable()
		}
		return Assignment{}, nil, databaseError(err)
	}
	actorType := audit.ActorUnknown
	if principal != nil {
		actorType = audit.ActorUser
	}
	if err = audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorType:      actorType,
			ActorAccountID: creator,
			Action:         "event_assignment.created",
			ResourceType:   "event_assignment",
			ResourceID:     &id,
			RequestID:      requestID,
			ChangedFields:  []string{"shiftId", "requirementId", "personId", "source"},
			Metadata:       map[string]any{"eventId": eventID.String(), "shiftId": input.ShiftID.String()},
		},
	); err != nil {
		return Assignment{}, nil, err
	}
	if overrideActor != nil {
		if err = audit.Write(
			ctx,
			tx,
			audit.Event{
				ActorAccountID: overrideActor,
				Action:         "event_assignment.conflict_overridden",
				ResourceType:   "event_assignment",
				ResourceID:     &id,
				RequestID:      requestID,
				Metadata:       map[string]any{"eventId": eventID.String(), "shiftId": input.ShiftID.String()},
			},
		); err != nil {
			return Assignment{}, nil, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, nil, err
	}
	var managementURL *string
	if issueToken {
		value := s.managementURL(input.caller, "/events/signup/manage", rawToken)
		managementURL = &value
	}
	return assignmentFromRow(row), managementURL, nil
}

// managementURL is the private link to change or cancel a signup. The website serves the same paths as the app, in the
// language of the signup.
func (s *Service) managementURL(caller Caller, path, token string) string {
	base := s.cfg.PublicBaseURL.String()
	if caller.WebsiteAddress != "" {
		base = caller.WebsiteAddress
		if caller.Language != "" {
			path += "?lang=" + string(caller.Language)
		}
	}
	return strings.TrimRight(base, "/") + path + "#token=" + token
}

func lockAssignmentTarget(
	ctx context.Context,
	q *eventsdb.Queries,
	eventID, shiftID, requirementID uuid.UUID,
) (eventsdb.GetEventShiftRow, eventsdb.EventShiftRequirement, error) {
	shift, err := q.GetEventShift(ctx, eventsdb.GetEventShiftParams{ID: shiftID, EventID: eventID})
	if errors.Is(err, pgx.ErrNoRows) {
		return shift, eventsdb.EventShiftRequirement{}, apperror.NotFound
	}
	if err != nil {
		return shift, eventsdb.EventShiftRequirement{}, err
	}
	req, err := q.GetEventRequirementForUpdate(
		ctx,
		eventsdb.GetEventRequirementForUpdateParams{ID: requirementID, ShiftID: shiftID, EventID: eventID},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return shift, eventsdb.EventShiftRequirement{}, apperror.NotFound
	}
	return shift, req, err
}

// isEffectivePublicSignup reports whether the public may sign up for the shift right now, capacity aside.
func isEffectivePublicSignup(event eventsdb.Event, shift eventsdb.GetEventShiftRow) bool {
	if !event.IsPublic || !event.PublicSignupEnabled || !shift.IsPublic {
		return false
	}
	return shiftSignupBlock(
		EventStatus(event.Status),
		ShiftStatus(shift.Status),
		shift.SessionStatus,
		shift.EndsAt,
		pgTime(shift.SignupOpensAt),
		pgTime(shift.SignupClosesAt),
		time.Now().UTC(),
	) == signupAllowed
}

func validateRequirementInput(input RequirementInput) (RequirementInput, error) {
	var err error
	input.Name, err = cleanRequired(input.Name, "name", 200)
	if err != nil {
		return input, err
	}
	input.Description, err = cleanOptional(input.Description, 10000)
	if err != nil {
		return input, err
	}
	if input.RequiredCount < 1 || input.RequiredCount > 1000 {
		return input, apperror.Invalid("requiredCount must be between 1 and 1000")
	}
	if input.EligibilityMode == "" {
		input.EligibilityMode = EligibilityAnyone
	}
	if input.EligibilityMode != EligibilityAnyone && input.EligibilityMode != EligibilityRoles {
		return input, apperror.Invalid("eligibilityMode is invalid")
	}
	if input.EligibilityMode == EligibilityRoles && len(input.EligibleRoleIDs) == 0 {
		return input, apperror.Invalid("role eligibility requires at least one Role")
	}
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
	return input, nil
}

// MaxRequiredTrainings bounds the trainings a position or a registration may require.
const MaxRequiredTrainings = 20

// validatePublicSignup checks the public signup mode: people without an account can only sign up where any member
// could, and such a position or registration is always listed on the public page.
func validatePublicSignup(
	mode PublicSignup,
	isPublic bool,
	eligibility EligibilityMode,
) (PublicSignup, bool, error) {
	if mode == "" {
		mode = PublicSignupNone
	}
	switch mode {
	case PublicSignupNone:
		return mode, isPublic, nil
	case PublicSignupVerified, PublicSignupAnonymous:
		if eligibility != EligibilityAnyone {
			return mode, isPublic, apperror.Invalid("signup without an account needs eligibility anyone")
		}
		return mode, true, nil
	default:
		return mode, isPublic, apperror.Invalid("publicSignup is invalid")
	}
}

func uniqueIDs(values []uuid.UUID) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	result := make([]uuid.UUID, 0, len(values))
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result
}

// replaceRequirementTrainings sets the trainings a position requires; every training must exist.
func replaceRequirementTrainings(ctx context.Context, q *eventsdb.Queries, id uuid.UUID, trainingIDs []uuid.UUID) error {
	if err := q.DeleteEventRequirementTrainings(ctx, id); err != nil {
		return err
	}
	if len(trainingIDs) == 0 {
		return nil
	}
	count, err := q.CountExistingTrainings(ctx, uuidStrings(trainingIDs))
	if err != nil {
		return err
	}
	if count != int64(len(trainingIDs)) {
		return apperror.Invalid("a required training does not exist")
	}
	for _, trainingID := range trainingIDs {
		if err := q.AddEventRequirementTraining(
			ctx,
			eventsdb.AddEventRequirementTrainingParams{RequirementID: id, TrainingID: trainingID},
		); err != nil {
			return databaseError(err)
		}
	}
	return nil
}

func replaceRequirementRoles(
	ctx context.Context,
	q *eventsdb.Queries,
	id uuid.UUID,
	mode EligibilityMode,
	roleIDs []uuid.UUID,
) error {
	if err := q.ReplaceEventRequirementRoles(ctx, id); err != nil {
		return err
	}
	if mode == EligibilityAnyone {
		return nil
	}
	seen := map[uuid.UUID]struct{}{}
	for _, roleID := range roleIDs {
		if _, ok := seen[roleID]; ok {
			continue
		}
		seen[roleID] = struct{}{}
		if err := q.AddEventRequirementRole(
			ctx,
			eventsdb.AddEventRequirementRoleParams{RequirementID: id, RoleID: roleID},
		); err != nil {
			return databaseError(err)
		}
	}
	return nil
}
func assignmentFromRow(row eventsdb.EventShiftAssignment) Assignment {
	return Assignment{
		ID:                            row.ID,
		EventID:                       row.EventID,
		ShiftID:                       row.ShiftID,
		RequirementID:                 row.RequirementID,
		PersonID:                      row.PersonID,
		IsAnonymous:                   row.IsAnonymous,
		FirstName:                     row.FirstNameSnapshot,
		LastName:                      row.LastNameSnapshot,
		Email:                         row.EmailSnapshot,
		Source:                        AssignmentSource(row.Source),
		Status:                        AssignmentStatus(row.Status),
		ConflictOverriddenByAccountID: row.ConflictOverriddenByAccountID,
		CancelledAt:                   pgTime(row.CancelledAt),
		PersonalDataErasedAt:          pgTime(row.PersonalDataErasedAt),
		Version:                       int64(row.Version),
		CreatedAt:                     row.CreatedAt,
		UpdatedAt:                     row.UpdatedAt,
	}
}
