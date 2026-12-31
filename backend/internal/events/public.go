package events

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Service) GetPublic(ctx context.Context, publicID string) (PublicEvent, error) {
	q := eventsdb.New(s.pool)
	event, err := q.GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicEvent{}, apperror.NotFound
	}
	if err != nil {
		return PublicEvent{}, err
	}
	if event.PublicTitle == nil {
		return PublicEvent{}, apperror.NotFound
	}
	status := EventStatus(event.Status)
	result := PublicEvent{
		PublicID:      event.PublicID,
		Title:         *event.PublicTitle,
		Description:   event.PublicDescription,
		Location:      event.PublicLocation,
		TitleEn:       event.PublicTitleEn,
		DescriptionEn: event.PublicDescriptionEn,
		LocationEn:    event.PublicLocationEn,
		Color:         displayColor(event.ID, event.Color),
		Status:        status,
		TimeZone:      s.cfg.MakerspaceTimeZone,
		// Signups open only for confirmed events; drafts and closed events show their shifts as information.
		PublicSignupEnabled: event.PublicSignupEnabled && status == EventStatusConfirmed,
		Drawing:             event.PageDrawing,
	}
	// Without a choice of its own the page follows the overview.
	if result.Drawing == nil {
		result.Drawing = event.OverviewDrawing
	}
	sessions, err := q.ListEventSessions(ctx, event.ID)
	if err != nil {
		return PublicEvent{}, err
	}
	result.Sessions = []Session{}
	for _, row := range sessions {
		if row.IsPublic && SessionStatus(row.Status) == SessionStatusScheduled {
			item := sessionFromRow(row)
			item.Description = row.Description
			result.Sessions = append(result.Sessions, item)
		}
	}
	shifts, err := q.ListEventShifts(ctx, event.ID)
	if err != nil {
		return PublicEvent{}, err
	}
	requirements, err := q.ListEventRequirements(ctx, event.ID)
	if err != nil {
		return PublicEvent{}, err
	}
	byShift := map[uuid.UUID][]Requirement{}
	for _, row := range requirements {
		// Only listed positions appear; a position open to people without an account is always listed.
		if !row.IsPublic {
			continue
		}
		remaining := int(row.RequiredCount) - int(row.FilledCount)
		availability := AvailabilityAvailable
		if remaining <= 0 {
			availability = AvailabilityFull
		}
		item := Requirement{
			ID:              row.ID,
			EventID:         uuid.Nil,
			ShiftID:         row.ShiftID,
			Name:            row.Name,
			Description:     row.Description,
			RequiredCount:   int(row.RequiredCount),
			FilledCount:     int(row.FilledCount),
			EligibilityMode: EligibilityMode(row.EligibilityMode),
			PublicSignup:    PublicSignup(row.PublicSignup),
			IsPublic:        true,
			Availability:    availability,
			Version:         int64(row.Version),
		}
		if PublicSignup(row.PublicSignup) == PublicSignupNone && remaining > 0 {
			item.Availability = AvailabilityAuthenticatedOnly
		}
		byShift[row.ShiftID] = append(byShift[row.ShiftID], item)
	}
	result.Shifts = []PublicShift{}
	now := time.Now().UTC()
	for _, row := range shifts {
		if !row.IsPublic || ShiftStatus(row.Status) == ShiftStatusCancelled {
			continue
		}
		shift := Shift{
			ID:                  row.ID,
			EventID:             uuid.Nil,
			SessionID:           row.SessionID,
			Name:                row.Name,
			Description:         row.Description,
			StartsAt:            row.StartsAt,
			EndsAt:              row.EndsAt,
			SignupOpensAt:       pgTime(row.SignupOpensAt),
			SignupClosesAt:      pgTime(row.SignupClosesAt),
			IsPublic:            true,
			Status:              ShiftStatus(row.Status),
			LinkedSessionStatus: optional.Convert[SessionStatus](row.SessionStatus),
			Version:             int64(row.Version),
		}
		block := shiftSignupBlock(
			status,
			ShiftStatus(row.Status),
			row.SessionStatus,
			row.EndsAt,
			pgTime(row.SignupOpensAt),
			pgTime(row.SignupClosesAt),
			now,
		)
		items := byShift[row.ID]
		if !result.PublicSignupEnabled || block != signupAllowed {
			// A shift that has ended or stopped taking signups says so, instead of "not open yet".
			unavailable := AvailabilityNotOpen
			if result.PublicSignupEnabled && block == signupBlockClosed {
				unavailable = AvailabilityClosed
			}
			for i := range items {
				items[i].Availability = unavailable
			}
		}
		result.Shifts = append(result.Shifts, PublicShift{Shift: shift, Requirements: items})
	}
	files, err := q.ListEventFiles(ctx, event.ID)
	if err != nil {
		return PublicEvent{}, err
	}
	result.Files = []EventFile{}
	for _, row := range files {
		if row.IsBanner || row.IsOverviewBanner {
			if FileVisibility(row.Visibility) == FileVisibilityPublic && (row.IsBanner || event.PageDrawing == nil) {
				result.HasBanner = true
				if row.IsBanner {
					result.BannerTextColor, result.BannerBackgroundColor = row.BannerTextColor, row.BannerBackgroundColor
				}
			}
			continue
		}
		if FileVisibility(row.Visibility) == FileVisibilityPublic {
			result.Files = append(
				result.Files,
				EventFile{
					ID:               row.ID,
					EventID:          uuid.Nil,
					FileID:           uuid.Nil,
					Description:      row.Description,
					Visibility:       FileVisibilityPublic,
					IsBanner:         false,
					OriginalFilename: row.OriginalFilename,
					ContentType:      row.ContentType,
					SizeBytes:        row.SizeBytes,
					Version:          int64(row.Version),
					CreatedAt:        row.CreatedAt,
					UpdatedAt:        row.UpdatedAt,
				},
			)
		}
	}
	attendance, err := publicAttendance(ctx, q, event, time.Now().UTC())
	if err != nil {
		return PublicEvent{}, err
	}
	listed := map[uuid.UUID]bool{}
	for _, session := range result.Sessions {
		listed[session.ID] = true
	}
	for _, shift := range result.Shifts {
		listed[shift.ID] = true
	}
	result.Attendance = []PublicAttendance{}
	for _, item := range attendance {
		// A registration for a programme item or shift is shown only with that item.
		if (item.SessionID != nil && !listed[*item.SessionID]) || (item.ShiftID != nil && !listed[*item.ShiftID]) {
			continue
		}
		// Registrations follow their own public signup setting, but only a confirmed event takes them.
		if result.Status != EventStatusConfirmed {
			item.Open = false
		}
		result.Attendance = append(result.Attendance, item)
	}
	return result, nil
}

