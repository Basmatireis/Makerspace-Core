package announcements

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// announceAhead is how long before its start a break or an event announces itself.
	announceAhead = 7 * 24 * time.Hour
	// listAhead is how far the page of the announcements looks.
	listAhead = 60 * 24 * time.Hour
	// maxUpcoming bounds the events that are read.
	maxUpcoming = 20
)

// SourceID names what announces itself.
type SourceID string

const (
	Breaks SourceID = "breaks"
	Events SourceID = "events"
)

// Break is a break of the open days: whole days in the makerspace, both included.
type Break struct {
	ID               uuid.UUID
	StartsOn, EndsOn time.Time
}

// Event is an event with a public page.
type Event struct {
	ID               uuid.UUID
	PublicID         string
	Title            Text
	Location         *Text
	StartsAt, EndsAt time.Time
}

// Calendar supplies what is public already.
type Calendar interface {
	// Breaks returns the breaks that overlap the days, earliest first.
	Breaks(ctx context.Context, from, to time.Time) ([]Break, error)
	// OpenDayAfter returns the start of the first open day after the moment, nil without one.
	OpenDayAfter(ctx context.Context, after time.Time) (*time.Time, error)
	// Events returns the events that have not ended, earliest first.
	Events(ctx context.Context, now time.Time, limit int) ([]Event, error)
}

// SourcePlaces is where breaks or events announce themselves.
type SourcePlaces struct{ Website, Screens, Kiosk bool }

// Source is the setting of breaks or events.
type Source struct {
	ID SourceID
	SourcePlaces
}

// Automatic is what a break or an event announces.
type Automatic struct {
	ID               uuid.UUID
	Source           SourceID
	Title            Text
	Text             *Text
	LinkURL          *string
	LinkLabel        *Text
	StartsAt, EndsAt time.Time
}

func sources(ctx context.Context, q *announcementsdb.Queries) ([]Source, error) {
	rows, err := q.ListAnnouncementSources(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]Source, 0, len(rows))
	for _, row := range rows {
		result = append(result, Source{
			ID: SourceID(row.Source), SourcePlaces: SourcePlaces{Website: row.OnWebsite, Screens: row.OnScreens, Kiosk: row.OnKiosk},
		})
	}
	return result, nil
}

