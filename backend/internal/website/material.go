package website

import (
	"context"
	"errors"
	"slices"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// MaterialGroup is a section of the material page.
type MaterialGroup struct {
	ID          uuid.UUID
	Slug        string
	Name        Text
	Description *Text
	Shape       string
	Position    int
	Version     int64
}

// MaterialGroupInput is the content of a group; without Slug a new one gets it from the name, an existing one keeps its own.
type MaterialGroupInput struct {
	Slug        *string
	Name        Text
	Description *Text
	Shape       string
	Position    int
}

// MaterialType is a material type of the inventory and its place on the website.
type MaterialType struct {
	ID      uuid.UUID
	Name    string
	GroupID *uuid.UUID
	ShowAll bool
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

// MaterialArticle is an article with its choices. It carries no quantity, only whether there is any.
type MaterialArticle struct {
	ID, MaterialTypeID                         uuid.UUID
	TypeName, Name                             string
	ColorName, ColorHex, Variant, Manufacturer *string
	Available                                  bool
	Shown                                      *bool
	PublicName, TypePublicName                 *Text
	VariantPublicName                          *Text
	GroupID                                    *uuid.UUID
	Public                                     bool
}

// Material is everything the material page of the website area needs.
type Material struct {
	Groups   []MaterialGroup
	Types    []MaterialType
	Articles []MaterialArticle
}

func groupFrom(row websitedb.WebsiteMaterialGroup) (MaterialGroup, error) {
	name, nameErr := decode[Text](row.Name)
	description, descriptionErr := decodeOptional(row.Description)
	return MaterialGroup{
		ID: row.ID, Slug: row.Slug, Name: name, Description: description, Shape: row.Shape, Position: int(row.Position),
		Version: row.Version,
	}, errors.Join(nameErr, descriptionErr)
}

func articleFrom(row websitedb.ListWebsiteMaterialsRow) (MaterialArticle, error) {
	name, nameErr := decodeOptional(row.PublicName)
	typeName, typeErr := decodeOptional(row.TypePublicName)
	variantName, variantErr := decodeOptional(row.VariantPublicName)
	return MaterialArticle{
		ID: row.ID, MaterialTypeID: row.MaterialTypeID, TypeName: row.TypeName, Name: row.Name, ColorName: row.ColorName,
		ColorHex: row.ColorHex, Variant: row.Variant, Manufacturer: row.Manufacturer, Available: row.Available,
		Shown: row.Shown, PublicName: name, TypePublicName: typeName, VariantPublicName: variantName, GroupID: row.GroupID,
		Public: row.Public,
	}, errors.Join(nameErr, typeErr, variantErr)
}

func (input *MaterialGroupInput) clean() error {
	var err error
	if input.Name, err = cleanText(input.Name, "group name", maxShort, false); err != nil {
		return err
	}
	if input.Description, err = cleanOptionalText(input.Description, "description", maxDescription, true); err != nil {
		return err
	}
	if input.Slug != nil {
		return checkSlug(*input.Slug)
	}
	return nil
}

// ReadMaterial lists the groups, the material types and the articles.
func (s *Service) ReadMaterial(ctx context.Context, principal authorization.Principal) (Material, error) {
	if err := requireRead(principal); err != nil {
		return Material{}, err
	}
	q := websitedb.New(s.pool)
	groups, err := q.ListWebsiteMaterialGroups(ctx)
	if err != nil {
		return Material{}, err
	}
	types, err := q.ListWebsiteMaterialTypes(ctx)
	if err != nil {
		return Material{}, err
	}
	variants, err := q.ListWebsiteMaterialVariants(ctx)
	if err != nil {
		return Material{}, err
	}
	articles, err := q.ListWebsiteMaterials(ctx)
	if err != nil {
		return Material{}, err
	}
	variantsOf := map[uuid.UUID][]MaterialVariant{}
	for _, row := range variants {
		name, err := decodeOptional(row.PublicName)
		if err != nil {
			return Material{}, err
		}
		variant := MaterialVariant{ID: row.ID, Name: row.Name, PublicName: name}
		variantsOf[row.MaterialTypeID] = append(variantsOf[row.MaterialTypeID], variant)
	}
	result := Material{Types: make([]MaterialType, 0, len(types))}
	for _, row := range types {
		name, err := decodeOptional(row.PublicName)
		if err != nil {
			return Material{}, err
		}
		result.Types = append(result.Types, MaterialType{
			ID: row.ID, Name: row.Name, GroupID: row.GroupID, ShowAll: row.ShowAll, PublicName: name, Variants: variantsOf[row.ID],
		})
	}
	if result.Groups, err = mapRows(groups, groupFrom); err != nil {
		return Material{}, err
	}
	result.Articles, err = mapRows(articles, articleFrom)
	return result, err
}

// CreateMaterialGroup adds a group. Every change to the material shows on the website at once and needs the right to publish.
func (s *Service) CreateMaterialGroup(
	ctx context.Context,
	principal authorization.Principal,
	input MaterialGroupInput,
	requestID *uuid.UUID,
) (MaterialGroup, error) {
	if err := requireManage(principal, true); err != nil {
		return MaterialGroup{}, err
	}
	if err := input.clean(); err != nil {
		return MaterialGroup{}, err
	}
	id := ids.New()
	var result MaterialGroup
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		slug := optional.Value(input.Slug)
		if input.Slug == nil {
			var err error
			if slug, err = freeSlug(ctx, q, "group", input.Name.De); err != nil {
				return audit.Event{}, err
			}
		}
		row, err := q.CreateWebsiteMaterialGroup(ctx, websitedb.CreateWebsiteMaterialGroupParams{
			ID: id, Slug: slug, Name: encode(input.Name), Description: encodeOptional(input.Description), Shape: input.Shape,
			Position: int32(input.Position),
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = groupFrom(row)
		return auditEvent("website_material_group.created", "website_material_group", id, "name", "description", "shape", "position"), err
	})
	return result, err
}

// UpdateMaterialGroup changes a group.
func (s *Service) UpdateMaterialGroup(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input MaterialGroupInput,
	requestID *uuid.UUID,
) (MaterialGroup, error) {
	if err := requireManage(principal, true); err != nil {
		return MaterialGroup{}, err
	}
	if err := input.clean(); err != nil {
		return MaterialGroup{}, err
	}
	var result MaterialGroup
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		current, err := q.GetWebsiteMaterialGroupForUpdate(ctx, id)
		if err != nil {
			return audit.Event{}, notFound(err)
		}
		if current.Version != expected {
			return audit.Event{}, apperror.StaleWrite
		}
		slug := current.Slug
		if input.Slug != nil {
			slug = *input.Slug
		}
		row, err := q.UpdateWebsiteMaterialGroup(ctx, websitedb.UpdateWebsiteMaterialGroupParams{
			ID: id, Slug: slug, Name: encode(input.Name), Description: encodeOptional(input.Description), Shape: input.Shape,
			Position: int32(input.Position),
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = groupFrom(row)
		return auditEvent(
			"website_material_group.updated", "website_material_group", id, "slug", "name", "description", "shape", "position",
		), err
	})
	return result, err
}

// DeleteMaterialGroup removes a group; its material types leave the website, the choices per article stay.
func (s *Service) DeleteMaterialGroup(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		deleted, err := websitedb.New(tx).DeleteWebsiteMaterialGroup(ctx, id)
		if err == nil && deleted == 0 {
			err = apperror.NotFound
		}
		return auditEvent("website_material_group.deleted", "website_material_group", id), err
	})
}

