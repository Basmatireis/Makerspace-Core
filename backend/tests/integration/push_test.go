package integration_test

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/push"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// pushBrowser is a browser with real keys at one of the known push services.
func pushBrowser(t *testing.T, name string) push.Browser {
	t.Helper()
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return push.Browser{
		Endpoint: "https://fcm.googleapis.com/fcm/send/" + name,
		P256dh:   base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()),
		Auth:     base64.RawURLEncoding.EncodeToString([]byte("0123456789abcdef")),
	}
}

// pushServices stands for the browser makers' push services: it answers by endpoint and counts what it was sent.
type pushServices struct {
	mu      sync.Mutex
	status  map[string]int
	calls   map[string]int
	request *http.Request
}

func (p *pushServices) Do(request *http.Request) (*http.Response, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	name := request.URL.Path[strings.LastIndex(request.URL.Path, "/")+1:]
	p.calls[name]++
	p.request = request
	status := p.status[name]
	if status == 0 {
		status = http.StatusCreated
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(""))}, nil
}

func newPushService(t *testing.T, pool *pgxpool.Pool) (*push.Service, *pushServices) {
	t.Helper()
	address, _ := url.Parse("https://makerspace.example.test")
	service, err := push.NewService(pool, [][]byte{[]byte("integration-encryption-key-32byt")}, address)
	if err != nil {
		t.Fatal(err)
	}
	services := &pushServices{status: map[string]int{}, calls: map[string]int{}}
	return service.WithClient(services), services
}

const pushPassword = "Push notification password 41"

// pushAccount is an account that signs in with pushPassword.
func pushAccount(t *testing.T, pool *pgxpool.Pool, name string) seededAccount {
	t.Helper()
	account := seedAccount(t, pool, name, false)
	setPushPassword(t, pool, account)
	return account
}

func setPushPassword(t *testing.T, pool *pgxpool.Pool, account seededAccount) {
	t.Helper()
	hash, err := security.HashPassword(pushPassword)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(testContext(t), `UPDATE password_credentials SET password_hash=$1 WHERE auth_identity_id=$2`,
		hash, account.identity); err != nil {
		t.Fatal(err)
	}
}

func pushLogin(t *testing.T, service *auth.Service, email string) authorization.Principal {
	t.Helper()
	ctx := testContext(t)
	session, err := loginSession(service.Login(ctx, email, pushPassword, "203.0.113.90", nil))
	if err != nil {
		t.Fatal(err)
	}
	authenticated, err := service.Authenticate(ctx, session.Token)
	if err != nil {
		t.Fatal(err)
	}
	return authenticated.Principal
}