// SetSource chooses where breaks or events announce themselves; each place that changes needs its permission.
func (s *Service) SetSource(
	ctx context.Context,
	principal authorization.Principal,
	id SourceID,
	places SourcePlaces,
	requestID *uuid.UUID,
) (Source, error) {
	if !anyPlace(principal, mayUse, []Place{Website, Screens, Kiosk}) {
		return Source{}, apperror.PermissionDenied
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Source{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := announcementsdb.New(tx)
	current, err := q.LockAnnouncementSource(ctx, string(id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Source{}, apperror.NotFound
	}
	if err != nil {
		return Source{}, err
	}
	var changed []string
	for _, place := range []struct {
		id       Place
		was, now bool
	}{
		{Website, current.OnWebsite, places.Website}, {Screens, current.OnScreens, places.Screens}, {Kiosk, current.OnKiosk, places.Kiosk},
	} {
		if place.was == place.now {
			continue
		}
		if !mayUse(principal, place.id) {
			return Source{}, apperror.PermissionDenied
		}
		changed = append(changed, string(place.id))
	}
	if len(changed) > 0 {
		if err := q.SetAnnouncementSource(ctx, announcementsdb.SetAnnouncementSourceParams{
			Source: string(id), OnWebsite: places.Website, OnScreens: places.Screens, OnKiosk: places.Kiosk,
		}); err != nil {
			return Source{}, err
		}
		actor := principal.AccountID
		if err := audit.Write(ctx, tx, audit.Event{
			ActorAccountID: &actor, Action: "announcement_source." + string(id) + "_changed", ResourceType: "announcement_source",
			RequestID: requestID, ChangedFields: changed,
		}); err != nil {
			return Source{}, err
		}
	}
	return Source{ID: id, SourcePlaces: places}, tx.Commit(ctx)
}

// upcoming returns what the breaks and events announce until the given moment, those that have ended left out.
func (s *Service) upcoming(ctx context.Context, until time.Time, wanted ...SourceID) ([]Automatic, error) {
	now := s.now()
	items := []Automatic{}
	for _, source := range wanted {
		var found []Automatic
		var err error
		if source == Breaks {
			found, err = s.breaks(ctx, now, until)
		} else {
			found, err = s.events(ctx, now)
		}
		if err != nil {
			return nil, fmt.Errorf("announce %s: %w", source, err)
		}
		for _, item := range found {
			if !item.StartsAt.After(until) && item.EndsAt.After(now) {
				items = append(items, item)
			}
		}
	}
	return items, nil
}

// running returns what the breaks and events announce now on a place, events first.
func (s *Service) running(ctx context.Context, q *announcementsdb.Queries, place Place) ([]Automatic, error) {
	settings, err := sources(ctx, q)
	if err != nil {
		return nil, err
	}
	var wanted []SourceID
	for _, setting := range settings {
		if (place == Website && setting.Website) || (place == Screens && setting.Screens) || (place == Kiosk && setting.Kiosk) {
			wanted = append(wanted, setting.ID)
		}
	}
	sort.Slice(wanted, func(i, _ int) bool { return wanted[i] == Events })
	return s.upcoming(ctx, s.now(), wanted...)
}

func (s *Service) breaks(ctx context.Context, now, until time.Time) ([]Automatic, error) {
	found, err := s.calendar.Breaks(ctx, now.In(s.location), until.Add(announceAhead).In(s.location))
	if err != nil {
		return nil, err
	}
	items := make([]Automatic, 0, len(found))
	for _, item := range found {
		first, last := s.midnight(item.StartsOn), s.midnight(item.EndsOn)
		end := last.AddDate(0, 0, 1)
		next, err := s.calendar.OpenDayAfter(ctx, end)
		if err != nil {
			return nil, err
		}
		entry := Automatic{
			ID: item.ID, Source: Breaks, Title: breakTitle(first, last, now), StartsAt: first.Add(-announceAhead).UTC(), EndsAt: end.UTC(),
		}
		if next != nil {
			day := next.In(s.location)
			entry.Text = text(
				"Der nächste Open Day ist am "+weekdayDe(day)+", "+dateDe(day)+".", "The next Open Day is on "+weekdayEn(day)+", "+dateEn(day)+".",
			)
		}
		items = append(items, entry)
	}
	return items, nil
}

func (s *Service) events(ctx context.Context, now time.Time) ([]Automatic, error) {
	found, err := s.calendar.Events(ctx, now, maxUpcoming)
	if err != nil {
		return nil, err
	}
	items := make([]Automatic, 0, len(found))
	for _, item := range found {
		link := "/events/" + item.PublicID
		title, details := eventText(item, item.StartsAt.In(s.location), item.EndsAt.In(s.location))
		items = append(items, Automatic{
			ID: item.ID, Source: Events, Title: title, Text: details, LinkURL: &link, LinkLabel: text("Zum Event", "To the event"),
			StartsAt: item.StartsAt.Add(-announceAhead).UTC(), EndsAt: item.EndsAt.UTC(),
		})
	}
	return items, nil
}

// midnight is the start of a calendar day in the makerspace.
func (s *Service) midnight(day time.Time) time.Time {
	return time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, s.location)
}

func text(de, en string) *Text { return &Text{De: de, En: &en} }

func breakTitle(first, last, now time.Time) Text {
	switch {
	case first.Equal(last):
		return *text("Am "+dateDe(first)+" machen wir Pause", "We are closed on "+dateEn(first))
	case now.Before(first):
		return *text(
			"Wir machen Pause vom "+dateDe(first)+" bis "+dateDe(last), "We are closed from "+dateEn(first)+" to "+dateEn(last),
		)
	default:
		return *text("Wir machen Pause bis "+dateDe(last), "We are closed until "+dateEn(last))
	}
}

func eventText(event Event, from, to time.Time) (Text, *Text) {
	nameDe, nameEn := event.Title.De, event.Title.De
	if event.Title.En != nil {
		nameEn = *event.Title.En
	}
	var title, details *Text
	if from.Format(time.DateOnly) == to.Format(time.DateOnly) {
		title = text(nameDe+" am "+weekdayDe(from)+", "+dateDe(from), nameEn+" on "+weekdayEn(from)+", "+dateEn(from))
		details = text(clockDe(from)+" bis "+clockDe(to)+" Uhr", from.Format("15:04")+" to "+to.Format("15:04"))
	} else {
		title = text(nameDe+" ab "+weekdayDe(from)+", "+dateDe(from), nameEn+" from "+weekdayEn(from)+", "+dateEn(from))
		details = text("Bis "+weekdayDe(to)+", "+dateDe(to), "Until "+weekdayEn(to)+", "+dateEn(to))
	}
	if place := event.Location; place != nil && place.De != "" {
		placeEn := place.De
		if place.En != nil && *place.En != "" {
			placeEn = *place.En
		}
		details = text(details.De+", "+place.De, *details.En+", "+placeEn)
	}
	return *title, details
}

var (
	weekdays = [...]string{"Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"}
	months   = [...]string{
		"Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember",
	}
)

func weekdayDe(day time.Time) string { return weekdays[day.Weekday()] }
func weekdayEn(day time.Time) string { return day.Weekday().String() }
func dateDe(day time.Time) string    { return fmt.Sprintf("%d. %s", day.Day(), months[day.Month()-1]) }
func dateEn(day time.Time) string    { return day.Format("2 January") }

// clockDe writes a full hour without its minutes, as in "18 bis 21 Uhr".
func clockDe(moment time.Time) string {
	return strings.TrimPrefix(strings.TrimSuffix(moment.Format("15:04"), ":00"), "0")
}
