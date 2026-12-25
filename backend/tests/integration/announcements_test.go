package integration_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/announcements"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// announcementEnv drives the announcements over HTTP, the way the page, the website, a display and a tablet use them.
type announcementEnv struct{ *signageEnv }

func newAnnouncementEnv(t *testing.T) announcementEnv {
	t.Helper()
	return announcementEnv{newSignageEnvMode(t, nil, pgx.QueryExecModeCacheStatement)}
}

type fields map[string]any

func germanTitle(text string) fields { return fields{"de": text, "en": nil} }

// announcementBody is an announcement that stands nowhere; the changes add the rest.
func announcementBody(title string, changes fields) fields {
	body := fields{
		"title": germanTitle(title), "text": nil, "linkUrl": nil, "linkLabel": nil, "tone": "info", "color": nil, "imageId": nil,
		"startsAt": nil, "endsAt": nil, "website": false, "screens": nil, "kiosk": nil, "app": nil,
	}
	for key, value := range changes {
		body[key] = value
	}
	return body
}

func (e announcementEnv) create(s staffSession, title string, changes fields) map[string]any {
	e.t.Helper()
	return e.expect(e.as(s, http.MethodPost, "/announcements", announcementBody(title, changes)), http.StatusCreated)
}

func (e announcementEnv) update(s staffSession, item map[string]any, title string, changes fields) *http.Response {
	e.t.Helper()
	body := announcementBody(title, changes)
	body["expectedVersion"] = item["version"]
	if _, given := body["startsAt"]; !given {
		body["startsAt"] = item["startsAt"]
	}
	return e.as(s, http.MethodPut, "/announcements/"+item["id"].(string), body)
}

func (e announcementEnv) stop(s staffSession, item map[string]any) *http.Response {
	e.t.Helper()
	return e.as(s, http.MethodPost, "/announcements/"+item["id"].(string)+"/stop", fields{"expectedVersion": item["version"]})
}

func (e announcementEnv) list(s staffSession) map[string]any {
	e.t.Helper()
	return e.expect(e.as(s, http.MethodGet, "/announcements", nil), http.StatusOK)
}

func titles(items any) []string {
	result := []string{}
	for _, item := range items.([]any) {
		switch title := item.(map[string]any)["title"].(type) {
		case string:
			result = append(result, title)
		case map[string]any:
			result = append(result, title["de"].(string))
		}
	}
	return result
}

func expectTitles(t *testing.T, where string, items any, want ...string) {
	t.Helper()
	got := titles(items)
	if len(got) != len(want) {
		t.Fatalf("%s shows %v, want %v", where, got, want)
	}
	for index := range want {
		if got[index] != want[index] {
			t.Fatalf("%s shows %v, want %v", where, got, want)
		}
	}
}

func (e announcementEnv) notice() map[string]any {
	e.t.Helper()
	news := e.expect(e.do(newCookieClient(e.t), "", http.MethodGet, "/public/website/news", nil), http.StatusOK)
	notice, _ := news["notice"].(map[string]any)
	return notice
}

func (e announcementEnv) expectNotice(want string) {
	e.t.Helper()
	notice := e.notice()
	if want == "" {
		if notice != nil {
			e.t.Fatalf("the website shows %v, want nothing", notice["title"])
		}
		return
	}
	if notice == nil || notice["title"].(map[string]any)["de"] != want {
		e.t.Fatalf("the website shows %v, want %q", notice, want)
	}
}

// role returns a role and the session of a person who holds it.
func (e announcementEnv) role(suffix string) (string, staffSession) {
	e.t.Helper()
	holder := e.staff(suffix, authorization.InventoryRead)
	var id uuid.UUID
	if err := e.pool.QueryRow(testContext(e.t), `SELECT id FROM roles WHERE name = $1`, "Signage "+suffix).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	return id.String(), holder
}

func (e announcementEnv) inbox(s staffSession) any {
	e.t.Helper()
	return e.expect(e.as(s, http.MethodGet, "/notifications", nil), http.StatusOK)["items"]
}

func onApp(style string, roles ...string) fields {
	return fields{"style": style, "allowLater": false, "roleIds": roles}
}

