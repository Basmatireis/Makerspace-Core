package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestGrantDTOAlwaysSerializesDeviceTypeIDsAsArray(t *testing.T) {
	tests := []struct {
		name  string
		scope authorization.GrantScope
	}{
		{name: "everywhere", scope: authorization.GrantEverywhere},
		{name: "any managed device", scope: authorization.GrantAnyManagedDevice},
		{name: "selected device types", scope: authorization.GrantSelectedDeviceTypes},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			encoded, err := json.Marshal(grantDTO(authorization.PermissionGrant{
				PermissionID:     authorization.PeopleReadAll,
				Scope:            test.scope,
				MinimumAssurance: authorization.AssuranceStrong,
			}))
			if err != nil {
				t.Fatal(err)
			}
			var value map[string]any
			if err := json.Unmarshal(encoded, &value); err != nil {
				t.Fatal(err)
			}
			ids, ok := value["deviceTypeIds"].([]any)
			if !ok || len(ids) != 0 {
				t.Fatalf("deviceTypeIds = %#v, want []", value["deviceTypeIds"])
			}
			if value["minimumAssurance"] != "strong" {
				t.Fatalf("minimumAssurance = %#v", value["minimumAssurance"])
			}
		})
	}
}

func TestCookieResponseWritesSeparateSecureCookies(t *testing.T) {
	cfg := testConfig(t)
	cfg.SessionCookieSecure = true
	cfg.SessionCookieName = "__Host-makerspace_session"
	cfg.CSRFCookieName = "__Host-makerspace_csrf"
	response := cookieNoContentResponse{
		config: cfg,
		session: &auth.Session{
			Token: "session-token", CSRFToken: "csrf-token", AbsoluteExpiry: time.Now().Add(72 * time.Hour),
		},
	}
	recorder := httptest.NewRecorder()
	if err := response.VisitLoginResponse(recorder); err != nil {
		t.Fatal(err)
	}
	result := recorder.Result()
	defer result.Body.Close()
	if result.StatusCode != http.StatusNoContent {
		t.Fatalf("status = %d", result.StatusCode)
	}
	if values := result.Header.Values("Set-Cookie"); len(values) != 2 {
		t.Fatalf("Set-Cookie count = %d, want 2", len(values))
	}
	cookies := result.Cookies()
	if len(cookies) != 2 {
		t.Fatalf("parsed cookie count = %d", len(cookies))
	}
	byName := map[string]*http.Cookie{}
	for _, cookie := range cookies {
		byName[cookie.Name] = cookie
	}
	session := byName[cfg.SessionCookieName]
	csrf := byName[cfg.CSRFCookieName]
	if session == nil || csrf == nil {
		t.Fatalf("missing expected cookies: %#v", byName)
	}
	if !session.HttpOnly || csrf.HttpOnly {
		t.Fatal("session must be HttpOnly and CSRF must be readable")
	}
	for _, cookie := range []*http.Cookie{session, csrf} {
		if !cookie.Secure || cookie.Path != "/" || cookie.Domain != "" || cookie.SameSite != http.SameSiteLaxMode ||
			cookie.MaxAge <= 0 {
			t.Fatalf("invalid cookie attributes: %#v", cookie)
		}
	}
	if result.Header.Get("Cache-Control") != "no-store" {
		t.Fatal("authentication response was cacheable")
	}
}

func TestCookieResponseClearsBothCookies(t *testing.T) {
	cfg := testConfig(t)
	recorder := httptest.NewRecorder()
	response := cookieNoContentResponse{config: cfg, clear: true}
	if err := response.VisitLogoutResponse(recorder); err != nil {
		t.Fatal(err)
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) != 2 {
		t.Fatalf("cookie count = %d, want 2", len(cookies))
	}
	for _, cookie := range cookies {
		if cookie.MaxAge >= 0 || cookie.Value != "" {
			t.Fatalf("cookie was not expired: %#v", cookie)
		}
	}
}

