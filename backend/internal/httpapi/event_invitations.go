package httpapi

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
)

func (s *Server) ListEventInvitations(
	ctx context.Context,
	r openapi.ListEventInvitationsRequestObject,
) (openapi.ListEventInvitationsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.events.ListInvitations(ctx, p, r.EventId)
	if err != nil {
		return nil, err
	}
	result := make([]openapi.EventInvitation, 0, len(items))
	for _, item := range items {
		person := personIdentityDTO(item.PersonID, item.Details)
		result = append(result, openapi.EventInvitation{
			Id: item.ID, AttendanceId: item.AttendanceID, PersonId: item.PersonID, FirstName: item.FirstName,
			LastName:    item.LastName,
			RoleId:      nullablePointer(item.RoleID, func(v uuid.UUID) openapi.UUIDv7 { return v }),
			RoleName:    nullableString(item.RoleName),
			Response:    openapi.EventInvitationResponse(item.Response),
			RespondedAt: nullablePointer(item.RespondedAt, func(v time.Time) time.Time { return v }),
			CreatedAt:   item.CreatedAt,
			SharesName:  person.sharesName, Email: item.Email, ProfileImageUrl: person.profileImageURL,
		})
	}
	return openapi.ListEventInvitations200JSONResponse{Items: result}, nil
}

func (s *Server) InviteToEvent(
	ctx context.Context,
	r openapi.InviteToEventRequestObject,
) (openapi.InviteToEventResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := events.InvitationInput{AttendanceID: r.Body.AttendanceId, Message: nullableStringPointer(r.Body.Message)}
	if r.Body.PersonIds != nil {
		input.PersonIDs = *r.Body.PersonIds
	}
	if r.Body.RoleIds != nil {
		input.RoleIDs = *r.Body.RoleIds
	}
	if r.Body.ExcludedPersonIds != nil {
		input.ExcludedPersonIDs = *r.Body.ExcludedPersonIds
	}
	result, err := s.events.Invite(ctx, p, r.EventId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.InviteToEvent200JSONResponse{
		Invited: result.Invited, AlreadyInvited: result.AlreadyInvited, WithoutAccess: result.WithoutAccess,
	}, nil
}

func (s *Server) PreviewEventInvitation(
	ctx context.Context,
	r openapi.PreviewEventInvitationRequestObject,
) (openapi.PreviewEventInvitationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := events.InvitationInput{AttendanceID: r.Body.AttendanceId}
	if r.Body.PersonIds != nil {
		input.PersonIDs = *r.Body.PersonIds
	}
	if r.Body.RoleIds != nil {
		input.RoleIDs = *r.Body.RoleIds
	}
	preview, err := s.events.PreviewInvitation(ctx, p, r.EventId, input)
	if err != nil {
		return nil, err
	}
	people := make([]openapi.EventInvitee, 0, len(preview.People))
	for _, person := range preview.People {
		details := personIdentityDTO(person.PersonID, person.Details)
		people = append(people, openapi.EventInvitee{
			PersonId: person.PersonID, FirstName: person.FirstName, LastName: person.LastName,
			SharesName: details.sharesName, Email: person.Email, ProfileImageUrl: details.profileImageURL,
		})
	}
	return openapi.PreviewEventInvitation200JSONResponse{
		People: people, AlreadyInvited: preview.AlreadyInvited, WithoutAccess: preview.WithoutAccess,
	}, nil
}

func (s *Server) DeleteEventInvitation(
	ctx context.Context,
	r openapi.DeleteEventInvitationRequestObject,
) (openapi.DeleteEventInvitationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.events.DeleteInvitation(ctx, p, r.EventId, r.EventInvitationId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteEventInvitation204Response{}, nil
}

func (s *Server) DeclineEventInvitation(
	ctx context.Context,
	r openapi.DeclineEventInvitationRequestObject,
) (openapi.DeclineEventInvitationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.events.DeclineInvitation(ctx, p, r.EventId, r.EventAttendanceId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeclineEventInvitation204Response{}, nil
}
