package integration_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/httpapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

const kioskStaffPIN = "246810"

type kioskStaffEnv struct {
	t         *testing.T
	ctx       context.Context
	pool      *pgxpool.Pool
	admin     seededAccount
	principal authorization.Principal
	devices   *manageddevices.Service
	clock     time.Time
	policyID  uuid.UUID
	typeID    uuid.UUID
}

func newKioskStaffEnv(t *testing.T) *kioskStaffEnv {
	t.Helper()
	env := &kioskStaffEnv{t: t, ctx: testContext(t), pool: migratedPool(t), clock: time.Now().UTC()}
	env.admin = seedAccount(t, env.pool, "kiosk-staff-admin", true)
	env.principal = authorization.Principal{AccountID: env.admin.accountID, PersonID: env.admin.personID, Master: true}
	env.devices = manageddevices.NewService(env.pool, integrationPINPepper).WithClock(func() time.Time { return env.clock })
	deviceType, err := env.devices.CreateType(env.ctx, env.principal, "Kiosk staff tablets", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.typeID = deviceType.ID
	if err = env.pool.QueryRow(
		env.ctx, `SELECT id FROM session_policies WHERE name='Entrance terminal'`,
	).Scan(&env.policyID); err != nil {
		t.Fatal(err)
	}
	return env
}

func (env *kioskStaffEnv) kioskSettings() manageddevices.DeviceSettings {
	return manageddevices.DeviceSettings{
		SessionPolicyID: &env.policyID, KioskEnabled: true,
		AllowedApplicationModes: []manageddevices.ApplicationMode{manageddevices.ModeVisitorKiosk},
		CheckInMethods:          manageddevices.AllKioskMethods, CheckOutMethods: manageddevices.AllKioskMethods,
		KioskResetSeconds: 60,
	}
}

func (env *kioskStaffEnv) createKiosk(name string) manageddevices.ProvisionedDevice {
	env.t.Helper()
	device, err := env.devices.CreateConfigured(env.ctx, env.principal, name, env.typeID, nil, env.kioskSettings(), nil)
	if err != nil {
		env.t.Fatal(err)
	}
	return device
}

// configure applies staff tools settings to a kiosk as the administrator.
func (env *kioskStaffEnv) configure(
	principal authorization.Principal,
	deviceID uuid.UUID,
	enabled *bool,
) (manageddevices.Device, error) {
	env.t.Helper()
	var version int64
	var name string
	if err := env.pool.QueryRow(env.ctx, `SELECT version, name FROM managed_devices WHERE id=$1`, deviceID).
		Scan(&version, &name); err != nil {
		env.t.Fatal(err)
	}
	settings := env.kioskSettings()
	settings.StaffToolsEnabled = enabled
	return env.devices.UpdateConfigured(env.ctx, principal, deviceID, name, env.typeID, nil, settings, version, nil)
}

func (env *kioskStaffEnv) enableStaffTools(deviceID uuid.UUID) {
	env.t.Helper()
	enabled := true
	if _, err := env.configure(env.principal, deviceID, &enabled); err != nil {
		env.t.Fatal(err)
	}
}

// kioskStaffGrants are the permissions a person needs for a staff PIN that opens the staff area.
func kioskStaffGrants() []string {
	grants := []string{string(authorization.KioskStaffUnlock)}
	for _, permission := range authorization.KioskStaffPermissions() {
		grants = append(grants, string(permission))
	}
	return grants
}

// setStaffPIN stores a staff PIN for an account the way SetOwnKioskStaffPIN does.
func (env *kioskStaffEnv) setStaffPIN(accountID uuid.UUID, pin string) {
	env.t.Helper()
	digest, err := security.KioskStaffPINDigest(integrationPINPepper, pin)
	if err != nil {
		env.t.Fatal(err)
	}
	if _, err = env.pool.Exec(env.ctx, `
		INSERT INTO kiosk_staff_pins (account_id, pin_digest, changed_at) VALUES ($1, $2, now())
		ON CONFLICT (account_id) DO UPDATE SET pin_digest = EXCLUDED.pin_digest`, accountID, digest); err != nil {
		env.t.Fatal(err)
	}
}

// staffMember seeds a person who may use a staff PIN and sets theirs.
func (env *kioskStaffEnv) staffMember(suffix, pin string) seededAccount {
	env.t.Helper()
	_, seeded := principalWithPermissions(env.t, env.pool, suffix, kioskStaffGrants()...)
	env.setStaffPIN(seeded.accountID, pin)
	return seeded
}

func (env *kioskStaffEnv) deviceContext(token string) manageddevices.DeviceContext {
	env.t.Helper()
	device, err := env.devices.Authenticate(env.ctx, token)
	if err != nil || device == nil {
		env.t.Fatalf("device credential: %v", err)
	}
	return *device
}

func (env *kioskStaffEnv) server() *httptest.Server {
	env.t.Helper()
	baseURL, err := url.Parse(testOrigin)
	if err != nil {
		env.t.Fatal(err)
	}
	handler, err := httpapi.NewHandler(env.pool, config.Config{
		PublicBaseURL: baseURL, SessionCookieName: "makerspace_session", CSRFCookieName: "makerspace_csrf",
		ManagedDeviceCookieName: "makerspace_device", KioskStaffCookieName: "makerspace_kiosk_staff",
		PINPepper:      integrationPINPepper,
		SessionIdleTTL: time.Hour, SessionAbsoluteTTL: 2 * time.Hour, PasswordResetTTL: 30 * time.Minute,
	}, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err != nil {
		env.t.Fatal(err)
	}
	return httptest.NewServer(handler)
}

func responseCode(t *testing.T, response *http.Response) string {
	t.Helper()
	defer func() { _ = response.Body.Close() }()
	var body struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(response.Body).Decode(&body)
	return body.Code
}

func expectResponse(t *testing.T, response *http.Response, status int, code string) {
	t.Helper()
	if response.StatusCode != status {
		t.Fatalf("status=%d, want %d (%s)", response.StatusCode, status, code)
	}
	if got := responseCode(t, response); got != code {
		t.Fatalf("code=%q, want %q", got, code)
	}
}

func TestKioskStaffSettingsNeedPermissionAndAKiosk(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	enabled := true

	visitor := seedAccount(t, env.pool, "kiosk-staff-visitor", false)
	unprivileged := authorization.Principal{AccountID: visitor.accountID, PersonID: visitor.personID}
	_, err := env.configure(unprivileged, kiosk.Device.ID, &enabled)
	expectAppCode(t, err, "permission_denied")

	staffDevice, err := env.devices.Create(env.ctx, env.principal, "Office laptop", env.typeID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var version int64
	if err = env.pool.QueryRow(env.ctx, `SELECT version FROM managed_devices WHERE id=$1`, staffDevice.Device.ID).
		Scan(&version); err != nil {
		t.Fatal(err)
	}
	_, err = env.devices.UpdateConfigured(env.ctx, env.principal, staffDevice.Device.ID, "Office laptop", env.typeID, nil,
		manageddevices.DeviceSettings{
			AllowedApplicationModes: []manageddevices.ApplicationMode{manageddevices.ModeStaffUI},
			CheckInMethods:          manageddevices.AllKioskMethods, CheckOutMethods: manageddevices.AllKioskMethods,
			StaffToolsEnabled: &enabled,
		}, version, nil)
	expectAppCode(t, err, "kiosk_staff_requires_kiosk")

	// Through the API with an administrator's session: the switch needs no PIN of the kiosk any more, and a shared
	// PIN is no longer accepted.
	sessionToken, csrfToken := insertTestSession(t, env.pool, env.admin)
	elevateMasterSessions(t, env.pool)
	server := env.server()
	defer server.Close()
	client := clientWithSession(t, server.URL, sessionToken, csrfToken)
	if err = env.pool.QueryRow(env.ctx, `SELECT version FROM managed_devices WHERE id=$1`, kiosk.Device.ID).
		Scan(&version); err != nil {
		t.Fatal(err)
	}
	body := map[string]any{
		"name": "Entrance tablet", "deviceTypeId": env.typeID, "expiresAt": nil, "expectedVersion": version,
		"sessionPolicyId": env.policyID, "terminalEnabled": true, "allowedApplicationModes": []string{"visitor_terminal"},
		"checkInMethods": []string{"password", "email_code"}, "checkOutMethods": []string{"password"},
		"allowTapCheckout": false, "offerSurveysAtCheckout": false, "kioskResetSeconds": 60, "capabilities": []string{},
		"staffToolsEnabled": true, "staffPin": "246810",
	}
	response := doJSONWithDevice(t, client, http.MethodPatch, server.URL+"/api/v1/managed-devices/"+
		kiosk.Device.ID.String(), testOrigin, csrfToken, "", body)
	assertStatus(t, response, http.StatusBadRequest)
	_ = response.Body.Close()
	delete(body, "staffPin")
	response = doJSONWithDevice(t, client, http.MethodPatch, server.URL+"/api/v1/managed-devices/"+
		kiosk.Device.ID.String(), testOrigin, csrfToken, "", body)
	assertStatus(t, response, http.StatusOK)
	text := string(readResponse(t, response))
	if strings.Contains(text, "staffPin") || !strings.Contains(text, `"staffToolsEnabled":true`) {
		t.Fatalf("device response: %s", text)
	}

	response = doJSONWithDevice(t, newCookieClient(t), http.MethodGet, server.URL+"/api/v1/terminal/context", "", "",
		kiosk.Token, nil)
	assertStatus(t, response, http.StatusOK)
	if text = string(readResponse(t, response)); !strings.Contains(text, `"staffToolsEnabled":true`) {
		t.Fatalf("terminal context must tell the kiosk that staff tools are on: %s", text)
	}

	disabled := false
	device, err := env.configure(env.principal, kiosk.Device.ID, &disabled)
	if err != nil {
		t.Fatal(err)
	}
	if device.StaffToolsEnabled {
		t.Fatalf("staff tools after switching them off: %#v", device)
	}
}

func TestKioskStaffUnlockLockAndDeviceBinding(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	other := env.createKiosk("Workshop tablet")
	server := env.server()
	defer server.Close()
	client := newCookieClient(t)
	call := func(method, path, deviceToken string, body any) *http.Response {
		return doJSONWithDevice(t, client, method, server.URL+"/api/v1/terminal/staff/"+path, testOrigin, "",
			deviceToken, body)
	}

	env.staffMember("kiosk-staff-member", kioskStaffPIN)
	expectResponse(t, call(http.MethodPost, "unlock", kiosk.Token, map[string]string{"pin": kioskStaffPIN}),
		http.StatusForbidden, "kiosk_staff_disabled")
	env.enableStaffTools(kiosk.Device.ID)
	env.enableStaffTools(other.Device.ID)

	expectResponse(t, call(http.MethodGet, "session", kiosk.Token, nil), http.StatusUnauthorized, "kiosk_staff_locked")
	expectResponse(t, call(http.MethodPost, "unlock", kiosk.Token, map[string]string{"pin": "999999"}),
		http.StatusUnauthorized, "kiosk_staff_pin_invalid")
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='kiosk_staff.unlock_failed' AND actor_type='device'
		  AND actor_device_id=$1 AND actor_account_id IS NULL`, 1, kiosk.Device.ID)
	// The back-off of the wrong PIN applies to the next attempt; a quiet kiosk starts over.
	expectResponse(t, call(http.MethodPost, "unlock", kiosk.Token, map[string]string{"pin": kioskStaffPIN}),
		http.StatusTooManyRequests, "login_rate_limited")
	if _, err := env.pool.Exec(env.ctx, `DELETE FROM pin_login_throttles`); err != nil {
		t.Fatal(err)
	}

	response := call(http.MethodPost, "unlock", kiosk.Token, map[string]string{"pin": kioskStaffPIN})
	assertStatus(t, response, http.StatusOK)
	assertNoStoreAndRequestID(t, response)
	var cookie *http.Cookie
	for _, candidate := range response.Cookies() {
		if candidate.Name == "makerspace_kiosk_staff" {
			cookie = candidate
		}
	}
	if cookie == nil || !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode ||
		cookie.Path != "/api/v1/terminal/staff" {
		t.Fatalf("unlock cookie: %#v", cookie)
	}
	text := string(readResponse(t, response))
	if strings.Contains(text, cookie.Value) || !strings.Contains(text, "expiresAt") {
		t.Fatalf("unlock body: %s", text)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1 AND token_digest=$2`,
		1, kiosk.Device.ID, security.DigestToken(cookie.Value))
	// The unlock proves access, not identity: its event names the device only.
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='kiosk_staff.unlocked' AND actor_type='device'
		  AND actor_device_id=$1 AND resource_id=$1 AND actor_account_id IS NULL`, 1, kiosk.Device.ID)

	response = call(http.MethodGet, "session", kiosk.Token, nil)
	assertStatus(t, response, http.StatusOK)
	_ = response.Body.Close()
	// Another kiosk's credential cannot use this kiosk's unlock.
	expectResponse(t, call(http.MethodGet, "session", other.Token, nil), http.StatusUnauthorized, "kiosk_staff_locked")
	// Neither can a browser without a device credential, even with a staff session.
	sessionToken, csrfToken := insertTestSession(t, env.pool, env.admin)
	elevateMasterSessions(t, env.pool)
	staffClient := clientWithSession(t, server.URL, sessionToken, csrfToken)
	parsed, _ := url.Parse(server.URL + "/api/v1/terminal/staff/")
	staffClient.Jar.SetCookies(parsed, []*http.Cookie{{Name: "makerspace_kiosk_staff", Value: cookie.Value}})
	expectResponse(t, doJSONWithDevice(t, staffClient, http.MethodGet, server.URL+"/api/v1/terminal/staff/session",
		"", "", "", nil), http.StatusUnauthorized, "unauthenticated")

	response = call(http.MethodPost, "lock", kiosk.Token, nil)
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	expectResponse(t, call(http.MethodGet, "session", kiosk.Token, nil), http.StatusUnauthorized, "kiosk_staff_locked")
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1`, 0, kiosk.Device.ID)
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='kiosk_staff.locked' AND actor_device_id=$1`, 1, kiosk.Device.ID)
	// Locking again is harmless and audits nothing new.
	response = call(http.MethodPost, "lock", kiosk.Token, nil)
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='kiosk_staff.locked'`, 1)
}

