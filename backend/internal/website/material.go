package website

import (
	"context"
	"slices"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// MaterialType is a material type of the inventory and its place on the website.
type MaterialType struct {
	ID   uuid.UUID
	Name string
	// Group is the slug of its group on the website; nil keeps the type and its articles off it.
	Group *string
	// PublicName is the name on the website; without one it is the name in the inventory.
	PublicName *Text
	Variants   []MaterialVariant
}

// MaterialVariant is a variant of a material type (Matte, Silk …) with its name on the website.
type MaterialVariant struct {
	ID         uuid.UUID
	Name       string
	PublicName *Text
}

// VariantName is the name one variant gets on the website; nil goes back to the name in the inventory.
type VariantName struct {
	ID   uuid.UUID
	Name *Text
}

// ColorName is the name of a colour on the website, for every article that has the colour.
type ColorName struct {
	Color string
	Name  Text
}

// ArticleName is the name on the website of an article without a colour.
type ArticleName struct {
	ID   uuid.UUID
	Name Text
}

// Material is what the website shows of the inventory.
type Material struct {
	Groups   []Place
	Types    []MaterialType
	Colors   []ColorName
	Articles []ArticleName
}

// ReadMaterial lists the groups of the website, the material types and the names for the website.
func (s *Service) ReadMaterial(ctx context.Context, principal authorization.Principal) (Material, error) {
	if err := requireRead(principal); err != nil {
		return Material{}, err
	}
	q := websitedb.New(s.pool)
	var result Material
	var err error
	if result.Groups, err = listPlaces(ctx, q, placeMaterialGroup); err != nil {
		return Material{}, err
	}
	if result.Types, err = listMaterialTypes(ctx, q); err != nil {
		return Material{}, err
	}
	colors, err := q.ListWebsiteColorNames(ctx)
	if err != nil {
		return Material{}, err
	}
	if result.Colors, err = mapRows(colors, func(row websitedb.WebsiteColorName) (ColorName, error) {
		name, err := decode[Text](row.Name)
		return ColorName{Color: row.Color, Name: name}, err
	}); err != nil {
		return Material{}, err
	}
	articles, err := q.ListWebsiteArticleNames(ctx)
	if err != nil {
		return Material{}, err
	}
	result.Articles, err = mapRows(articles, func(row websitedb.WebsiteMaterial) (ArticleName, error) {
		name, err := decode[Text](row.Name)
		return ArticleName{ID: row.MaterialID, Name: name}, err
	})
	return result, err
}

func listMaterialTypes(ctx context.Context, q *websitedb.Queries) ([]MaterialType, error) {
	types, err := q.ListWebsiteMaterialTypes(ctx)
	if err != nil {
		return nil, err
	}
	variants, err := q.ListWebsiteMaterialVariants(ctx)
	if err != nil {
		return nil, err
	}
	variantsOf := map[uuid.UUID][]MaterialVariant{}
	for _, row := range variants {
		name, err := decodeOptional(row.PublicName)
		if err != nil {
			return nil, err
		}
		variant := MaterialVariant{ID: row.ID, Name: row.Name, PublicName: name}
		variantsOf[row.MaterialTypeID] = append(variantsOf[row.MaterialTypeID], variant)
	}
	return mapRows(types, func(row websitedb.ListWebsiteMaterialTypesRow) (MaterialType, error) {
		name, err := decodeOptional(row.PublicName)
		return MaterialType{
			ID: row.ID, Name: row.Name, Group: row.GroupSlug, PublicName: name, Variants: variantsOf[row.ID],
		}, err
	})
}

// SetMaterialType puts a material type with all its articles into a group of the website or, with a nil group, takes it
// off, and sets the names of the type and its variants there. Variants left out keep theirs. Every change to the material
// shows on the website at once and needs the right to publish.
func (s *Service) SetMaterialType(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	group *string,
	name *Text,
	variants []VariantName,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	name, err := cleanOptionalText(name, "name on the website", maxShort, false)
	if err != nil {
		return err
	}
	cleaned := make([]VariantName, 0, len(variants))
	for _, variant := range variants {
		text, err := cleanOptionalText(variant.Name, "name of the variant", maxShort, false)
		if err != nil {
			return err
		}
		cleaned = append(cleaned, VariantName{ID: variant.ID, Name: text})
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		found, err := q.WebsiteMaterialTypeExists(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if !found {
			return audit.Event{}, apperror.NotFound
		}
		if err := setTypeGroup(ctx, q, id, group); err != nil {
			return audit.Event{}, err
		}
		if err := setTypeName(ctx, q, id, name); err != nil {
			return audit.Event{}, err
		}
		if err := setVariantNames(ctx, q, id, cleaned); err != nil {
			return audit.Event{}, err
		}
		return auditEvent(
			"website_material_type.updated", "material_type", id, "websiteGroup", "websiteName", "websiteVariantNames",
		), nil
	})
}

func setTypeGroup(ctx context.Context, q *websitedb.Queries, id uuid.UUID, group *string) error {
	if group == nil {
		return q.DeleteWebsiteMaterialType(ctx, id)
	}
	allowed, err := q.WebsiteGroupIsAllowed(ctx, websitedb.WebsiteGroupIsAllowedParams{Slug: *group, MaterialTypeID: id})
	if err != nil {
		return err
	}
	if !allowed {
		return validation("the website has no such material group")
	}
	return q.PutWebsiteMaterialType(ctx, websitedb.PutWebsiteMaterialTypeParams{MaterialTypeID: id, GroupSlug: *group})
}

func setTypeName(ctx context.Context, q *websitedb.Queries, id uuid.UUID, name *Text) error {
	if name == nil {
		return q.DeleteWebsiteMaterialTypeName(ctx, id)
	}
	return q.PutWebsiteMaterialTypeName(ctx, websitedb.PutWebsiteMaterialTypeNameParams{MaterialTypeID: id, Name: encode(*name)})
}

func setVariantNames(ctx context.Context, q *websitedb.Queries, id uuid.UUID, variants []VariantName) error {
	own, err := q.ListWebsiteMaterialVariantIDs(ctx, id)
	if err != nil {
		return err
	}
	for _, variant := range variants {
		if !slices.Contains(own, variant.ID) {
			return validation("a variant does not belong to this material type")
		}
		if variant.Name == nil {
			err = q.DeleteWebsiteMaterialVariantName(ctx, variant.ID)
		} else {
			err = q.PutWebsiteMaterialVariantName(ctx, websitedb.PutWebsiteMaterialVariantNameParams{
				VariantID: variant.ID, Name: encode(*variant.Name),
			})
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// SetColorName sets the name of a colour on the website, for every article that has it. Nil goes back to the colour of
// the inventory.
func (s *Service) SetColorName(
	ctx context.Context,
	principal authorization.Principal,
	color string,
	name *Text,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	if strings.TrimSpace(color) == "" {
		return validation("the colour is missing")
	}
	name, err := cleanOptionalText(name, "colour on the website", maxShort, false)
	if err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		var err error
		if name == nil {
			err = q.DeleteWebsiteColorName(ctx, color)
		} else {
			err = q.PutWebsiteColorName(ctx, websitedb.PutWebsiteColorNameParams{Color: color, Name: encode(*name)})
		}
		return audit.Event{
			Action: "website_color_name.updated", ResourceType: "website_color_name", ChangedFields: []string{"name"},
		}, err
	})
}

// SetMaterialArticle sets the name on the website of an article without a colour. Nil goes back to the name in the
// inventory.
func (s *Service) SetMaterialArticle(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	name *Text,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	name, err := cleanOptionalText(name, "name on the website", maxShort, false)
	if err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		found, err := q.WebsiteMaterialExists(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if !found {
			return audit.Event{}, apperror.NotFound
		}
		if name == nil {
			err = q.DeleteWebsiteMaterial(ctx, id)
		} else {
			err = q.PutWebsiteMaterial(ctx, websitedb.PutWebsiteMaterialParams{MaterialID: id, Name: encode(*name)})
		}
		return auditEvent("website_material.updated", "material", id, "websiteName"), err
	})
}