func TestAnnouncementPlacesNeedTheirPermission(t *testing.T) {
	e := newAnnouncementEnv(t)
	roleID, member := e.role("member")
	website := e.staff("website", authorization.WebsiteRead, authorization.WebsiteManage, authorization.WebsitePublish)
	editor := e.staff("editor", authorization.WebsiteRead, authorization.WebsiteManage)
	screens := e.staff("screens", authorization.SignageRead, authorization.SignageOverride)
	sender := e.staff("sender", authorization.NotificationsSend, authorization.RolesRead)
	all := e.staff(
		"all", authorization.WebsiteManage, authorization.WebsitePublish, authorization.SignageOverride, authorization.NotificationsSend,
	)
	onWebsite := fields{"website": true}
	onScreens := fields{"screens": fields{"style": "card", "displayIds": nil}}
	onKiosk := fields{"kiosk": fields{"style": "start", "mustTap": false}}
	onTheApp := fields{"app": onApp("bell", roleID)}

	for _, test := range []struct {
		name  string
		who   staffSession
		place fields
		want  int
	}{
		{"website", website, onWebsite, http.StatusCreated},
		{"website without publishing", editor, onWebsite, http.StatusForbidden},
		{"screens by the website", website, onScreens, http.StatusForbidden},
		{"screens", screens, onScreens, http.StatusCreated},
		{"kiosk", screens, onKiosk, http.StatusCreated},
		{"kiosk by the sender", sender, onKiosk, http.StatusForbidden},
		{"app", sender, onTheApp, http.StatusCreated},
		{"app by the screens", screens, onTheApp, http.StatusForbidden},
		{"nowhere by a member", member, fields{}, http.StatusForbidden},
	} {
		response := e.as(test.who, http.MethodPost, "/announcements", announcementBody(test.name, test.place))
		if response.StatusCode != test.want {
			body, _ := io.ReadAll(response.Body)
			t.Errorf("%s: status %d, want %d: %s", test.name, response.StatusCode, test.want, body)
		}
		response.Body.Close()
	}
	e.expect(e.as(member, http.MethodGet, "/announcements", nil), http.StatusForbidden)
	e.expect(e.do(newCookieClient(t), "", http.MethodGet, "/announcements", nil), http.StatusUnauthorized)

	// Everybody sees the announcements of their places and is offered those places.
	list := e.list(website)
	expectTitles(t, "the page of the website", list["items"], "website")
	if places := list["places"].([]any); len(places) != 1 || places[0] != "website" || len(list["displays"].([]any)) != 0 || len(list["roles"].([]any)) != 0 {
		t.Fatalf("offered to the website = %v", list)
	}
	if list := e.list(editor); len(list["places"].([]any)) != 0 || list["items"].([]any)[0].(map[string]any)["canEdit"] != false {
		t.Fatalf("an editor may change it: %v", list)
	}
	if list := e.list(sender); len(list["roles"].([]any)) == 0 {
		t.Fatal("no roles offered to the sender")
	}

	// Somebody who holds one of two places sees the announcement without the roles and cannot touch it.
	shared := e.create(all, "both", fields{"screens": onScreens["screens"], "app": onApp("bell", roleID)})
	for _, item := range e.list(screens)["items"].([]any) {
		entry := item.(map[string]any)
		if entry["title"].(map[string]any)["de"] != "both" {
			continue
		}
		if entry["canEdit"] != false || entry["reach"] != nil || len(entry["app"].(map[string]any)["roleIds"].([]any)) != 0 {
			t.Fatalf("shared announcement for the screens = %v", entry)
		}
	}
	e.expect(e.update(screens, shared, "mine", onScreens), http.StatusForbidden)
	e.expect(e.stop(screens, shared), http.StatusForbidden)
	path := "/announcements/" + shared["id"].(string)
	e.expect(e.as(screens, http.MethodDelete, path+"?expectedVersion=1", nil), http.StatusForbidden)
	e.expect(e.update(website, shared, "mine", onWebsite), http.StatusNotFound)
	e.expect(e.as(all, http.MethodDelete, path+"?expectedVersion=9", nil), http.StatusConflict)
	e.expect(e.as(all, http.MethodDelete, path+"?expectedVersion=1", nil), http.StatusNoContent)
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action = 'announcement.deleted' AND resource_id = $1`, 1, shared["id"])

	// The switches of breaks and events: only the places that change need their permission.
	setting := func(website, screens bool) fields {
		return fields{"website": website, "screens": screens, "kiosk": false}
	}
	e.expect(e.as(screens, http.MethodPut, "/announcements/automatic/breaks", setting(true, true)), http.StatusOK)
	e.expect(e.as(screens, http.MethodPut, "/announcements/automatic/breaks", setting(false, true)), http.StatusForbidden)
	e.expect(e.as(editor, http.MethodPut, "/announcements/automatic/breaks", setting(true, true)), http.StatusForbidden)
}

func TestAnnouncementsOnTheWebsite(t *testing.T) {
	e := newAnnouncementEnv(t)
	staff := e.staff("website", authorization.WebsiteManage, authorization.WebsitePublish)
	soon := func(days int) string { return time.Now().UTC().AddDate(0, 0, days).Format(time.RFC3339) }

	// A break announces itself; its name stays out.
	if _, err := e.pool.Exec(testContext(t),
		`INSERT INTO open_day_academic_breaks (id, name, starts_on, ends_on) VALUES ($1, 'ChristmasBreak', current_date + 3, current_date + 10)`,
		ids.New(),
	); err != nil {
		t.Fatal(err)
	}
	automatic := e.list(staff)["automatic"]
	if len(titles(automatic)) != 1 {
		t.Fatalf("automatic = %v", automatic)
	}
	e.expectNotice(titles(automatic)[0])
	e.expect(e.as(staff, http.MethodPut, "/announcements/automatic/breaks", fields{"website": false, "screens": false, "kiosk": false}), http.StatusOK)
	e.expectNotice("")
	e.expect(e.as(staff, http.MethodPut, "/announcements/automatic/breaks", fields{"website": true, "screens": false, "kiosk": false}), http.StatusOK)

	// Written ones come first, urgent ones before the others; planned ones do not show and one without a place is refused.
	e.expectCode(e.as(staff, http.MethodPost, "/announcements", announcementBody("nirgends", nil)), http.StatusUnprocessableEntity, "validation_failed")
	e.create(staff, "geplant", fields{"website": true, "startsAt": soon(2)})
	warning := e.create(staff, "Warnung", fields{"website": true, "tone": "warning", "linkUrl": "https://example.org/x"})
	normal := e.create(staff, "Normal", fields{"website": true, "color": "#336699"})
	e.expectNotice("Warnung")
	notice := e.notice()
	if notice["link"] == nil && notice["linkUrl"] == nil {
		t.Fatalf("the notice has no link: %v", notice)
	}
	warning = e.expect(e.stop(staff, warning), http.StatusOK)
	e.expect(e.stop(staff, warning), http.StatusUnprocessableEntity)
	e.expectNotice("Normal")
	e.expect(e.update(staff, normal, "Normal neu", fields{"website": true}), http.StatusOK)
	e.expectNotice("Normal neu")
	e.expect(e.update(staff, normal, "Veraltet", fields{"website": true}), http.StatusConflict)
	e.expectCode(
		e.as(staff, http.MethodPost, "/announcements", announcementBody("Vorbei", fields{"website": true, "startsAt": soon(-3), "endsAt": soon(-1)})),
		http.StatusUnprocessableEntity, "validation_failed",
	)
}

func TestAnnouncementsInTheApp(t *testing.T) {
	e := newAnnouncementEnv(t)
	ctx := testContext(t)
	crewID, crew := e.role("crew")
	otherID, other := e.role("other")
	sender := e.staff("sender", authorization.NotificationsSend)

	e.expectCode(
		e.as(sender, http.MethodPost, "/announcements", announcementBody("x", fields{"app": onApp("bell", ids.New().String())})),
		http.StatusUnprocessableEntity, "unknown_role",
	)
	empty := ids.New()
	if _, err := e.pool.Exec(ctx, `INSERT INTO roles (id, name) VALUES ($1, 'Nobody')`, empty); err != nil {
		t.Fatal(err)
	}
	e.expectCode(
		e.as(sender, http.MethodPost, "/announcements", announcementBody("x", fields{"app": onApp("bell", empty.String())})),
		http.StatusUnprocessableEntity, "no_recipients",
	)

	item := e.create(sender, "Putztag", fields{
		"text": fields{"de": "Bringt Handschuhe mit", "en": "Bring gloves"}, "app": onApp("banner", crewID), "tone": "critical",
	})
	if reach := item["reach"].(map[string]any); reach["recipients"] != 1.0 || reach["read"] != 0.0 || item["endsAt"] == nil {
		t.Fatalf("sent = %v", item)
	}
	expectTitles(t, "the crew's inbox", e.inbox(crew), "Putztag")
	expectTitles(t, "the other inbox", e.inbox(other))
	message := e.inbox(crew).([]any)[0].(map[string]any)
	if message["body"] != "Bringt Handschuhe mit\n\nBring gloves" || message["level"] != "error" {
		t.Fatalf("message = %v", message)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM inbox_notifications WHERE id = $1 AND appearance = 'banner'`, 1, message["id"])

	// Changing it changes the message, other roles get it instead, and stopping takes it back.
	item = e.expect(e.update(sender, item, "Putztag verschoben", fields{"app": onApp("bell", crewID)}), http.StatusOK)
	expectTitles(t, "the crew's inbox", e.inbox(crew), "Putztag verschoben")
	item = e.expect(e.update(sender, item, "Putztag verschoben", fields{"app": onApp("bell", otherID)}), http.StatusOK)
	expectTitles(t, "the crew's inbox", e.inbox(crew))
	expectTitles(t, "the other inbox", e.inbox(other), "Putztag verschoben")
	e.expect(e.stop(sender, item), http.StatusOK)
	expectTitles(t, "the other inbox", e.inbox(other))

	// A planned one goes out once its time has come, and only once.
	planned := e.create(sender, "Später", fields{"app": onApp("bell", crewID), "startsAt": time.Now().UTC().Add(time.Hour).Format(time.RFC3339)})
	service := announcements.NewService(e.pool, nil, nil, time.UTC)
	deliver := func(want int) {
		t.Helper()
		if sent, err := service.DeliverPlanned(ctx); err != nil || sent != want {
			t.Fatalf("delivered %d, %v; want %d", sent, err, want)
		}
	}
	deliver(0)
	expectTitles(t, "the crew's inbox", e.inbox(crew))
	if _, err := e.pool.Exec(ctx, `UPDATE announcements SET starts_at = now() - interval '1 minute' WHERE id = $1`, planned["id"]); err != nil {
		t.Fatal(err)
	}
	deliver(1)
	deliver(0)
	expectTitles(t, "the crew's inbox", e.inbox(crew), "Später")

	// One account cannot flood the app.
	for range 8 {
		e.create(sender, "Spam", fields{"app": onApp("bell", crewID)})
	}
	e.expectCode(
		e.as(sender, http.MethodPost, "/announcements", announcementBody("Spam", fields{"app": onApp("bell", crewID)})),
		http.StatusTooManyRequests, "notification_rate_limited",
	)
	// Planning one counts as well, else a plan would get around the limit.
	e.expectCode(
		e.as(sender, http.MethodPost, "/announcements", announcementBody("Spam", fields{
			"app": onApp("bell", crewID), "startsAt": time.Now().UTC().Add(time.Hour).Format(time.RFC3339),
		})),
		http.StatusTooManyRequests, "notification_rate_limited",
	)
}

