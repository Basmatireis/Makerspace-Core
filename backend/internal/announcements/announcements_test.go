package announcements

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

var (
	vienna = func() *time.Location {
		location, err := time.LoadLocation("Europe/Vienna")
		if err != nil {
			panic(err)
		}
		return location
	}()
	now = time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
)

func TestCleanInput(t *testing.T) {
	link := func(value string) *string { return &value }
	valid := func() Input {
		return Input{Content: Content{Title: Text{De: " Neue Drucker "}, Tone: "info", Website: true}}
	}
	content, startsAt, err := valid().clean(now)
	if err != nil || content.Title.De != "Neue Drucker" || !startsAt.Equal(now) || content.EndsAt != nil {
		t.Fatalf("clean = %+v, %v, %v", content, startsAt, err)
	}
	app := &OnApp{Style: "bell", RoleIDs: []uuid.UUID{uuid.New()}}
	for name, mutate := range map[string]func(*Input){
		"no title":                       func(i *Input) { i.Title.De = " " },
		"end before start":               func(i *Input) { end := now.Add(-time.Hour); i.EndsAt = &end },
		"insecure link":                  func(i *Input) { i.LinkURL = link("http://example.org") },
		"script link":                    func(i *Input) { i.LinkURL = link("javascript:alert(1)") },
		"other host as a path":           func(i *Input) { i.LinkURL = link("//example.org/x") },
		"path for website and app":       func(i *Input) { i.LinkURL = link("/events"); i.App = app },
		"mail address in the app":        func(i *Input) { i.LinkURL = link("mailto:a@example.org"); i.App = app },
		"mail address with a line break": func(i *Input) { i.LinkURL = link("mailto:a@example.org\r\nBcc: b") },
		"unreadable colour":              func(i *Input) { i.Color = link("#777777") },
		"no colour":                      func(i *Input) { i.Color = link("red") },
		"no screen":                      func(i *Input) { i.Screens = &OnScreens{Style: "card", DisplayIDs: []uuid.UUID{}} },
		"no role":                        func(i *Input) { i.App = &OnApp{Style: "bell"} },
	} {
		input := valid()
		mutate(&input)
		if _, _, err := input.clean(now); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	for given, want := range map[string]string{
		"/events": "/events", "example.org/x": "https://example.org/x", "mailto:a@example.org": "mailto:a@example.org",
	} {
		input := valid()
		input.LinkURL = &given
		content, _, err := input.clean(now)
		if err != nil || content.LinkURL == nil || *content.LinkURL != want {
			t.Errorf("link %q = %v, %v; want %q", given, content.LinkURL, err, want)
		}
	}
	// The app alone keeps a message for 90 days; another place needs no end.
	input := valid()
	input.Website, input.App = false, app
	if content, _, err := input.clean(now); err != nil || content.EndsAt == nil || !content.EndsAt.Equal(now.AddDate(0, 0, 90)) {
		t.Errorf("end of an announcement for the app = %v, %v", content.EndsAt, err)
	}
}

func TestOneBodyForBothLanguages(t *testing.T) {
	title, body := both(*text("Pause", "Break"), text("Bis Montag", "Until Monday"))
	if title != "Pause" || body != "Bis Montag\n\nBreak\nUntil Monday" {
		t.Errorf("both = %q, %q", title, body)
	}
	if _, body := both(Text{De: "Pause"}, nil); body != "" {
		t.Errorf("body of a title alone = %q", body)
	}
	long := strings.Repeat("ä", maxText)
	if _, body := both(*text("a", "b"), text(long, long)); len([]rune(body)) > 2000 || !strings.HasSuffix(body, "…") {
		t.Errorf("a long body has %d characters", len([]rune(body)))
	}
}

type fakeCalendar struct {
	breaks []Break
	next   *time.Time
	events []Event
}

func (c fakeCalendar) Breaks(context.Context, time.Time, time.Time) ([]Break, error) {
	return c.breaks, nil
}
func (c fakeCalendar) OpenDayAfter(context.Context, time.Time) (*time.Time, error) {
	return c.next, nil
}
func (c fakeCalendar) Events(context.Context, time.Time, int) ([]Event, error) { return c.events, nil }

func day(year int, month time.Month, date int) time.Time {
	return time.Date(year, month, date, 0, 0, 0, 0, time.UTC)
}

func TestBreaksAnnounceThemselves(t *testing.T) {
	next := time.Date(2027, 1, 11, 16, 0, 0, 0, time.UTC)
	service := &Service{location: vienna, calendar: fakeCalendar{
		next:   &next,
		breaks: []Break{{StartsOn: day(2026, 12, 23), EndsOn: day(2027, 1, 6)}, {StartsOn: day(2027, 2, 1), EndsOn: day(2027, 2, 1)}},
	}}
	at := func(moment time.Time) []Automatic {
		t.Helper()
		service.now = func() time.Time { return moment }
		items, err := service.upcoming(context.Background(), moment, Breaks, Events)
		if err != nil {
			t.Fatal(err)
		}
		return items
	}
	// A week before the first day in the makerspace's time zone, not in UTC.
	if items := at(time.Date(2026, 12, 15, 22, 59, 0, 0, time.UTC)); len(items) != 0 {
		t.Fatalf("more than a week before = %+v", items)
	}
	before := at(time.Date(2026, 12, 15, 23, 0, 0, 0, time.UTC))
	if len(before) != 1 || before[0].Title.De != "Wir machen Pause vom 23. Dezember bis 6. Jänner" ||
		*before[0].Title.En != "We are closed from 23 December to 6 January" ||
		before[0].Text.De != "Der nächste Open Day ist am Montag, 11. Jänner." {
		t.Fatalf("before the break = %+v", before)
	}
	if during := at(time.Date(2027, 1, 6, 22, 0, 0, 0, time.UTC)); len(during) != 1 || during[0].Title.De != "Wir machen Pause bis 6. Jänner" {
		t.Fatalf("on the last evening = %+v", during)
	}
	if after := at(time.Date(2027, 1, 6, 23, 0, 0, 0, time.UTC)); len(after) != 0 {
		t.Fatalf("after the break = %+v", after)
	}
	if single := at(time.Date(2027, 1, 30, 12, 0, 0, 0, time.UTC)); len(single) != 1 || single[0].Title.De != "Am 1. Februar machen wir Pause" {
		t.Fatalf("a single day = %+v", single)
	}
}

func TestEventsAnnounceThemselves(t *testing.T) {
	start := time.Date(2026, 12, 22, 17, 0, 0, 0, time.UTC)
	service := &Service{location: vienna, now: func() time.Time { return now }, calendar: fakeCalendar{events: []Event{
		{PublicID: "abc", Title: *text("Löten", "Soldering"), Location: &Text{De: "Werkstatt"}, StartsAt: start, EndsAt: start.Add(150 * time.Minute)},
		{PublicID: "def", Title: Text{De: "Messe"}, StartsAt: start, EndsAt: start.Add(48 * time.Hour)},
		{PublicID: "ghi", Title: Text{De: "Später"}, StartsAt: start.AddDate(0, 0, 14), EndsAt: start.AddDate(0, 0, 15)},
	}}}
	items, err := service.upcoming(context.Background(), now, Events)
	if err != nil || len(items) != 2 {
		t.Fatalf("events = %+v, %v", items, err)
	}
	first, second := items[0], items[1]
	if first.Title.De != "Löten am Dienstag, 22. Dezember" || *first.Title.En != "Soldering on Tuesday, 22 December" ||
		first.Text.De != "18 bis 20:30 Uhr, Werkstatt" || *first.Text.En != "18:00 to 20:30, Werkstatt" || *first.LinkURL != "/events/abc" {
		t.Errorf("event = %+v, text %+v", first, first.Text)
	}
	if second.Title.De != "Messe ab Dienstag, 22. Dezember" || second.Text.De != "Bis Donnerstag, 24. Dezember" {
		t.Errorf("event over several days = %+v, text %+v", second, second.Text)
	}
}

func TestPlacesOfContent(t *testing.T) {
	places := Content{Website: true, Kiosk: &OnKiosk{}}.places()
	slices.Sort(places)
	if !slices.Equal(places, []Place{Kiosk, Website}) {
		t.Errorf("places = %v", places)
	}
}