func (s *Service) SignupAnonymous(
	ctx context.Context,
	publicID string,
	caller Caller,
	input AssignmentInput,
	requestID *uuid.UUID,
) (SignupResult, error) {
	var emailNormalized *string
	if !input.Anonymous {
		var err error
		_, emailNormalized, err = requiredEmailContact(input.Email)
		if err != nil {
			return SignupResult{}, err
		}
	}
	if !s.limiter.allow(caller, publicID, emailNormalized) {
		return SignupResult{}, apperror.RateLimited("signup_rate_limited", "Too many signup attempts", signupRateWindow)
	}
	event, err := eventsdb.New(s.pool).GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return SignupResult{}, apperror.NotFound
	}
	if err != nil {
		return SignupResult{}, err
	}
	input.PersonID = nil
	input.caller = caller
	requirement, err := eventsdb.New(s.pool).GetEventRequirement(ctx, eventsdb.GetEventRequirementParams{
		ID: input.RequirementID, ShiftID: input.ShiftID, EventID: event.ID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return SignupResult{}, signupUnavailable()
	}
	if err != nil {
		return SignupResult{}, err
	}
	switch PublicSignup(requirement.PublicSignup) {
	case PublicSignupAnonymous:
		if input.Anonymous {
			assignment, anonymousErr := s.createAnonymousAssignment(ctx, event.ID, input, requestID)
			if anonymousErr != nil {
				return SignupResult{}, anonymousErr
			}
			assignment.PublicID = publicID
			return SignupResult{Assignment: assignment}, nil
		}
	case PublicSignupVerified:
		if input.Anonymous {
			return SignupResult{}, signupUnavailable()
		}
	default:
		return SignupResult{}, signupUnavailable()
	}
	// With details, the e-mail address must be confirmed by a code, also where anonymous signup would do.
	if emailNormalized == nil {
		return SignupResult{}, apperror.Invalid("email is required")
	}
	// A position that takes no signups right now says so before the code is checked.
	shift, err := eventsdb.New(s.pool).GetEventShift(ctx, eventsdb.GetEventShiftParams{ID: input.ShiftID, EventID: event.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return SignupResult{}, signupUnavailable()
	}
	if err != nil {
		return SignupResult{}, err
	}
	if !requirement.IsPublic || ShiftStatus(shift.Status) == ShiftStatusCancelled || !isEffectivePublicSignup(event, shift) {
		return SignupResult{}, signupUnavailable()
	}
	codeID, err := s.checkEmailCode(ctx, event.ID, *emailNormalized, input.EmailCode, requestID)
	if err != nil {
		return SignupResult{}, err
	}
	assignment, url, err := s.createAssignment(ctx, nil, event.ID, input, SourcePublicSignup, true, true, requestID)
	if err != nil {
		s.releaseEmailCode(ctx, codeID)
		return SignupResult{}, err
	}
	assignment.PublicID = publicID
	result := SignupResult{Assignment: assignment, ManagementURL: url}
	if url != nil {
		result.ConfirmationSent = s.sendSignupConfirmation(ctx, publicID, caller, signupConfirmation{
			email: *input.Email, managementURL: *url, shiftID: &input.ShiftID, requirementID: &input.RequirementID,
		}, requestID)
	}
	return result, nil
}

// createAnonymousAssignment counts one helper without any details on a position that takes anonymous signups.
func (s *Service) createAnonymousAssignment(
	ctx context.Context,
	eventID uuid.UUID,
	input AssignmentInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	shift, req, err := lockAssignmentTarget(ctx, q, eventID, input.ShiftID, input.RequirementID)
	if err != nil {
		return Assignment{}, err
	}
	if ShiftStatus(shift.Status) == ShiftStatusCancelled || !isEffectivePublicSignup(event, shift) ||
		PublicSignup(req.PublicSignup) != PublicSignupAnonymous {
		return Assignment{}, signupUnavailable()
	}
	count, err := q.CountActiveEventRequirementAssignments(ctx, req.ID)
	if err != nil {
		return Assignment{}, err
	}
	if count >= int64(req.RequiredCount) {
		return Assignment{}, signupUnavailable()
	}
	row, err := q.CreateAnonymousEventAssignment(ctx, eventsdb.CreateAnonymousEventAssignmentParams{
		ID: ids.New(), EventID: eventID, ShiftID: input.ShiftID, RequirementID: input.RequirementID,
	})
	if err != nil {
		return Assignment{}, databaseError(err)
	}
	if err = eventAudit(ctx, tx, nil, "event_assignment.created", "event_assignment", row.ID, requestID, nil,
		map[string]any{"eventId": eventID.String(), "shiftId": input.ShiftID.String()}); err != nil {
		return Assignment{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, err
	}
	return assignmentFromRow(row), nil
}

func (s *Service) SignupAuthenticated(
	ctx context.Context,
	principal authorization.Principal,
	publicID, clientIP string,
	signupFor SignupFor,
	input AssignmentInput,
	requestID *uuid.UUID,
) (SignupResult, error) {
	event, err := eventsdb.New(s.pool).GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return SignupResult{}, apperror.NotFound
	}
	if err != nil {
		return SignupResult{}, err
	}
	switch signupFor {
	case SignupForSelf:
		_, emailNormalized, normalizationErr := requiredEmailContact(input.Email)
		if normalizationErr != nil {
			return SignupResult{}, normalizationErr
		}
		if !s.limiter.allow(Caller{IP: clientIP}, publicID, emailNormalized) {
			return SignupResult{}, apperror.RateLimited(
				"signup_rate_limited",
				"Too many signup attempts",
				signupRateWindow,
			)
		}
		input.PersonID = &principal.PersonID
		assignment, _, err := s.createAssignment(
			ctx,
			&principal,
			event.ID,
			input,
			SourceAuthenticatedSelf,
			true,
			false,
			requestID,
		)
		assignment.PublicID = publicID
		return SignupResult{Assignment: assignment}, err
	case SignupForOther:
		_, emailNormalized, normalizationErr := requiredEmailContact(input.Email)
		if normalizationErr != nil {
			return SignupResult{}, normalizationErr
		}
		if !s.limiter.allow(Caller{IP: clientIP}, publicID, emailNormalized) {
			return SignupResult{}, apperror.RateLimited(
				"signup_rate_limited",
				"Too many signup attempts",
				signupRateWindow,
			)
		}
		input.PersonID = nil
		assignment, url, createErr := s.createAssignment(
			ctx,
			&principal,
			event.ID,
			input,
			SourceAuthenticatedOnBehalf,
			true,
			true,
			requestID,
		)
		assignment.PublicID = publicID
		return SignupResult{Assignment: assignment, ManagementURL: url}, createErr
	default:
		return SignupResult{}, apperror.Invalid("signupFor must be self or other")
	}
}

func (s *Service) GetManagedSignup(ctx context.Context, token string) (Assignment, error) {
	digest, err := managementDigest(token)
	if err != nil {
		return Assignment{}, apperror.NotFound
	}
	row, err := eventsdb.New(s.pool).GetEventAssignmentByTokenDigest(ctx, digest)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	result := assignmentFromRow(row)
	event, err := eventsdb.New(s.pool).GetEvent(ctx, row.EventID)
	if err != nil {
		return Assignment{}, err
	}
	result.PublicID = event.PublicID
	return result, nil
}

func (s *Service) UpdateManagedSignup(
	ctx context.Context,
	token string,
	input AssignmentUpdateInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	digest, err := managementDigest(token)
	if err != nil {
		return Assignment{}, apperror.NotFound
	}
	current, err := eventsdb.New(s.pool).GetEventAssignmentByTokenDigest(ctx, digest)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	event, err := eventsdb.New(s.pool).GetEvent(ctx, current.EventID)
	if err != nil {
		return Assignment{}, err
	}
	if input.ShiftID != nil || input.RequirementID != nil {
		if input.ShiftID == nil || input.RequirementID == nil {
			return Assignment{}, apperror.Invalid("shiftId and requirementId must be provided together")
		}
		result, err := s.moveAssignment(
			ctx,
			nil,
			digest,
			current.EventID,
			current.ID,
			*input.ShiftID,
			*input.RequirementID,
			input.ExpectedVersion,
			false,
			true,
			requestID,
		)
		result.PublicID = event.PublicID
		return result, err
	}
	result, err := s.updateAssignmentContact(ctx, nil, digest, uuid.Nil, uuid.Nil, input, requestID)
	result.PublicID = event.PublicID
	return result, err
}

func (s *Service) CancelManagedSignup(
	ctx context.Context,
	token string,
	expected int64,
	requestID *uuid.UUID,
) (Assignment, error) {
	digest, err := managementDigest(token)
	if err != nil {
		return Assignment{}, apperror.NotFound
	}
	row, err := eventsdb.New(s.pool).GetEventAssignmentByTokenDigest(ctx, digest)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	event, err := eventsdb.New(s.pool).GetEvent(ctx, row.EventID)
	if err != nil {
		return Assignment{}, err
	}
	result, err := s.cancelAssignment(ctx, nil, digest, row.EventID, row.ID, expected, requestID)
	result.PublicID = event.PublicID
	return result, err
}

func (s *Service) ListOwnAssignments(
	ctx context.Context,
	principal authorization.Principal,
	publicID string,
) ([]Assignment, error) {
	rows, err := eventsdb.New(s.pool).
		ListOwnEventAssignments(
			ctx,
			eventsdb.ListOwnEventAssignmentsParams{PublicID: publicID, PersonID: &principal.PersonID},
		)
	if err != nil {
		return nil, err
	}
	result := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		item := assignmentFromRow(row)
		item.PublicID = publicID
		result = append(result, item)
	}
	return result, nil
}

