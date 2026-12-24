package website

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Notice is a banner with a short text beside it, on top of the news and on the home page. It is no post: it has no page
// and no cover image. The public website shows the published one whose time is now, the latest start first.
type Notice struct {
	ID                 uuid.UUID
	Title, Description Text
	LinkLabel          *Text
	LinkURL            *string
	ColorID            uuid.UUID
	BannerImageID      *uuid.UUID
	Published          bool
	StartsAt, EndsAt   time.Time
	Version            int64
}

// NoticeInput is the content of a notice; without ColorID a new one gets a random colour, an existing one keeps its own.
type NoticeInput struct {
	Title, Description Text
	LinkLabel          *Text
	LinkURL            *string
	ColorID            *uuid.UUID
	BannerImageID      *uuid.UUID
	Published          bool
	StartsAt, EndsAt   time.Time
}

func noticeFrom(row websitedb.WebsiteNotice) (Notice, error) {
	title, titleErr := decode[Text](row.Title)
	description, descriptionErr := decode[Text](row.Description)
	label, labelErr := decodeOptional(row.LinkLabel)
	return Notice{
		ID: row.ID, Title: title, Description: description, LinkLabel: label, LinkURL: row.LinkUrl, ColorID: row.ColorID,
		BannerImageID: row.BannerImageID, Published: row.Published, StartsAt: row.StartsAt.UTC(), EndsAt: row.EndsAt.UTC(),
		Version: row.Version,
	}, errors.Join(titleErr, descriptionErr, labelErr)
}

func (input *NoticeInput) clean() error {
	var err error
	if input.Title, err = cleanText(input.Title, "title", maxTitle, false); err != nil {
		return err
	}
	if input.Description, err = cleanText(input.Description, "description", maxDescription, true); err != nil {
		return err
	}
	if input.LinkLabel, input.LinkURL, err = cleanLink(input.LinkLabel, input.LinkURL); err != nil {
		return err
	}
	if !input.EndsAt.After(input.StartsAt) {
		return validation("the notice must end after it starts")
	}
	return nil
}

// ListNotices lists every notice, the latest start first.
func (s *Service) ListNotices(ctx context.Context, principal authorization.Principal) ([]Notice, error) {
	if err := requireRead(principal); err != nil {
		return nil, err
	}
	rows, err := websitedb.New(s.pool).ListWebsiteNotices(ctx)
	if err != nil {
		return nil, err
	}
	return mapRows(rows, noticeFrom)
}

// CreateNotice adds a notice; a published one needs the right to publish.
func (s *Service) CreateNotice(
	ctx context.Context,
	principal authorization.Principal,
	input NoticeInput,
	requestID *uuid.UUID,
) (Notice, error) {
	if err := requireManage(principal, input.Published); err != nil {
		return Notice{}, err
	}
	if err := input.clean(); err != nil {
		return Notice{}, err
	}
	id := ids.New()
	var result Notice
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		color := input.ColorID
		if color == nil {
			chosen, err := pickColor(ctx, q)
			if err != nil {
				return audit.Event{}, err
			}
			color = &chosen
		}
		row, err := q.CreateWebsiteNotice(ctx, websitedb.CreateWebsiteNoticeParams{
			ID: id, Title: encode(input.Title), Description: encode(input.Description),
			LinkLabel: encodeOptional(input.LinkLabel), LinkUrl: input.LinkURL, ColorID: *color,
			BannerImageID: input.BannerImageID, Published: input.Published, StartsAt: input.StartsAt, EndsAt: input.EndsAt,
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = noticeFrom(row)
		return auditEvent("website_notice.created", "website_notice", id, "title", "description", "published", "startsAt", "endsAt"), err
	})
	return result, err
}

func (s *Service) lockNotice(
	ctx context.Context,
	q *websitedb.Queries,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
) (websitedb.WebsiteNotice, error) {
	row, err := q.GetWebsiteNoticeForUpdate(ctx, id)
	if err != nil {
		return row, notFound(err)
	}
	if err := requireManage(principal, row.Published); err != nil {
		return row, err
	}
	if row.Version != expected {
		return row, apperror.StaleWrite
	}
	return row, nil
}

// UpdateNotice changes a notice; it needs the right to publish when it was or becomes published.
func (s *Service) UpdateNotice(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input NoticeInput,
	requestID *uuid.UUID,
) (Notice, error) {
	if err := requireManage(principal, input.Published); err != nil {
		return Notice{}, err
	}
	if err := input.clean(); err != nil {
		return Notice{}, err
	}
	var result Notice
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		current, err := s.lockNotice(ctx, q, principal, id, expected)
		if err != nil {
			return audit.Event{}, err
		}
		color := current.ColorID
		if input.ColorID != nil {
			color = *input.ColorID
		}
		row, err := q.UpdateWebsiteNotice(ctx, websitedb.UpdateWebsiteNoticeParams{
			ID: id, Title: encode(input.Title), Description: encode(input.Description),
			LinkLabel: encodeOptional(input.LinkLabel), LinkUrl: input.LinkURL, ColorID: color,
			BannerImageID: input.BannerImageID, Published: input.Published, StartsAt: input.StartsAt, EndsAt: input.EndsAt,
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = noticeFrom(row)
		return auditEvent(
			"website_notice.updated", "website_notice", id, "title", "description", "link", "banner", "published", "startsAt", "endsAt",
		), err
	})
	return result, err
}

// DeleteNotice removes a notice.
func (s *Service) DeleteNotice(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, false); err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		if _, err := s.lockNotice(ctx, q, principal, id, expected); err != nil {
			return audit.Event{}, err
		}
		return auditEvent("website_notice.deleted", "website_notice", id), q.DeleteWebsiteNotice(ctx, id)
	})
}
