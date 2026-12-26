package announcements

import (
	"context"
	"errors"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"time"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/inbox"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Length limits, in characters; the title has to fit the app and the entrance tablet.
const (
	maxTitle     = inbox.MaxTitleLength
	maxText      = inbox.MaxBodyLength
	maxLinkLabel = 100
	maxChoices   = 100
)

func distinct(values []uuid.UUID) []uuid.UUID {
	sorted := slices.Clone(values)
	slices.SortFunc(sorted, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	return slices.Compact(sorted)
}

// cleanLink checks where a link leads. A path means the website on the website and the app in the app, so an announcement
// on both needs a full address.
func cleanLink(link *string, onWebsite, onApp bool) (*string, error) {
	if link == nil || strings.TrimSpace(*link) == "" {
		return nil, nil
	}
	target := strings.TrimSpace(*link)
	if address, mail := strings.CutPrefix(target, "mailto:"); mail {
		if onApp || !strings.Contains(address, "@") || len(target) > inbox.MaxLinkLength || strings.ContainsAny(target, " \t\r\n") {
			return nil, validation("the link must start with https://")
		}
		return &target, nil
	}
	clean, err := inbox.CleanLink(&target)
	if err != nil {
		return nil, validation("the link must be an https:// address")
	}
	if strings.HasPrefix(*clean, "/") && onWebsite && onApp {
		return nil, validation("a link for the website and the app must be a full https:// address")
	}
	return clean, nil
}

// clean checks an input and returns it with its start.
func (input Input) clean(now time.Time) (Content, time.Time, error) {
	content := input.Content
	startsAt := now
	if input.StartsAt != nil {
		startsAt = input.StartsAt.UTC()
	}
	fail := func(err error) (Content, time.Time, error) { return Content{}, time.Time{}, err }
	if len(content.places()) == 0 {
		return fail(validation("choose at least one place"))
	}
	if !content.Website && content.Screens == nil {
		content.Color, content.ImageID = nil, nil
	}
	var err error
	if content.Title, err = website.CleanText(content.Title, "title", maxTitle, false); err != nil {
		return fail(err)
	}
	if content.Text, err = website.CleanOptionalText(content.Text, "text", maxText, true); err != nil {
		return fail(err)
	}
	if content.LinkURL, err = cleanLink(content.LinkURL, content.Website, content.App != nil); err != nil {
		return fail(err)
	}
	if content.LinkLabel, err = website.CleanOptionalText(content.LinkLabel, "button text", maxLinkLabel, false); err != nil {
		return fail(err)
	}
	if content.LinkURL == nil {
		content.LinkLabel = nil
	}
	if content.Color != nil {
		color, ok := signage.NormalizeColor(*content.Color)
		if !ok {
			return fail(validation("color must be a colour as #rrggbb"))
		}
		if _, readable := signage.AnnouncementTextColor(color); !readable {
			return fail(apperror.New(
				http.StatusUnprocessableEntity, "announcement_color_contrast",
				"Neither white nor dark text is readable on this colour; choose a lighter or darker one",
			))
		}
		content.Color = &color
	}
	if screens := content.Screens; screens != nil && screens.DisplayIDs != nil {
		chosen := distinct(screens.DisplayIDs)
		if len(chosen) == 0 || len(chosen) > maxChoices {
			return fail(validation("choose between 1 and %d screens, or all of them", maxChoices))
		}
		content.Screens = &OnScreens{Style: screens.Style, DisplayIDs: chosen}
	}
	if app := content.App; app != nil {
		chosen := distinct(app.RoleIDs)
		if len(chosen) == 0 || len(chosen) > maxChoices {
			return fail(validation("choose between 1 and %d roles", maxChoices))
		}
		content.App = &OnApp{Style: app.Style, AllowLater: app.AllowLater, RoleIDs: chosen}
		// The app keeps no message longer, so an announcement for the app alone is over by then.
		latest := startsAt.Add(inbox.Retention)
		if len(content.places()) == 1 && (content.EndsAt == nil || content.EndsAt.After(latest)) {
			content.EndsAt = &latest
		}
	}
	if content.EndsAt != nil && !content.EndsAt.After(startsAt) {
		return fail(validation("the end must be after the start"))
	}
	return content, startsAt, nil
}

// params fits InsertAnnouncement and UpdateAnnouncement, which take the same columns.
func params(id uuid.UUID, content Content, startsAt time.Time) announcementsdb.InsertAnnouncementParams {
	values := announcementsdb.InsertAnnouncementParams{
		ID: id, Title: encodeText(&content.Title), Body: encodeText(content.Text), LinkLabel: encodeText(content.LinkLabel),
		LinkUrl: content.LinkURL, Tone: content.Tone, Color: content.Color, ImageID: content.ImageID, StartsAt: startsAt,
		EndsAt: pgTime(content.EndsAt), OnWebsite: content.Website, AllDisplays: true,
		ScreensStyle: "banner", KioskStyle: "start", AppStyle: string(inbox.AppearanceBell),
	}
	if screens := content.Screens; screens != nil {
		values.OnScreens, values.ScreensStyle, values.AllDisplays = true, screens.Style, screens.DisplayIDs == nil
	}
	if kiosk := content.Kiosk; kiosk != nil {
		values.OnKiosk, values.KioskStyle, values.KioskMustTap = true, kiosk.Style, kiosk.MustTap && kiosk.Style == "checkin"
	}
	if app := content.App; app != nil {
		values.OnApp, values.AppStyle = true, app.Style
		pinned := app.Style == string(inbox.AppearanceBanner) || app.Style == string(inbox.AppearanceDialog)
		values.AppAllowLater = app.AllowLater && pinned
	}
	return values
}

func writeChoices(ctx context.Context, q *announcementsdb.Queries, id uuid.UUID, content Content) error {
	if content.ImageID != nil { // the media library also holds videos and fonts
		if _, err := q.GetAnnouncementImage(ctx, *content.ImageID); errors.Is(err, pgx.ErrNoRows) {
			return validation("the chosen image does not exist")
		} else if err != nil {
			return err
		}
	}
	if err := q.DeleteAnnouncementDisplays(ctx, id); err != nil {
		return err
	}
	if err := q.DeleteAnnouncementRoles(ctx, id); err != nil {
		return err
	}
	if content.Screens != nil && content.Screens.DisplayIDs != nil {
		wanted := content.Screens.DisplayIDs
		found, err := q.InsertAnnouncementDisplays(ctx, announcementsdb.InsertAnnouncementDisplaysParams{
			ID: id, DisplayIds: uuidTexts(wanted),
		})
		if err != nil {
			return err
		}
		if found != int64(len(wanted)) {
			return apperror.New(http.StatusUnprocessableEntity, "unknown_display", "At least one of the chosen screens does not exist.")
		}
	}
	if content.App != nil {
		wanted := content.App.RoleIDs
		found, err := q.InsertAnnouncementRoles(ctx, announcementsdb.InsertAnnouncementRolesParams{ID: id, RoleIds: uuidTexts(wanted)})
		if err != nil {
			return err
		}
		if found != int64(len(wanted)) {
			return apperror.New(http.StatusUnprocessableEntity, "unknown_role", "At least one of the chosen roles does not exist.")
		}
	}
	return nil
}

// change runs a mutation with its audit event in one transaction and returns the announcement afterwards.
func (s *Service) change(
	ctx context.Context,
	principal authorization.Principal,
	requestID *uuid.UUID,
	id uuid.UUID,
	action string,
	run func(tx pgx.Tx) ([]string, error),
) (Announcement, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Announcement{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	fields, err := run(tx)
	if err != nil {
		return Announcement{}, databaseError(err)
	}
	actor := principal.AccountID
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor, Action: action, ResourceType: "announcement", ResourceID: &id, RequestID: requestID,
		ChangedFields: fields,
	}); err != nil {
		return Announcement{}, err
	}
	item, err := get(ctx, tx, id, principal)
	if err != nil && action != actionDeleted {
		return Announcement{}, err
	}
	return item, tx.Commit(ctx)
}

const actionDeleted = "announcement.deleted"

// changedFields names what differs between two versions of an announcement, for the audit log.
func changedFields(before, after Content, beforeStart, afterStart time.Time) []string {
	fields := []string{}
	for _, field := range []struct {
		name string
		same bool
	}{
		{"title", reflect.DeepEqual(before.Title, after.Title)},
		{"text", reflect.DeepEqual(before.Text, after.Text)},
		{"link", reflect.DeepEqual(before.LinkURL, after.LinkURL) && reflect.DeepEqual(before.LinkLabel, after.LinkLabel)},
		{"look", before.Tone == after.Tone && reflect.DeepEqual(before.Color, after.Color) && reflect.DeepEqual(before.ImageID, after.ImageID)},
		{"startsAt", beforeStart.Equal(afterStart)},
		{"endsAt", before.EndsAt == nil && after.EndsAt == nil ||
			before.EndsAt != nil && after.EndsAt != nil && before.EndsAt.Equal(*after.EndsAt)},
		{"website", before.Website == after.Website},
		{"screens", reflect.DeepEqual(before.Screens, after.Screens)},
		{"kiosk", reflect.DeepEqual(before.Kiosk, after.Kiosk)},
		{"app", reflect.DeepEqual(before.App, after.App)},
	} {
		if !field.same {
			fields = append(fields, field.name)
		}
	}
	return fields
}

// Create writes an announcement. In the app it goes out at once when it starts now.
func (s *Service) Create(ctx context.Context, principal authorization.Principal, input Input, requestID *uuid.UUID) (Announcement, error) {
	if !mayEdit(principal, input.places()) {
		return Announcement{}, apperror.PermissionDenied
	}
	now := s.now()
	content, startsAt, err := input.clean(now)
	if err != nil {
		return Announcement{}, err
	}
	if content.EndsAt != nil && !content.EndsAt.After(now) {
		return Announcement{}, validation("the end must be in the future")
	}
	id := ids.New()
	return s.change(ctx, principal, requestID, id, "announcement.created", func(tx pgx.Tx) ([]string, error) {
		q := announcementsdb.New(tx)
		if err := q.InsertAnnouncement(ctx, params(id, content, startsAt)); err != nil {
			return nil, err
		}
		if err := writeChoices(ctx, q, id, content); err != nil {
			return nil, err
		}
		return changedFields(Content{}, content, time.Time{}, startsAt), s.syncApp(ctx, tx, id, content, startsAt, &principal.AccountID, nil)
	})
}

// lock reads an announcement for a change and checks the version and the right to change it.
func lock(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
) (Announcement, error) {
	q := announcementsdb.New(tx)
	if _, err := q.LockAnnouncement(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return Announcement{}, apperror.NotFound
	} else if err != nil {
		return Announcement{}, err
	}
	// Not found for who may not see it, forbidden for who may see but not change it.
	current, err := get(ctx, tx, id, principal)
	if err != nil {
		return Announcement{}, err
	}
	if !current.CanEdit {
		return Announcement{}, apperror.PermissionDenied
	}
	if current.Version != expected {
		return Announcement{}, apperror.StaleWrite
	}
	return current, nil
}

// Update changes an announcement; the caller needs every place it stood on and every place it gets.
func (s *Service) Update(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input Input,
	requestID *uuid.UUID,
) (Announcement, error) {
	if !mayEdit(principal, input.places()) {
		return Announcement{}, apperror.PermissionDenied
	}
	content, startsAt, err := input.clean(s.now())
	if err != nil {
		return Announcement{}, err
	}
	return s.change(ctx, principal, requestID, id, "announcement.updated", func(tx pgx.Tx) ([]string, error) {
		current, err := lock(ctx, tx, principal, id, expected)
		if err != nil {
			return nil, err
		}
		q := announcementsdb.New(tx)
		if err := q.UpdateAnnouncement(ctx, announcementsdb.UpdateAnnouncementParams(params(id, content, startsAt))); err != nil {
			return nil, err
		}
		if err := writeChoices(ctx, q, id, content); err != nil {
			return nil, err
		}
		if current.App != nil {
			current.App.RoleIDs = distinct(current.App.RoleIDs)
		}
		if current.Screens != nil && current.Screens.DisplayIDs != nil {
			current.Screens.DisplayIDs = distinct(current.Screens.DisplayIDs)
		}
		return changedFields(current.Content, content, current.StartsAt, startsAt),
			s.syncApp(ctx, tx, id, content, startsAt, &principal.AccountID, current.App)
	})
}

// Stop ends a running announcement now.
func (s *Service) Stop(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (Announcement, error) {
	return s.change(ctx, principal, requestID, id, "announcement.stopped", func(tx pgx.Tx) ([]string, error) {
		current, err := lock(ctx, tx, principal, id, expected)
		if err != nil {
			return nil, err
		}
		now := s.now()
		if !current.runs(now) || !now.After(current.StartsAt) {
			return nil, validation("the announcement is not running")
		}
		if err := announcementsdb.New(tx).StopAnnouncement(ctx, announcementsdb.StopAnnouncementParams{ID: id, Now: pgTime(&now)}); err != nil {
			return nil, err
		}
		current.EndsAt = &now
		return []string{"endsAt"}, s.syncApp(ctx, tx, id, current.Content, current.StartsAt, &principal.AccountID, current.App)
	})
}

// Delete removes an announcement from everywhere.
func (s *Service) Delete(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) error {
	_, err := s.change(ctx, principal, requestID, id, actionDeleted, func(tx pgx.Tx) ([]string, error) {
		if _, err := lock(ctx, tx, principal, id, expected); err != nil {
			return nil, err
		}
		q := announcementsdb.New(tx)
		row, err := q.LockAnnouncement(ctx, id)
		if err != nil {
			return nil, err
		}
		if row.InboxNotificationID != nil {
			if err := inbox.RetractMessage(ctx, tx, *row.InboxNotificationID); err != nil {
				return nil, err
			}
		}
		return nil, q.DeleteAnnouncement(ctx, id)
	})
	return err
}
