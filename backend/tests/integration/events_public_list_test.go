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

func (e *staffingEnv) publicTitles(past bool) []string {
	e.t.Helper()
	items, more, err := e.events.ListPublic(testContext(e.t), past, events.MaxPublicPageSize, 0)
	if err != nil || more {
		e.t.Fatalf("public list more=%v, err=%v", more, err)
	}
	titles := make([]string, 0, len(items))
	for _, item := range items {
		titles = append(titles, item.Title)
	}
	return titles
}

func (e *staffingEnv) wantPublicTitles(what string, past bool, want ...string) {
	e.t.Helper()
	if got := e.publicTitles(past); strings.Join(got, "|") != strings.Join(want, "|") {
		e.t.Fatalf("%s = %q, want %q", what, got, want)
	}
}

// The website lists exactly the events whose public page is on, by the time of what is public in them.
func TestPublicEventListShowsOnlyPublishedEvents(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	start := e.now.Add(48 * time.Hour).Truncate(time.Minute)

	unpublished := e.newEventFixture("Unpublished", start, 1)
	e.transition(&unpublished, events.EventStatusConfirmed)
	later := e.newEventFixture("Later", start.Add(24*time.Hour), 1)
	e.publishFixture(&later)
	sooner := e.newEventFixture("Sooner", start, 1)
	e.publishFixture(&sooner)
	cancelled := e.newEventFixture("Cancelled", start.Add(48*time.Hour), 1)
	e.publishFixture(&cancelled)
	e.transition(&cancelled, events.EventStatusCancelled)
	ended := e.newEventFixture("Ended", e.now.Add(-48*time.Hour), 1)
	e.publishFixture(&ended)
	completed := e.newEventFixture("Completed", e.now.Add(-72*time.Hour), 1)
	e.publishFixture(&completed)
	e.transition(&completed, events.EventStatusCompleted)

	e.wantPublicTitles("upcoming", false, "Sooner", "Later", "Cancelled")
	e.wantPublicTitles("past", true, "Ended", "Completed")
	page, more, err := e.events.ListPublic(ctx, false, 1, 1)
	if err != nil || !more || len(page) != 1 || page[0].Title != "Later" {
		t.Fatalf("second page = %+v, more=%v, err=%v", page, more, err)
	}

	// An internal programme item does not change the public time.
	if _, err = e.events.CreateSession(ctx, e.master, sooner.event.ID, events.SessionInput{
		Name: stringPointer("Internal setup"), StartsAt: start.Add(-5 * time.Hour), EndsAt: start.Add(-4 * time.Hour),
	}, nil); err != nil {
		t.Fatal(err)
	}
	page, _, err = e.events.ListPublic(ctx, false, 1, 0)
	if err != nil || !page[0].StartsAt.Equal(start) || !page[0].EndsAt.Equal(start.Add(3*time.Hour)) ||
		page[0].Registration != nil || page[0].PublicID != sooner.event.PublicID {
		t.Fatalf("first event = %+v, err=%v", page, err)
	}

	if _, err = e.events.SetPublished(ctx, e.master, sooner.event.ID, sooner.event.Version, false, nil); err != nil {
		t.Fatal(err)
	}
	e.wantPublicTitles("after unpublishing", false, "Later", "Cancelled")
}

func TestPublicEventListCountsFreePlaces(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Workshop", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.publishFixture(&fixture)
	registration := func() *events.PublicRegistrationSummary {
		t.Helper()
		items, _, err := e.events.ListPublic(ctx, false, 1, 0)
		if err != nil || len(items) != 1 {
			t.Fatalf("list = %+v, err=%v", items, err)
		}
		return items[0].Registration
	}

	// A registration that is not listed on the public page stays unknown.
	sessions, err := e.events.ListSessions(ctx, e.master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		SessionID: &sessions[0].ID,
	}, nil); err != nil {
		t.Fatal(err)
	}
	if got := registration(); got != nil {
		t.Fatalf("unlisted registration = %+v", got)
	}

	capacity := 1
	attendance, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		Capacity: &capacity, PublicSignup: events.PublicSignupAnonymous,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := registration(); got == nil || got.State != events.PublicRegistrationOpen || *got.FreePlaces != 1 {
		t.Fatalf("open registration = %+v", got)
	}
	if _, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.60"}, attendance.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil); err != nil {
		t.Fatal(err)
	}
	if got := registration(); got == nil || got.State != events.PublicRegistrationFull || *got.FreePlaces != 0 {
		t.Fatalf("full registration = %+v", got)
	}
	e.transition(&fixture, events.EventStatusCancelled)
	if got := registration(); got == nil || got.State != events.PublicRegistrationClosed || got.FreePlaces != nil {
		t.Fatalf("registration of a cancelled event = %+v", got)
	}
}

