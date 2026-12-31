package httpapi

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
)

// The operations a session restricted to notification settings may call are an authorization decision. They come
// from `x-restricted-session` in the contract; widening the set must change this test on purpose.
func TestNotificationSettingsSessionsReachOnlyTheirOperations(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	policy := newRoutePolicy(spec)
	var allowed []string
	for key, restriction := range policy.restrictedAllowed {
		if restriction != string(auth.RestrictionNotificationSettings) {
			t.Errorf("%s names the unknown restriction %q", key, restriction)
		}
		allowed = append(allowed, key)
	}
	slices.Sort(allowed)
	want := []string{
		routeKey(http.MethodGet, "/auth/me"),
		routeKey(http.MethodGet, "/me/notifications/settings"),
		routeKey(http.MethodPost, "/auth/activity"),
		routeKey(http.MethodPost, "/auth/logout"),
		routeKey(http.MethodPut, "/me/notifications/consents"),
		routeKey(http.MethodPut, "/me/notifications/rules/{ruleId}/preference"),
	}
	slices.Sort(want)
	if !slices.Equal(allowed, want) {
		t.Fatalf("restricted operations = %v, want %v", allowed, want)
	}
	for _, key := range allowed {
		if policy.sessionless[key] {
			t.Errorf("%s is public; a restriction marker there means nothing", key)
		}
	}

	ctx := context.WithValue(context.Background(), normalizedRouteContextKey, routeKey(http.MethodGet, "/people"))
	if policy.allowsRestriction(ctx, auth.RestrictionNotificationSettings) {
		t.Fatal("a restricted session may list people")
	}
	ctx = context.WithValue(context.Background(), normalizedRouteContextKey, "")
	if policy.allowsRestriction(ctx, auth.RestrictionNotificationSettings) {
		t.Fatal("a request that matches no operation must be refused")
	}
	ctx = context.WithValue(
		context.Background(), normalizedRouteContextKey, routeKey(http.MethodGet, "/me/notifications/settings"),
	)
	if !policy.allowsRestriction(ctx, auth.RestrictionNotificationSettings) {
		t.Fatal("a restricted session must read its notification settings")
	}
}

func TestOperationsAreMatchedOnThePathChiDispatches(t *testing.T) {
	request, err := http.NewRequestWithContext(
		context.Background(), http.MethodGet, "http://example.test/api/v1/people/a%2Fb/notification-settings", nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	if got := routingPath(request); got != "/api/v1/people/a%2Fb/notification-settings" {
		t.Fatalf("escaped path = %q", got)
	}
	request.URL.RawPath = ""
	request.URL.Path = "/api/v1/me/notifications/settings"
	if got := routingPath(request); got != "/api/v1/me/notifications/settings" {
		t.Fatalf("plain path = %q", got)
	}
}

// What a visitor's session on the public website reaches is an authorization decision like the one above.
func TestWebsiteSessionsReachOnlyTheirOperations(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	// Signups without an account: the key only says that the website's server calls, these need no session at all.
	signups := []string{
		"GET /public/event-signups/current", "PATCH /public/event-signups/current",
		"POST /public/event-registrations/current/cancel", "POST /public/event-signups/current/cancel",
		"POST /public/events/{publicId}/attendance/{eventAttendanceId}/registrations",
		"POST /public/events/{publicId}/email-codes", "POST /public/events/{publicId}/signups",
	}
	var shared, own, withoutAccount []string
	for key, access := range newRoutePolicy(spec).website {
		switch {
		case access.only:
			own = append(own, key)
			if !access.session && !strings.Contains(key, "/sign-in-links") && !strings.HasSuffix(key, "/sessions") &&
				key != "PUT /website/places" {
				t.Errorf("%s needs no visitor session", key)
			}
		case access.key && !access.session && slices.Contains(signups, key):
			withoutAccount = append(withoutAccount, key)
		case access.key:
			shared = append(shared, key)
			if !access.session {
				t.Errorf("%s accepts the website's key without a visitor's session", key)
			}
		}
	}
	slices.Sort(shared)
	slices.Sort(own)
	slices.Sort(withoutAccount)
	wantShared := []string{
		"GET /me/notifications/settings", "GET /print-pages/{runId}", "GET /print-pages/{runId}/file/content",
		"GET /print-pages/{runId}/previews/{previewId}/content", "GET /print-pages/{runId}/timelapse/content",
		"POST /auth/logout", "PUT /me/notifications/consents", "PUT /me/notifications/rules/{ruleId}/preference",
	}
	wantOwn := []string{
		"GET /website-account/costs", "GET /website-account/event-signups", "GET /website-account/jobs",
		"GET /website-account/jobs/{jobId}", "GET /website-account/profile",
		"POST /website-account/event-signups/{signupId}/cancel",
		"POST /website-account/events/{publicId}/attendance/{eventAttendanceId}/registrations",
		"POST /website-account/events/{publicId}/sessions", "POST /website-account/events/{publicId}/signups",
		"POST /website-account/sessions",
		"POST /website-account/sign-in-links", "POST /website-account/sign-in-links/approve",
		"POST /website-account/sign-in-links/lookup", "PUT /website/places",
	}
	if !slices.Equal(withoutAccount, signups) {
		t.Fatalf("signup operations with the website's key = %v", withoutAccount)
	}
	if !slices.Equal(shared, wantShared) || !slices.Equal(own, wantOwn) {
		t.Fatalf("website operations = %v and %v", shared, own)
	}
}
