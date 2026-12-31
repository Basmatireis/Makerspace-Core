package httpapi

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
)

// What somebody without room access may still change is an authorization decision. It comes from
// `x-without-room-access` in the contract; widening the set must change this test on purpose.
func TestWithoutRoomAccessOnlySignupsAndTheOwnAccountCanBeChanged(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	policy := newRoutePolicy(spec)
	var allowed []string
	for path, item := range spec.Paths.Map() {
		for method, operation := range item.Operations() {
			key := routeKey(method, path)
			if !policy.withoutRoomAccess[key] {
				continue
			}
			allowed = append(allowed, strings.ToLower(operation.OperationID))
			if !isUnsafeMethod(method) || policy.sessionless[key] {
				t.Errorf("the marker means nothing on %s", key)
			}
		}
	}
	want := strings.Fields(strings.ToLower(`
		joinOpenDay leaveOpenDay
		joinEventPosition leaveEventPosition registerForEventAttendance declineEventInvitation cancelEventAttendee
		createAuthenticatedEventSignup cancelOwnPublicEventAssignment updateOwnPublicEventAssignment

		logout recordSessionActivity reauthenticate startPasskeyReauthentication completePasskeyReauthentication
		startOIDCReauthentication
		startTotpEnrollment confirmTotpEnrollment removeOwnTotp regenerateRecoveryCodes
		startPasskeyRegistration registerPasskey renamePasskey removePasskey
		changeOwnPassword removeOwnPassword enableOwnEmailCode disableOwnEmailCode removeOwnKioskStaffPin
		requestOwnEmailVerification startOIDCLink unlinkOwnOIDCIdentity

		updatePerson putPersonProfileImage deletePersonProfileImage confirmOwnLaborordnung

		markAllNotificationsRead markNotificationRead markNotificationSeen acknowledgeNotification
		postponeNotification dismissNotification answerOwnNotificationConsents setOwnNotificationRulePreference
		createOwnNotificationSubscription updateOwnNotificationSubscription deleteOwnNotificationSubscription
		testOwnNotificationSubscription
		rememberOwnSession removeOwnDevice enablePush syncPush disablePush
		updateMyAccountPreference resetMyGuideProgress updateMyGuideProgress createMyCalendarFeed revokeMyCalendarFeed`))
	slices.Sort(allowed)
	slices.Sort(want)
	if !slices.Equal(allowed, want) {
		t.Fatalf("operations open without room access = %v, want %v", allowed, want)
	}

	route := func(method, path string) context.Context {
		return context.WithValue(context.Background(), normalizedRouteContextKey, routeKey(method, path))
	}
	if !policy.allowsWithoutRoomAccess(route(http.MethodGet, "/orders"), http.MethodGet) {
		t.Error("reading must stay possible")
	}
	if policy.allowsWithoutRoomAccess(route(http.MethodPost, "/working-group-tickets"), http.MethodPost) {
		t.Error("a change without the marker must be refused")
	}
	if policy.allowsWithoutRoomAccess(context.Background(), http.MethodPost) {
		t.Error("a change that matches no operation must be refused")
	}
}