// Another role gets the message; who dismissed it does not get it again, and nobody learns who wrote it.
func TestAnnouncementsInTheAppGetNewRoles(t *testing.T) {
	e := newAnnouncementEnv(t)
	ctx := testContext(t)
	crewID, crew := e.role("crew")
	otherID, other := e.role("other")
	sender := e.staff("sender", authorization.NotificationsSend)
	item := e.create(sender, "Putztag", fields{"app": onApp("bell", crewID)})
	assertCount(t, e.pool, `SELECT count(*) FROM inbox_notifications WHERE created_by_account_id IS NOT NULL`, 0)
	message := e.inbox(crew).([]any)[0].(map[string]any)
	e.expect(e.as(crew, http.MethodDelete, "/notifications/"+message["id"].(string), nil), http.StatusNoContent)
	e.expect(e.update(sender, item, "Putztag", fields{"app": onApp("bell", crewID, otherID)}), http.StatusOK)
	expectTitles(t, "the crew's inbox", e.inbox(crew))
	expectTitles(t, "the other inbox", e.inbox(other), "Putztag")
	var changed []string
	if err := e.pool.QueryRow(ctx, `SELECT changed_fields FROM audit_events WHERE action = 'announcement.updated'`).Scan(&changed); err != nil {
		t.Fatal(err)
	}
	for _, field := range changed {
		if field == "title" || field == "website" {
			t.Fatalf("the audit log names unchanged fields: %v", changed)
		}
	}

	// A planned one for a role nobody holds reaches nobody; with another role it still goes out.
	empty := ids.New()
	if _, err := e.pool.Exec(ctx, `INSERT INTO roles (id, name) VALUES ($1, 'Nobody')`, empty); err != nil {
		t.Fatal(err)
	}
	planned := e.create(sender, "Umbau", fields{"app": onApp("bell", empty.String()), "startsAt": time.Now().UTC().Add(time.Hour).Format(time.RFC3339)})
	if _, err := e.pool.Exec(ctx, `UPDATE announcements SET starts_at = now() - interval '1 minute' WHERE id = $1`, planned["id"]); err != nil {
		t.Fatal(err)
	}
	if sent, err := announcements.NewService(e.pool, nil, nil, time.UTC).DeliverPlanned(ctx); err != nil || sent != 0 {
		t.Fatalf("delivered %d, %v", sent, err)
	}
	e.expect(e.update(sender, planned, "Umbau", fields{"app": onApp("bell", crewID)}), http.StatusOK)
	expectTitles(t, "the crew's inbox", e.inbox(crew), "Umbau")
}