func TestKioskStaffWrongPINsLockTheKiosk(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	env.enableStaffTools(kiosk.Device.ID)
	env.staffMember("kiosk-staff-member", kioskStaffPIN)
	device := env.deviceContext(kiosk.Token)

	_, err := env.devices.UnlockStaff(env.ctx, device, "111111", "", nil)
	expectAppCode(t, err, "kiosk_staff_pin_invalid")
	_, err = env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil)
	expectAppCode(t, err, "login_rate_limited")
	// Without the persistent back-off the in-memory limit still stops the sixth attempt in the window.
	for attempt := 2; attempt <= 5; attempt++ {
		if _, err = env.pool.Exec(env.ctx, `DELETE FROM pin_login_throttles`); err != nil {
			t.Fatal(err)
		}
		_, err = env.devices.UnlockStaff(env.ctx, device, "111111", "", nil)
		expectAppCode(t, err, "kiosk_staff_pin_invalid")
	}
	if _, err = env.pool.Exec(env.ctx, `DELETE FROM pin_login_throttles`); err != nil {
		t.Fatal(err)
	}
	_, err = env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil)
	expectAppCode(t, err, "login_rate_limited")
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks`, 0)
}

func TestKioskStaffUnlockExtendsOnUseUpToTheAbsoluteLimit(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	env.enableStaffTools(kiosk.Device.ID)
	env.staffMember("kiosk-staff-member", kioskStaffPIN)
	device := env.deviceContext(kiosk.Token)
	start := env.clock

	unlock, err := env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if idle := unlock.ExpiresAt.Sub(start); idle < 119*time.Second || idle > manageddevices.StaffUnlockIdleTimeout {
		t.Fatalf("idle expiry %s after the unlock", idle)
	}
	env.clock = start.Add(100 * time.Second)
	session, err := env.devices.AuthenticateStaff(env.ctx, device, unlock.Token)
	if err != nil {
		t.Fatal(err)
	}
	if !session.Principal.KioskStaff || session.Principal.Device == nil || session.Principal.Device.ID != device.ID {
		t.Fatalf("staff principal: %#v", session.Principal)
	}
	if got := session.ExpiresAt.Sub(env.clock); got < 119*time.Second || got > manageddevices.StaffUnlockIdleTimeout {
		t.Fatalf("use did not extend the unlock: %s", got)
	}
	// Idle longer than the timeout: locked.
	env.clock = session.ExpiresAt.Add(time.Second)
	_, err = env.devices.AuthenticateStaff(env.ctx, device, unlock.Token)
	expectAppCode(t, err, "kiosk_staff_locked")

	// Kept in use, the unlock still ends at the absolute limit.
	start = env.clock
	unlock, err = env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	for env.clock.Before(start.Add(manageddevices.StaffUnlockAbsoluteLifetime - time.Second)) {
		env.clock = env.clock.Add(90 * time.Second)
		if env.clock.After(start.Add(manageddevices.StaffUnlockAbsoluteLifetime - time.Second)) {
			env.clock = start.Add(manageddevices.StaffUnlockAbsoluteLifetime - time.Second)
		}
		session, err = env.devices.AuthenticateStaff(env.ctx, device, unlock.Token)
		if err != nil {
			t.Fatalf("at %s: %v", env.clock.Sub(start), err)
		}
		if session.ExpiresAt.After(start.Add(manageddevices.StaffUnlockAbsoluteLifetime)) {
			t.Fatalf("unlock extended past the absolute limit: %s", session.ExpiresAt.Sub(start))
		}
	}
	env.clock = start.Add(manageddevices.StaffUnlockAbsoluteLifetime + time.Second)
	_, err = env.devices.AuthenticateStaff(env.ctx, device, unlock.Token)
	expectAppCode(t, err, "kiosk_staff_locked")

	// An expired unlock is removed by the next unlock.
	if _, err = env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1`, 1, device.ID)
}

