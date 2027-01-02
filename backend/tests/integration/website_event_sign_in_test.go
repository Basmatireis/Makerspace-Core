package integration_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
)

// eventSignInEnv is a published event that takes one registration and one helper without an account.
type eventSignInEnv struct {
	*websiteAccountEnv
	t               *testing.T
	service         *events.Service
	mailer          *codeMailer
	publicID        string
	registrations   string
	shift, position string
}

func newEventSignInEnv(t *testing.T) *eventSignInEnv {
	t.Helper()
	w := newWebsiteAccountEnv(t)
	ctx := testContext(t)
	baseURL, err := url.Parse("http://makerspace.example.test")
	if err != nil {
		t.Fatal(err)
	}
	service, err := events.NewService(w.g.pool, config.Config{
		MakerspaceTimeZone: "Europe/Vienna", PublicBaseURL: baseURL, ChallengeHMACKey: []byte("website-account-test-key-32-bytes"),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	e := &eventSignInEnv{websiteAccountEnv: w, t: t, service: service, mailer: &codeMailer{}}
	service.WithMailer(e.mailer).WithAccounts(w.auth)
	account := seedAccount(t, w.g.pool, "event-sign-in-master", true)
	master := authorization.Principal{AccountID: account.accountID, PersonID: account.personID, Master: true}
	staffing := &staffingEnv{t: t, pool: w.g.pool, master: master, events: service, now: time.Now().UTC()}
	fixture := staffing.newEventFixture("Soldering", staffing.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	position, err := addPosition(service, ctx, master, fixture.event.ID, fixture.shift.ID, events.RequirementInput{
		Name: "Door", RequiredCount: 3, PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if fixture.event, err = service.Get(ctx, master, fixture.event.ID); err != nil {
		t.Fatal(err)
	}
	staffing.publishFixture(&fixture)
	attendance, err := service.CreateAttendance(ctx, master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	e.publicID = fixture.event.PublicID
	e.registrations = "/attendance/" + attendance.ID.String() + "/registrations"
	e.shift, e.position = fixture.shift.ID.String(), position.ID.String()
	return e
}

func (e *eventSignInEnv) mailCode(email string) string {
	e.t.Helper()
	caller := events.Caller{WebsiteAddress: testWebsite, Language: events.MailLanguageGerman}
	if err := e.service.RequestEmailCode(testContext(e.t), e.publicID, caller, email); err != nil {
		e.t.Fatal(err)
	}
	return e.mailer.code(email)
}

func (e *eventSignInEnv) signInWith(status int, email, code string) string {
	e.t.Helper()
	content := e.want(status, http.MethodPost, "/website-account/events/"+e.publicID+"/sessions", e.key, "",
		`{"email":"`+email+`","emailCode":"`+code+`"}`)
	if status != http.StatusCreated {
		return string(content)
	}
	var session openapi.WebsiteSession
	if err := json.Unmarshal(content, &session); err != nil {
		e.t.Fatal(err)
	}
	return session.Token
}

func (e *eventSignInEnv) loginEmail(account seededAccount) string {
	e.t.Helper()
	var email string
	if err := e.g.pool.QueryRow(testContext(e.t),
		`SELECT identifier_normalized FROM auth_identities WHERE id = $1`, account.identity).Scan(&email); err != nil {
		e.t.Fatal(err)
	}
	return email
}

func (e *eventSignInEnv) exec(sql string, args ...any) {
	e.t.Helper()
	if _, err := e.g.pool.Exec(testContext(e.t), sql, args...); err != nil {
		e.t.Fatal(err)
	}
}

// wrongCode is a code that is not the given one.
func wrongCode(code string) string {
	if code == "000000" {
		return "000001"
	}
	return "000000"
}

func TestEventCodeSignsInTheAccountOfTheAddress(t *testing.T) {
	e := newEventSignInEnv(t)
	visitor := seedAccount(t, e.g.pool, "event-sign-in-visitor", false)
	email := e.loginEmail(visitor)

	// The mail warns, also when the code was asked for on another page than the website's.
	for _, caller := range []events.Caller{{WebsiteAddress: testWebsite}, {IP: "203.0.113.90"}} {
		if err := e.service.RequestEmailCode(testContext(t), e.publicID, caller, "warned@example.test"); err != nil {
			t.Fatal(err)
		}
		if text := e.mailer.sent[len(e.mailer.sent)-1].Text; !strings.Contains(text, "Do not pass it on") {
			t.Fatalf("code mail = %s", text)
		}
	}

	// Before the code is right, an address with an account answers like one without.
	code, unknownCode := e.mailCode(email), e.mailCode("nobody@example.test")
	path := "/website-account/events/" + e.publicID + "/sessions"
	for address, sent := range map[string]string{email: code, "nobody@example.test": unknownCode} {
		if answer := e.signInWith(http.StatusUnprocessableEntity, address, wrongCode(sent)); !strings.Contains(answer, "email_code_invalid") {
			t.Fatalf("wrong code for %s = %s", address, answer)
		}
	}
	e.want(http.StatusUnauthorized, http.MethodPost, path, "", "", `{"email":"`+email+`","emailCode":"`+code+`"}`)

	token := e.signInWith(http.StatusCreated, email, code)
	var profile openapi.WebsiteAccountProfile
	if err := json.Unmarshal(e.want(http.StatusOK, http.MethodGet, "/website-account/profile", e.key, token, ""), &profile); err != nil ||
		profile.Email.MustGet() != email {
		t.Fatalf("profile = %+v, %v", profile, err)
	}
	e.want(http.StatusCreated, http.MethodPost, "/website-account/events/"+e.publicID+e.registrations, e.key, token, "")
	assertCount(t, e.g.pool, `SELECT count(*) FROM event_attendees WHERE person_id = '`+visitor.personID.String()+`'`, 1)
	e.signInWith(http.StatusUnprocessableEntity, email, code)

	// Without an account the code is still good for the signup.
	e.signInWith(http.StatusNoContent, "nobody@example.test", unknownCode)
	e.want(http.StatusCreated, http.MethodPost, "/public/events/"+e.publicID+e.registrations, e.key, "",
		`{"anonymous":false,"firstName":"No","lastName":"Body","email":"nobody@example.test","emailCode":"`+unknownCode+`"}`)

	// A disabled account is not signed in, and nothing says so.
	disabled := seedAccount(t, e.g.pool, "event-sign-in-disabled", false)
	e.exec(`UPDATE accounts SET status = 'disabled' WHERE id = $1`, disabled.accountID)
	address := e.loginEmail(disabled)
	e.signInWith(http.StatusNoContent, address, e.mailCode(address))
	e.exec(`UPDATE accounts SET status = 'enabled' WHERE id = $1`, disabled.accountID)
	e.exec(`UPDATE password_credentials SET reset_required = true WHERE auth_identity_id = $1`, disabled.identity)
	e.signInWith(http.StatusNoContent, address, e.mailCode(address))
	assertCount(t, e.g.pool, `SELECT count(*) FROM sessions WHERE account_id = '`+disabled.accountID.String()+`'`, 0)

	// The code of one event says nothing about another.
	e.exec(`UPDATE password_credentials SET reset_required = false WHERE auth_identity_id = $1`, disabled.identity)
	code = e.mailCode(address)
	e.publicID = otherEvent(t, e)
	if answer := e.signInWith(http.StatusUnprocessableEntity, address, code); !strings.Contains(answer, "email_code_invalid") {
		t.Fatalf("code at another event = %s", answer)
	}
}

// otherEvent publishes a second event and returns its public ID.
func otherEvent(t *testing.T, e *eventSignInEnv) string {
	t.Helper()
	account := seedAccount(t, e.g.pool, "event-sign-in-other-master", true)
	staffing := &staffingEnv{
		t: t, pool: e.g.pool, events: e.service, now: time.Now().UTC(),
		master: authorization.Principal{AccountID: account.accountID, PersonID: account.personID, Master: true},
	}
	fixture := staffing.newEventFixture("Other", staffing.now.Add(96*time.Hour).Truncate(time.Minute), 1)
	staffing.publishFixture(&fixture)
	return fixture.event.PublicID
}

// Whoever holds a private link can put any address into a helper's place; that must not reach the address's account.
func TestEventCodeDoesNotLinkAnUnconfirmedAddress(t *testing.T) {
	e := newEventSignInEnv(t)
	victim := e.loginEmail(seedAccount(t, e.g.pool, "event-sign-in-victim", false))
	attacker := "attacker@example.test"
	var result struct{ ManagementUrl string }
	if err := json.Unmarshal(e.want(http.StatusCreated, http.MethodPost, "/public/events/"+e.publicID+"/signups", e.key, "",
		`{"anonymous":false,"firstName":"A","lastName":"B","email":"`+attacker+`","emailCode":"`+e.mailCode(attacker)+
			`","shiftId":"`+e.shift+`","requirementId":"`+e.position+`"}`), &result); err != nil {
		t.Fatal(err)
	}
	managed := strings.SplitN(result.ManagementUrl, "#token=", 2)[1]
	signup, err := e.service.GetManagedSignup(testContext(t), managed)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.service.UpdateManagedSignup(testContext(t), managed, events.AssignmentUpdateInput{
		Email: &victim, EmailSet: true, ExpectedVersion: signup.Version,
	}, nil); err != nil {
		t.Fatal(err)
	}
	e.signInWith(http.StatusCreated, victim, e.mailCode(victim))
	assertCount(t, e.g.pool, `SELECT count(*) FROM event_shift_assignments WHERE person_id IS NOT NULL`, 0)
}

func TestEventCodeLinksEarlierSignupsToTheAccount(t *testing.T) {
	e := newEventSignInEnv(t)
	visitor := seedAccount(t, e.g.pool, "event-sign-in-earlier", false)
	email := e.loginEmail(visitor)
	guest := func(path, fields string) string {
		t.Helper()
		var result struct{ ManagementUrl string }
		if err := json.Unmarshal(e.want(http.StatusCreated, http.MethodPost, "/public/events/"+e.publicID+path, e.key, "",
			`{"anonymous":false,"firstName":"Typed","lastName":"Name","email":"`+email+`","emailCode":"`+e.mailCode(email)+`"`+fields+`}`,
		), &result); err != nil {
			t.Fatal(err)
		}
		return strings.SplitN(result.ManagementUrl, "#token=", 2)[1]
	}
	place := `,"shiftId":"` + e.shift + `","requirementId":"` + e.position + `"`
	registration, helper := guest(e.registrations, ""), guest("/signups", place)

	token := e.signInWith(http.StatusCreated, email, e.mailCode(email))
	var own openapi.WebsiteAccountEventSignups
	if err := json.Unmarshal(e.want(http.StatusOK, http.MethodGet, "/website-account/event-signups", e.key, token, ""), &own); err != nil ||
		len(own.Upcoming) != 2 {
		t.Fatalf("signups = %+v, %v", own, err)
	}
	assertCount(t, e.g.pool, `SELECT count(*) FROM audit_events WHERE action IN ('event_attendee.linked', 'event_assignment.linked')`, 2)
	base := "/website-account/events/" + e.publicID
	for path, body := range map[string]string{
		e.registrations: "", "/signups": `{"shiftId":"` + e.shift + `","requirementId":"` + e.position + `"}`,
	} {
		if answer := string(e.want(http.StatusConflict, http.MethodPost, base+path, e.key, token, body)); !strings.Contains(answer, `"already_`) {
			t.Fatalf("%s = %s", path, answer)
		}
	}
	// The private links from the mails still work.
	if err := e.service.CancelPublicRegistration(testContext(t), registration, nil); err != nil {
		t.Fatal(err)
	}
	managed, err := e.service.GetManagedSignup(testContext(t), helper)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.service.CancelManagedSignup(testContext(t), helper, managed.Version, nil); err != nil {
		t.Fatal(err)
	}
}

// Wrong codes count against the account wherever they are entered, so nobody can guess a way in.
func TestGuessedEventCodesBlockTheSignIn(t *testing.T) {
	e := newEventSignInEnv(t)
	visitor := seedAccount(t, e.g.pool, "event-sign-in-guessed", false)
	email := e.loginEmail(visitor)
	code := e.mailCode(email)
	e.signInWith(http.StatusUnprocessableEntity, email, wrongCode(code))
	e.want(http.StatusUnprocessableEntity, http.MethodPost, "/public/events/"+e.publicID+e.registrations, e.key, "",
		`{"anonymous":false,"firstName":"A","lastName":"B","email":"`+email+`","emailCode":"`+wrongCode(code)+`"}`)
	count := `SELECT count(*) FROM email_code_failures WHERE account_id = '` + visitor.accountID.String() + `'`
	assertCount(t, e.g.pool, count, 2)
	e.exec(`INSERT INTO email_code_failures (id, account_id) SELECT gen_random_uuid(), $1 FROM generate_series(3, $2::int)`,
		visitor.accountID, auth.EmailCodeFailureBudget)
	// The right code then no longer signs in, but still confirms the address for a signup without the account.
	e.signInWith(http.StatusNoContent, email, code)
}