func TestStaySignedInAndOwnDevicesOverHTTP(t *testing.T) {
	pool := migratedPool(t)
	h := newMFAHarness(t, pool)
	account := pushAccount(t, pool, "devices")
	pushAccount(t, pool, "devices-other")
	signIn := func(name string) *http.Client {
		t.Helper()
		client := newCookieClient(t)
		assertStatus(t, h.do(client, http.MethodPost, "/auth/login",
			map[string]any{"email": name + "@example.test", "password": pushPassword}), http.StatusNoContent)
		return client
	}
	phone, computer, stranger := signIn("devices"), signIn("devices"), signIn("devices-other")

	response := h.do(phone, http.MethodPost, "/auth/session/remember", nil)
	assertStatus(t, response, http.StatusOK)
	names := map[string]bool{}
	for _, cookie := range response.Cookies() {
		if days := cookie.MaxAge / 86400; days < 89 || days > 90 {
			t.Errorf("cookie %s lives %d days, want 90", cookie.Name, days)
		}
		names[cookie.Name] = true
	}
	if !names[h.cfg.SessionCookieName] || !names[h.cfg.CSRFCookieName] {
		t.Fatalf("cookies = %v", names)
	}
	h.me(phone)
	assertCount(t, pool, `SELECT count(*) FROM sessions WHERE account_id=$1 AND remembered
		AND idle_expires_at BETWEEN now()+interval '29 days' AND now()+interval '31 days'`, 1, account.accountID)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action='auth.session_remembered'`, 1)

	devices := func(client *http.Client) []openapi.OwnDevice {
		t.Helper()
		response := h.do(client, http.MethodGet, "/auth/devices", nil)
		assertStatus(t, response, http.StatusOK)
		var list openapi.OwnDeviceList
		decodeResponse(t, response, &list)
		return list.Items
	}
	own := devices(computer)
	if len(own) != 2 || len(devices(stranger)) != 1 {
		t.Fatalf("devices = %+v", own)
	}
	index := slices.IndexFunc(own, func(device openapi.OwnDevice) bool { return !device.Current })
	if !own[index].Remembered || own[1-index].Remembered {
		t.Fatalf("remembered = %+v", own)
	}
	lost, current := own[index].Id.String(), own[1-index].Id.String()

	// Nobody ends another person's session, and signing out here is what the sign-out button does.
	h.expectError(h.do(stranger, http.MethodDelete, "/auth/devices/"+lost, nil), http.StatusNotFound, "not_found")
	h.expectError(h.do(computer, http.MethodDelete, "/auth/devices/"+current, nil), http.StatusConflict, "current_session")
	h.me(phone)
	assertStatus(t, h.do(computer, http.MethodDelete, "/auth/devices/"+lost, nil), http.StatusNoContent)
	assertStatus(t, h.do(phone, http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)
	h.me(computer)
}

func TestSharedDevicesAreNeitherRememberedNorGetPush(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service, _ := newEmailCodeAuth(t, pool)
	pushes, _ := newPushService(t, pool)
	pushAccount(t, pool, "shared")
	principal := pushLogin(t, service, "shared@example.test")
	device := ids.New()
	if _, err := service.RememberSession(auth.WithManagedDeviceContext(ctx, &device), principal, nil); !apperror.IsCode(err, "shared_device") {
		t.Errorf("remember on a shared device: %v", err)
	}
	principal.Device = &authorization.ManagedDevice{ID: device}
	if err := pushes.Enable(ctx, principal, pushBrowser(t, "shared"), nil); !apperror.IsCode(err, "shared_device") {
		t.Errorf("push on a shared device: %v", err)
	}
}

func TestPushFollowsTheSignIn(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service, _ := newEmailCodeAuth(t, pool)
	pushes, _ := newPushService(t, pool)
	account := pushAccount(t, pool, "push-owner")
	pushAccount(t, pool, "push-next")
	subscriptions := func(want int) {
		t.Helper()
		assertCount(t, pool, `SELECT count(*) FROM push_subscriptions WHERE account_id=$1`, want, account.accountID)
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	owner := pushLogin(t, service, "push-owner@example.test")

	// The server calls the address a browser names, so only the browser makers' services are accepted.
	valid := pushBrowser(t, "phone")
	for _, endpoint := range []string{
		"https://intranet.example.test/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.example.test/x",
		"https://fcm.googleapis.com:8443/x", "https://user@fcm.googleapis.com/x", "https://127.0.0.1/x",
	} {
		browser := valid
		browser.Endpoint = endpoint
		if err := pushes.Enable(ctx, owner, browser, nil); !apperror.IsCode(err, "validation_failed") {
			t.Errorf("endpoint %s: %v", endpoint, err)
		}
	}
	broken := valid
	broken.P256dh = "AAAA"
	if err := pushes.Enable(ctx, owner, broken, nil); !apperror.IsCode(err, "validation_failed") {
		t.Errorf("broken key: %v", err)
	}
	if err := pushes.Enable(ctx, owner, valid, nil); err != nil {
		t.Fatal(err)
	}
	subscriptions(1)
	assertCount(t, pool, `SELECT count(*) FROM push_outbox`, 1)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action='push.enabled' AND metadata::text NOT LIKE '%fcm%'`, 1)

	// A changed password keeps this device and how long it stays signed in, and ends every other one.
	other := pushLogin(t, service, "push-owner@example.test")
	if err := pushes.Enable(ctx, other, pushBrowser(t, "laptop"), nil); err != nil {
		t.Fatal(err)
	}
	// The default session policy says for how long, or that it is not offered.
	exec(`UPDATE session_policies SET remembered_days=NULL WHERE is_default`)
	if _, err := service.RememberSession(ctx, owner, nil); !apperror.IsCode(err, "stay_signed_in_off") {
		t.Errorf("remember when it is not offered: %v", err)
	}
	exec(`UPDATE session_policies SET remembered_days=60 WHERE is_default`)
	if session, err := service.RememberSession(ctx, owner, nil); err != nil || time.Until(session.IdleExpiresAt) < 59*24*time.Hour {
		t.Errorf("remember for 60 days: %+v, %v", session, err)
	}
	exec(`UPDATE session_policies SET remembered_days=30 WHERE is_default`)
	stale := owner
	stale.AuthenticatedAt = time.Now().Add(-11 * time.Minute)
	if _, err := service.RememberSession(ctx, stale, nil); !apperror.IsCode(err, "reauthentication_required") {
		t.Errorf("remember with an old sign-in: %v", err)
	}
	if _, err := service.RememberSession(ctx, owner, nil); err != nil {
		t.Fatal(err)
	}
	changed, err := service.ChangePassword(ctx, owner, pushPassword, "Another-secure-pass-2", nil)
	if err != nil {
		t.Fatal(err)
	}
	subscriptions(1)
	assertCount(t, pool, `SELECT count(*) FROM push_subscriptions WHERE session_id=$1`, 1, changed.ID)
	assertCount(t, pool, `SELECT count(*) FROM sessions WHERE account_id=$1 AND revoked_at IS NULL AND remembered`, 1, account.accountID)
	if left := time.Until(changed.AbsoluteExpiry); left < 89*24*time.Hour {
		t.Errorf("the session ends in %s after the password change", left)
	}

	// An expired session keeps its push notifications, and the device list still offers to stop them.
	exec(`UPDATE sessions SET created_at=now()-interval '3 hours', idle_expires_at=now()-interval '1 hour' WHERE id=$1`, changed.ID)
	subscriptions(1)
	setPushPassword(t, pool, account)
	again := pushLogin(t, service, "push-owner@example.test")
	devices, err := service.OwnDevices(ctx, again)
	if err != nil || len(devices) != 2 || !slices.ContainsFunc(devices, func(d auth.Device) bool { return d.Push && !d.SignedIn }) {
		t.Fatalf("devices = %+v, %v", devices, err)
	}
	if on, err := pushes.Sync(ctx, again, valid.Endpoint, nil); err != nil || !on {
		t.Fatalf("sync = %v, %v", on, err)
	}
	assertCount(t, pool, `SELECT count(*) FROM push_subscriptions WHERE session_id=$1`, 1, again.SessionID)

	// Somebody else signs in on the same browser: it stops showing the first person's notifications.
	next := pushLogin(t, service, "push-next@example.test")
	if err := pushes.Disable(ctx, next, valid.Endpoint, nil); err != nil {
		t.Fatal(err)
	}
	subscriptions(1)
	if on, err := pushes.Sync(ctx, next, valid.Endpoint, nil); err != nil || on {
		t.Fatalf("sync of the next person = %v, %v", on, err)
	}
	subscriptions(0)

	// New session limits sign everybody out, but the devices stay known until the next sign-in.
	if err := pushes.Enable(ctx, again, valid, nil); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE sessions SET revoked_at=now(), revocation_reason='session_policy_changed' WHERE id=$1`, again.SessionID)
	subscriptions(1)
	// A request that was under way when its session ended ties nothing to it.
	if err := pushes.Enable(ctx, again, valid, nil); !apperror.IsCode(err, "unauthenticated") {
		t.Errorf("enable with an ended session: %v", err)
	}
	again = pushLogin(t, service, "push-owner@example.test")
	devices, err = service.OwnDevices(ctx, again)
	if err != nil || !slices.ContainsFunc(devices, func(d auth.Device) bool { return d.Push && !d.SignedIn }) {
		t.Fatalf("devices after the policy change = %+v, %v", devices, err)
	}
	// Only the owner may remove it.
	pushOnly := devices[slices.IndexFunc(devices, func(d auth.Device) bool { return d.Push })].ID
	if err := service.RemoveOwnDevice(ctx, pushLogin(t, service, "push-next@example.test"), pushOnly, nil); !apperror.IsCode(err, "not_found") {
		t.Errorf("removing another person's device: %v", err)
	}

	// Signing out stops them too.
	if err := pushes.Enable(ctx, again, valid, nil); err != nil {
		t.Fatal(err)
	}
	if err := service.Logout(ctx, again, nil); err != nil {
		t.Fatal(err)
	}
	subscriptions(0)
}

func TestPushDeliveryOutcomes(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service, _ := newEmailCodeAuth(t, pool)
	pushes, services := newPushService(t, pool)
	pushAccount(t, pool, "push-delivery")
	if _, err := pushes.PublicKey(ctx, pushLogin(t, service, "push-delivery@example.test")); err != nil {
		t.Fatal(err)
	}
	for name, status := range map[string]int{"ok": 201, "gone": 410, "busy": 503, "large": 413} {
		services.status[name] = status
		if err := pushes.Enable(ctx, pushLogin(t, service, "push-delivery@example.test"), pushBrowser(t, name), nil); err != nil {
			t.Fatal(err)
		}
	}
	if due, err := pushes.HasDue(ctx); err != nil || !due {
		t.Fatalf("due = %v, %v", due, err)
	}
	if sent, err := pushes.Deliver(ctx); err != nil || sent != 1 {
		t.Fatalf("sent = %d, %v", sent, err)
	}
	if got := services.request.Header.Get("Authorization"); !strings.HasPrefix(got, "vapid t=") {
		t.Errorf("authorization = %q", got)
	}
	if got := services.request.Header.Get("TTL"); got != "86400" {
		t.Errorf("ttl = %q", got)
	}
	remaining := func(name string, subscriptions, messages int) {
		t.Helper()
		endpoint := "https://fcm.googleapis.com/fcm/send/" + name
		assertCount(t, pool, `SELECT count(*) FROM push_subscriptions WHERE endpoint=$1`, subscriptions, endpoint)
		assertCount(t, pool, `SELECT count(*) FROM push_outbox o JOIN push_subscriptions s ON s.id=o.subscription_id
			WHERE s.endpoint=$1`, messages, endpoint)
	}
	remaining("ok", 1, 0)
	remaining("gone", 0, 0)
	remaining("busy", 1, 1)
	remaining("large", 1, 0)

	// The refused message waits, is tried again and is given up in the end.
	if due, err := pushes.HasDue(ctx); err != nil || due {
		t.Fatalf("due right after a failure = %v, %v", due, err)
	}
	for range 4 {
		if _, err := pool.Exec(ctx, `UPDATE push_outbox SET next_attempt_at=now()-interval '1 second'`); err != nil {
			t.Fatal(err)
		}
		if _, err := pushes.Deliver(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if services.calls["busy"] != 5 {
		t.Errorf("attempts = %d, want 5", services.calls["busy"])
	}
	remaining("busy", 1, 0)
}

func pushAction(emailWithoutDevice bool, recipients ...string) notifyrules.Action {
	return notifyrules.Action{
		Channel: notifyrules.ChannelPush, Recipients: recipients, Title: "{machine} reports {code}", Body: "Please have a look.",
		Push: &notifyrules.PushOptions{EmailWithoutDevice: emailWithoutDevice},
	}
}

func (e *dispatchEnv) pushDevice(p authorization.Principal) {
	e.t.Helper()
	browser := pushBrowser(e.t, ids.New().String())
	e.exec(`INSERT INTO push_subscriptions(id,account_id,endpoint,p256dh,auth_secret) VALUES($1,$2,$3,$4,$5)`,
		ids.New(), p.AccountID, browser.Endpoint, browser.P256dh, browser.Auth)
}

func (e *dispatchEnv) pushes(p authorization.Principal, rule uuid.UUID) int {
	e.t.Helper()
	var n int
	if err := e.pool.QueryRow(testContext(e.t), `SELECT count(*) FROM push_outbox o
		JOIN push_subscriptions s ON s.id=o.subscription_id JOIN notification_firings f ON f.id=o.firing_id
		WHERE s.account_id=$1 AND f.rule_id=$2`, p.AccountID, rule).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

func TestRulesSendPushMessages(t *testing.T) {
	e := newDispatchEnv(t)
	ctx := testContext(t)
	e.exec(`UPDATE mail_configuration SET enabled=true`)
	team := e.membershipRole("supervisor").ID
	twoDevices, noDevice := e.person("push-two", team), e.person("push-none", team)
	visitor := e.person("push-visitor")
	revokeWebSignIn(t, e.pool)
	e.pushDevice(twoDevices)
	e.pushDevice(twoDevices)
	e.pushDevice(visitor) // left over from the time they were on the team

	fallback := e.newRule(e.service, nil, pushAction(true, "operator"))
	plain := e.newRule(e.service, nil, pushAction(false, "operator"))
	mandatory := e.newRule(e.service, func(input *notifyrules.RuleInput) { input.Mandatory = true }, pushAction(false, "operator"))
	inApp := e.newRule(e.service, nil, inAppAction("operator"))
	withMail := e.newRule(e.service, nil, pushAction(true, "operator"), emailAction("operator"))
	everybody := []string{"operator", "person:" + visitor.PersonID.String()}
	appAndPush := e.newRule(e.service, nil, inAppAction(everybody...), pushAction(true, everybody...))
	fire := func() {
		e.t.Helper()
		e.emit(printerError("error", twoDevices.PersonID, noDevice.PersonID, visitor.PersonID))
	}
	fire()

	type want struct{ push, mail int }
	for name, check := range map[string]struct {
		person authorization.Principal
		rule   uuid.UUID
		want   want
	}{
		"both devices":                       {twoDevices, fallback.ID, want{2, 0}},
		"no device, e-mail instead":          {noDevice, fallback.ID, want{0, 1}},
		"no device, nothing":                 {noDevice, plain.ID, want{0, 0}},
		"no device, a mandatory rule mails":  {noDevice, mandatory.ID, want{0, 1}},
		"not on the team, e-mail instead":    {visitor, fallback.ID, want{0, 1}},
		"not on the team, never on a device": {visitor, plain.ID, want{0, 0}},
		"the rule's own e-mail, once":        {noDevice, withMail.ID, want{0, 1}},
	} {
		if got := (want{e.pushes(check.person, check.rule), e.mails(check.person, check.rule)}); got != check.want {
			t.Errorf("%s: %+v, want %+v", name, got, check.want)
		}
	}
	if n := e.statuses(noDevice, plain.ID, "skipped_no_device"); n != 1 {
		t.Errorf("skipped_no_device lines = %d", n)
	}

	on, off := true, false
	// Who switched e-mail off gets none in place of push, unless push is the only way they chose.
	for _, choice := range []struct {
		person authorization.Principal
		input  notifyrules.Preference
		mails  int
	}{
		{noDevice, notifyrules.Preference{Email: true}, 1},
		{noDevice, notifyrules.Preference{InApp: true}, 0},
		{visitor, notifyrules.Preference{InApp: true}, 0},
		{noDevice, notifyrules.Preference{Push: &on}, 1},
	} {
		before := e.mails(choice.person, appAndPush.ID)
		if err := e.rules.SetRulePreference(ctx, choice.person, appAndPush.ID, choice.input, nil); err != nil {
			t.Fatal(err)
		}
		fire()
		if got := e.mails(choice.person, appAndPush.ID) - before; got != choice.mails {
			t.Errorf("mails after choosing %+v = %d, want %d", choice.input, got, choice.mails)
		}
	}

	// Saving another channel stores no choice about push, which the rule may start to use later.
	if err := e.rules.SetRulePreference(ctx, noDevice, inApp.ID, notifyrules.Preference{Email: true, Push: &off}, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM notification_rule_preferences WHERE rule_id=$1 AND push IS NULL`, 1, inApp.ID)

	// A person adds push to a rule that does not use it, and switches it off where the rule does.
	if err := e.rules.SetRulePreference(ctx, twoDevices, inApp.ID, notifyrules.Preference{InApp: true, Push: &on}, nil); err != nil {
		t.Fatal(err)
	}
	if err := e.rules.SetRulePreference(ctx, twoDevices, fallback.ID, notifyrules.Preference{Email: true, Push: &off}, nil); err != nil {
		t.Fatal(err)
	}
	// The website's settings page knows no push: its choice keeps the stored one.
	if err := e.rules.SetRulePreference(ctx, twoDevices, inApp.ID, notifyrules.Preference{Email: true}, nil); err != nil {
		t.Fatal(err)
	}
	settings, err := e.settings(ctx, twoDevices)
	if err != nil {
		t.Fatal(err)
	}
	for _, rule := range settings.Rules {
		push := slices.Contains(rule.EffectiveChannels, notifyrules.ChannelPush)
		if push == (rule.RuleID == fallback.ID) {
			t.Errorf("rule %s: effective channels %v", rule.Name, rule.EffectiveChannels)
		}
	}
	before := e.pushes(twoDevices, fallback.ID)
	fire()
	if got := e.pushes(twoDevices, inApp.ID); got != 2 {
		t.Errorf("added push messages = %d, want 2", got)
	}
	if got := e.pushes(twoDevices, fallback.ID); got != before {
		t.Errorf("messages after switching off = %d, want the %d from before", got, before)
	}
	if err := e.rules.SetRulePreference(ctx, twoDevices, mandatory.ID, notifyrules.Preference{Push: &off}, nil); !apperror.IsCode(
		err, "mandatory_notification",
	) {
		t.Errorf("muting a mandatory rule: %v", err)
	}
}

