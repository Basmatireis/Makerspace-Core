package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"
)

func (s *Server) ListEventTrainings(
	ctx context.Context,
	_ openapi.ListEventTrainingsRequestObject,
) (openapi.ListEventTrainingsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.events.ListTrainings(ctx, p)
	if err != nil {
		return nil, err
	}
	result := make([]openapi.EventTraining, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.EventTraining{Id: item.ID, Name: item.Name})
	}
	return openapi.ListEventTrainings200JSONResponse{Items: result}, nil
}

func (s *Server) ListEventAttendance(
	ctx context.Context,
	r openapi.ListEventAttendanceRequestObject,
) (openapi.ListEventAttendanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.events.ListAttendance(ctx, p, r.EventId)
	if err != nil {
		return nil, err
	}
	result := make([]openapi.EventAttendance, 0, len(items))
	for _, item := range items {
		result = append(result, eventAttendanceDTO(item))
	}
	return openapi.ListEventAttendance200JSONResponse{Items: result}, nil
}

func (s *Server) CreateEventAttendance(
	ctx context.Context,
	r openapi.CreateEventAttendanceRequestObject,
) (openapi.CreateEventAttendanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := eventAttendanceInput(
		r.Body.Capacity,
		r.Body.EligibilityMode,
		r.Body.RoleIds,
		r.Body.TrainingIds,
		r.Body.PublicSignup,
		r.Body.IsPublic,
	)
	input.SessionID, input.ShiftID = nullableUUID(r.Body.SessionId), nullableUUID(r.Body.ShiftId)
	item, err := s.events.CreateAttendance(ctx, p, r.EventId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateEventAttendance201JSONResponse(eventAttendanceDTO(item)), nil
}

func (s *Server) UpdateEventAttendance(
	ctx context.Context,
	r openapi.UpdateEventAttendanceRequestObject,
) (openapi.UpdateEventAttendanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := eventAttendanceInput(
		r.Body.Capacity,
		r.Body.EligibilityMode,
		r.Body.RoleIds,
		r.Body.TrainingIds,
		r.Body.PublicSignup,
		r.Body.IsPublic,
	)
	item, err := s.events.UpdateAttendance(
		ctx,
		p,
		r.EventId,
		r.EventAttendanceId,
		input,
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateEventAttendance200JSONResponse(eventAttendanceDTO(item)), nil
}

func (s *Server) DeleteEventAttendance(
	ctx context.Context,
	r openapi.DeleteEventAttendanceRequestObject,
) (openapi.DeleteEventAttendanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err := s.events.DeleteAttendance(
		ctx,
		p,
		r.EventId,
		r.EventAttendanceId,
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeleteEventAttendance204Response{}, nil
}

func (s *Server) RegisterForEventAttendance(
	ctx context.Context,
	r openapi.RegisterForEventAttendanceRequestObject,
) (openapi.RegisterForEventAttendanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.events.Register(ctx, p, r.EventId, r.EventAttendanceId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.RegisterForEventAttendance201JSONResponse(eventAttendeeDTO(item)), nil
}

func (s *Server) AddEventAttendee(
	ctx context.Context,
	r openapi.AddEventAttendeeRequestObject,
) (openapi.AddEventAttendeeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.events.AddAttendee(ctx, p, r.EventId, r.EventAttendanceId, events.AttendeeInput{
		PersonID:  nullableUUID(r.Body.PersonId),
		FirstName: stringValue(r.Body.FirstName),
		LastName:  stringValue(r.Body.LastName),
		Email:     nullableStringPointer(r.Body.Email),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.AddEventAttendee201JSONResponse(eventAttendeeDTO(item)), nil
}

func (s *Server) CancelEventAttendee(
	ctx context.Context,
	r openapi.CancelEventAttendeeRequestObject,
) (openapi.CancelEventAttendeeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.events.CancelAttendee(ctx, p, r.EventId, r.EventAttendeeId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.CancelEventAttendee204Response{}, nil
}

func (s *Server) RequestPublicEventEmailCode(
	ctx context.Context,
	r openapi.RequestPublicEventEmailCodeRequestObject,
) (openapi.RequestPublicEventEmailCodeResponseObject, error) {
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err := s.events.RequestEmailCode(
		ctx, r.PublicId, eventCaller(ctx, r.Params.Language), string(r.Body.Email),
	); err != nil {
		return nil, err
	}
	return openapi.RequestPublicEventEmailCode204Response{
		Headers: openapi.RequestPublicEventEmailCode204ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) CreatePublicEventRegistration(
	ctx context.Context,
	r openapi.CreatePublicEventRegistrationRequestObject,
) (openapi.CreatePublicEventRegistrationResponseObject, error) {
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	result, err := s.events.RegisterPublic(ctx, r.PublicId, eventCaller(ctx, r.Params.Language), r.EventAttendanceId,
		events.PublicRegistrationInput{
			FirstName: stringValue(r.Body.FirstName),
			LastName:  stringValue(r.Body.LastName),
			Email:     nullableStringPointer(r.Body.Email),
			EmailCode: nullableStringPointer(r.Body.EmailCode),
			Anonymous: r.Body.Anonymous,
		}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreatePublicEventRegistration201JSONResponse{
		Body: openapi.PublicEventRegistrationResult{
			Id:               result.Attendee.ID,
			AttendanceId:     result.Attendee.AttendanceID,
			IsAnonymous:      result.Attendee.IsAnonymous,
			ManagementUrl:    nullablePointer[string](result.ManagementURL, func(x string) string { return x }),
			ConfirmationSent: &result.ConfirmationSent,
		},
		Headers: openapi.CreatePublicEventRegistration201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) CancelCurrentEventRegistration(
	ctx context.Context,
	r openapi.CancelCurrentEventRegistrationRequestObject,
) (openapi.CancelCurrentEventRegistrationResponseObject, error) {
	if err := s.events.CancelPublicRegistration(ctx, r.Params.XEventSignupToken, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.CancelCurrentEventRegistration204Response{
		Headers: openapi.CancelCurrentEventRegistration204ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func eventAttendanceInput(
	capacity nullable.Nullable[int],
	mode openapi.EventEligibilityMode,
	roleIDs, trainingIDs []openapi.UUIDv7,
	publicSignup openapi.EventPublicSignup,
	isPublic bool,
) events.AttendanceInput {
	var capacityValue *int
	if capacity.IsSpecified() && !capacity.IsNull() {
		value := capacity.MustGet()
		capacityValue = &value
	}
	return events.AttendanceInput{
		Capacity:        capacityValue,
		EligibilityMode: events.EligibilityMode(mode),
		RoleIDs:         append([]uuid.UUID{}, roleIDs...),
		TrainingIDs:     append([]uuid.UUID{}, trainingIDs...),
		PublicSignup:    events.PublicSignup(publicSignup),
		IsPublic:        isPublic,
	}
}

func eventAttendanceDTO(v events.Attendance) openapi.EventAttendance {
	roles := make([]openapi.EventRole, 0, len(v.Roles))
	for _, role := range v.Roles {
		roles = append(roles, openapi.EventRole{Id: role.ID, Name: role.Name})
	}
	trainings := make([]openapi.EventTraining, 0, len(v.Trainings))
	for _, training := range v.Trainings {
		trainings = append(trainings, openapi.EventTraining{Id: training.ID, Name: training.Name})
	}
	result := openapi.EventAttendance{
		Id:               v.ID,
		EventId:          v.EventID,
		SessionId:        nullablePointer[openapi.UUIDv7](v.SessionID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
		ShiftId:          nullablePointer[openapi.UUIDv7](v.ShiftID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
		Capacity:         nullableInt(v.Capacity),
		EligibilityMode:  openapi.EventEligibilityMode(v.EligibilityMode),
		Roles:            roles,
		Trainings:        trainings,
		PublicSignup:     openapi.EventPublicSignup(v.PublicSignup),
		IsPublic:         v.IsPublic,
		AttendeeCount:    v.AttendeeCount,
		MyAttendeeId:     nullablePointer[openapi.UUIDv7](v.OwnAttendeeID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
		MissingRoles:     v.MissingRoles,
		MissingTrainings: nonNilStrings(v.MissingTrainings),
		Version:          v.Version,
		CreatedAt:        v.CreatedAt,
		UpdatedAt:        v.UpdatedAt,
		Attendees:        nullable.NewNullNullable[[]openapi.EventAttendee](),
		Invitation: nullablePointer(v.Invitation, func(x events.InvitationResponse) openapi.EventInvitationResponse {
			return openapi.EventInvitationResponse(x)
		}),
	}
	if v.AttendeesIncluded {
		attendees := make([]openapi.EventAttendee, 0, len(v.Attendees))
		for _, attendee := range v.Attendees {
			attendees = append(attendees, eventAttendeeDTO(attendee))
		}
		result.Attendees = nullable.NewNullableWithValue(attendees)
	}
	return result
}

func eventAttendeeDTO(v events.Attendee) openapi.EventAttendee {
	text := func(x string) string { return x }
	return openapi.EventAttendee{
		Id:           v.ID,
		AttendanceId: v.AttendanceID,
		PersonId:     nullablePointer[openapi.UUIDv7](v.PersonID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
		FirstName:    nullablePointer[string](v.FirstName, text),
		LastName:     nullablePointer[string](v.LastName, text),
		Email:        nullablePointer[string](v.Email, text),
		IsAnonymous:  v.IsAnonymous,
		Source:       openapi.EventAttendeeSource(v.Source),
		Version:      v.Version,
		CreatedAt:    v.CreatedAt,
	}
}

func publicAttendanceDTOs(values []events.PublicAttendance) []openapi.PublicEventAttendance {
	result := make([]openapi.PublicEventAttendance, 0, len(values))
	for _, v := range values {
		result = append(result, openapi.PublicEventAttendance{
			Id:           v.ID,
			SessionId:    nullablePointer[openapi.UUIDv7](v.SessionID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
			ShiftId:      nullablePointer[openapi.UUIDv7](v.ShiftID, func(x uuid.UUID) openapi.UUIDv7 { return x }),
			Capacity:     nullableInt(v.Capacity),
			FreePlaces:   nullableInt(v.FreePlaces),
			PublicSignup: openapi.EventPublicSignup(v.PublicSignup),
			Open:         v.Open,
		})
	}
	return result
}

func stringValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