// busyWeek has a break and an event at the same time.
type busyWeek struct{}

func (busyWeek) Breaks(context.Context, time.Time, time.Time) ([]announcements.Break, error) {
	today := time.Now().UTC().Truncate(24 * time.Hour)
	return []announcements.Break{{ID: ids.New(), StartsOn: today, EndsOn: today.AddDate(0, 0, 3)}}, nil
}
func (busyWeek) OpenDayAfter(context.Context, time.Time) (*time.Time, error) { return nil, nil }
func (busyWeek) Events(context.Context, time.Time, int) ([]announcements.Event, error) {
	start := time.Now().UTC().Add(time.Hour)
	return []announcements.Event{{
		ID: ids.New(), PublicID: "x", Title: announcements.Text{De: "Löten"}, StartsAt: start, EndsAt: start.Add(time.Hour),
	}}, nil
}

func TestEventsComeBeforeBreaksOnTheWebsite(t *testing.T) {
	e := newAnnouncementEnv(t)
	staff := e.staff("website", authorization.WebsiteManage, authorization.WebsitePublish)
	service := announcements.NewService(e.pool, nil, busyWeek{}, time.UTC)
	expect := func(prefix string) {
		t.Helper()
		notice, err := service.ForWebsite(testContext(t))
		if err != nil || notice == nil || !strings.HasPrefix(notice.Title.De, prefix) {
			t.Fatalf("the website shows %+v, %v; want %q", notice, err, prefix)
		}
	}
	expect("Löten")
	e.expect(e.as(staff, http.MethodPut, "/announcements/automatic/events", fields{"website": false, "screens": false, "kiosk": false}), http.StatusOK)
	expect("Wir machen Pause")
	e.create(staff, "Eigener Hinweis", fields{"website": true})
	expect("Eigener Hinweis")
}

