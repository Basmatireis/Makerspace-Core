package httpapi

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
)

// rememberedSessionResponse sends the session cookies the browser already has again, with the session's new end.
type rememberedSessionResponse struct {
	config  config.Config
	session auth.Session
	body    openapi.SessionContext
}

func (response rememberedSessionResponse) VisitRememberOwnSessionResponse(w http.ResponseWriter) error {
	w.Header().Set("Cache-Control", "no-store")
	setSessionCookies(w, response.config, response.session)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	return json.NewEncoder(w).Encode(response.body)
}

func (s *Server) RememberOwnSession(
	ctx context.Context,
	_ openapi.RememberOwnSessionRequestObject,
) (openapi.RememberOwnSessionResponseObject, error) {
	authenticated, ok := ctx.Value(authenticatedContextKey).(auth.Authenticated)
	request, sent := ctx.Value(httpRequestContextKey).(*http.Request)
	if !ok || !sent {
		return nil, apperror.Unauthenticated
	}
	token, err := request.Cookie(s.config.SessionCookieName)
	if err != nil {
		return nil, apperror.Unauthenticated
	}
	csrf, err := request.Cookie(s.config.CSRFCookieName)
	if err != nil {
		return nil, apperror.Unauthenticated
	}
	session, err := s.auth.RememberSession(ctx, authenticated.Principal, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	session.Token, session.CSRFToken = token.Value, csrf.Value
	return rememberedSessionResponse{config: s.config, session: session, body: openapi.SessionContext{
		IdleExpiresAt: session.IdleExpiresAt, AbsoluteExpiresAt: session.AbsoluteExpiry,
		PostSessionDestination: openapi.PostSessionDestination(session.PostSessionDestination),
		Restriction:            sessionRestrictionDTO(authenticated.Restriction),
	}}, nil
}

func (s *Server) ListOwnDevices(
	ctx context.Context,
	_ openapi.ListOwnDevicesRequestObject,
) (openapi.ListOwnDevicesResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	devices, err := s.auth.OwnDevices(ctx, principal)
	if err != nil {
		return nil, err
	}
	items := make([]openapi.OwnDevice, 0, len(devices))
	for _, device := range devices {
		items = append(items, openapi.OwnDevice{
			Id: device.ID, Name: nullableString(device.Name), Current: device.Current, SignedIn: device.SignedIn,
			Remembered: device.Remembered, Push: device.Push, SignedInAt: device.SignedInAt, LastUsedAt: device.LastUsedAt,
		})
	}
	return openapi.ListOwnDevices200JSONResponse{Items: items}, nil
}

func (s *Server) RemoveOwnDevice(
	ctx context.Context,
	request openapi.RemoveOwnDeviceRequestObject,
) (openapi.RemoveOwnDeviceResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err = s.auth.RemoveOwnDevice(ctx, principal, request.DeviceId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.RemoveOwnDevice204Response{}, nil
}
