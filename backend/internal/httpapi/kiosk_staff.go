package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
)

// kioskStaffCookiePath scopes the unlock cookie to the staff API of the kiosk; no other request carries it.
const kioskStaffCookiePath = apiBasePath + "/terminal/staff"

// kioskStaffCookieName falls back to the development name for configurations built without it (tests, tools).
func kioskStaffCookieName(cfg config.Config) string {
	if cfg.KioskStaffCookieName != "" {
		return cfg.KioskStaffCookieName
	}
	return "makerspace_kiosk_staff"
}

func kioskStaffCookie(cfg config.Config, value string, expires time.Time, maxAge int) *http.Cookie {
	//nolint:gosec // Secure follows config (development runs on plain HTTP); HttpOnly and SameSite=Strict are explicit
	return &http.Cookie{
		Name: kioskStaffCookieName(cfg), Value: value, Path: kioskStaffCookiePath, Expires: expires, MaxAge: maxAge,
		HttpOnly: true, Secure: cfg.SessionCookieSecure, SameSite: http.SameSiteStrictMode,
	}
}

func kioskStaffToken(ctx context.Context) string {
	token, _ := ctx.Value(kioskStaffTokenContextKey).(string)
	return token
}

// kioskStaffSession returns the unlocked staff area the guard admitted for this request.
func kioskStaffSession(ctx context.Context) (manageddevices.StaffSession, error) {
	session, ok := ctx.Value(kioskStaffSessionContextKey).(manageddevices.StaffSession)
	if !ok {
		return manageddevices.StaffSession{}, apperror.Unauthenticated
	}
	return session, nil
}

func (s *Server) UnlockTerminalStaff(
	ctx context.Context,
	request openapi.UnlockTerminalStaffRequestObject,
) (openapi.UnlockTerminalStaffResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	// The PIN is writeOnly in the contract, so the generated field is optional; it is still required.
	if request.Body == nil || request.Body.Pin == nil {
		return nil, invalidRequest("pin is required")
	}
	unlock, err := s.managedDevices.UnlockStaff(
		ctx, device, *request.Body.Pin, kioskStaffToken(ctx), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return kioskStaffUnlockResponse{config: s.config, unlock: unlock}, nil
}

func (s *Server) GetTerminalStaffSession(
	ctx context.Context,
	_ openapi.GetTerminalStaffSessionRequestObject,
) (openapi.GetTerminalStaffSessionResponseObject, error) {
	session, err := kioskStaffSession(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetTerminalStaffSession200JSONResponse{
		Body:    openapi.TerminalStaffSession{ExpiresAt: session.ExpiresAt},
		Headers: openapi.GetTerminalStaffSession200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) LockTerminalStaff(
	ctx context.Context,
	_ openapi.LockTerminalStaffRequestObject,
) (openapi.LockTerminalStaffResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.managedDevices.LockStaff(ctx, device, kioskStaffToken(ctx), requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return kioskStaffLockResponse{config: s.config}, nil
}

// kioskStaffUnlockResponse sets the unlock cookie; the token never appears in the body.
type kioskStaffUnlockResponse struct {
	config config.Config
	unlock manageddevices.StaffUnlock
}

func (response kioskStaffUnlockResponse) VisitUnlockTerminalStaffResponse(w http.ResponseWriter) error {
	// The cookie lives as long as the unlock could; the server ends it earlier when the kiosk stays idle.
	absolute := time.Now().UTC().Add(manageddevices.StaffUnlockAbsoluteLifetime)
	http.SetCookie(w, kioskStaffCookie(response.config, response.unlock.Token, absolute, cookieMaxAge(absolute)))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	return json.NewEncoder(w).Encode(openapi.TerminalStaffSession{ExpiresAt: response.unlock.ExpiresAt})
}

type kioskStaffLockResponse struct{ config config.Config }

func (response kioskStaffLockResponse) VisitLockTerminalStaffResponse(w http.ResponseWriter) error {
	http.SetCookie(w, kioskStaffCookie(response.config, "", time.Unix(1, 0).UTC(), -1))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
	return nil
}