func TestEventEnglishTextsNeedTheGermanOnes(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Lötabend", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	owner := e.master.PersonID
	input := events.EventInput{
		Name: "Lötabend", OwnerPersonID: &owner, PublicTitle: stringPointer("Lötabend"),
		PublicTitleEn: stringPointer(" Soldering night "), PublicLocation: stringPointer("Werkstatt"),
		PublicLocationEn: stringPointer("Workshop"), PublicDescriptionEn: stringPointer("English only"),
		ExpectedVersion: fixture.event.Version,
	}
	_, err := e.events.Update(ctx, e.master, fixture.event.ID, input, nil)
	expectCode(t, err, "validation_failed", "English without German")
	input.PublicDescriptionEn = nil
	updated, err := e.events.Update(ctx, e.master, fixture.event.ID, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = e.events.SetPublished(ctx, e.master, fixture.event.ID, updated.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	// A programme item with a place of its own never shows the event's English place.
	start := e.now.Add(72 * time.Hour).Truncate(time.Minute)
	if _, err = e.events.CreateSession(ctx, e.master, fixture.event.ID, events.SessionInput{
		Name: stringPointer("Löten"), NameEn: stringPointer("Soldering"), Location: stringPointer("Hof"),
		StartsAt: start, EndsAt: start.Add(time.Hour), IsPublic: true,
	}, nil); err != nil {
		t.Fatal(err)
	}

	public, err := e.events.GetPublic(ctx, fixture.event.PublicID)
	if err != nil || public.TitleEn == nil || *public.TitleEn != "Soldering night" || public.DescriptionEn != nil ||
		len(public.Sessions) != 2 || public.Sessions[1].NameEn == nil || *public.Sessions[1].NameEn != "Soldering" {
		t.Fatalf("public event = %+v, err=%v", public, err)
	}
	calendar, err := e.events.ListPublicBetween(ctx, e.now, e.now.Add(120*time.Hour), 10)
	if err != nil || len(calendar) != 2 {
		t.Fatalf("calendar = %+v, err=%v", calendar, err)
	}
	first, second := calendar[0], calendar[1]
	if first.PublicID != fixture.event.PublicID || first.Color != public.Color || *first.TitleEn != "Soldering night" ||
		first.LocationEn == nil || *first.LocationEn != "Workshop" || second.Location != "Hof" || second.LocationEn != nil {
		t.Fatalf("calendar = %+v", calendar)
	}
}

// What the website gets over HTTP names nobody, and its key decides where management links lead.
func TestWebsiteEventsOverHTTP(t *testing.T) {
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
	account := seedAccount(t, e.g.pool, "website-events-master", true)
	master := authorization.Principal{AccountID: account.accountID, PersonID: account.personID, Master: true}
	staffing := &staffingEnv{t: t, pool: e.g.pool, master: master, events: service, now: time.Now().UTC()}
	fixture := staffing.newEventFixture("Programme", staffing.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	staffing.transition(&fixture, events.EventStatusConfirmed)
	fixture.event, err = service.Update(ctx, master, fixture.event.ID, events.EventInput{
		Name: "Internal name", InternalDescription: stringPointer("Internal notes"), Location: stringPointer("Internal place"),
		OwnerPersonID: &master.PersonID, PublicTitle: stringPointer("Lötabend"), PublicTitleEn: stringPointer("Soldering night"),
		Color: stringPointer("#EE538B"), ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = service.SetPublished(ctx, master, fixture.event.ID, fixture.event.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	attendance, err := service.CreateAttendance(ctx, master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}

	body := e.want(http.StatusOK, http.MethodGet, "/public/website/events", "", "", "")
	var list openapi.PublicWebsiteEvents
	if err = json.Unmarshal(body, &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Items) != 1 || list.HasMore || list.Items[0].Title.De != "Lötabend" || list.Items[0].Color != "#ee538b" ||
		list.Items[0].Title.En.MustGet() != "Soldering night" || list.Items[0].PublicId != fixture.event.PublicID {
		t.Fatalf("events = %s", body)
	}
	detail := e.want(http.StatusOK, http.MethodGet, "/public/events/"+fixture.event.PublicID, "", "", "")
	for _, secret := range []string{"Internal", fixture.event.ID.String(), master.PersonID.String()} {
		if strings.Contains(string(body), secret) || strings.Contains(string(detail), secret) {
			t.Fatalf("%q is public: %s %s", secret, body, detail)
		}
	}
	e.want(http.StatusOK, http.MethodGet, "/public/website/events?scope=past&limit=1&offset=5", "", "", "")
	e.want(http.StatusBadRequest, http.MethodGet, "/public/website/events?limit=51", "", "", "")

	path := "/public/events/" + fixture.event.PublicID + "/attendance/" + attendance.ID.String() + "/registrations"
	register := func(email, key string, status int) string {
		t.Helper()
		// The code is mailed by this test's own service, which shares the database and the HMAC key with the API.
		code := *emailCode(t, service, fixture.event.PublicID, &email)
		answer := e.want(status, http.MethodPost, path+"?language=de", key, "",
			`{"anonymous":false,"firstName":"Lab","lastName":"Visitor","email":"`+email+`","emailCode":"`+code+`"}`)
		var result struct {
			ManagementURL    string `json:"managementUrl"`
			ConfirmationSent *bool  `json:"confirmationSent"`
		}
		if err := json.Unmarshal(answer, &result); err != nil {
			t.Fatal(err)
		}
		// Mail delivery is off in this API, which must not cost the registration.
		if status == http.StatusCreated && (result.ConfirmationSent == nil || *result.ConfirmationSent) {
			t.Fatalf("registration without mail delivery = %s", answer)
		}
		return result.ManagementURL
	}
	link := register("website.visitor@example.test", e.key, http.StatusCreated)
	if !strings.HasPrefix(link, testWebsite+"/events/registration/manage?lang=de#token=") {
		t.Fatalf("management link through the website = %q", link)
	}
	register("wrong.key@example.test", strings.Repeat("x", 43), http.StatusUnauthorized)
	e.want(http.StatusBadRequest, http.MethodPost, path+"?language=fr", e.key, "", `{"anonymous":true}`)

	// The website's server cancels with the token and its key; like every call of it, without an Origin.
	cancel := func(key string, status int) {
		t.Helper()
		request, err := http.NewRequestWithContext(ctx, http.MethodPost, e.g.api+"/public/event-registrations/current/cancel", nil)
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("X-Event-Signup-Token", strings.SplitN(link, "#token=", 2)[1])
		if key != "" {
			request.Header.Set("X-Website-Key", key)
		}
		response, err := (&http.Client{Timeout: 10 * time.Second}).Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		assertStatus(t, response, status)
	}
	cancel("", http.StatusForbidden)
	cancel(strings.Repeat("x", 43), http.StatusUnauthorized)
	cancel(e.key, http.StatusNoContent)
	cancel(e.key, http.StatusNotFound)
}

// Creating and changing a programme item over HTTP both keep its English texts.
func TestProgrammeItemKeepsItsEnglishTextsOverHTTP(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.staff("programme-english", authorization.EventsRead, authorization.EventsManage)
	event := e.expect(e.as(staff, http.MethodPost, "/events", map[string]any{"name": "Lötabend"}), http.StatusCreated)
	body := map[string]any{
		"name": "Löten", "location": "Hof", "description": "Für alle", "nameEn": "Soldering", "locationEn": "Yard",
		"descriptionEn": "For everyone", "startsAt": "2027-03-12T15:00:00Z", "endsAt": "2027-03-12T16:00:00Z",
		"isPublic": true, "status": "scheduled",
	}
	path := "/events/" + event["id"].(string) + "/sessions"
	created := e.expect(e.as(staff, http.MethodPost, path, body), http.StatusCreated)
	body["endsAt"], body["expectedVersion"] = "2027-03-12T17:00:00Z", created["version"]
	updated := e.expect(e.as(staff, http.MethodPatch, path+"/"+created["id"].(string), body), http.StatusOK)
	for _, item := range []map[string]any{created, updated} {
		if item["nameEn"] != "Soldering" || item["locationEn"] != "Yard" || item["descriptionEn"] != "For everyone" {
			t.Fatalf("programme item = %v", item)
		}
	}
}
