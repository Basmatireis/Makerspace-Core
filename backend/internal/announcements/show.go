package announcements

import (
	"context"
	"encoding/hex"
	"errors"
	"slices"
	"time"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// toneColors are the backgrounds of the tones, as the player draws them (render.css).
var toneColors = map[string]string{"info": "#0043ce", "warning": "#f1c21b", "critical": "#da1e28", "neutral": "#393939"}

// automaticTone is how breaks and events look.
const automaticTone = "info"

func urgency(tone string) int {
	switch tone {
	case "critical":
		return 0
	case "warning":
		return 1
	default:
		return 2
	}
}

// live returns the written announcements a place shows now: urgent ones first, then the latest start.
func (s *Service) live(ctx context.Context, q *announcementsdb.Queries, place Place, display *uuid.UUID) ([]Announcement, error) {
	rows, err := q.ListLiveAnnouncements(ctx, announcementsdb.ListLiveAnnouncementsParams{
		Now: s.now(), Place: string(place), DisplayID: display,
	})
	if err != nil {
		return nil, err
	}
	items := make([]Announcement, 0, len(rows))
	for _, row := range rows {
		item, err := fromRow(row, nil, nil)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	slices.SortStableFunc(items, func(a, b Announcement) int { return urgency(a.Tone) - urgency(b.Tone) })
	return items, nil
}

// WebsiteNotice is the one announcement the public website shows.
type WebsiteNotice struct {
	Title     Text
	Text      *Text
	LinkURL   *string
	LinkLabel *Text
	Color     string
	ImageID   *uuid.UUID
	StartsAt  time.Time
	EndsAt    *time.Time
}

// ForWebsite returns what the website shows now: a critical or warning announcement, else another one, else an event, else
// a break. It returns nil when there is nothing.
func (s *Service) ForWebsite(ctx context.Context) (*WebsiteNotice, error) {
	q := announcementsdb.New(s.pool)
	items, err := s.live(ctx, q, Website, nil)
	if err != nil {
		return nil, err
	}
	if len(items) > 0 {
		item := items[0]
		notice := &WebsiteNotice{
			Title: item.Title, Text: item.Text, LinkURL: item.LinkURL, LinkLabel: item.LinkLabel, Color: toneColors[item.Tone],
			ImageID: item.ImageID, StartsAt: item.StartsAt, EndsAt: item.EndsAt,
		}
		if item.Color != nil {
			notice.Color = *item.Color
		}
		if notice.LinkURL != nil && notice.LinkLabel == nil {
			notice.LinkLabel = text("Mehr erfahren", "Find out more")
		}
		return notice, nil
	}
	automatic, err := s.running(ctx, q, Website)
	if err != nil || len(automatic) == 0 {
		return nil, err
	}
	item := automatic[0]
	return &WebsiteNotice{
		Title: item.Title, Text: item.Text, LinkURL: item.LinkURL, LinkLabel: item.LinkLabel, Color: toneColors[automaticTone],
		StartsAt: item.StartsAt, EndsAt: &item.EndsAt,
	}, nil
}

// ForDisplay returns what a signage display shows now besides its scenes; see signage.AnnouncementSource.
func (s *Service) ForDisplay(ctx context.Context, displayID uuid.UUID) ([]signage.LiveAnnouncement, error) {
	q := announcementsdb.New(s.pool)
	items, err := s.live(ctx, q, Screens, &displayID)
	if err != nil {
		return nil, err
	}
	var imageIDs []uuid.UUID
	for _, item := range items {
		if item.ImageID != nil {
			imageIDs = append(imageIDs, *item.ImageID)
		}
	}
	digests := map[uuid.UUID]string{}
	if len(imageIDs) > 0 {
		rows, err := q.ListImageDigests(ctx, uuidTexts(imageIDs))
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			digests[row.ID] = hex.EncodeToString(row.Sha256)
		}
	}
	shown := make([]signage.LiveAnnouncement, 0, len(items))
	for _, item := range items {
		entry := screenAnnouncement(item.ID, item.Title, item.Text, item.Tone, item.Screens.Style, item.StartsAt, item.EndsAt)
		if item.Color != nil {
			textColor, _ := signage.AnnouncementTextColor(*item.Color)
			entry.Color, entry.TextColor = item.Color, &textColor
		}
		if item.ImageID != nil && digests[*item.ImageID] != "" {
			entry.Image = &signage.AnnouncementImage{AssetID: *item.ImageID, SHA256: digests[*item.ImageID]}
		}
		shown = append(shown, entry)
	}
	automatic, err := s.running(ctx, q, Screens)
	if err != nil {
		return nil, err
	}
	for _, item := range automatic {
		shown = append(shown, screenAnnouncement(item.ID, item.Title, item.Text, automaticTone, "banner", item.StartsAt, &item.EndsAt))
	}
	return shown, nil
}

func screenAnnouncement(id uuid.UUID, title Text, body *Text, tone, style string, startsAt time.Time, endsAt *time.Time) signage.LiveAnnouncement {
	entry := signage.LiveAnnouncement{
		ID: id, ShowAs: style, Tone: signage.Tone(tone), Title: title.De, TitleEn: title.En, BodyFormat: signage.FormatPlain,
		StartsAt: startsAt, EndsAt: endsAt,
	}
	if body != nil {
		entry.Body, entry.BodyEn = body.De, body.En
	}
	return entry
}

// OpenDisplayImage opens the background image of an announcement the display shows now, when the checksum is the image's.
func (s *Service) OpenDisplayImage(ctx context.Context, displayID, imageID uuid.UUID, sha256 string) (signage.PlayerAssetFile, error) {
	q := announcementsdb.New(s.pool)
	items, err := s.live(ctx, q, Screens, &displayID)
	if err != nil {
		return signage.PlayerAssetFile{}, err
	}
	if !slices.ContainsFunc(items, func(item Announcement) bool { return item.ImageID != nil && *item.ImageID == imageID }) {
		return signage.PlayerAssetFile{}, apperror.NotFound
	}
	image, err := q.GetAnnouncementImage(ctx, imageID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && hex.EncodeToString(image.Sha256) != sha256) {
		return signage.PlayerAssetFile{}, apperror.NotFound
	}
	if err != nil {
		return signage.PlayerAssetFile{}, err
	}
	_, reader, err := s.files.Open(ctx, image.FileID)
	if err != nil {
		return signage.PlayerAssetFile{}, err
	}
	var width, height *int
	if image.Width != nil && image.Height != nil {
		w, h := int(*image.Width), int(*image.Height)
		width, height = &w, &h
	}
	return signage.PlayerAssetFile{
		Asset: signage.ManifestAsset{
			ID: image.ID, Kind: signage.AssetKindImage, Name: image.Name, ContentType: image.ContentType, SHA256: sha256,
			SizeBytes: image.SizeBytes, Width: width, Height: height,
		},
		Reader: reader,
	}, nil
}

// KioskNotice is what an entrance tablet shows: on its start screen or, with AfterCheckIn, to everybody who checks in.
type KioskNotice struct {
	ID           uuid.UUID
	Title, Body  string
	Level        string
	AfterCheckIn bool
	MustTap      bool
}

// ForKiosk returns what the entrance tablets show now.
func (s *Service) ForKiosk(ctx context.Context) ([]KioskNotice, error) {
	q := announcementsdb.New(s.pool)
	items, err := s.live(ctx, q, Kiosk, nil)
	if err != nil {
		return nil, err
	}
	notices := make([]KioskNotice, 0, len(items))
	for _, item := range items {
		title, body := both(item.Title, item.Text)
		notices = append(notices, KioskNotice{
			ID: item.ID, Title: title, Body: body, Level: string(levelOf(item.Tone)), AfterCheckIn: item.Kiosk.Style == "checkin",
			MustTap: item.Kiosk.MustTap,
		})
	}
	automatic, err := s.running(ctx, q, Kiosk)
	if err != nil {
		return nil, err
	}
	for _, item := range automatic {
		title, body := both(item.Title, item.Text)
		notices = append(notices, KioskNotice{ID: item.ID, Title: title, Body: body, Level: string(levelOf(automaticTone))})
	}
	return notices, nil
}
