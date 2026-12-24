package integration_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
)

func TestVisitorSignsUpForEventsOnTheWebsite(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	ctx := testContext(t)
	baseURL, err := url.Parse("http://makerspace.example.test")
	if err != nil {
		t.Fatal(err)
	}
	service, err := events.NewService(e.g.pool, config.Config{
		MakerspaceTimeZone: "Europe/Vienna", PublicBaseURL: baseURL, ChallengeHMACKey: []byte("website-account-test-key-32-bytes"),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	account := seedAccount(t, e.g.pool, "website-signups-master", true)
	master := authorization.Principal{AccountID: account.accountID, PersonID: account.personID, Master: true}
	staffing := &staffingEnv{t: t, pool: e.g.pool, master: master, events: service, now: time.Now().UTC()}
	start := staffing.now.Add(48 * time.Hour).Truncate(time.Minute)
	fixture := staffing.newEventFixture("Lötabend", start, 1)
	// The fixture's own position is then only for members.
	position, err := addPosition(service, ctx, master, fixture.event.ID, fixture.shift.ID, events.RequirementInput{
		Name: "Einlass", RequiredCount: 1, PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	open, membersOnly := position.ID.String(), fixture.requirement.String()
	if fixture.event, err = service.Get(ctx, master, fixture.event.ID); err != nil {
		t.Fatal(err)
	}
	staffing.transition(&fixture, events.EventStatusConfirmed)
	fixture.event, err = service.Update(ctx, master, fixture.event.ID, events.EventInput{
		Name: "Internal name", Location: stringPointer("Internal place"), OwnerPersonID: &master.PersonID,
		PublicTitle: stringPointer("Lötabend"), PublicTitleEn: stringPointer("Soldering night"), PublicSignupEnabled: true,
		ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if fixture.event, err = service.SetPublished(ctx, master, fixture.event.ID, fixture.event.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	// An internal programme item before the public one must not show in the visitor's times.
	if _, err = service.CreateSession(ctx, master, fixture.event.ID, events.SessionInput{
		Name: stringPointer("Internal setup"), StartsAt: start.Add(-6 * time.Hour), EndsAt: start.Add(-5 * time.Hour),
	}, nil); err != nil {
		t.Fatal(err)
	}
	one := 1
	attendance, err := service.CreateAttendance(ctx, master, fixture.event.ID, events.AttendanceInput{
		Capacity: &one, PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	sessions, err := service.ListSessions(ctx, master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	memberAttendance, err := service.CreateAttendance(ctx, master, fixture.event.ID, events.AttendanceInput{
		SessionID: &sessions[1].ID, IsPublic: true,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}

	visitor := e.signIn(seedAccount(t, e.g.pool, "website-signups-visitor", false))
	// Even a master has no permissions on the website.
	other := e.signIn(account)
	const list = "/website-account/event-signups"
	base := "/website-account/events/" + fixture.event.PublicID
	register := func(id string) string { return base + "/attendance/" + id + "/registrations" }
	helper := func(requirement string) string {
		return `{"shiftId":"` + fixture.shift.ID.String() + `","requirementId":"` + requirement + `"}`
	}
	refused := func(code, path, token, body string) {
		t.Helper()
		if answer := e.want(http.StatusConflict, http.MethodPost, path, e.key, token, body); !strings.Contains(string(answer), `"`+code+`"`) {
			t.Fatalf("%s = %s, want %s", path, answer, code)
		}
	}
	signup := func(path, body string) openapi.WebsiteAccountEventSignup {
		t.Helper()
		var result openapi.WebsiteAccountEventSignup
		if err := json.Unmarshal(e.want(http.StatusCreated, http.MethodPost, path, e.key, visitor, body), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	signups := func(token string) openapi.WebsiteAccountEventSignups {
		t.Helper()
		content := e.want(http.StatusOK, http.MethodGet, list, e.key, token, "")
		var result openapi.WebsiteAccountEventSignups
		if err := json.Unmarshal(content, &result); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(content), "Internal") {
			t.Fatalf("signups show internal texts: %s", content)
		}
		return result
	}

	e.want(http.StatusUnauthorized, http.MethodPost, register(attendance.ID.String()), e.key, "", "")
	e.want(http.StatusUnauthorized, http.MethodPost, register(attendance.ID.String()), "", visitor, "")

	registered := signup(register(attendance.ID.String()), "")
	if registered.Kind != openapi.WebsiteAccountSignupAttendee || registered.Event.Title.En.MustGet() != "Soldering night" ||
		!registered.Name.IsNull() || !registered.StartsAt.MustGet().Equal(start) || !registered.CanCancel {
		t.Fatalf("registration = %+v", registered)
	}
	refused("already_registered", register(attendance.ID.String()), visitor, "")
	refused("registration_full", register(attendance.ID.String()), other, "")
	refused("signup_unavailable", register(memberAttendance.ID.String()), other, "")

	helping := signup(base+"/signups", helper(open))
	if helping.Kind != openapi.WebsiteAccountSignupHelper || helping.Position.MustGet() != "Einlass" ||
		helping.Name.MustGet().De != "Helpers" {
		t.Fatalf("helper signup = %+v", helping)
	}
	refused("already_assigned", base+"/signups", visitor, helper(open))
	refused("requirement_full", base+"/signups", other, helper(open))
	refused("signup_unavailable", base+"/signups", other, helper(membersOnly))

	if got := signups(visitor); len(got.Upcoming) != 2 || len(got.Past) != 0 {
		t.Fatalf("signups = %+v", got)
	}
	if got := signups(other); len(got.Upcoming) != 0 || len(got.Past) != 0 {
		t.Fatalf("signups of someone else = %+v", got)
	}
	cancel := func(id string) string { return list + "/" + id + "/cancel" }
	e.want(http.StatusNotFound, http.MethodPost, cancel(helping.Id.String()), e.key, other, "")
	e.want(http.StatusNotFound, http.MethodPost, cancel(registered.Id.String()), e.key, other, "")
	e.want(http.StatusNoContent, http.MethodPost, cancel(helping.Id.String()), e.key, visitor, "")
	e.want(http.StatusNotFound, http.MethodPost, cancel(helping.Id.String()), e.key, visitor, "")
	e.want(http.StatusNoContent, http.MethodPost, cancel(registered.Id.String()), e.key, visitor, "")
	registered = signup(register(attendance.ID.String()), "")

	// Without its public page the event takes nobody, but those signed up still find and cancel their signup.
	publish := func(on bool) {
		t.Helper()
		if fixture.event, err = service.Get(ctx, master, fixture.event.ID); err != nil {
			t.Fatal(err)
		}
		if fixture.event, err = service.SetPublished(ctx, master, fixture.event.ID, fixture.event.Version, on, nil); err != nil {
			t.Fatal(err)
		}
	}
	publish(false)
	e.want(http.StatusNotFound, http.MethodPost, register(attendance.ID.String()), e.key, other, "")
	e.want(http.StatusNotFound, http.MethodPost, base+"/signups", e.key, other, helper(open))
	if got := signups(visitor); len(got.Upcoming) != 1 || !got.Upcoming[0].Event.PublicId.IsNull() || !got.Upcoming[0].Location.IsNull() ||
		!got.Upcoming[0].CanCancel {
		t.Fatalf("signups of an unpublished event = %+v", got)
	}
	publish(true)

	// A cancelled event stays in the list, so the visitor learns of it, but there is nothing left to cancel.
	staffing.transition(&fixture, events.EventStatusCancelled)
	if got := signups(visitor); len(got.Upcoming) != 1 || !got.Upcoming[0].Cancelled || got.Upcoming[0].CanCancel {
		t.Fatalf("signups of a cancelled event = %+v", got)
	}
	refused("signup_closed", cancel(registered.Id.String()), visitor, "")
}