// SetMaterialType puts a material type into a group (showAll shows every article not hidden itself) or, with nil, takes it
// off the website.
func (s *Service) SetMaterialType(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	groupID *uuid.UUID,
	showAll bool,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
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
		if groupID == nil {
			err = q.DeleteWebsiteMaterialType(ctx, id)
		} else {
			err = q.PutWebsiteMaterialType(ctx, websitedb.PutWebsiteMaterialTypeParams{MaterialTypeID: id, GroupID: *groupID, ShowAll: showAll})
		}
		return auditEvent("website_material_type.updated", "material_type", id, "websiteGroupId", "websiteShowAll"), err
	})
}

// SetMaterialNames sets the names of a material type and its variants on the website. Variants left out keep theirs.
func (s *Service) SetMaterialNames(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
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
		if name == nil {
			err = q.DeleteWebsiteMaterialTypeName(ctx, id)
		} else {
			err = q.PutWebsiteMaterialTypeName(ctx, websitedb.PutWebsiteMaterialTypeNameParams{MaterialTypeID: id, Name: encode(*name)})
		}
		if err != nil {
			return audit.Event{}, err
		}
		own, err := q.ListWebsiteMaterialVariantIDs(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		for _, variant := range cleaned {
			if !slices.Contains(own, variant.ID) {
				return audit.Event{}, validation("a variant does not belong to this material type")
			}
			if variant.Name == nil {
				err = q.DeleteWebsiteMaterialVariantName(ctx, variant.ID)
			} else {
				err = q.PutWebsiteMaterialVariantName(ctx, websitedb.PutWebsiteMaterialVariantNameParams{
					VariantID: variant.ID, Name: encode(*variant.Name),
				})
			}
			if err != nil {
				return audit.Event{}, err
			}
		}
		return auditEvent("website_material_type.updated", "material_type", id, "websiteName", "websiteVariantNames"), nil
	})
}

// SetMaterialArticle shows or hides one article (nil follows its type) and sets the name the website uses.
func (s *Service) SetMaterialArticle(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	shown *bool,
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
		if shown == nil && name == nil {
			err = q.DeleteWebsiteMaterial(ctx, id)
		} else {
			err = q.PutWebsiteMaterial(ctx, websitedb.PutWebsiteMaterialParams{MaterialID: id, Shown: shown, Name: encodeOptional(name)})
		}
		return auditEvent("website_material.updated", "material", id, "websiteShown", "websiteName"), err
	})
}
