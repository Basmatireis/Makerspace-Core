// Package announcements owns what the makerspace announces: written once, shown on the public website, the signage
// screens, the entrance tablets and in the app. Breaks of the open days and events with a public page announce
// themselves (automatic.go).
package announcements

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Text is a text in German and optionally English.
type Text = website.Text

// Place is where an announcement stands.
type Place string

const (
	Website Place = "website"
	Screens Place = "screens"
	Kiosk   Place = "kiosk"
	App     Place = "app"
)

var allPlaces = []Place{Website, Screens, Kiosk, App}

// OnScreens is how the screens show an announcement; DisplayIDs nil means every display.
type OnScreens struct {
	Style      string // banner | card | full
	DisplayIDs []uuid.UUID
}

// OnKiosk is how the entrance tablets show an announcement.
type OnKiosk struct {
	Style   string // start | checkin
	MustTap bool
}

// OnApp is how the app shows an announcement, and to whom.
type OnApp struct {
	Style      string // bell | toast | banner | dialog
	AllowLater bool
	RoleIDs    []uuid.UUID
}

// Content is the part of an announcement people write. A nil place is one it does not stand on.
type Content struct {
	Title     Text
	Text      *Text
	LinkURL   *string
	LinkLabel *Text
	Tone      string
	Color     *string
	ImageID   *uuid.UUID
	EndsAt    *time.Time
	Website   bool
	Screens   *OnScreens
	Kiosk     *OnKiosk
	App       *OnApp
}

// Input is a written announcement; StartsAt nil means now.
type Input struct {
	Content
	StartsAt *time.Time
}

// Reach counts the people who have the message in the app and have not dismissed it.
type Reach struct{ Recipients, Read int64 }

// Announcement is an announcement as the staff see it.
type Announcement struct {
	Content
	ID       uuid.UUID
	StartsAt time.Time
	// Reach is nil until it went to the app.
	Reach   *Reach
	CanEdit bool
	Version int64
}

func (c Content) places() []Place {
	places := make([]Place, 0, len(allPlaces))
	for place, on := range map[Place]bool{
		Website: c.Website, Screens: c.Screens != nil, Kiosk: c.Kiosk != nil, App: c.App != nil,
	} {
		if on {
			places = append(places, place)
		}
	}
	return places
}

// mayUse says whether the caller may put something on the place, or take it off.
func mayUse(principal authorization.Principal, place Place) bool {
	switch place {
	case Website:
		return principal.Has(authorization.WebsiteManage) && principal.Has(authorization.WebsitePublish)
	case Screens, Kiosk:
		return principal.Has(authorization.SignageOverride)
	default:
		return principal.Has(authorization.NotificationsSend)
	}
}

func maySee(principal authorization.Principal, place Place) bool {
	switch place {
	case Website:
		return principal.Has(authorization.WebsiteRead) || principal.Has(authorization.WebsiteManage)
	case Screens, Kiosk:
		return principal.Has(authorization.SignageRead) || principal.Has(authorization.SignageOverride)
	default:
		return principal.Has(authorization.NotificationsSend)
	}
}

func anyPlace(principal authorization.Principal, allowed func(authorization.Principal, Place) bool, places []Place) bool {
	for _, place := range places {
		if allowed(principal, place) {
			return true
		}
	}
	return false
}

// mayEdit says whether the caller may change an announcement that stands on the places: all of them have to be theirs.
func mayEdit(principal authorization.Principal, places []Place) bool {
	if len(places) == 0 {
		// An input without a place; it is refused, but only for who may announce something somewhere.
		return anyPlace(principal, mayUse, allPlaces)
	}
	for _, place := range places {
		if !mayUse(principal, place) {
			return false
		}
	}
	return true
}

const (
	// appSendsPerWindow bounds how many announcements one account may send to the app per appSendWindow.
	appSendsPerWindow = 10
	appSendWindow     = time.Hour
)

// Service implements the announcements. Every staff method checks the permission of each place it touches; mutations
// write their audit event in the same transaction.
type Service struct {
	pool     *pgxpool.Pool
	files    *files.Service
	calendar Calendar
	location *time.Location
	now      func() time.Time
	appSends *ratelimit.Limiter
}

// NewService builds the service. location is the time zone of the makerspace.
func NewService(pool *pgxpool.Pool, fileService *files.Service, calendar Calendar, location *time.Location) *Service {
	return &Service{
		pool: pool, files: fileService, calendar: calendar, location: location,
		now: func() time.Time { return time.Now().UTC() }, appSends: ratelimit.New(appSendsPerWindow, appSendWindow),
	}
}

func validation(format string, args ...any) error {
	return apperror.New(http.StatusUnprocessableEntity, "validation_failed", fmt.Sprintf(format, args...))
}

func databaseError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" && pgErr.ConstraintName == "announcements_image_id_fkey" {
		return validation("the chosen image does not exist")
	}
	return err
}

func encodeText(text *Text) []byte {
	if text == nil {
		return nil
	}
	encoded, err := json.Marshal(text)
	if err != nil {
		panic(err) // two plain strings always encode
	}
	return encoded
}

func decodeText(raw []byte) (*Text, error) {
	if raw == nil {
		return nil, nil
	}
	var text Text
	if err := json.Unmarshal(raw, &text); err != nil {
		return nil, fmt.Errorf("decode announcement text: %w", err)
	}
	return &text, nil
}

func pgTime(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: value.UTC(), Valid: true}
}

func fromPgTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	moment := value.Time.UTC()
	return &moment
}

func uuidTexts(values []uuid.UUID) []string {
	texts := make([]string, 0, len(values))
	for _, value := range values {
		texts = append(texts, value.String())
	}
	return texts
}

func parseIDs(values []string) ([]uuid.UUID, error) {
	parsed := make([]uuid.UUID, 0, len(values))
	for _, value := range values {
		id, err := uuid.Parse(value)
		if err != nil {
			return nil, err
		}
		parsed = append(parsed, id)
	}
	return parsed, nil
}

func fromRow(row announcementsdb.Announcement, displayIDs, roleIDs []uuid.UUID) (Announcement, error) {
	title, titleErr := decodeText(row.Title)
	text, textErr := decodeText(row.Body)
	label, labelErr := decodeText(row.LinkLabel)
	if err := errors.Join(titleErr, textErr, labelErr); err != nil {
		return Announcement{}, err
	}
	item := Announcement{
		ID: row.ID, StartsAt: row.StartsAt.UTC(), Version: row.Version,
		Content: Content{
			Title: *title, Text: text, LinkURL: row.LinkUrl, LinkLabel: label, Tone: row.Tone, Color: row.Color,
			ImageID: row.ImageID, EndsAt: fromPgTime(row.EndsAt), Website: row.OnWebsite,
		},
	}
	if row.OnScreens {
		item.Screens = &OnScreens{Style: row.ScreensStyle}
		if !row.AllDisplays {
			item.Screens.DisplayIDs = displayIDs
		}
	}
	if row.OnKiosk {
		item.Kiosk = &OnKiosk{Style: row.KioskStyle, MustTap: row.KioskMustTap}
	}
	if row.OnApp {
		item.App = &OnApp{Style: row.AppStyle, AllowLater: row.AppAllowLater, RoleIDs: roleIDs}
	}
	return item, nil
}

func (a Announcement) runs(now time.Time) bool {
	return !a.StartsAt.After(now) && (a.EndsAt == nil || a.EndsAt.After(now))
}

// Choice is something the form offers.
type Choice struct {
	ID   uuid.UUID
	Name string
}

// Overview is everything the page of the announcements shows.
type Overview struct {
	Items     []Announcement
	Sources   []Source
	Automatic []Automatic
	Displays  []Choice
	Roles     []Choice
	Places    []Place
}

func list(ctx context.Context, q *announcementsdb.Queries, id *uuid.UUID, principal authorization.Principal) ([]Announcement, error) {
	rows, err := q.ListAnnouncements(ctx, id)
	if err != nil {
		return nil, err
	}
	items := make([]Announcement, 0, len(rows))
	for _, row := range rows {
		displays, displaysErr := parseIDs(row.DisplayIds)
		roles, rolesErr := parseIDs(row.RoleIds)
		if err := errors.Join(displaysErr, rolesErr); err != nil {
			return nil, err
		}
		item, err := fromRow(row.Announcement, displays, roles)
		if err != nil {
			return nil, err
		}
		places := item.places()
		if len(places) == 0 {
			// Only drafts of former website notices stand nowhere.
			places = []Place{Website}
		}
		if !anyPlace(principal, maySee, places) {
			continue
		}
		item.CanEdit = mayEdit(principal, places)
		if row.Announcement.InboxNotificationID != nil {
			item.Reach = &Reach{Recipients: row.RecipientCount, Read: row.ReadCount}
		}
		if !maySee(principal, App) {
			item.Reach = nil
			if item.App != nil {
				item.App.RoleIDs = []uuid.UUID{}
			}
		}
		items = append(items, item)
	}
	return items, nil
}

// List returns the announcements the caller may see and what the form offers them.
func (s *Service) List(ctx context.Context, principal authorization.Principal) (Overview, error) {
	if !anyPlace(principal, maySee, allPlaces) {
		return Overview{}, apperror.PermissionDenied
	}
	q := announcementsdb.New(s.pool)
	result := Overview{Displays: []Choice{}, Roles: []Choice{}, Places: []Place{}}
	for _, place := range allPlaces {
		if mayUse(principal, place) {
			result.Places = append(result.Places, place)
		}
	}
	var err error
	if result.Items, err = list(ctx, q, nil, principal); err != nil {
		return Overview{}, err
	}
	if result.Sources, err = sources(ctx, q); err != nil {
		return Overview{}, err
	}
	if result.Automatic, err = s.upcoming(ctx, s.now().Add(listAhead), Breaks, Events); err != nil {
		return Overview{}, err
	}
	if maySee(principal, Screens) {
		displays, err := q.ListDisplayOptions(ctx)
		if err != nil {
			return Overview{}, err
		}
		for _, display := range displays {
			result.Displays = append(result.Displays, Choice(display))
		}
	}
	if mayUse(principal, App) && principal.Has(authorization.RolesRead) {
		roles, err := q.ListRoleOptions(ctx)
		if err != nil {
			return Overview{}, err
		}
		for _, role := range roles {
			result.Roles = append(result.Roles, Choice(role))
		}
	}
	return result, nil
}

func get(ctx context.Context, tx pgx.Tx, id uuid.UUID, principal authorization.Principal) (Announcement, error) {
	items, err := list(ctx, announcementsdb.New(tx), &id, principal)
	if err != nil {
		return Announcement{}, err
	}
	if len(items) == 0 {
		return Announcement{}, apperror.NotFound
	}
	return items[0], nil
}