func TestKioskStaffUnlocksEndWhenTheDeviceChanges(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	env.enableStaffTools(kiosk.Device.ID)
	env.staffMember("kiosk-staff-member", kioskStaffPIN)
	device := env.deviceContext(kiosk.Token)
	unlock, err := env.devices.UnlockStaff(env.ctx, device, kioskStaffPIN, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	// Switching staff tools off ends the unlock, and the guard refuses the kiosk at once.
	disabled := false
	if _, err = env.configure(env.principal, kiosk.Device.ID, &disabled); err != nil {
		t.Fatal(err)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1`, 0, device.ID)
	_, err = env.devices.AuthenticateStaff(env.ctx, env.deviceContext(kiosk.Token), unlock.Token)
	expectAppCode(t, err, "kiosk_staff_disabled")

	enabled := true
	if _, err = env.configure(env.principal, kiosk.Device.ID, &enabled); err != nil {
		t.Fatal(err)
	}
	if _, err = env.devices.UnlockStaff(env.ctx, env.deviceContext(kiosk.Token), kioskStaffPIN, "", nil); err != nil {
		t.Fatal(err)
	}
	var version int64
	if err = env.pool.QueryRow(env.ctx, `SELECT version FROM managed_devices WHERE id=$1`, kiosk.Device.ID).
		Scan(&version); err != nil {
		t.Fatal(err)
	}
	if _, err = env.devices.Revoke(env.ctx, env.principal, kiosk.Device.ID, version, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1`, 0, device.ID)
}

// A staff PIN opens the staff area only while its person may: an enabled account whose roles grant kiosk_staff.unlock
// and every permission of the staff area, or the master role. The PIN alone is asked for, so two people may share
// one, and the one who may still use it opens the staff area.
func TestKioskStaffPINOpensOnlyForPeopleWhoMayUseIt(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	env.enableStaffTools(kiosk.Device.ID)
	device := env.deviceContext(kiosk.Token)
	clearThrottle := func() {
		t.Helper()
		if _, err := env.pool.Exec(env.ctx, `DELETE FROM pin_login_throttles`); err != nil {
			t.Fatal(err)
		}
		env.devices = manageddevices.NewService(env.pool, integrationPINPepper).WithClock(func() time.Time { return env.clock })
	}
	opens := func(pin string) bool {
		t.Helper()
		clearThrottle()
		_, err := env.devices.UnlockStaff(env.ctx, device, pin, "", nil)
		if err == nil {
			return true
		}
		expectAppCode(t, err, "kiosk_staff_pin_invalid")
		return false
	}

	grants := kioskStaffGrants()
	// One staff area permission short, or without kiosk_staff.unlock: the PIN opens nothing.
	_, short := principalWithPermissions(t, env.pool, "kiosk-staff-short", grants[:len(grants)-1]...)
	env.setStaffPIN(short.accountID, "111111")
	_, noUnlock := principalWithPermissions(t, env.pool, "kiosk-staff-no-unlock", grants[1:]...)
	env.setStaffPIN(noUnlock.accountID, "222222")
	if opens("111111") || opens("222222") {
		t.Fatal("a PIN of someone without every needed permission opened the staff area")
	}

	member := env.staffMember("kiosk-staff-member", "333333")
	if !opens("333333") {
		t.Fatal("the PIN of a staff member must open the staff area")
	}
	// A shared PIN opens while one of its holders may use it.
	env.setStaffPIN(short.accountID, "333333")
	if !opens("333333") {
		t.Fatal("a shared PIN must open the staff area while one holder may use it")
	}
	// A disabled account's PIN opens nothing.
	if _, err := env.pool.Exec(env.ctx, `UPDATE accounts SET status='disabled' WHERE id=$1`, member.accountID); err != nil {
		t.Fatal(err)
	}
	if opens("333333") {
		t.Fatal("the PIN of a disabled account opened the staff area")
	}
	// Losing kiosk_staff.unlock ends the PIN at once.
	if _, err := env.pool.Exec(env.ctx, `UPDATE accounts SET status='enabled' WHERE id=$1`, member.accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := env.pool.Exec(env.ctx, `
		DELETE FROM role_permission_grants g USING person_roles pr
		WHERE pr.person_id=$1 AND g.role_id=pr.role_id AND g.permission_id='kiosk_staff.unlock'`, member.personID); err != nil {
		t.Fatal(err)
	}
	if opens("333333") {
		t.Fatal("the PIN of someone who lost kiosk_staff.unlock opened the staff area")
	}
	// The master role opens it without any grant.
	env.setStaffPIN(env.admin.accountID, "444444")
	if !opens("444444") {
		t.Fatal("the PIN of a master must open the staff area")
	}
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action LIKE 'kiosk_staff.%' AND actor_account_id IS NOT NULL`, 0)
}

// People set and remove their own staff PIN; it is stored only as a peppered digest, never returned or audited.
func TestOwnKioskStaffPIN(t *testing.T) {
	env := newKioskStaffEnv(t)
	server := env.server()
	defer server.Close()
	call := func(account seededAccount, method string, body any) *http.Response {
		sessionToken, csrfToken := insertTestSession(t, env.pool, account)
		client := clientWithSession(t, server.URL, sessionToken, csrfToken)
		return doJSONWithDevice(t, client, method, server.URL+"/api/v1/auth/kiosk-staff-pin", testOrigin, csrfToken, "",
			body)
	}

	_, outsider := principalWithPermissions(t, env.pool, "kiosk-staff-outsider", string(authorization.KioskStaffUnlock))
	expectResponse(t, call(outsider, http.MethodPut, map[string]string{"pin": kioskStaffPIN}),
		http.StatusForbidden, "kiosk_staff_privilege_subset")

	_, member := principalWithPermissions(t, env.pool, "kiosk-staff-member", kioskStaffGrants()...)
	response := call(member, http.MethodPut, map[string]string{"pin": "12345"})
	if response.StatusCode != http.StatusBadRequest {
		t.Fatalf("short PIN: status %d", response.StatusCode)
	}
	_ = response.Body.Close()
	response = call(member, http.MethodPut, map[string]string{"pin": kioskStaffPIN})
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	digest, _ := security.KioskStaffPINDigest(integrationPINPepper, kioskStaffPIN)
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_pins WHERE account_id=$1 AND pin_digest=$2`, 1,
		member.accountID, digest)
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='account.kiosk_staff_pin_set' AND actor_account_id=$1`, 1,
		member.accountID)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE to_jsonb(audit_events)::text LIKE '%' || $1 || '%'`,
		0, kioskStaffPIN)

	sessionToken, csrfToken := insertTestSession(t, env.pool, member)
	client := clientWithSession(t, server.URL, sessionToken, csrfToken)
	response = doJSONWithDevice(t, client, http.MethodGet, server.URL+"/api/v1/auth/me", "", "", "", nil)
	assertStatus(t, response, http.StatusOK)
	if text := string(readResponse(t, response)); !strings.Contains(text, `"kioskStaffPinSet":true`) ||
		strings.Contains(text, kioskStaffPIN) {
		t.Fatalf("current user must report the staff PIN only as set: %s", text)
	}

	response = call(member, http.MethodDelete, nil)
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_pins WHERE account_id=$1`, 0, member.accountID)
	// Removing it again is harmless and audits nothing new.
	response = call(member, http.MethodDelete, nil)
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='account.kiosk_staff_pin_removed'`, 1)
}

