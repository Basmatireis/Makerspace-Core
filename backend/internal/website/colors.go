package website

import (
	"context"
	"errors"
	"math/rand/v2"
	"slices"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const maxColorName = 60

// Color is a banner colour; DefaultImageID is the cover of posts in this colour that have none of their own.
type Color struct {
	ID             uuid.UUID
	Name, Hex      string
	DefaultImageID *uuid.UUID
	Version        int64
}

// ColorInput is what can change on a colour.
type ColorInput struct {
	Name, Hex      string
	DefaultImageID *uuid.UUID
}

func colorFrom(row websitedb.WebsiteColor) Color {
	return Color{ID: row.ID, Name: row.Name, Hex: row.Hex, DefaultImageID: row.DefaultImageID, Version: row.Version}
}

func (input *ColorInput) clean() error {
	name, err := cleanLine(input.Name, "colour name", maxColorName, false)
	if err != nil {
		return err
	}
	if name == "" {
		return validation("the colour needs a name")
	}
	input.Name, input.Hex = name, strings.ToLower(input.Hex)
	return nil
}

// ListColors lists the banner colours in the order they were added.
func (s *Service) ListColors(ctx context.Context, principal authorization.Principal) ([]Color, error) {
	if err := requireRead(principal); err != nil {
		return nil, err
	}
	rows, err := websitedb.New(s.pool).ListWebsiteColors(ctx)
	if err != nil {
		return nil, err
	}
	colors := make([]Color, 0, len(rows))
	for _, row := range rows {
		colors = append(colors, colorFrom(row))
	}
	return colors, nil
}

// CreateColor adds a colour. Colours reach the public website through every post that uses them, so changing them needs
// the right to publish.
func (s *Service) CreateColor(
	ctx context.Context,
	principal authorization.Principal,
	input ColorInput,
	requestID *uuid.UUID,
) (Color, error) {
	if err := requireManage(principal, true); err != nil {
		return Color{}, err
	}
	if err := input.clean(); err != nil {
		return Color{}, err
	}
	id := ids.New()
	var result Color
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		if err := requireImages(ctx, q, input.DefaultImageID); err != nil {
			return audit.Event{}, err
		}
		row, err := q.CreateWebsiteColor(ctx, websitedb.CreateWebsiteColorParams{
			ID: id, Name: input.Name, Hex: input.Hex, DefaultImageID: input.DefaultImageID,
		})
		result = colorFrom(row)
		return auditEvent("website_color.created", "website_color", id, "name", "hex", "defaultImageId"), err
	})
	return result, err
}

// UpdateColor changes a colour, also on everything that already uses it.
func (s *Service) UpdateColor(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input ColorInput,
	requestID *uuid.UUID,
) (Color, error) {
	if err := requireManage(principal, true); err != nil {
		return Color{}, err
	}
	if err := input.clean(); err != nil {
		return Color{}, err
	}
	var result Color
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		if err := requireImages(ctx, q, input.DefaultImageID); err != nil {
			return audit.Event{}, err
		}
		row, err := q.UpdateWebsiteColor(ctx, websitedb.UpdateWebsiteColorParams{
			ID: id, ExpectedVersion: expected, Name: input.Name, Hex: input.Hex, DefaultImageID: input.DefaultImageID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			_, lookup := q.GetWebsiteColor(ctx, id)
			return audit.Event{}, staleOr(lookup)
		}
		result = colorFrom(row)
		return auditEvent("website_color.updated", "website_color", id, "name", "hex", "defaultImageId"), err
	})
	return result, err
}

// DeleteColor removes a colour nothing uses. One always stays, because every post needs one.
func (s *Service) DeleteColor(ctx context.Context, principal authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		colors, err := q.LockWebsiteColors(ctx)
		if err != nil {
			return audit.Event{}, err
		}
		if !slices.Contains(colors, id) {
			return audit.Event{}, apperror.NotFound
		}
		if len(colors) == 1 {
			return audit.Event{}, apperror.Conflicting("website_last_color", "The website needs at least one colour")
		}
		uses, err := q.ListWebsiteColorUses(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if len(uses) > 0 {
			references := make([]Reference, 0, len(uses))
			for _, use := range uses {
				references = append(references, Reference{Kind: use.Kind, ID: use.ID, Name: use.Name})
			}
			return audit.Event{}, inUse("The colour", references)
		}
		_, err = q.DeleteWebsiteColor(ctx, id)
		return auditEvent("website_color.deleted", "website_color", id), err
	})
}

// pickColor chooses a random colour other than the newest post's, so that neighbours differ.
func pickColor(ctx context.Context, q *websitedb.Queries) (uuid.UUID, error) {
	rows, err := q.ListWebsiteColors(ctx)
	if err != nil {
		return uuid.UUID{}, err
	}
	latest, err := q.LatestWebsiteColor(ctx)
	if err != nil {
		return uuid.UUID{}, err
	}
	choices := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		if len(rows) == 1 || !slices.Contains(latest, row.ID) {
			choices = append(choices, row.ID)
		}
	}
	if len(choices) == 0 {
		return uuid.UUID{}, validation("add a banner colour first")
	}
	return choices[rand.IntN(len(choices))], nil //nolint:gosec // a banner colour is no secret
}