func TestBrowserManagedDeviceProvisioningNeverExposesTokenToJavaScript(t *testing.T) {
	cfg := testConfig(t)
	cfg.SessionCookieSecure = true
	cfg.ManagedDeviceCookieName = "__Host-makerspace_device"
	server := &Server{config: cfg}
	expiresAt := time.Now().UTC().Add(24 * time.Hour)
	provisioned := manageddevices.ProvisionedDevice{
		Device: manageddevices.Device{ID: ids.New(), Name: "Visitor kiosk", ExpiresAt: &expiresAt},
		Token:  "one-time-device-token",
	}

	browser, setCookie := server.managedDeviceProvisioning(provisioned, openapi.BindBrowser)
	if browser.Token != nil {
		t.Fatal("browser binding exposed the managed-device token in JSON")
	}
	response := httptest.NewRecorder()
	response.Header().Set("Set-Cookie", setCookie)
	cookies := response.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookie count=%d, want 1", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != cfg.ManagedDeviceCookieName || cookie.Value != provisioned.Token || !cookie.HttpOnly ||
		!cookie.Secure ||
		cookie.Path != "/" ||
		cookie.SameSite != http.SameSiteStrictMode {
		t.Fatalf("invalid managed-device browser cookie: %#v", cookie)
	}

	native, setCookie := server.managedDeviceProvisioning(provisioned, openapi.NativeToken)
	if native.Token == nil || *native.Token != provisioned.Token || setCookie != "" {
		t.Fatalf("native token delivery=%#v cookie=%q", native.Token, setCookie)
	}
}

func TestSignagePlayerDownloadsShareTheDownloadRateLimit(t *testing.T) {
	for path, want := range map[string]bool{
		apiBasePath + "/signage/player/assets/x/y":     true,
		apiBasePath + "/signage/player/timelapses/x/y": true,
		apiBasePath + "/signage/player/live":           false,
		apiBasePath + "/signage/player/manifest":       false,
		apiBasePath + "/signage/timelapses/x/content":  false,
	} {
		if got := isSignagePlayerDownloadPath(path); got != want {
			t.Errorf("isSignagePlayerDownloadPath(%q) = %v, want %v", path, got, want)
		}
	}
}

func TestVisitorEnrollmentCookiesUseStrictOneReadableCSRFPattern(t *testing.T) {
	cfg := testConfig(t)
	cfg.SessionCookieSecure = true
	cfg.EnrollmentCookieName = "__Host-makerspace_enrollment"
	cfg.EnrollmentCSRFName = "__Host-makerspace_enrollment_csrf"
	expiresAt := time.Now().UTC().Add(15 * time.Minute)
	response := registrationStartedResponse{config: cfg, registration: attendance.Registration{
		ContextToken: "enrollment-context-token",
		CSRFToken:    "enrollment-csrf-token",
		ExpiresAt:    expiresAt,
	}}
	recorder := httptest.NewRecorder()
	if err := response.VisitTerminalEmailCodeCheckInResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusAccepted || recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("registration start status=%d cache=%q", recorder.Code, recorder.Header().Get("Cache-Control"))
	}
	var body openapi.TerminalRegistrationStarted
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil || !body.ExpiresAt.Equal(expiresAt) {
		t.Fatalf("registration start body=%#v err=%v", body, err)
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) != 2 {
		t.Fatalf("cookie count=%d, want 2", len(cookies))
	}
	byName := map[string]*http.Cookie{}
	for _, cookie := range cookies {
		byName[cookie.Name] = cookie
		if !cookie.Secure || cookie.Path != "/" || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge <= 0 {
			t.Fatalf("invalid enrollment cookie: %#v", cookie)
		}
	}
	if !byName[cfg.EnrollmentCookieName].HttpOnly || byName[cfg.EnrollmentCSRFName].HttpOnly {
		t.Fatal("enrollment context must be HttpOnly and enrollment CSRF must be readable")
	}
}

