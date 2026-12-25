package events

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// BannerPlace is where the website shows the drawing or image of an event.
type BannerPlace string

const (
	BannerPlaceOverview BannerPlace = "overview"
	BannerPlacePage     BannerPlace = "page"
)

// BannerInput is a drawing or an image attached to the event; neither means the default.
type BannerInput struct {
	Drawing     *string
	EventFileID *uuid.UUID
	// TextColor lets the image fill the head of the event's page, with the text on it in this colour. Without one the
	// image stands beside the text.
	TextColor *string
	// BackgroundColor fills a box behind that text.
	BackgroundColor *string
	ExpectedVersion int64
}

// SetBanner chooses what the website shows with an event in one place. Like the files it can be changed after the
// event is closed.
func (s *Service) SetBanner(
	ctx context.Context,
	principal authorization.Principal,
	eventID uuid.UUID,
	place BannerPlace,
	input BannerInput,
	requestID *uuid.UUID,
) (Event, error) {
	if !principal.Has(authorization.EventsManage) {
		return Event{}, apperror.PermissionDenied
	}
	if err := validateVersion(input.ExpectedVersion); err != nil {
		return Event{}, err
	}
	if place != BannerPlaceOverview && place != BannerPlacePage {
		return Event{}, apperror.Invalid("place is invalid")
	}
	if input.Drawing != nil && input.EventFileID != nil {
		return Event{}, apperror.Invalid("choose either a drawing or an image")
	}
	if input.TextColor != nil {
		if place != BannerPlacePage || input.EventFileID == nil {
			return Event{}, apperror.Invalid("a text colour needs an image on the event page")
		}
		color, err := validateEventColor(input.TextColor)
		if err != nil {
			return Event{}, err
		}
		input.TextColor = color
	}
	if input.BackgroundColor != nil {
		if input.TextColor == nil {
			return Event{}, apperror.Invalid("a background colour needs a text colour")
		}
		color, err := validateEventColor(input.BackgroundColor)
		if err != nil {
			return Event{}, err
		}
		input.BackgroundColor = color
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Event{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := eventsdb.New(tx)
	current, err := q.GetEventForUpdate(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, apperror.NotFound
	}
	if err != nil {
		return Event{}, err
	}
	if int64(current.Version) != input.ExpectedVersion {
		return Event{}, apperror.StaleWrite
	}
	ofPage := place == BannerPlacePage
	kept := uuid.Nil
	if input.EventFileID != nil {
		kept = *input.EventFileID
		file, err := q.GetEventFile(ctx, eventsdb.GetEventFileParams{ID: kept, EventID: eventID})
		if errors.Is(err, pgx.ErrNoRows) {
			return Event{}, apperror.Invalid("the image is not attached to this event")
		}
		if err != nil {
			return Event{}, err
		}
		if !isEventImageType(file.ContentType) {
			return Event{}, apperror.Invalid("a banner must be a JPEG, PNG, GIF, or WebP image")
		}
	}
	if err = q.ReleaseEventBanner(
		ctx,
		eventsdb.ReleaseEventBannerParams{OfPage: ofPage, EventID: eventID, ExcludedID: kept},
	); err != nil {
		return Event{}, err
	}
	if input.EventFileID != nil {
		if err = q.UseEventFileAsBanner(
			ctx,
			eventsdb.UseEventFileAsBannerParams{
				OfPage: ofPage, TextColor: input.TextColor, BackgroundColor: input.BackgroundColor, ID: kept, EventID: eventID,
			},
		); err != nil {
			return Event{}, databaseError(err)
		}
	}
	params := eventsdb.SetEventDrawingsParams{
		OverviewDrawing: current.OverviewDrawing, PageDrawing: current.PageDrawing,
		ID: eventID, ExpectedVersion: current.Version,
	}
	changed := "overviewBanner"
	if ofPage {
		params.PageDrawing, changed = input.Drawing, "pageBanner"
	} else {
		params.OverviewDrawing = input.Drawing
	}
	row, err := q.SetEventDrawings(ctx, params)
	if err != nil {
		return Event{}, databaseError(err)
	}
	actor := principal.AccountID
	if err = eventAudit(ctx, tx, &actor, "event.updated", "event", eventID, requestID, []string{changed}, nil); err != nil {
		return Event{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Event{}, err
	}
	return s.eventView(ctx, eventsdb.New(s.pool), row, principal.PersonID, time.Now().UTC())
}