func (s *Service) UpdateOwnAssignment(
	ctx context.Context,
	principal authorization.Principal,
	publicID string,
	id uuid.UUID,
	input AssignmentUpdateInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	event, err := eventsdb.New(s.pool).GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	if input.ShiftID != nil || input.RequirementID != nil {
		if input.ShiftID == nil || input.RequirementID == nil {
			return Assignment{}, apperror.Invalid("shiftId and requirementId must be provided together")
		}
		result, err := s.moveAssignment(
			ctx,
			&principal,
			nil,
			event.ID,
			id,
			*input.ShiftID,
			*input.RequirementID,
			input.ExpectedVersion,
			false,
			true,
			requestID,
		)
		result.PublicID = publicID
		return result, err
	}
	result, err := s.updateAssignmentContact(ctx, &principal, nil, event.ID, id, input, requestID)
	result.PublicID = publicID
	return result, err
}

func (s *Service) CancelOwnAssignment(
	ctx context.Context,
	principal authorization.Principal,
	publicID string,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (Assignment, error) {
	event, err := eventsdb.New(s.pool).GetEventByPublicID(ctx, publicID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	result, err := s.cancelAssignment(ctx, &principal, nil, event.ID, id, expected, requestID)
	result.PublicID = publicID
	return result, err
}

func (s *Service) updateAssignmentContact(
	ctx context.Context,
	principal *authorization.Principal,
	digest []byte,
	eventID, id uuid.UUID,
	input AssignmentUpdateInput,
	requestID *uuid.UUID,
) (Assignment, error) {
	if err := validateVersion(input.ExpectedVersion); err != nil {
		return Assignment{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	current, event, err := loadAuthorizedAssignment(ctx, q, principal, digest, eventID, id)
	if err != nil {
		return Assignment{}, err
	}
	if int64(current.Version) != input.ExpectedVersion {
		return Assignment{}, apperror.StaleWrite
	}
	if AssignmentStatus(current.Status) != AssignmentStatusActive || current.PersonalDataErasedAt.Valid {
		return Assignment{}, apperror.Conflict
	}
	if EventStatus(event.Status).Closed() {
		return Assignment{}, eventReadOnly()
	}
	firstName, lastName := "", ""
	if current.FirstNameSnapshot != nil {
		firstName = *current.FirstNameSnapshot
	}
	if current.LastNameSnapshot != nil {
		lastName = *current.LastNameSnapshot
	}
	changedFields := make([]string, 0, 4)
	if input.FirstNameSet || input.FirstName != "" {
		firstName, err = cleanRequired(input.FirstName, "firstName", 100)
		if err != nil {
			return Assignment{}, err
		}
		changedFields = append(changedFields, "firstName")
	}
	if input.LastNameSet || input.LastName != "" {
		lastName, err = cleanRequired(input.LastName, "lastName", 100)
		if err != nil {
			return Assignment{}, err
		}
		changedFields = append(changedFields, "lastName")
	}
	email := current.EmailSnapshot
	if input.EmailSet || input.Email != nil {
		email = input.Email
		changedFields = append(changedFields, "email")
	}
	if len(changedFields) == 0 {
		return Assignment{}, apperror.Invalid("at least one contact field must be provided")
	}
	emailDisplay, emailNormalized, err := requiredEmailContact(email)
	if err != nil {
		return Assignment{}, err
	}
	for _, key := range lockKeys(emailNormalized) {
		if err = q.AdvisoryLockEventContact(ctx, key); err != nil {
			return Assignment{}, err
		}
	}
	shift, err := q.GetEventShift(ctx, eventsdb.GetEventShiftParams{ID: current.ShiftID, EventID: current.EventID})
	if err != nil {
		return Assignment{}, err
	}
	conflicts, err := q.FindContactEventShiftConflicts(
		ctx,
		eventsdb.FindContactEventShiftConflictsParams{
			ExcludeAssignmentID: current.ID,
			EmailNormalized:     emailNormalized,
			EndsAt:              shift.EndsAt,
			StartsAt:            shift.StartsAt,
		},
	)
	if err != nil {
		return Assignment{}, err
	}
	if len(conflicts) != 0 {
		return Assignment{}, signupUnavailable()
	}
	row, err := q.UpdateEventAssignmentContact(
		ctx,
		eventsdb.UpdateEventAssignmentContactParams{
			FirstNameSnapshot: &firstName,
			LastNameSnapshot:  &lastName,
			EmailSnapshot:     emailDisplay,
			EmailNormalized:   emailNormalized,
			ID:                current.ID,
			ExpectedVersion:   int32(input.ExpectedVersion),
		},
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Assignment{}, signupUnavailable()
		}
		return Assignment{}, databaseError(err)
	}
	actorType := audit.ActorUnknown
	var actor *uuid.UUID
	if principal != nil {
		actor = &principal.AccountID
		actorType = audit.ActorUser
	}
	if err = audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorType:      actorType,
			ActorAccountID: actor,
			Action:         "event_assignment.updated",
			ResourceType:   "event_assignment",
			ResourceID:     &current.ID,
			RequestID:      requestID,
			ChangedFields:  changedFields,
			Metadata:       map[string]any{"eventId": current.EventID.String(), "shiftId": current.ShiftID.String()},
		},
	); err != nil {
		return Assignment{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, err
	}
	return assignmentFromRow(row), nil
}

func (s *Service) moveAssignment(
	ctx context.Context,
	principal *authorization.Principal,
	digest []byte,
	eventID, id, destinationShiftID, destinationRequirementID uuid.UUID,
	expected int64,
	override, publicFlow bool,
	requestID *uuid.UUID,
) (Assignment, error) {
	if err := validateVersion(expected); err != nil {
		return Assignment{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	current, event, err := loadAuthorizedAssignment(ctx, q, principal, digest, eventID, id)
	if err != nil {
		return Assignment{}, err
	}
	if int64(current.Version) != expected {
		return Assignment{}, apperror.StaleWrite
	}
	if AssignmentStatus(current.Status) != AssignmentStatusActive || current.PersonalDataErasedAt.Valid {
		return Assignment{}, apperror.Conflict
	}
	if EventStatus(event.Status).Closed() {
		return Assignment{}, eventReadOnly()
	}
	requirementIDs := []uuid.UUID{current.RequirementID}
	if destinationRequirementID != current.RequirementID {
		requirementIDs = append(requirementIDs, destinationRequirementID)
		if requirementIDs[1].String() < requirementIDs[0].String() {
			requirementIDs[0], requirementIDs[1] = requirementIDs[1], requirementIDs[0]
		}
	}
	for _, requirementID := range requirementIDs {
		if _, err = q.LockEventRequirement(ctx, requirementID); err != nil {
			return Assignment{}, err
		}
	}
	shift, err := q.GetEventShift(ctx, eventsdb.GetEventShiftParams{ID: destinationShiftID, EventID: current.EventID})
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	if ShiftStatus(shift.Status) == ShiftStatusCancelled {
		if publicFlow {
			return Assignment{}, signupUnavailable()
		}
		return Assignment{}, apperror.New(
			http.StatusConflict,
			"shift_cancelled",
			"Cancelled shifts cannot receive assignments",
		)
	}
	req, err := q.GetEventRequirement(
		ctx,
		eventsdb.GetEventRequirementParams{
			ID:      destinationRequirementID,
			ShiftID: destinationShiftID,
			EventID: current.EventID,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Assignment{}, apperror.NotFound
	}
	if err != nil {
		return Assignment{}, err
	}
	if publicFlow && !isEffectivePublicSignup(event, shift) {
		return Assignment{}, signupUnavailable()
	}
	if EligibilityMode(req.EligibilityMode) == EligibilityRoles {
		if current.PersonID == nil {
			return Assignment{}, signupUnavailable()
		}
		eligible, err := q.PersonEligibleForEventRequirement(
			ctx,
			eventsdb.PersonEligibleForEventRequirementParams{PersonID: *current.PersonID, RequirementID: req.ID},
		)
		if err != nil {
			return Assignment{}, err
		}
		if eligible == nil || !*eligible {
			return Assignment{}, signupUnavailable()
		}
	}
	if destinationRequirementID != current.RequirementID {
		count, err := q.CountActiveEventRequirementAssignments(ctx, destinationRequirementID)
		if err != nil {
			return Assignment{}, err
		}
		if count >= int64(req.RequiredCount) {
			return Assignment{}, signupUnavailable()
		}
	}
	conflict := false
	if current.PersonID != nil {
		if _, err = q.LockPersonForEventAssignment(ctx, *current.PersonID); err != nil {
			return Assignment{}, err
		}
		rows, err := q.FindPersonEventShiftConflicts(
			ctx,
			eventsdb.FindPersonEventShiftConflictsParams{
				PersonID:            current.PersonID,
				ExcludeAssignmentID: current.ID,
				EndsAt:              shift.EndsAt,
				StartsAt:            shift.StartsAt,
			},
		)
		if err != nil {
			return Assignment{}, err
		}
		conflict = len(rows) != 0
	} else {
		for _, key := range lockKeys(current.EmailNormalized) {
			if err = q.AdvisoryLockEventContact(ctx, key); err != nil {
				return Assignment{}, err
			}
		}
		rows, err := q.FindContactEventShiftConflicts(
			ctx,
			eventsdb.FindContactEventShiftConflictsParams{
				ExcludeAssignmentID: current.ID,
				EmailNormalized:     current.EmailNormalized,
				EndsAt:              shift.EndsAt,
				StartsAt:            shift.StartsAt,
			},
		)
		if err != nil {
			return Assignment{}, err
		}
		conflict = len(rows) != 0
	}
	var overrideActor *uuid.UUID
	if conflict {
		if publicFlow || !override || principal == nil || !principal.Has(authorization.EventsAssign) {
			return Assignment{}, signupUnavailable()
		}
		overrideActor = &principal.AccountID
	}
	row, err := q.MoveEventAssignment(
		ctx,
		eventsdb.MoveEventAssignmentParams{
			ShiftID:                       destinationShiftID,
			RequirementID:                 destinationRequirementID,
			ConflictOverriddenByAccountID: overrideActor,
			ID:                            current.ID,
			ExpectedVersion:               int32(expected),
		},
	)
	if err != nil {
		return Assignment{}, databaseError(err)
	}
	actorType := audit.ActorUnknown
	var actor *uuid.UUID
	if principal != nil {
		actor = &principal.AccountID
		actorType = audit.ActorUser
	}
	if err = audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorType:      actorType,
			ActorAccountID: actor,
			Action:         "event_assignment.moved",
			ResourceType:   "event_assignment",
			ResourceID:     &current.ID,
			RequestID:      requestID,
			ChangedFields:  []string{"shiftId", "requirementId"},
			Metadata:       map[string]any{"eventId": current.EventID.String(), "shiftId": destinationShiftID.String()},
		},
	); err != nil {
		return Assignment{}, err
	}
	if overrideActor != nil {
		if err = audit.Write(
			ctx,
			tx,
			audit.Event{
				ActorAccountID: overrideActor,
				Action:         "event_assignment.conflict_overridden",
				ResourceType:   "event_assignment",
				ResourceID:     &current.ID,
				RequestID:      requestID,
				Metadata:       map[string]any{"eventId": current.EventID.String(), "shiftId": destinationShiftID.String()},
			},
		); err != nil {
			return Assignment{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, err
	}
	return assignmentFromRow(row), nil
}

func (s *Service) cancelAssignment(
	ctx context.Context,
	principal *authorization.Principal,
	digest []byte,
	eventID, id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (Assignment, error) {
	if err := validateVersion(expected); err != nil {
		return Assignment{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	current, event, err := loadAuthorizedAssignment(ctx, q, principal, digest, eventID, id)
	if err != nil {
		return Assignment{}, err
	}
	if int64(current.Version) != expected {
		return Assignment{}, apperror.StaleWrite
	}
	if AssignmentStatus(current.Status) != AssignmentStatusActive {
		return Assignment{}, apperror.Conflict
	}
	if EventStatus(event.Status).Closed() {
		return Assignment{}, eventReadOnly()
	}
	var actor *uuid.UUID
	actorType := audit.ActorUnknown
	if principal != nil {
		actor = &principal.AccountID
		actorType = audit.ActorUser
	}
	row, err := q.CancelEventAssignment(
		ctx,
		eventsdb.CancelEventAssignmentParams{
			CancelledByAccountID: actor,
			ID:                   current.ID,
			ExpectedVersion:      int32(expected),
		},
	)
	if err != nil {
		return Assignment{}, databaseError(err)
	}
	if err = audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorType:      actorType,
			ActorAccountID: actor,
			Action:         "event_assignment.cancelled",
			ResourceType:   "event_assignment",
			ResourceID:     &current.ID,
			RequestID:      requestID,
			ChangedFields:  []string{"status"},
			Metadata:       map[string]any{"eventId": current.EventID.String(), "shiftId": current.ShiftID.String()},
		},
	); err != nil {
		return Assignment{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Assignment{}, err
	}
	return assignmentFromRow(row), nil
}

// loadAuthorizedAssignment locks the assignment's event and then the assignment, the same order as every other
// assignment write, so concurrent joins, moves and cancellations cannot deadlock.
func loadAuthorizedAssignment(
	ctx context.Context,
	q *eventsdb.Queries,
	principal *authorization.Principal,
	digest []byte,
	eventID, id uuid.UUID,
) (eventsdb.EventShiftAssignment, eventsdb.Event, error) {
	var row eventsdb.EventShiftAssignment
	var event eventsdb.Event
	if len(digest) != 0 {
		unlocked, err := q.GetEventAssignmentByTokenDigest(ctx, digest)
		if errors.Is(err, pgx.ErrNoRows) {
			return row, event, apperror.NotFound
		}
		if err != nil {
			return row, event, err
		}
		eventID = unlocked.EventID
	}
	event, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, event, apperror.NotFound
	}
	if err != nil {
		return row, event, err
	}
	if len(digest) != 0 {
		row, err = q.GetEventAssignmentByTokenDigestForUpdate(ctx, digest)
	} else {
		row, err = q.GetEventAssignmentForUpdate(
			ctx,
			eventsdb.GetEventAssignmentForUpdateParams{ID: id, EventID: eventID},
		)
	}
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && row.EventID != eventID) {
		return row, event, apperror.NotFound
	}
	if err != nil {
		return row, event, err
	}
	if principal != nil && !principal.Has(authorization.EventsAssign) &&
		(row.PersonID == nil || *row.PersonID != principal.PersonID) {
		return row, event, apperror.NotFound
	}
	return row, event, nil
}

func managementDigest(token string) ([]byte, error) {
	if len(token) != 43 {
		return nil, errors.New("invalid token")
	}
	return security.DigestToken(token), nil
}

// UpcomingPublicEvent is the minimal, already-public description of an upcoming event occurrence.
type UpcomingPublicEvent struct {
	Title    string
	StartsAt time.Time
	EndsAt   time.Time
	Location string
}

// ListUpcomingPublic returns the next public sessions, one per publicly visible event, soonest first.
// It exposes only title, start and location.
func (s *Service) ListUpcomingPublic(ctx context.Context, now time.Time, limit int) ([]UpcomingPublicEvent, error) {
	rows, err := eventsdb.New(s.pool).
		ListUpcomingPublicEventSessions(
			ctx,
			eventsdb.ListUpcomingPublicEventSessionsParams{Now: now.UTC(), RowLimit: int32(limit)},
		)
	if err != nil {
		return nil, err
	}
	result := make([]UpcomingPublicEvent, 0, len(rows))
	for _, row := range rows {
		result = append(
			result,
			UpcomingPublicEvent{
				Title: row.Title, StartsAt: row.StartsAt.UTC(), EndsAt: row.EndsAt.UTC(), Location: row.Location,
			},
		)
	}
	return result, nil
}

// PublicOccurrence is one public session of a publicly visible event, for calendars.
type PublicOccurrence struct {
	UpcomingPublicEvent
	PublicID            string
	Color               string
	TitleEn, LocationEn *string
}

// ListPublicBetween returns the public sessions of publicly visible events that overlap [from, to), past
// ones included, soonest first. It exposes only what the event's public page shows.
func (s *Service) ListPublicBetween(ctx context.Context, from, to time.Time, limit int) ([]PublicOccurrence, error) {
	rows, err := eventsdb.New(s.pool).ListPublicEventSessionsBetween(ctx, eventsdb.ListPublicEventSessionsBetweenParams{
		RangeStart: from.UTC(), RangeEnd: to.UTC(), RowLimit: int32(limit),
	})
	if err != nil {
		return nil, err
	}
	result := make([]PublicOccurrence, 0, len(rows))
	for _, row := range rows {
		result = append(result, PublicOccurrence{
			UpcomingPublicEvent: UpcomingPublicEvent{
				Title: row.Title, StartsAt: row.StartsAt.UTC(), EndsAt: row.EndsAt.UTC(), Location: row.Location,
			},
			PublicID: row.PublicID, Color: displayColor(row.ID, row.Color), TitleEn: row.TitleEn, LocationEn: optional.Trimmed(&row.LocationEn),
		})
	}
	return result, nil
}