// Staff tools let staff PINs hand the kiosk's staff area every kiosk staff permission, so switching them on is a
// privilege subset like a role assignment; switching them off only takes authority away.
func TestKioskStaffToolsNeedEveryKioskStaffPermissionToGrant(t *testing.T) {
	env := newKioskStaffEnv(t)
	kiosk := env.createKiosk("Entrance tablet")
	enabled, disabled := true, false
	manager, _ := principalWithPermissions(t, env.pool, "kiosk-staff-manager", string(authorization.ManagedDevicesManage))
	full := []string{string(authorization.ManagedDevicesManage)}
	for _, permission := range authorization.KioskStaffPermissions() {
		full = append(full, string(permission))
	}
	holder, _ := principalWithPermissions(t, env.pool, "kiosk-staff-holder", full...)
	// One kiosk staff permission short is still refused.
	almost, _ := principalWithPermissions(t, env.pool, "kiosk-staff-almost", full[:len(full)-1]...)

	_, err := env.configure(manager, kiosk.Device.ID, &enabled)
	expectAppCode(t, err, "kiosk_staff_privilege_subset")
	_, err = env.configure(almost, kiosk.Device.ID, &enabled)
	expectAppCode(t, err, "kiosk_staff_privilege_subset")
	assertCount(t, env.pool, `SELECT count(*) FROM managed_devices WHERE id=$1 AND NOT staff_tools_enabled`, 1,
		kiosk.Device.ID)

	// Holding every kiosk staff permission is enough; master is not needed.
	if _, err = env.configure(holder, kiosk.Device.ID, &enabled); err != nil {
		t.Fatal(err)
	}
	// Keeping staff tools on changes no authority.
	if _, err = env.configure(manager, kiosk.Device.ID, &enabled); err != nil {
		t.Fatal(err)
	}
	// Switching them off is allowed with managed_devices.manage alone; switching them on again is not.
	if _, err = env.configure(manager, kiosk.Device.ID, &disabled); err != nil {
		t.Fatal(err)
	}
	_, err = env.configure(manager, kiosk.Device.ID, &enabled)
	expectAppCode(t, err, "kiosk_staff_privilege_subset")
	// The master bypass covers the grant.
	env.enableStaffTools(kiosk.Device.ID)
}
