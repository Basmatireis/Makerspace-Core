package integration_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/httpapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/laborordnung"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitor"
	"github.com/google/uuid"
)

// fakePreflight stands in for the mail preflight so tests neither need a mail server nor real DNS.
type fakePreflight struct {
	mu      sync.Mutex
	ready   error
	refused map[string]bool
	checked []string
}

func (p *fakePreflight) CheckReady(context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.checked = append(p.checked, "ready")
	return p.ready
}

func (p *fakePreflight) CheckDomain(_ context.Context, domain string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.checked = append(p.checked, "domain:"+domain)
	if p.refused[domain] {
		return mailservice.EmailDomainUnreachable()
	}
	return nil
}

func (p *fakePreflight) calls() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string(nil), p.checked...)
}

type registrationEnv struct {
	*kioskStaffEnv
	visitors  *visitor.Service
	auth      *auth.Service
	kiosk     *attendance.Service
	notifier  *notificationRecorder
	preflight *fakePreflight
	// first and second take visitor registrations; closed is a kiosk of a type that does not.
	first, second, closed manageddevices.ProvisionedDevice
}

// newRegistrationEnv wires auth, attendance and visitor enrollment like the server does, with enrollment enabled for
// the kiosk type and a Visitor role that does not ask for the Lab Rules.
func newRegistrationEnv(t *testing.T) *registrationEnv {
	t.Helper()
	env := &registrationEnv{kioskStaffEnv: newKioskStaffEnv(t), preflight: &fakePreflight{refused: map[string]bool{}}}
	local, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	fileService := files.NewService(env.pool, local)
	labRules := laborordnung.NewService(env.pool, notifyrules.NewSystemEvents(nil), fileService)
	env.auth, env.notifier = newEmailCodeAuth(t, env.pool)
	env.visitors = visitor.NewService(env.pool, integrationConfig(t), fileService, labRules, env.notifier)
	env.kiosk = attendance.NewService(env.pool, env.auth, labRules, nil).WithEmailPreflight(env.preflight)
	env.kiosk.SetRegistrations(env.visitors)
	env.visitors.SetAttendance(env.kiosk)
	if _, err = env.pool.Exec(env.ctx, `UPDATE roles SET laborordnung_mode='not_required' WHERE system_key='visitor'`); err != nil {
		t.Fatal(err)
	}
	if _, err = env.visitors.UpdateConfiguration(env.ctx, env.principal, visitor.ConfigurationInput{
		Enabled: true, DeviceTypeIDs: []uuid.UUID{env.typeID}, ExpectedVersion: 1,
	}, nil); err != nil {
		t.Fatal(err)
	}
	env.first, env.second = env.createKiosk("Entrance"), env.createKiosk("Workshop door")
	closedType, err := env.devices.CreateType(env.ctx, env.principal, "Members-only tablets", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.closed, err = env.devices.CreateConfigured(env.ctx, env.principal, "Back door", closedType.ID, nil, env.kioskSettings(), nil)
	if err != nil {
		t.Fatal(err)
	}
	return env
}

func (env *registrationEnv) at(device manageddevices.ProvisionedDevice) manageddevices.DeviceContext {
	return env.deviceContext(device.Token)
}

func (env *registrationEnv) request(device manageddevices.ProvisionedDevice, email string, purpose attendance.EmailCodePurpose) error {
	env.t.Helper()
	return env.kiosk.RequestEmailCode(env.ctx, env.at(device), email, purpose, nil)
}

func (env *registrationEnv) checkIn(
	device manageddevices.ProvisionedDevice,
	email, code, source string,
) (attendance.EmailCodeCheckInResult, error) {
	env.t.Helper()
	return env.kiosk.EmailCodeCheckIn(env.ctx, env.at(device), email, code, source, attendance.LabRulesChoice{}, nil)
}

// registrationCode waits for the registration code mailed to email after the request was answered.
func (env *registrationEnv) registrationCode(email string) string {
	env.t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		if code := env.notifier.enrollmentCode(email); code != "" || time.Now().After(deadline) {
			if code == "" {
				env.t.Fatalf("no registration code mailed to %s", email)
			}
			return code
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (env *registrationEnv) forgetRegistrationCode(email string) {
	env.notifier.mu.Lock()
	defer env.notifier.mu.Unlock()
	delete(env.notifier.codes, "enroll:"+strings.ToLower(email))
}

// assertNothingMailed gives the background issuing time to finish and checks that email received no code at all.
func (env *registrationEnv) assertNothingMailed(emails ...string) {
	env.t.Helper()
	time.Sleep(300 * time.Millisecond)
	env.notifier.mu.Lock()
	defer env.notifier.mu.Unlock()
	for _, email := range emails {
		for _, kind := range []string{"login:", "enroll:"} {
			if env.notifier.codes[kind+strings.ToLower(email)] != "" {
				env.t.Errorf("%s received a %s code", email, strings.TrimSuffix(kind, ":"))
			}
		}
		assertCount(env.t, env.pool, `SELECT count(*) FROM visitor_enrollment_contexts WHERE email_normalized=$1`, 0,
			strings.ToLower(email))
	}
}

func TestKioskCheckInCodeReachesEveryEnabledAccountButNotTheWebLogin(t *testing.T) {
	env := newRegistrationEnv(t)
	member := seedAccount(t, env.pool, "kiosk-member", false)
	assertCount(t, env.pool, `SELECT count(*) FROM auth_identities WHERE id=$1 AND NOT email_code_enabled`, 1, member.identity)
	email := "kiosk-member@example.test"
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code := env.notifier.loginCode(t, email)
	if code == "" {
		t.Fatal("a member who does not sign in with emailed codes received no check-in code")
	}
	if _, err := env.auth.LoginWithEmailCode(env.ctx, email, code, "203.0.113.90", nil); !apperror.IsCode(
		err, "invalid_credentials",
	) {
		t.Fatalf("web login with a kiosk code error=%v", err)
	}
	result, err := env.checkIn(env.first, email, code, "kiosk-member")
	if err != nil || result.Visit == nil || result.Registration != nil || result.Visit.CheckInMethod != "email_code" {
		t.Fatalf("check-in=%#v err=%v", result, err)
	}
	// An account's address never starts a registration, and the used code does nothing more.
	if _, err := env.checkIn(env.first, email, code, "kiosk-member"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("reused code error=%v", err)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visitor_enrollment_contexts`, 0)

	// A disabled account or one that must reset its password gets nothing, and the answer is the same.
	disabled := seedAccount(t, env.pool, "kiosk-disabled", false)
	if _, err := env.pool.Exec(env.ctx, `UPDATE accounts SET status='disabled' WHERE id=$1`, disabled.accountID); err != nil {
		t.Fatal(err)
	}
	resetting := seedAccount(t, env.pool, "kiosk-resetting", false)
	if _, err := env.pool.Exec(
		env.ctx, `UPDATE password_credentials SET reset_required=true WHERE auth_identity_id=$1`, resetting.identity,
	); err != nil {
		t.Fatal(err)
	}
	for _, blocked := range []string{"kiosk-disabled@example.test", "kiosk-resetting@example.test"} {
		if err := env.request(env.first, blocked, attendance.PurposeCheckIn); err != nil {
			t.Fatalf("request for %s answered %v", blocked, err)
		}
	}
	env.assertNothingMailed("kiosk-disabled@example.test", "kiosk-resetting@example.test")
}

func TestUnknownAddressRegistersAtTheKioskThatRequestedTheCode(t *testing.T) {
	env := newRegistrationEnv(t)
	email, normalized := "New.Visitor@example.test", "new.visitor@example.test"
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code := env.registrationCode(email)
	assertCount(t, env.pool, `SELECT count(*) FROM auth_challenges`, 0)
	// A second request replaces the code on the same pending registration.
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	if replaced := env.registrationCode(email); replaced != code {
		if _, err := env.checkIn(env.first, email, code, "kiosk-replaced"); !apperror.IsCode(err, "invalid_credentials") {
			t.Fatalf("replaced code error=%v", err)
		}
		code = replaced
	}
	var contextID uuid.UUID
	var preparedDigest []byte
	if err := env.pool.QueryRow(env.ctx, `
		SELECT id, token_digest FROM visitor_enrollment_contexts
		WHERE email_normalized=$1 AND email_codes_sent=2 AND email_verified_at IS NULL`, normalized,
	).Scan(&contextID, &preparedDigest); err != nil {
		t.Fatalf("one pending registration with two codes: %v", err)
	}
	// Audited without the address or the code.
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='visitor_enrollment.email_code_sent' AND resource_id=$1
		  AND metadata::text NOT ILIKE '%visitor%' AND changed_fields::text NOT ILIKE '%visitor%'`, 2, contextID)

	// The code is bound to the kiosk that requested it.
	if _, err := env.checkIn(env.second, email, code, "kiosk-other"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("code at another kiosk error=%v", err)
	}
	// Five wrong codes end the code, even for the right one afterwards.
	for range 5 {
		if _, err := env.checkIn(env.first, email, otherCode(code), "kiosk-wrong"); !apperror.IsCode(err, "invalid_credentials") {
			t.Fatalf("wrong code error=%v", err)
		}
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visitor_enrollment_contexts WHERE id=$1 AND email_code_attempts=5`, 1, contextID)
	if _, err := env.checkIn(env.first, email, code, "kiosk-exhausted"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("exhausted code error=%v", err)
	}
	// A new code starts over; an expired one is refused.
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code = env.registrationCode(email)
	if _, err := env.pool.Exec(
		env.ctx, `UPDATE visitor_enrollment_contexts SET email_code_expires_at=now()-interval '1 second' WHERE id=$1`, contextID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := env.checkIn(env.first, email, code, "kiosk-expired"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("expired code error=%v", err)
	}
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code = env.registrationCode(email)

	result, err := env.checkIn(env.first, email, code, "kiosk-right")
	if err != nil || result.Registration == nil || result.Visit != nil {
		t.Fatalf("registration start=%#v err=%v", result, err)
	}
	registration := *result.Registration
	if registration.ContextToken == "" || registration.CSRFToken == "" || registration.ContextToken == registration.CSRFToken ||
		time.Until(registration.ExpiresAt) < 14*time.Minute {
		t.Fatalf("registration tokens=%#v", registration)
	}
	// The prepared token digests were replaced: only the values handed to the kiosk now open the context.
	assertCount(t, env.pool, `
		SELECT count(*) FROM visitor_enrollment_contexts
		WHERE id=$1 AND token_digest<>$2 AND email_verified_at IS NOT NULL AND email_code_digest IS NULL`,
		1, contextID, preparedDigest)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='visitor_enrollment.email_verified' AND resource_id=$1`,
		1, contextID)
	if _, err := env.checkIn(env.first, email, code, "kiosk-replay"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("replayed registration code error=%v", err)
	}
	enrollment, err := env.visitors.AuthenticateContext(env.ctx, registration.ContextToken)
	if err != nil || enrollment.ManagedDeviceID != env.first.Device.ID {
		t.Fatalf("enrollment context=%#v err=%v", enrollment, err)
	}
	state, err := env.visitors.State(env.ctx, enrollment)
	if err != nil || state.Email != email || !state.EmailVerified {
		t.Fatalf("state=%#v err=%v", state, err)
	}
	submitted, err := env.visitors.Submit(env.ctx, enrollment, visitor.SubmissionInput{
		FirstName: "New", LastName: "Visitor", ProfileImage: visitorTestJPEG(t),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	assertCount(t, env.pool, `
		SELECT count(*) FROM visits WHERE person_id=$1 AND status='checked_in' AND check_in_method='enrollment'
		  AND check_in_device_id=$2`, 1, submitted.PersonID, env.first.Device.ID)
	assertCount(t, env.pool, `
		SELECT count(*) FROM auth_identities WHERE account_id=$1 AND identifier_normalized=$2 AND email_code_enabled`,
		1, submitted.AccountID, normalized)

	// Now an account, the address gets a check-in code next time and no registration.
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckOut); err != nil {
		t.Fatal(err)
	}
	if env.notifier.loginCode(t, email) == "" {
		t.Fatal("the new visitor received no check-in code")
	}
	if env.notifier.enrollmentCode(email) != "" {
		t.Fatal("an account's address received a registration code")
	}
}

func TestKioskSendsNoRegistrationCodeWhereItCannotRegister(t *testing.T) {
	env := newRegistrationEnv(t)
	// Checking out never registers.
	if err := env.request(env.first, "leaving@example.test", attendance.PurposeCheckOut); err != nil {
		t.Fatal(err)
	}
	// A kiosk whose type does not take registrations.
	if err := env.request(env.closed, "closed-kiosk@example.test", attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	// A kiosk that takes the emailed code only for check-out.
	if _, err := env.pool.Exec(env.ctx, `
		UPDATE managed_devices SET check_in_methods=ARRAY['pin'], check_out_methods=ARRAY['email_code'] WHERE id=$1`,
		env.second.Device.ID); err != nil {
		t.Fatal(err)
	}
	if err := env.request(env.second, "no-code-check-in@example.test", attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	env.assertNothingMailed("leaving@example.test", "closed-kiosk@example.test", "no-code-check-in@example.test")

	// Visitor enrollment switched off.
	if _, err := env.pool.Exec(env.ctx, `UPDATE visitor_enrollment_configuration SET enabled=false`); err != nil {
		t.Fatal(err)
	}
	if err := env.request(env.first, "enrollment-off@example.test", attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	env.assertNothingMailed("enrollment-off@example.test")
}

func TestKioskCodeRequestRefusesUndeliverableAddressesUpFront(t *testing.T) {
	env := newRegistrationEnv(t)
	// The method check comes first, before the address is looked at.
	if _, err := env.pool.Exec(env.ctx, `
		UPDATE managed_devices SET check_in_methods=ARRAY['pin'], check_out_methods=ARRAY['pin'] WHERE id=$1`,
		env.second.Device.ID); err != nil {
		t.Fatal(err)
	}
	if err := env.request(env.second, "name@host", attendance.PurposeCheckIn); !apperror.IsCode(err, "attendance_method_not_allowed") {
		t.Fatalf("request at a kiosk without the method error=%v", err)
	}
	for _, invalid := range []string{"", "not an address", "name@host", "name@example.c", "name@example.123", "two@@example.test"} {
		if err := env.request(env.first, invalid, attendance.PurposeCheckIn); !apperror.IsCode(err, "email_invalid") {
			t.Fatalf("address %q error=%v, want email_invalid", invalid, err)
		}
	}
	if calls := env.preflight.calls(); len(calls) != 0 {
		t.Fatalf("an invalid address reached the preflight: %v", calls)
	}
	env.preflight.ready = mailservice.MailUnavailable()
	if err := env.request(env.first, "someone@example.test", attendance.PurposeCheckIn); !apperror.IsCode(err, "mail_unavailable") {
		t.Fatalf("disabled mail error=%v", err)
	}
	env.preflight.ready = mailservice.MailServerUnreachable()
	if err := env.request(env.first, "someone@example.test", attendance.PurposeCheckOut); !apperror.IsCode(
		err, "mail_server_unreachable",
	) {
		t.Fatalf("unreachable mail server error=%v", err)
	}
	env.preflight.ready = nil
	env.preflight.refused["nomail.example"] = true
	if err := env.request(env.first, "Someone@NoMail.Example", attendance.PurposeCheckIn); !apperror.IsCode(
		err, "email_domain_unreachable",
	) {
		t.Fatalf("domain without mail error=%v", err)
	}
	if calls := env.preflight.calls(); calls[len(calls)-1] != "domain:nomail.example" {
		t.Fatalf("preflight calls=%v", calls)
	}
	// An internationalized domain is looked up in its ASCII form.
	env.preflight.refused["xn--bcher-kva.de"] = true
	if err := env.request(env.first, "anna@Bücher.de", attendance.PurposeCheckIn); !apperror.IsCode(
		err, "email_domain_unreachable",
	) {
		t.Fatalf("internationalized domain without mail error=%v", err)
	}
	if calls := env.preflight.calls(); calls[len(calls)-1] != "domain:xn--bcher-kva.de" {
		t.Fatalf("preflight calls=%v", calls)
	}
	if err := env.request(env.first, "anna@xn--a.de", attendance.PurposeCheckIn); !apperror.IsCode(err, "email_invalid") {
		t.Fatalf("domain that does not convert error=%v", err)
	}
	// Refused requests send nothing. The preflight runs within the kiosk's budget, so the four that reached it
	// count against that, but none against an address.
	env.assertNothingMailed("someone@example.test", "someone@nomail.example", "anna@bücher.de")
	assertCount(t, env.pool, `SELECT count(*) FROM auth_rate_limits WHERE action<>'email_code_request_kiosk'`, 0)
	assertCount(t, env.pool, `
		SELECT count(*) FROM auth_rate_limits WHERE action='email_code_request_kiosk' AND attempt_count=4`, 1)

	// A kiosk over its budget is answered as accepted without asking DNS or the mail server.
	if _, err := env.pool.Exec(env.ctx, `
		UPDATE auth_rate_limits SET attempt_count=10000 WHERE action='email_code_request_kiosk'`); err != nil {
		t.Fatal(err)
	}
	before := len(env.preflight.calls())
	if err := env.request(env.first, "Someone@NoMail.Example", attendance.PurposeCheckIn); err != nil {
		t.Fatalf("request over the kiosk budget error=%v", err)
	}
	if calls := env.preflight.calls(); len(calls) != before {
		t.Fatalf("a request over the kiosk budget reached the preflight: %v", calls[before:])
	}
	env.assertNothingMailed("someone@nomail.example")
}

func TestRegistrationCodeIsRefusedWhenTheKioskCanNoLongerRegister(t *testing.T) {
	env := newRegistrationEnv(t)
	email := "late-visitor@example.test"
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code := env.registrationCode(email)
	// Enrollment switched off between the mail and the code entry.
	if _, err := env.pool.Exec(env.ctx, `UPDATE visitor_enrollment_configuration SET enabled=false`); err != nil {
		t.Fatal(err)
	}
	if _, err := env.checkIn(env.first, email, code, "kiosk-disabled"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("code after enrollment was switched off error=%v", err)
	}
	// The kiosk's device type no longer takes registrations.
	if _, err := env.pool.Exec(env.ctx, `UPDATE visitor_enrollment_configuration SET enabled=true`); err != nil {
		t.Fatal(err)
	}
	if _, err := env.pool.Exec(
		env.ctx, `DELETE FROM visitor_enrollment_device_types WHERE device_type_id=$1`, env.typeID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := env.checkIn(env.first, email, code, "kiosk-type-removed"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("code after the device type was removed error=%v", err)
	}
	assertCount(t, env.pool, `
		SELECT count(*) FROM visitor_enrollment_contexts
		WHERE email_normalized=$1 AND email_verified_at IS NULL AND email_code_attempts=0`, 1, email)
	// With the type back the same code works: the refusals were for the kiosk, not the code.
	if _, err := env.pool.Exec(
		env.ctx, `INSERT INTO visitor_enrollment_device_types (device_type_id) VALUES ($1)`, env.typeID,
	); err != nil {
		t.Fatal(err)
	}
	if result, err := env.checkIn(env.first, email, code, "kiosk-restored"); err != nil || result.Registration == nil {
		t.Fatalf("registration start=%#v err=%v", result, err)
	}
}

func TestRegistrationCodeIsRefusedOnceTheAddressIsALoginEmail(t *testing.T) {
	env := newRegistrationEnv(t)
	email := "became-member@example.test"
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code := env.registrationCode(email)
	seedAccount(t, env.pool, "became-member", false)
	if _, err := env.checkIn(env.first, email, code, "kiosk-became-member"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("registration code for a login email error=%v", err)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visitor_enrollment_contexts WHERE email_verified_at IS NOT NULL`, 0)
}

func TestUnknownAddressGetsAtMostFiveRegistrationCodesPerQuarterHour(t *testing.T) {
	env := newRegistrationEnv(t)
	email := "eager-visitor@example.test"
	for attempt := 1; attempt <= 5; attempt++ {
		env.forgetRegistrationCode(email)
		if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
			t.Fatal(err)
		}
		env.registrationCode(email)
	}
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatalf("sixth request error=%v", err)
	}
	time.Sleep(300 * time.Millisecond)
	if env.notifier.enrollmentCode(email) != "" {
		t.Fatal("the sixth request within 15 minutes mailed a registration code")
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visitor_enrollment_contexts WHERE email_normalized=$1 AND email_codes_sent=5`,
		1, email)
}

func TestWrongRegistrationCodesHaveADailyBudgetPerAddress(t *testing.T) {
	env := newRegistrationEnv(t)
	email := "guessing-visitor@example.test"
	wrong := func(device manageddevices.ProvisionedDevice, code string, from int) {
		t.Helper()
		for index := from; index < from+5; index++ {
			if _, err := env.checkIn(device, email, otherCode(code), "kiosk-guess-"+strconv.Itoa(index)); !apperror.IsCode(
				err, "invalid_credentials",
			) {
				t.Fatalf("wrong code error=%v", err)
			}
		}
	}
	// Five wrong codes at each of two kiosks, each ending its own code.
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	wrong(env.first, env.registrationCode(email), 0)
	env.forgetRegistrationCode(email)
	if err := env.request(env.second, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	wrong(env.second, env.registrationCode(email), 5)
	// The address's budget is counted under a digest, never the address itself.
	assertCount(t, env.pool, `
		SELECT count(*) FROM auth_rate_limits
		WHERE action='visitor_registration_code_failure' AND attempt_count=10 AND key_digest<>convert_to($1, 'UTF8')`,
		1, email)
	// A fresh code with no wrong attempts of its own is refused now, the right one included.
	env.forgetRegistrationCode(email)
	if err := env.request(env.first, email, attendance.PurposeCheckIn); err != nil {
		t.Fatal(err)
	}
	code := env.registrationCode(email)
	if _, err := env.checkIn(env.first, email, code, "kiosk-guess-right"); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("right code over the daily budget error=%v", err)
	}
	// After 24 hours the address may try again.
	if _, err := env.pool.Exec(env.ctx, `
		UPDATE auth_rate_limits SET window_started_at=now()-interval '24 hours 1 minute'
		WHERE action='visitor_registration_code_failure'`); err != nil {
		t.Fatal(err)
	}
	if result, err := env.checkIn(env.first, email, code, "kiosk-guess-later"); err != nil || result.Registration == nil {
		t.Fatalf("registration start after the window=%#v err=%v", result, err)
	}
}

func TestKioskRegistrationOverHTTP(t *testing.T) {
	env := newRegistrationEnv(t)
	cfg := integrationConfig(t)
	cfg.SessionCookieName, cfg.CSRFCookieName = "makerspace_session", "makerspace_csrf"
	cfg.ManagedDeviceCookieName, cfg.KioskStaffCookieName = "makerspace_device", "makerspace_kiosk_staff"
	cfg.EnrollmentCookieName, cfg.EnrollmentCSRFName = "makerspace_enrollment", "makerspace_enrollment_csrf"
	handler, err := httpapi.NewHandler(env.pool, cfg, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	client := newCookieClient(t)
	origin := cfg.PublicBaseURL.String()
	call := func(method, path string, body any, headers ...string) *http.Response {
		t.Helper()
		var reader io.Reader
		if body != nil {
			encoded, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			reader = bytes.NewReader(encoded)
		}
		request, err := http.NewRequestWithContext(env.ctx, method, server.URL+"/api/v1"+path, reader)
		if err != nil {
			t.Fatal(err)
		}
		if body != nil {
			request.Header.Set("Content-Type", "application/json")
		}
		request.Header.Set("Origin", origin)
		request.Header.Set("X-Managed-Device-Token", env.first.Token)
		for index := 0; index+1 < len(headers); index += 2 {
			request.Header.Set(headers[index], headers[index+1])
		}
		response, err := client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		return response
	}

	// Address-independent refusals are answered synchronously; mail is not configured in this database.
	expectResponse(t, call(http.MethodPost, "/terminal/email-code", map[string]any{"email": "name@host"}),
		http.StatusUnprocessableEntity, "email_invalid")
	expectResponse(t, call(http.MethodPost, "/terminal/email-code", map[string]any{"email": "someone@example.test"}),
		http.StatusServiceUnavailable, "mail_unavailable")
	expectResponse(t, call(http.MethodPost, "/terminal/email-code",
		map[string]any{"email": "someone@example.test", "purpose": "leave"}), http.StatusBadRequest, "invalid_request")

	// The code itself is prepared through the service, which shares the server's database and HMAC key.
	email := "http-visitor@example.test"
	if err := env.visitors.PrepareRegistration(env.ctx, env.first.Device.ID, email, email, nil); err != nil {
		t.Fatal(err)
	}
	code := env.registrationCode(email)
	expectResponse(t, call(http.MethodPost, "/terminal/check-in/email-code", map[string]any{"email": email, "code": otherCode(code)}),
		http.StatusUnauthorized, "invalid_credentials")
	// Before the code is confirmed there is no enrollment context.
	expectResponse(t, call(http.MethodGet, "/visitor-enrollment/state", nil), http.StatusUnauthorized, "unauthenticated")

	response := call(http.MethodPost, "/terminal/check-in/email-code", map[string]any{"email": email, "code": code})
	assertStatus(t, response, http.StatusAccepted)
	if response.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("registration start cache=%q", response.Header.Get("Cache-Control"))
	}
	cookies := map[string]*http.Cookie{}
	for _, cookie := range response.Cookies() {
		cookies[cookie.Name] = cookie
	}
	var started openapi.TerminalRegistrationStarted
	decodeResponse(t, response, &started)
	contextCookie, csrfCookie := cookies[cfg.EnrollmentCookieName], cookies[cfg.EnrollmentCSRFName]
	if contextCookie == nil || csrfCookie == nil || !contextCookie.HttpOnly || csrfCookie.HttpOnly ||
		contextCookie.SameSite != http.SameSiteStrictMode || time.Until(started.ExpiresAt) < 14*time.Minute {
		t.Fatalf("registration cookies=%#v started=%#v", cookies, started)
	}

	response = call(http.MethodGet, "/visitor-enrollment/state", nil)
	assertStatus(t, response, http.StatusOK)
	var state openapi.VisitorEnrollmentState
	decodeResponse(t, response, &state)
	if state.Email.MustGet() != email || !state.EmailVerified {
		t.Fatalf("enrollment state=%#v", state)
	}
	submission := map[string]any{
		"firstName": "Http", "lastName": "Visitor", "labRulesAccepted": true, "consents": []any{},
		"profileImageBase64":   base64.StdEncoding.EncodeToString(visitorTestJPEG(t)),
		"profileImageFilename": "camera.jpg",
	}
	expectResponse(t, call(http.MethodPost, "/visitor-enrollment/submissions", submission,
		"X-Enrollment-CSRF-Token", "not-the-enrollment-csrf-token"), http.StatusForbidden, "csrf_invalid")
	response = call(http.MethodPost, "/visitor-enrollment/submissions", submission, "X-Enrollment-CSRF-Token", csrfCookie.Value)
	assertStatus(t, response, http.StatusCreated)
	var result openapi.VisitorEnrollmentResult
	decodeResponse(t, response, &result)
	if result.Attendance != "checked_in" {
		t.Fatalf("submission=%#v", result)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visits WHERE person_id=$1 AND status='checked_in'`, 1, result.PersonId)
	// The consumed context and its cookies are gone.
	expectResponse(t, call(http.MethodGet, "/visitor-enrollment/state", nil), http.StatusUnauthorized, "unauthenticated")
}