// Every place shows only what stands there now, and a draft taken over from the website stays with the website.
func TestAnnouncementsStayOnTheirPlaces(t *testing.T) {
	e := newAnnouncementEnv(t)
	ctx := testContext(t)
	roleID, _ := e.role("crew")
	all := e.staff(
		"all", authorization.WebsiteManage, authorization.WebsitePublish, authorization.SignageOverride, authorization.NotificationsSend,
	)
	screens := e.staff("screens", authorization.SignageRead, authorization.SignageOverride)
	sender := e.staff("sender", authorization.NotificationsSend)
	editor := e.staff("editor", authorization.WebsiteManage)
	later := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	kiosk := fields{"style": "start", "mustTap": false}
	e.create(all, "Nur App", fields{"app": onApp("bell", roleID)})
	e.create(all, "Kiosk", fields{"kiosk": kiosk})
	e.create(all, "Kiosk später", fields{"kiosk": kiosk, "startsAt": later})
	e.expect(e.stop(all, e.create(all, "Kiosk vorbei", fields{"kiosk": kiosk})), http.StatusOK)
	e.expectNotice("")
	shown, err := announcements.NewService(e.pool, nil, nil, time.UTC).ForKiosk(ctx)
	if err != nil || len(shown) != 1 || shown[0].Title != "Kiosk" {
		t.Fatalf("the kiosk shows %v, %v", shown, err)
	}

	draft := ids.New()
	if _, err := e.pool.Exec(ctx, `INSERT INTO announcements (id, title, tone, starts_at) VALUES ($1, '{"de": "Entwurf"}', 'info', now())`, draft); err != nil {
		t.Fatal(err)
	}
	path := "/announcements/" + draft.String() + "?expectedVersion=1"
	expectTitles(t, "the sender's page", e.list(sender)["items"], "Nur App")
	e.expect(e.as(sender, http.MethodDelete, path, nil), http.StatusNotFound)
	e.expect(e.as(screens, http.MethodDelete, path, nil), http.StatusNotFound)
	e.expect(e.as(editor, http.MethodDelete, path, nil), http.StatusForbidden)
	e.expect(e.as(all, http.MethodDelete, path, nil), http.StatusNoContent)
}

