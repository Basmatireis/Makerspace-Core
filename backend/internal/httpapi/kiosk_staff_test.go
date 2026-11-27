package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
)

// TestKioskStaffOperationsNeedTheKioskAndItsUnlock pins how the contract declares the kiosk staff area: an operation
// that names the unlock cookie needs it in every alternative, together with a device credential and never with a
// staff session, and it lives under /terminal/staff/.
func TestKioskStaffOperationsNeedTheKioskAndItsUnlock(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	policy := newRoutePolicy(spec)
	found := false
	for path, item := range spec.Paths.Map() {
		for method, operation := range item.Operations() {
			requirements := spec.Security
			if operation.Security != nil {
				requirements = *operation.Security
			}
			mentionsUnlock := false
			for _, requirement := range requirements {
				if _, ok := requirement[kioskStaffScheme]; ok {
					mentionsUnlock = true
				}
			}
			key := routeKey(method, path)
			if !mentionsUnlock {
				if policy.kioskStaff[key] {
					t.Errorf("%s is a kiosk staff operation without naming the unlock", key)
				}
				continue
			}
			found = true
			if !policy.kioskStaff[key] {
				t.Errorf("%s names the unlock in only some of its security alternatives", key)
			}
			if !strings.HasPrefix(path, "/terminal/staff/") {
				t.Errorf("%s needs the kiosk staff unlock outside /terminal/staff/", key)
			}
			for _, requirement := range requirements {
				_, header := requirement["managedDeviceToken"]
				_, cookie := requirement["managedDeviceCookie"]
				_, session := requirement["sessionCookie"]
				if !header && !cookie || session {
					t.Errorf("%s must need a device credential and no staff session in every alternative", key)
				}
			}
		}
	}
	if !found {
		t.Fatal("the contract declares no kiosk staff operation")
	}
}

func TestKioskStaffUnlockCookieIsHttpOnlyStrictAndScopedToTheStaffAPI(t *testing.T) {
	cfg := testConfig(t)
	cfg.SessionCookieSecure = true
	cfg.KioskStaffCookieName = "__Secure-makerspace_kiosk_staff"
	recorder := httptest.NewRecorder()
	response := kioskStaffUnlockResponse{config: cfg, unlock: manageddevices.StaffUnlock{
		Token: "opaque-unlock-token", ExpiresAt: time.Now().UTC().Add(2 * time.Minute),
	}}
	if err := response.VisitUnlockTerminalStaffResponse(recorder); err != nil {
		t.Fatal(err)
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookie count=%d, want 1", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != cfg.KioskStaffCookieName || !cookie.HttpOnly || !cookie.Secure ||
		cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/api/v1/terminal/staff" || cookie.MaxAge <= 0 {
		t.Fatalf("invalid unlock cookie: %#v", cookie)
	}
	if strings.Contains(recorder.Body.String(), "opaque-unlock-token") {
		t.Fatal("the unlock token must not appear in the response body")
	}
	if recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("the unlock response must not be stored")
	}

	cleared := httptest.NewRecorder()
	if err := (kioskStaffLockResponse{config: cfg}).VisitLockTerminalStaffResponse(cleared); err != nil {
		t.Fatal(err)
	}
	expired := cleared.Result().Cookies()
	if len(expired) != 1 || expired[0].Name != cfg.KioskStaffCookieName || expired[0].MaxAge >= 0 ||
		expired[0].Path != "/api/v1/terminal/staff" || cleared.Code != http.StatusNoContent {
		t.Fatalf("lock must expire the unlock cookie: %#v", expired)
	}
}
