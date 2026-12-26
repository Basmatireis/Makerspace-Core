package website

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Post is a full contribution with its own page. PublishedAt nil is a draft, a future moment a planned post.
type Post struct {
	ID                          uuid.UUID
	Slug                        string
	Title, Summary, Body        Text
	LinkLabel                   *Text
	LinkURL                     *string
	ColorID                     uuid.UUID
	BannerImageID, CoverImageID *uuid.UUID
	// Pattern is what the website shows without a picture; nil leaves the choice to it.
	Pattern              *string
	PublishedAt          *time.Time
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

// PostInput is the editable content of a post. Without Slug or ColorID a new post gets them chosen, an existing one keeps
// its own.
type PostInput struct {
	Slug                        *string
	Title, Summary, Body        Text
	LinkLabel                   *Text
	LinkURL                     *string
	ColorID                     *uuid.UUID
	BannerImageID, CoverImageID *uuid.UUID
	// Pattern is what the website shows without a picture; nil leaves the choice to it.
	Pattern *string
}

func postFrom(row websitedb.WebsitePost) (Post, error) {
	title, titleErr := decode[Text](row.Title)
	summary, summaryErr := decode[Text](row.Summary)
	body, bodyErr := decode[Text](row.Body)
	label, labelErr := decodeOptional(row.LinkLabel)
	return Post{
		ID: row.ID, Slug: row.Slug, Title: title, Summary: summary, Body: body, LinkLabel: label, LinkURL: row.LinkUrl,
		ColorID: row.ColorID, BannerImageID: row.BannerImageID, CoverImageID: row.CoverImageID, Pattern: row.Pattern,
		PublishedAt: fromPgTime(row.PublishedAt), Version: row.Version,
		CreatedAt: row.CreatedAt.UTC(), UpdatedAt: row.UpdatedAt.UTC(),
	}, errors.Join(titleErr, summaryErr, bodyErr, labelErr)
}

func (input *PostInput) clean() error {
	var err error
	if input.Title, err = cleanText(input.Title, "title", maxTitle, false); err != nil {
		return err
	}
	if input.Summary, err = cleanText(input.Summary, "short text", maxSummary, false); err != nil {
		return err
	}
	if input.Body, err = cleanText(input.Body, "text", maxBody, true); err != nil {
		return err
	}
	if input.LinkLabel, input.LinkURL, err = cleanLink(input.LinkLabel, input.LinkURL); err != nil {
		return err
	}
	if input.Slug != nil {
		return checkSlug(*input.Slug)
	}
	return nil
}

// freeSlug makes an address from a title and numbers it when it is taken.
func freeSlug(ctx context.Context, q *websitedb.Queries, title string) (string, error) {
	base := slugify(title, "post")
	taken, err := q.ListTakenWebsiteSlugs(ctx, base)
	if err != nil {
		return "", err
	}
	slug := base
	for number := 2; slices.Contains(taken, slug); number++ {
		slug = fmt.Sprintf("%s-%d", base, number)
	}
	return slug, nil
}

// ListPosts lists every post, drafts first.
func (s *Service) ListPosts(ctx context.Context, principal authorization.Principal) ([]Post, error) {
	if err := requireRead(principal); err != nil {
		return nil, err
	}
	rows, err := websitedb.New(s.pool).ListWebsitePosts(ctx)
	if err != nil {
		return nil, err
	}
	return mapRows(rows, postFrom)
}

// GetPost reads one post.
func (s *Service) GetPost(ctx context.Context, principal authorization.Principal, id uuid.UUID) (Post, error) {
	if err := requireRead(principal); err != nil {
		return Post{}, err
	}
	row, err := websitedb.New(s.pool).GetWebsitePost(ctx, id)
	if err != nil {
		return Post{}, notFound(err)
	}
	return postFrom(row)
}

// CreatePost creates a draft.
func (s *Service) CreatePost(
	ctx context.Context,
	principal authorization.Principal,
	input PostInput,
	requestID *uuid.UUID,
) (Post, error) {
	if err := requireManage(principal, false); err != nil {
		return Post{}, err
	}
	if err := input.clean(); err != nil {
		return Post{}, err
	}
	id := ids.New()
	var result Post
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		slug, color, err := slugAndColor(ctx, q, input.Title.De, input.Slug, input.ColorID)
		if err != nil {
			return audit.Event{}, err
		}
		if err := requireImages(ctx, q, input.BannerImageID, input.CoverImageID); err != nil {
			return audit.Event{}, err
		}
		row, err := q.CreateWebsitePost(ctx, websitedb.CreateWebsitePostParams{
			ID: id, Slug: slug, Title: encode(input.Title), Summary: encode(input.Summary), Body: encode(input.Body),
			LinkLabel: encodeOptional(input.LinkLabel), LinkUrl: input.LinkURL, ColorID: color,
			BannerImageID: input.BannerImageID, CoverImageID: input.CoverImageID, Pattern: input.Pattern,
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = postFrom(row)
		return auditEvent("website_post.created", "website_post", id, "title", "summary", "body"), err
	})
	return result, err
}

func slugAndColor(
	ctx context.Context,
	q *websitedb.Queries,
	title string,
	slug *string,
	color *uuid.UUID,
) (string, uuid.UUID, error) {
	var err error
	chosenSlug := optional.Value(slug)
	if slug == nil {
		if chosenSlug, err = freeSlug(ctx, q, title); err != nil {
			return "", uuid.UUID{}, err
		}
	}
	if color != nil {
		return chosenSlug, *color, nil
	}
	chosenColor, err := pickColor(ctx, q)
	return chosenSlug, chosenColor, err
}

// lockPost reads a post for a change and checks the version and the rights the change needs.
func (s *Service) lockPost(
	ctx context.Context,
	q *websitedb.Queries,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
) (websitedb.WebsitePost, error) {
	row, err := q.GetWebsitePostForUpdate(ctx, id)
	if err != nil {
		return row, notFound(err)
	}
	// A planned post counts as public: it appears without anybody looking at it again.
	if err := requireManage(principal, row.PublishedAt.Valid); err != nil {
		return row, err
	}
	if row.Version != expected {
		return row, apperror.StaleWrite
	}
	return row, nil
}

// UpdatePost changes the content of a post.
func (s *Service) UpdatePost(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input PostInput,
	requestID *uuid.UUID,
) (Post, error) {
	if err := requireManage(principal, false); err != nil {
		return Post{}, err
	}
	if err := input.clean(); err != nil {
		return Post{}, err
	}
	var result Post
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		current, err := s.lockPost(ctx, q, principal, id, expected)
		if err != nil {
			return audit.Event{}, err
		}
		slug, color := current.Slug, current.ColorID
		if input.Slug != nil {
			slug = *input.Slug
		}
		if input.ColorID != nil {
			color = *input.ColorID
		}
		if err := requireImages(ctx, q, input.BannerImageID, input.CoverImageID); err != nil {
			return audit.Event{}, err
		}
		row, err := q.UpdateWebsitePost(ctx, websitedb.UpdateWebsitePostParams{
			ID: id, Slug: slug, Title: encode(input.Title), Summary: encode(input.Summary), Body: encode(input.Body),
			LinkLabel: encodeOptional(input.LinkLabel), LinkUrl: input.LinkURL, ColorID: color,
			BannerImageID: input.BannerImageID, CoverImageID: input.CoverImageID, Pattern: input.Pattern,
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = postFrom(row)
		return auditEvent("website_post.updated", "website_post", id, "slug", "title", "summary", "body", "link", "banner", "cover", "pattern"), err
	})
	return result, err
}

// SetPostPublication publishes, plans (future moment) or withdraws (nil) a post.
func (s *Service) SetPostPublication(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	publishedAt *time.Time,
	requestID *uuid.UUID,
) (Post, error) {
	if err := requireManage(principal, true); err != nil {
		return Post{}, err
	}
	var result Post
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		current, err := q.GetWebsitePostForUpdate(ctx, id)
		if err != nil {
			return audit.Event{}, notFound(err)
		}
		if current.Version != expected {
			return audit.Event{}, apperror.StaleWrite
		}
		row, err := q.SetWebsitePostPublication(ctx, websitedb.SetWebsitePostPublicationParams{ID: id, PublishedAt: pgTime(publishedAt)})
		if err != nil {
			return audit.Event{}, err
		}
		action := "website_post.published"
		if publishedAt == nil {
			action = "website_post.withdrawn"
		}
		result, err = postFrom(row)
		return auditEvent(action, "website_post", id, "publishedAt"), err
	})
	return result, err
}

// DeletePost removes a post for good.
func (s *Service) DeletePost(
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
		if _, err := s.lockPost(ctx, q, principal, id, expected); err != nil {
			return audit.Event{}, err
		}
		return auditEvent("website_post.deleted", "website_post", id), q.DeleteWebsitePost(ctx, id)
	})
}

// mapRows converts rows, stopping at the first that cannot be read.
func mapRows[Row, Item any](rows []Row, convert func(Row) (Item, error)) ([]Item, error) {
	items := make([]Item, 0, len(rows))
	for _, row := range rows {
		item, err := convert(row)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, nil
}