func TestAnnouncementsOnScreens(t *testing.T) {
	e := newAnnouncementEnv(t)
	staff := e.allStaff()
	_, defaults := e.seedContent("Announcements")
	display, player := e.pair(staff, "Entrance", defaults)
	e.expect(e.as(staff, http.MethodPost, "/signage/displays/"+display["id"].(string)+"/publish", nil), http.StatusOK)
	_, otherPlayer := e.pair(staff, "Workshop", defaults)

	upload := func(who staffSession) *http.Response {
		request, err := http.NewRequestWithContext(testContext(t), http.MethodPost, e.api+"/website/images", bytes.NewReader(signageJPEG(t, 8, 8)))
		if err != nil {
			t.Fatal(err)
		}
		for key, value := range map[string]string{
			"Origin": e.origin, "X-CSRF-Token": who.csrf, "Content-Type": "application/octet-stream", "X-File-Name": "back.jpg",
			"X-File-Content-Type": "image/jpeg",
		} {
			request.Header.Set(key, value)
		}
		response, err := who.client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		return response
	}
	e.expect(upload(e.staff("reads", authorization.SignageRead)), http.StatusForbidden)
	e.expect(upload(e.staff("sends", authorization.NotificationsSend)), http.StatusForbidden)
	image := e.expect(upload(e.staff("overrides", authorization.SignageOverride)), http.StatusCreated)

	e.create(staff, "Überall", fields{"title": fields{"de": "Überall", "en": "Everywhere"}, "screens": fields{"style": "banner", "displayIds": nil}})
	chosen := e.create(staff, "Nur hier", fields{
		"tone": "critical", "imageId": image["id"], "color": "#224466",
		"screens": fields{"style": "full", "displayIds": []any{display["id"]}},
	})
	// Who manages the website's pictures learns that it is used, not for what.
	blocked := e.as(e.staff("pictures", authorization.WebsiteManage), http.MethodDelete, "/website/images/"+image["id"].(string)+"?expectedVersion=1", nil)
	body, _ := io.ReadAll(blocked.Body)
	blocked.Body.Close()
	if blocked.StatusCode != http.StatusConflict || bytes.Contains(body, []byte("Nur hier")) {
		t.Fatalf("deleting a used image: %d %s", blocked.StatusCode, body)
	}
	live := func(client *http.Client) []any {
		t.Helper()
		return e.expect(e.do(client, "", http.MethodGet, "/signage/player/live", nil), http.StatusOK)["announcements"].([]any)
	}
	expectTitles(t, "the entrance", live(player), "Nur hier", "Überall")
	expectTitles(t, "the workshop", live(otherPlayer), "Überall")
	first, second := live(player)[0].(map[string]any), live(player)[1].(map[string]any)
	if first["templateId"] != nil || first["showAs"] != "full" || first["color"] != "#224466" || second["titleEn"] != "Everywhere" {
		t.Fatalf("live = %v, %v", first, second)
	}

	// The picture is served to the display that shows it, as long as it does.
	picture := first["image"].(map[string]any)
	path := "/signage/player/assets/" + picture["assetId"].(string) + "/" + picture["sha256"].(string)
	get := func(client *http.Client, want int) {
		t.Helper()
		response := e.do(client, "", http.MethodGet, path, nil)
		defer response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("picture: status %d, want %d", response.StatusCode, want)
		}
	}
	get(player, http.StatusOK)
	get(otherPlayer, http.StatusNotFound)
	get(e.newPlayer(), http.StatusUnauthorized)
	e.expect(e.stop(staff, chosen), http.StatusOK)
	get(player, http.StatusNotFound)
	expectTitles(t, "the entrance", live(player), "Überall")

	e.expectCode(
		e.as(staff, http.MethodPost, "/announcements", announcementBody("x", fields{
			"screens": fields{"style": "banner", "displayIds": []string{ids.New().String()}},
		})), http.StatusUnprocessableEntity, "unknown_display",
	)
}

