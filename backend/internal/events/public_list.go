package events

import (
	"context"
	"time"

	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
)

// MaxPublicPageSize bounds one page of ListPublic.
const MaxPublicPageSize = 50

// PublicRegistrationState is whether people without an account can register for an event right now.
type PublicRegistrationState string

const (
	PublicRegistrationOpen PublicRegistrationState = "open"
	PublicRegistrationFull PublicRegistrationState = "full"
	// PublicRegistrationMembersOnly: every registration needs an account.
	PublicRegistrationMembersOnly PublicRegistrationState = "members_only"
	PublicRegistrationClosed      PublicRegistrationState = "closed"
)

// PublicRegistrationSummary sums up the listed registrations of an event.
type PublicRegistrationSummary struct {
	State PublicRegistrationState
	// FreePlaces counts the places of the registrations that are open; nil while none is or one has no limit.
	FreePlaces *int
}

// PublicListItem is a published event in the list of the website.
type PublicListItem struct {
	PublicID              string
	Title                 string
	Description, Location *string
	TitleEn               *string
	DescriptionEn         *string
	LocationEn            *string
	Color                 string
	// HasBanner is whether the overview shows an image; else it shows the drawing, or one of its choice for nil.
	HasBanner        bool
	Drawing          *string
	Status           EventStatus
	StartsAt, EndsAt time.Time
	// Registration is nil when nobody has to register.
	Registration *PublicRegistrationSummary
}

// ListPublic returns the published events that have not ended, earliest first, or the past ones, latest first, and
// whether there are more. Like the public page it names no helpers and no attendees.
func (s *Service) ListPublic(ctx context.Context, past bool, limit, offset int) ([]PublicListItem, bool, error) {
	if limit < 1 || limit > MaxPublicPageSize || offset < 0 {
		return nil, false, apperror.Invalid("limit must be between 1 and 50 and offset not negative")
	}
	q, now := eventsdb.New(s.pool), time.Now().UTC()
	rows, err := q.ListPublicEventPage(ctx, eventsdb.ListPublicEventPageParams{
		Past: past, Now: now, PageLimit: int32(limit + 1), PageOffset: int32(offset),
	})
	if err != nil {
		return nil, false, err
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	result := make([]PublicListItem, 0, len(rows))
	for _, row := range rows {
		event := row.Event
		registration, err := publicRegistration(ctx, q, event, now)
		if err != nil {
			return nil, false, err
		}
		hasBanner, err := q.EventOverviewBannerExists(ctx, event.ID)
		if err != nil {
			return nil, false, err
		}
		result = append(result, PublicListItem{
			PublicID:      event.PublicID,
			Title:         *event.PublicTitle,
			Description:   event.PublicDescription,
			Location:      event.PublicLocation,
			TitleEn:       event.PublicTitleEn,
			DescriptionEn: event.PublicDescriptionEn,
			LocationEn:    event.PublicLocationEn,
			Color:         displayColor(event.ID, event.Color),
			HasBanner:     hasBanner,
			Drawing:       event.OverviewDrawing,
			Status:        EventStatus(event.Status),
			StartsAt:      row.StartsAt.UTC(),
			EndsAt:        row.EndsAt.UTC(),
			Registration:  registration,
		})
	}
	return result, more, nil
}

func publicRegistration(
	ctx context.Context,
	q *eventsdb.Queries,
	event eventsdb.Event,
	now time.Time,
) (*PublicRegistrationSummary, error) {
	items, err := publicAttendance(ctx, q, event, now)
	if err != nil {
		return nil, err
	}
	listed := items[:0]
	for _, item := range items {
		shown, err := attendanceTargetListed(ctx, q, eventsdb.EventAttendance{
			EventID: event.ID, SessionID: item.SessionID, ShiftID: item.ShiftID,
		})
		if err != nil {
			return nil, err
		}
		if shown {
			listed = append(listed, item)
		}
	}
	return summarizeRegistrations(listed), nil
}

func summarizeRegistrations(items []PublicAttendance) *PublicRegistrationSummary {
	if len(items) == 0 {
		return nil
	}
	free, open, unlimited, full, public := 0, false, false, false, false
	for _, item := range items {
		if item.PublicSignup == PublicSignupNone {
			continue
		}
		public = true
		switch {
		case item.Open && item.FreePlaces == nil:
			open, unlimited = true, true
		case item.Open:
			open = true
			free += *item.FreePlaces
		case item.Full:
			full = true
		}
	}
	switch {
	case !public:
		return &PublicRegistrationSummary{State: PublicRegistrationMembersOnly}
	case open && unlimited:
		return &PublicRegistrationSummary{State: PublicRegistrationOpen}
	case open:
		return &PublicRegistrationSummary{State: PublicRegistrationOpen, FreePlaces: &free}
	case full:
		return &PublicRegistrationSummary{State: PublicRegistrationFull, FreePlaces: &free}
	}
	return &PublicRegistrationSummary{State: PublicRegistrationClosed}
}

// ComingEvent is what an event with a public page says about itself when it is announced.
type ComingEvent struct {
	ID                   uuid.UUID
	PublicID, Title      string
	TitleEn              *string
	Location, LocationEn *string
	StartsAt, EndsAt     time.Time
}

// ListComing returns the events of the website's list that have not ended, earliest first, without the cancelled ones.
func (s *Service) ListComing(ctx context.Context, now time.Time, limit int) ([]ComingEvent, error) {
	rows, err := eventsdb.New(s.pool).ListPublicEventPage(ctx, eventsdb.ListPublicEventPageParams{
		Past: false, Now: now, PageLimit: int32(limit), PageOffset: 0,
	})
	if err != nil {
		return nil, err
	}
	result := make([]ComingEvent, 0, len(rows))
	for _, row := range rows {
		event := row.Event
		if EventStatus(event.Status) == EventStatusCancelled {
			continue
		}
		result = append(result, ComingEvent{
			ID: event.ID, PublicID: event.PublicID, Title: *event.PublicTitle, TitleEn: event.PublicTitleEn,
			Location: event.PublicLocation, LocationEn: event.PublicLocationEn, StartsAt: row.StartsAt.UTC(), EndsAt: row.EndsAt.UTC(),
		})
	}
	return result, nil
}