func TestPushMigrationDownKeepsRulesReadable(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	const name = "00205_push_notifications.sql"
	var before []string
	var migration string
	for _, path := range allMigrationFiles(t) {
		switch {
		case filepath.Base(path) < name:
			before = append(before, path)
		case filepath.Base(path) == name:
			migration = path
		}
	}
	applyMigrationFiles(t, pool, before)
	content, err := os.ReadFile(migration)
	if err != nil {
		t.Fatal(err)
	}
	up, down, _ := strings.Cut(string(content), "-- +goose Down")
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%.300s", err, query)
		}
	}
	exec(up)
	owner := seedAccount(t, pool, "push-migration", false)
	rule := ids.New()
	exec(`INSERT INTO notification_rules(id,owner_account_id,name,enabled,trigger_type,trigger_event,definition)
		VALUES($1,$2,'Push rule',true,'event','printer_error',
		'{"trigger":{"type":"event","event":"printer_error"},"loop":null,"conditions":{"mode":"all","items":[]},"escalation":null,"throttle":null,
		"actions":[{"channel":"push","delayMinutes":0,"recipients":["me"],"title":"Say {machine}","body":"","push":{"emailWithoutDevice":true}}]}')`,
		rule, owner.accountID)
	exec(down)
	var stored []byte
	var enabled bool
	if err := pool.QueryRow(ctx, `SELECT definition, enabled FROM notification_rules WHERE id=$1`, rule).Scan(&stored, &enabled); err != nil {
		t.Fatal(err)
	}
	definition, err := notifyrules.ParseDefinition(stored)
	if err != nil || enabled {
		t.Fatalf("enabled=%v err=%v", enabled, err)
	}
	if action := definition.Actions[0]; action.Channel != notifyrules.ChannelInApp || action.Push != nil || action.Title != "Say {machine}" {
		t.Fatalf("action = %+v", action)
	}
	exec(up)
}