func TestAnnouncementRetentionDeletesEndedOnes(t *testing.T) {
	e := newAnnouncementEnv(t)
	ended, running := ids.New(), ids.New()
	for id, end := range map[uuid.UUID]any{ended: time.Now().UTC().AddDate(0, 0, -40), running: nil} {
		if _, err := e.pool.Exec(testContext(t),
			`INSERT INTO announcements (id, title, tone, starts_at, ends_at, on_website) VALUES ($1, '{"de": "x"}', 'info', now() - interval '90 days', $2, true)`,
			id, end,
		); err != nil {
			t.Fatal(err)
		}
	}
	// It runs by itself, without a policy and with automatic runs off.
	if _, err := retentionEngine(t, e.pool, 365*24*time.Hour, 180*24*time.Hour).RunScheduled(testContext(t)); err != nil {
		t.Fatal(err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM announcements WHERE id = $1`, 1, running)
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action = 'announcement.expired' AND resource_id = $1`, 1, ended)
}

// The migration takes over the notices of the website and the messages people still see, and gives them back.
func TestAnnouncementsMigrationKeepsNoticesAndMessages(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	matches, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*_announcements.sql"))
	if err != nil || len(matches) != 1 {
		t.Fatalf("migration = %v, %v", matches, err)
	}
	migration := matches[0]
	all, err := filepath.Glob(filepath.Join(filepath.Dir(migration), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var before []string
	for _, path := range all {
		if path < migration {
			before = append(before, path)
		}
	}
	applyMigrationFiles(t, pool, before)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	draft, public, message, expired, role := ids.New(), ids.New(), ids.New(), ids.New(), ids.New()
	for id, published := range map[uuid.UUID]bool{draft: false, public: true} {
		exec(`INSERT INTO website_notices (id, title, description, color_id, published, starts_at, ends_at)
			SELECT $1, '{"de": "Ferien"}', '{"de": "Bis Montag"}', id, $2, now(), now() + interval '1 day'
			FROM website_colors ORDER BY created_at, id LIMIT 1`, id, published)
	}
	exec(`INSERT INTO roles (id, name) VALUES ($1, 'Crew')`, role)
	for id, days := range map[uuid.UUID]int{message: 10, expired: -1} {
		exec(`INSERT INTO inbox_notifications (id, kind, title, body, level, created_at, expires_at)
			VALUES ($1, 'message', 'Putztag', 'Text', 'warning', now() - interval '5 days', now() + make_interval(days => $2))`, id, days)
		exec(`INSERT INTO inbox_notification_roles (notification_id, role_id) VALUES ($1, $2)`, id, role)
	}

	applyMigrationFiles(t, pool, []string{migration})
	assertCount(t, pool, `SELECT count(*) FROM announcements`, 3)
	assertCount(t, pool, `SELECT count(*) FROM announcements WHERE id = $1 AND on_website AND color ~ '^#' AND body->>'de' = 'Bis Montag'`, 1, public)
	assertCount(t, pool, `SELECT count(*) FROM announcements WHERE id = $1 AND NOT on_website`, 1, draft)
	assertCount(t, pool, `SELECT count(*) FROM announcements a JOIN announcement_roles r ON r.announcement_id = a.id
		WHERE a.id = $1 AND a.on_app AND a.app_sent_at IS NOT NULL AND a.inbox_notification_id = a.id AND a.tone = 'warning'`, 1, message)

	if err := rollbackMigration(t, pool, migration); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM website_notices WHERE id = $1 AND published`, 1, public)
	assertCount(t, pool, `SELECT count(*) FROM website_notices`, 2)
	assertCount(t, pool, `SELECT count(*) FROM inbox_notification_roles WHERE notification_id = $1`, 1, message)
	applyMigrationFiles(t, pool, []string{migration})
	assertCount(t, pool, `SELECT count(*) FROM announcements`, 3)
}