func TestRequestMetadataAlwaysGeneratesUUIDv7(t *testing.T) {
	supplied := ids.New()
	var gotID uuid.UUID
	var gotSource string
	handler := requestMetadataMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotID = *requestIDPointer(r.Context())
		gotSource = sourceAddress(r.Context())
		w.WriteHeader(http.StatusNoContent)
	}), nil, nil)
	request := httptest.NewRequest(http.MethodGet, "/", nil)
	request.RemoteAddr = "192.0.2.8:45123"
	request.Header.Set(requestIDHeaderName, supplied.String())
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if gotID == supplied || recorder.Header().Get(requestIDHeaderName) != gotID.String() {
		t.Fatalf("request ID mismatch: got %s", gotID)
	}
	if gotID.Version() != 7 {
		t.Fatalf("generated request ID is not UUIDv7: %s", gotID)
	}
	if gotSource != "192.0.2.8" {
		t.Fatalf("source = %q", gotSource)
	}
}

func TestOriginMiddlewareRequiresExactOriginForUnsafeRequests(t *testing.T) {
	cfg := testConfig(t)
	server := &Server{config: cfg}
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	handler := requestMetadataMiddleware(
		server.originMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		}), logger),
		nil,
		nil,
	)

	for _, origin := range []string{"", "https://example.test", "http://localhost:5173.evil.test"} {
		request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
		request.Header.Set("Origin", origin)
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("origin %q status = %d", origin, recorder.Code)
		}
		var response openapi.Error
		if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if response.Code != "origin_invalid" || response.RequestId == "" {
			t.Fatalf("unexpected error: %#v", response)
		}
	}

	request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	request.Header.Set("Origin", "http://localhost:5173")
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusNoContent {
		t.Fatalf("exact origin status = %d", recorder.Code)
	}

	t.Run("native device hardware report", func(t *testing.T) {
		request := httptest.NewRequest(http.MethodPut, "/api/v1/managed-devices/self/hardware", nil)
		request.Header.Set("X-Managed-Device-Token", strings.Repeat("a", 43))
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusNoContent {
			t.Fatalf("originless native report status = %d", recorder.Code)
		}

		request = httptest.NewRequest(http.MethodPut, "/api/v1/managed-devices/self/hardware", nil)
		request.Header.Set("Origin", "https://example.test")
		request.Header.Set("X-Managed-Device-Token", strings.Repeat("a", 43))
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("foreign-origin native report status = %d", recorder.Code)
		}

		request = httptest.NewRequest(http.MethodPut, "/api/v1/managed-devices/self/hardware", nil)
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("originless browser report status = %d", recorder.Code)
		}

		request = httptest.NewRequest(http.MethodPut, "/api/v1/auth/logout", nil)
		request.Header.Set("X-Managed-Device-Token", strings.Repeat("a", 43))
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("unrelated originless request status = %d", recorder.Code)
		}
	})

	t.Run("native device pairing start", func(t *testing.T) {
		request := httptest.NewRequest(http.MethodPost, "/api/v1/public/managed-devices/pairing", nil)
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusNoContent {
			t.Fatalf("originless pairing start status = %d", recorder.Code)
		}

		request = httptest.NewRequest(http.MethodPost, "/api/v1/public/managed-devices/pairing", nil)
		request.Header.Set("Origin", "https://example.test")
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("foreign-origin pairing start status = %d", recorder.Code)
		}

		request = httptest.NewRequest(http.MethodPost, "/api/v1/managed-devices/pairing", nil)
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("originless staff claim status = %d", recorder.Code)
		}
	})

	request = httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusNoContent {
		t.Fatalf("safe request status = %d", recorder.Code)
	}
}

func TestDevicePairingResponseSetsEveryCookieAndNoStore(t *testing.T) {
	cfg := testConfig(t)
	cfg.SessionCookieSecure = true
	cfg.ManagedDeviceCookieName = "__Host-makerspace_device"
	cfg.DevicePairingCookieName = "__Host-makerspace_device_pairing"
	server := &Server{config: cfg}
	expiresAt := time.Now().UTC().Add(time.Hour)
	recorder := httptest.NewRecorder()
	response := devicePairingResponse{
		status: http.StatusOK,
		body:   openapi.ManagedDevicePairingPoll{Status: openapi.ManagedDevicePairingPollStatusPaired},
		cookies: []*http.Cookie{
			server.managedDeviceCookie("device-token", &expiresAt),
			server.devicePairingCookie("", -1),
		},
	}
	if err := response.VisitPollManagedDevicePairingResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("pairing answers must be no-store, got %q", recorder.Header().Get("Cache-Control"))
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) != 2 {
		t.Fatalf("cookie count = %d, want 2", len(cookies))
	}
	device, poll := cookies[0], cookies[1]
	if device.Name != cfg.ManagedDeviceCookieName || !device.HttpOnly || !device.Secure ||
		device.SameSite != http.SameSiteStrictMode || device.MaxAge <= 0 || device.MaxAge > 3600 {
		t.Fatalf("device cookie = %#v", device)
	}
	if poll.Name != cfg.DevicePairingCookieName || poll.MaxAge >= 0 || !poll.HttpOnly {
		t.Fatalf("poll cookie must be cleared: %#v", poll)
	}
	if strings.Contains(recorder.Body.String(), "device-token") {
		t.Fatal("a browser pairing answer must not put the token into the body")
	}
}

