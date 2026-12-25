package website

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
)

const (
	placeDevice        = "device"
	placeMaterialGroup = "material_group"
)

// Place is a device or a section of the material page. The website describes its places itself and tells the app only
// which ones there are, so that staff can choose where a machine or a material type shows up.
type Place struct {
	Slug string
	Name Text
}

func listPlaces(ctx context.Context, q *websitedb.Queries, kind string) ([]Place, error) {
	rows, err := q.ListWebsitePlaces(ctx, kind)
	if err != nil {
		return nil, err
	}
	return mapRows(rows, func(row websitedb.WebsitePlace) (Place, error) {
		name, err := decode[Text](row.Name)
		return Place{Slug: row.Slug, Name: name}, err
	})
}

func cleanPlaces(places []Place) ([]Place, error) {
	cleaned := make([]Place, 0, len(places))
	seen := make(map[string]bool, len(places))
	for _, place := range places {
		if err := checkSlug(place.Slug); err != nil {
			return nil, err
		}
		if seen[place.Slug] {
			return nil, validation("%s is listed twice", place.Slug)
		}
		seen[place.Slug] = true
		name, err := cleanText(place.Name, "name", maxTitle, false)
		if err != nil {
			return nil, err
		}
		cleaned = append(cleaned, Place{Slug: place.Slug, Name: name})
	}
	return cleaned, nil
}

func samePlaces(a, b []Place) bool {
	return string(encode(a)) == string(encode(b))
}

// SetPlaces stores which devices and material groups the website has, in their order. The caller is the server of the
// website, authenticated by its key; there is no person behind the change. Choices for a place that is missing stay.
func (s *Service) SetPlaces(ctx context.Context, devices, groups []Place, requestID *uuid.UUID) error {
	devices, err := cleanPlaces(devices)
	if err != nil {
		return err
	}
	if groups, err = cleanPlaces(groups); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := websitedb.New(tx)
	if err := q.LockWebsitePlaces(ctx); err != nil {
		return err
	}
	currentDevices, err := listPlaces(ctx, q, placeDevice)
	if err != nil {
		return err
	}
	currentGroups, err := listPlaces(ctx, q, placeMaterialGroup)
	if err != nil {
		return err
	}
	// A website that starts again tells the same; that is no change to record.
	if samePlaces(currentDevices, devices) && samePlaces(currentGroups, groups) {
		return nil
	}
	if err := q.DeleteWebsitePlaces(ctx); err != nil {
		return err
	}
	for kind, places := range map[string][]Place{placeDevice: devices, placeMaterialGroup: groups} {
		for position, place := range places {
			if err := q.AddWebsitePlace(ctx, websitedb.AddWebsitePlaceParams{
				Kind: kind, Slug: place.Slug, Name: encode(place.Name), Position: int32(position),
			}); err != nil {
				return err
			}
		}
	}
	event := audit.Event{
		Action: "website_places.updated", ResourceType: "website_places", RequestID: requestID,
		ChangedFields: []string{"devices", "materialGroups"},
	}
	if err := audit.Write(ctx, tx, event); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