func TestHandlerValidatesContractAndProtectsRoutes(t *testing.T) {
	cfg := testConfig(t)
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	handler, err := NewHandler(nil, cfg, logger)
	if err != nil {
		t.Fatal(err)
	}

	request := httptest.NewRequest(http.MethodGet, "/api/v1/health/live", nil)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK || recorder.Header().Get(requestIDHeaderName) == "" {
		t.Fatalf("liveness status=%d request-id=%q", recorder.Code, recorder.Header().Get(requestIDHeaderName))
	}

	request = httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewBufferString(`{"email":`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://localhost:5173")
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusBadRequest || recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("invalid contract status=%d cache=%q", recorder.Code, recorder.Header().Get("Cache-Control"))
	}

	request = httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnauthorized || recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("protected status=%d cache=%q", recorder.Code, recorder.Header().Get("Cache-Control"))
	}

	request = httptest.NewRequest(http.MethodPost, "/api/v1/auth/pin/enrollment/complete", bytes.NewBufferString(`{}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://localhost:5173")
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusBadRequest || recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf(
			"public PIN enrollment completion status=%d cache=%q",
			recorder.Code,
			recorder.Header().Get("Cache-Control"),
		)
	}

	for _, path := range []string{
		"/api/v1/managed-devices",
		"/api/v1/managed-devices/0192f6f8-743e-7c77-a349-cd07c3e8a921/token",
		"/api/v1/scim/connectors",
		"/api/v1/accounts/0192f6f8-743e-7c77-a349-cd07c3e8a921/invitations",
		"/api/v1/accounts/0192f6f8-743e-7c77-a349-cd07c3e8a921/pin-enrollment",
		"/api/v1/terminal/check-in/email-code",
	} {
		request = httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(`{}`))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Origin", "http://localhost:5173")
		recorder = httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("one-time-secret path %s error was cacheable", path)
		}
	}

	request = httptest.NewRequest(http.MethodGet, "/api/v1/not-a-route", nil)
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("unknown path status=%d", recorder.Code)
	}
}

// isSessionlessRequest reports whether the contract lets method and path through without a
// staff session, using the same route matching as the middleware chain.
func isSessionlessRequest(t *testing.T, method, path string) bool {
	t.Helper()
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	openapi.HandlerWithOptions(
		openapi.NewStrictHandler(nil, nil),
		openapi.ChiServerOptions{BaseURL: apiBasePath, BaseRouter: router},
	)
	key := matchedRoute(router, method, path)
	if key == "" {
		t.Fatalf("%s %s matches no operation", method, path)
	}
	return newRoutePolicy(spec).sessionless[key]
}

func TestEveryOperationHasAMatchableRoute(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	openapi.HandlerWithOptions(
		openapi.NewStrictHandler(nil, nil),
		openapi.ChiServerOptions{BaseURL: apiBasePath, BaseRouter: router},
	)
	policy := newRoutePolicy(spec)
	for key := range policy.sessionless {
		method, template, _ := strings.Cut(key, " ")
		concrete := regexp.MustCompile(`\{[^}]+\}`).ReplaceAllString(template, "0192f6f8-743e-7c77-a349-cd07c3e8a921")
		if got := matchedRoute(router, method, apiBasePath+concrete); got != key {
			t.Errorf("%s resolved to route %q", key, got)
		}
	}
}

func TestEveryRawBinaryUploadHasAnExplicitBodyLimit(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	for key, raw := range newRoutePolicy(spec).rawBinary {
		if _, limited := requestBodyLimits[key]; raw && !limited {
			t.Errorf("binary upload %s would fall back to the JSON body limit", key)
		}
	}
	for key := range requestBodyLimits {
		if _, known := newRoutePolicy(spec).sessionless[key]; !known {
			t.Errorf("body limit for unknown operation %s", key)
		}
	}
}

func TestPINEnrollmentCompletionAuthBoundary(t *testing.T) {
	path := apiBasePath + "/auth/pin/enrollment/complete"
	if !isSessionlessRequest(t, http.MethodPost, path) {
		t.Fatal("PIN enrollment completion must be public")
	}
	if isSessionlessRequest(t, http.MethodDelete, path) {
		t.Fatal("removing an enrolled PIN must remain authenticated")
	}
}

func TestEventPublicRouteAndCacheBoundaries(t *testing.T) {
	publicID := strings.Repeat("A", 43)
	publicPaths := []struct {
		method string
		path   string
	}{
		{http.MethodGet, apiBasePath + "/public/events/" + publicID},
		{http.MethodGet, apiBasePath + "/public/events/" + publicID + "/banner"},
		{http.MethodPost, apiBasePath + "/public/events/" + publicID + "/signups"},
		{http.MethodGet, apiBasePath + "/public/events/" + publicID + "/files/0192f6f8-743e-7c77-a349-cd07c3e8a921"},
		{http.MethodGet, apiBasePath + "/public/event-signups/current"},
		{http.MethodPatch, apiBasePath + "/public/event-signups/current"},
		{http.MethodPost, apiBasePath + "/public/event-signups/current/cancel"},
	}
	for _, request := range publicPaths {
		if !isSessionlessRequest(t, request.method, request.path) {
			t.Fatalf("%s %s must use the public authentication boundary", request.method, request.path)
		}
	}
	if isSessionlessRequest(t, http.MethodPost, apiBasePath+"/events/public/"+publicID+"/signups") {
		t.Fatal("authenticated public-context signup must still require a session")
	}

	for _, path := range []string{
		apiBasePath + "/public/events/" + publicID + "/signups",
		apiBasePath + "/public/event-signups/current",
		apiBasePath + "/events/public/" + publicID + "/assignments/me",
		apiBasePath + "/events/0192f6f8-743e-7c77-a349-cd07c3e8a921/files/0192f6f8-743e-7c77-a349-cd07c3e8a922/content",
	} {
		recorder := httptest.NewRecorder()
		cacheControlMiddleware(
			http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }),
		).ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
		if recorder.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("Event response %s was cacheable", path)
		}
	}
}

func TestAccessLogNeverIncludesRequestPathsOrQueryValues(t *testing.T) {
	identifier := "0192f6f8-743e-7c77-a349-cd07c3e8a921"

	matched, matchedRaw := recordedAPIRequestLog(t, http.MethodGet, "/api/v1/people/"+identifier)
	if matched["route"] != "GET /people/{personId}" {
		t.Fatalf("matched route = %q", matched["route"])
	}
	if _, exists := matched["path"]; exists {
		t.Fatalf("matched request exposed a path: %#v", matched)
	}
	if strings.Contains(matchedRaw, identifier) {
		t.Fatalf("matched request log exposed identifier: %s", matchedRaw)
	}

	const querySecret = "must-not-appear-in-request-log"
	unmatched, unmatchedRaw := recordedAPIRequestLog(t, http.MethodGet, "/wp-login.php?probe="+querySecret)
	if unmatched["route"] != "unmatched" {
		t.Fatalf("unexpected unmatched request log: %#v", unmatched)
	}
	if _, exists := unmatched["path"]; exists {
		t.Fatalf("unmatched request exposed a path: %#v", unmatched)
	}
	if strings.Contains(unmatchedRaw, querySecret) || strings.Contains(unmatchedRaw, "probe=") ||
		strings.Contains(unmatchedRaw, "wp-login") {
		t.Fatalf("unmatched request log exposed path or query string: %s", unmatchedRaw)
	}
}

func TestAccessLogUsesOpenAPIOperationForMatchedRequest(t *testing.T) {
	cfg := testConfig(t)
	var output bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&output, &slog.HandlerOptions{Level: slog.LevelDebug}))
	handler, err := NewHandler(nil, cfg, logger)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, "/api/v1/health/live", nil)
	request.RemoteAddr = "192.0.2.8:45123"
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)

	entry := decodeRequestLog(t, output.String())
	if entry["route"] != "GetLiveness" {
		t.Fatalf("route = %q, want GetLiveness", entry["route"])
	}
	if _, exists := entry["path"]; exists {
		t.Fatalf("matched request exposed a path: %#v", entry)
	}
	if entry["level"] != "DEBUG" {
		t.Fatalf("successful probe level = %q, want DEBUG", entry["level"])
	}
}

func TestSuccessfulProbeIsQuietAtInfoAndFailedProbeRemainsVisible(t *testing.T) {
	cfg := testConfig(t)
	var output bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&output, nil))
	handler, err := NewHandler(nil, cfg, logger)
	if err != nil {
		t.Fatal(err)
	}
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/v1/health/live", nil))
	if output.Len() != 0 {
		t.Fatalf("successful probe appeared at INFO: %s", output.String())
	}

	router := chi.NewRouter()
	router.Get("/api/v1/health/ready", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	})
	entry, _ := recordedRequestLog(t, router, http.MethodGet, "/api/v1/health/ready", "192.0.2.8:45123", nil, nil)
	if entry["level"] != "INFO" || entry["status"] != float64(http.StatusServiceUnavailable) {
		t.Fatalf("failed probe log = %#v", entry)
	}
}

func TestAccessLogIncludesAuthenticatedAccountAndMethodOnlyWhenPresent(t *testing.T) {
	for _, authMethod := range []string{"password", "pin", "oidc"} {
		t.Run(authMethod, func(t *testing.T) {
			accountID := ids.New()
			router := chi.NewRouter()
			router.Get("/known", func(w http.ResponseWriter, r *http.Request) {
				state := r.Context().Value(operationStateContextKey).(*operationState)
				state.userID = &accountID
				state.authMethod = authMethod
				w.WriteHeader(http.StatusNoContent)
			})
			entry, _ := recordedRequestLog(t, router, http.MethodGet, "/known", "192.0.2.8:45123", nil, nil)
			if entry["user_id"] != accountID.String() || entry["auth_method"] != authMethod {
				t.Fatalf("authentication fields = %#v", entry)
			}
		})
	}

	router := chi.NewRouter()
	router.Get("/anonymous", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	entry, _ := recordedRequestLog(t, router, http.MethodGet, "/anonymous", "192.0.2.8:45123", nil, nil)
	if _, ok := entry["user_id"]; ok {
		t.Fatalf("anonymous log included user_id: %#v", entry)
	}
	if _, ok := entry["auth_method"]; ok {
		t.Fatalf("anonymous log included auth_method: %#v", entry)
	}
}

func TestAccessLogResolvesClientIP(t *testing.T) {
	trustedIPv4 := netip.MustParsePrefix("10.0.0.0/8")
	trustedPrivate := netip.MustParsePrefix("192.168.0.0/16")
	trustedIPv6 := netip.MustParsePrefix("2001:db8:abcd::/48")
	tests := []struct {
		name           string
		remoteAddress  string
		trustedProxies []netip.Prefix
		headers        http.Header
		want           string
	}{
		{
			name:          "direct IPv4 request",
			remoteAddress: "192.0.2.8:45123",
			want:          "192.0.2.8",
		},
		{
			name:          "untrusted peer cannot spoof X-Forwarded-For",
			remoteAddress: "192.0.2.8:45123",
			headers:       http.Header{forwardedForHeader: {"1.2.3.4"}},
			want:          "192.0.2.8",
		},
		{
			name:           "trusted proxy forwards client",
			remoteAddress:  "10.0.0.9:8080",
			trustedProxies: []netip.Prefix{trustedIPv4},
			headers:        http.Header{forwardedForHeader: {"198.51.100.42"}},
			want:           "198.51.100.42",
		},
		{
			name:           "trusted proxy chain ignores spoofed leftmost entry",
			remoteAddress:  "10.0.0.9:8080",
			trustedProxies: []netip.Prefix{trustedIPv4, trustedPrivate},
			headers:        http.Header{forwardedForHeader: {"1.2.3.4, 203.0.113.7, 192.168.1.5"}},
			want:           "203.0.113.7",
		},
		{
			name:           "trusted IPv6 proxy forwards IPv6 client",
			remoteAddress:  "[2001:db8:abcd::10]:8080",
			trustedProxies: []netip.Prefix{trustedIPv6},
			headers:        http.Header{forwardedForHeader: {"2001:db8:1::42"}},
			want:           "2001:db8:1::42",
		},
		{
			name:           "malformed chain falls back to peer",
			remoteAddress:  "10.0.0.9:8080",
			trustedProxies: []netip.Prefix{trustedIPv4},
			headers:        http.Header{forwardedForHeader: {"198.51.100.42, not-an-ip"}},
			want:           "10.0.0.9",
		},
		{
			name:           "other forwarding headers are ignored",
			remoteAddress:  "10.0.0.9:8080",
			trustedProxies: []netip.Prefix{trustedIPv4},
			headers: http.Header{
				"X-Real-IP": {"198.51.100.42"},
				"Forwarded": {"for=198.51.100.42"},
			},
			want: "10.0.0.9",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			router := chi.NewRouter()
			var throttlingSource string
			router.Get("/known", func(w http.ResponseWriter, r *http.Request) {
				throttlingSource = sourceAddress(r.Context())
				w.WriteHeader(http.StatusNoContent)
			})
			entry, _ := recordedRequestLog(
				t,
				router,
				http.MethodGet,
				"/known",
				test.remoteAddress,
				test.headers,
				test.trustedProxies,
			)
			if entry["client_ip"] != test.want {
				t.Fatalf("client_ip = %q, want %q", entry["client_ip"], test.want)
			}
			if throttlingSource != test.want {
				t.Fatalf("authentication source = %q, want %q", throttlingSource, test.want)
			}
		})
	}
}

func TestAccessLogBoundsUserAgentAndOmitsSensitiveInputs(t *testing.T) {
	router := chi.NewRouter()
	router.Post("/known", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	secret := "must-not-appear"
	longPath := "/" + strings.Repeat("p", 2048) + "?token=" + secret
	longUserAgent := strings.Repeat("u", maxUserAgentBytes*2)
	headers := http.Header{
		"User-Agent":    {longUserAgent},
		"Authorization": {"Bearer " + secret},
		"Cookie":        {"session=" + secret},
	}

	body := `{"email":"private@example.test","name":"Private Person","password":"super-secret-password","token":"one-time-token"}`
	entry, raw := recordedRequestLogWithBody(
		t,
		router,
		http.MethodPost,
		longPath,
		body,
		"192.0.2.8:45123",
		headers,
		nil,
	)
	for _, forbidden := range []string{
		secret,
		"Authorization",
		"Cookie",
		"private@example.test",
		"Private Person",
		"super-secret-password",
		"one-time-token",
	} {
		if strings.Contains(raw, forbidden) {
			t.Fatalf("request log exposed %q: %s", forbidden, raw)
		}
	}
	if _, exists := entry["path"]; exists {
		t.Fatalf("request log exposed sensitive input: %s", raw)
	}
	userAgent, ok := entry["user_agent"].(string)
	if !ok || len(userAgent) > maxUserAgentBytes || !strings.HasSuffix(userAgent, "…") {
		t.Fatalf("User-Agent was not bounded correctly: length=%d value=%q", len(userAgent), userAgent)
	}
}

func recordedAPIRequestLog(t *testing.T, method, target string) (map[string]any, string) {
	t.Helper()
	var output bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&output, nil))
	handler, err := NewHandler(nil, testConfig(t), logger)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(method, target, nil)
	request.RemoteAddr = "192.0.2.8:45123"
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return decodeRequestLog(t, output.String()), output.String()
}

func TestManagedDeviceApplicationModeBoundaries(t *testing.T) {
	visitorOnly := manageddevices.DeviceContext{AllowedApplicationModes: []manageddevices.ApplicationMode{"visitor_terminal"}}
	staff := manageddevices.DeviceContext{AllowedApplicationModes: []manageddevices.ApplicationMode{"staff_ui"}}
	if managedDeviceAllowsMode(visitorOnly, "staff_ui") || !managedDeviceAllowsMode(staff, "staff_ui") {
		t.Fatal("staff UI mode was not enforced")
	}
	for _, path := range []string{
		apiBasePath + "/auth/login",
		apiBasePath + "/auth/pin/login",
		apiBasePath + "/auth/oidc/company/start",
		apiBasePath + "/auth/oidc/callback",
	} {
		if !isStaffSessionEntryPath(path) {
			t.Fatalf("staff session entry path was not classified: %s", path)
		}
	}
	if isStaffSessionEntryPath(apiBasePath + "/terminal/context") {
		t.Fatal("public kiosk context was classified as a staff session entry")
	}
}

func recordedRequestLog(
	t *testing.T,
	router *chi.Mux,
	method, target, remoteAddress string,
	headers http.Header,
	trustedProxies []netip.Prefix,
) (map[string]any, string) {
	return recordedRequestLogWithBody(t, router, method, target, "", remoteAddress, headers, trustedProxies)
}

func recordedRequestLogWithBody(
	t *testing.T,
	router *chi.Mux,
	method, target, body, remoteAddress string,
	headers http.Header,
	trustedProxies []netip.Prefix,
) (map[string]any, string) {
	t.Helper()
	var output bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&output, nil))
	var handler http.Handler = router
	handler = accessLogMiddleware(handler, logger)
	handler = requestMetadataMiddleware(handler, router, trustedProxies)

	request := httptest.NewRequest(method, target, strings.NewReader(body))
	request.RemoteAddr = remoteAddress
	request.Header = headers.Clone()
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return decodeRequestLog(t, output.String()), output.String()
}

func decodeRequestLog(t *testing.T, raw string) map[string]any {
	t.Helper()
	var entry map[string]any
	if err := json.Unmarshal([]byte(raw), &entry); err != nil {
		t.Fatalf("decode request log: %v\n%s", err, raw)
	}
	return entry
}

func testConfig(t *testing.T) config.Config {
	t.Helper()
	base, err := url.Parse("http://localhost:5173")
	if err != nil {
		t.Fatal(err)
	}
	return config.Config{
		PublicBaseURL: base, SessionCookieName: "makerspace_session", CSRFCookieName: "makerspace_csrf",
		SessionIdleTTL: 6 * time.Hour, SessionAbsoluteTTL: 72 * time.Hour, PasswordResetTTL: 30 * time.Minute,
	}
}

func TestDeadlockAndSerializationAbortsAreRetryableConflicts(t *testing.T) {
	for _, code := range []string{"40P01", "40001"} {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/", nil)
		writeAPIError(
			recorder,
			request,
			fmt.Errorf("wrapped: %w", &pgconn.PgError{Code: code}),
			slog.New(slog.NewJSONHandler(io.Discard, nil)),
		)
		if recorder.Code != http.StatusConflict || !strings.Contains(recorder.Body.String(), `"retry_conflict"`) {
			t.Fatalf("%s mapped to %d %s", code, recorder.Code, recorder.Body.String())
		}
	}
}

func TestRetryAfterFollowsTheLimiterWindow(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	request := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)

	recorder := httptest.NewRecorder()
	writeAPIError(recorder, request, apperror.RateLimited("rate_limited", "Slow down", 90*time.Second), logger)
	if recorder.Code != http.StatusTooManyRequests || recorder.Header().Get("Retry-After") != "90" {
		t.Fatalf("status=%d Retry-After=%q, want 429 and 90", recorder.Code, recorder.Header().Get("Retry-After"))
	}

	recorder = httptest.NewRecorder()
	writeAPIError(recorder, request, apperror.New(http.StatusTooManyRequests, "rate_limited", "Slow down"), logger)
	if value := recorder.Header().Get("Retry-After"); value != "" {
		t.Fatalf("a 429 without a known window advertised Retry-After %q", value)
	}
}
