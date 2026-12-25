package website

import (
	"context"
	"errors"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// PublicNotice is the current notice as the website gets it.
type PublicNotice struct {
	Notice
	Color  string
	Banner *Image
}

// PublicPost is a published post; Cover is its own or the default image of its colour.
type PublicPost struct {
	Post
	Color         string
	Banner, Cover *Image
}

// PublicMaterialItem is one entry of a material group.
type PublicMaterialItem struct {
	Name              Text
	Type              string
	Variant, ColorHex *string
	// TypeName and VariantName are the names for the website, else those of the inventory.
	TypeName    Text
	VariantName *Text
	Available   bool
}

// PublicMaterialGroup is a group with what there is in it.
type PublicMaterialGroup struct {
	Place
	Items []PublicMaterialItem
}

type looks struct {
	images map[uuid.UUID]*Image
	colors map[uuid.UUID]Color
}

func (l looks) image(id *uuid.UUID) *Image {
	if id == nil {
		return nil
	}
	return l.images[*id]
}

func loadLooks(ctx context.Context, q *websitedb.Queries) (looks, error) {
	images, err := listImages(ctx, q)
	if err != nil {
		return looks{}, err
	}
	colors, err := q.ListWebsiteColors(ctx)
	if err != nil {
		return looks{}, err
	}
	result := looks{images: make(map[uuid.UUID]*Image, len(images)), colors: make(map[uuid.UUID]Color, len(colors))}
	for index := range images {
		result.images[images[index].ID] = &images[index]
	}
	for _, row := range colors {
		result.colors[row.ID] = colorFrom(row)
	}
	return result, nil
}

func (l looks) post(post Post) PublicPost {
	color := l.colors[post.ColorID]
	cover := l.image(post.CoverImageID)
	if cover == nil {
		cover = l.image(color.DefaultImageID)
	}
	return PublicPost{Post: post, Color: color.Hex, Banner: l.image(post.BannerImageID), Cover: cover}
}

// PublicNews returns the current notice, if any, and the published posts, newest first, with their total number.
func (s *Service) PublicNews(ctx context.Context, limit, offset int) (*PublicNotice, []PublicPost, int64, error) {
	q, now := websitedb.New(s.pool), s.now()
	look, err := loadLooks(ctx, q)
	if err != nil {
		return nil, nil, 0, err
	}
	var notice *PublicNotice
	row, err := q.GetCurrentWebsiteNotice(ctx, now)
	switch {
	case err == nil:
		current, err := noticeFrom(row)
		if err != nil {
			return nil, nil, 0, err
		}
		notice = &PublicNotice{Notice: current, Color: look.colors[current.ColorID].Hex, Banner: look.image(current.BannerImageID)}
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, nil, 0, err
	}
	rows, err := q.ListPublicWebsitePosts(ctx, websitedb.ListPublicWebsitePostsParams{
		Now: now, PageLimit: int32(limit), PageOffset: int32(offset),
	})
	if err != nil {
		return nil, nil, 0, err
	}
	posts, err := mapRows(rows, func(row websitedb.WebsitePost) (PublicPost, error) {
		post, err := postFrom(row)
		return look.post(post), err
	})
	if err != nil {
		return nil, nil, 0, err
	}
	total, err := q.CountPublicWebsitePosts(ctx, now)
	return notice, posts, total, err
}

// PublicPost returns one published post by its address.
func (s *Service) PublicPost(ctx context.Context, slug string) (PublicPost, error) {
	q := websitedb.New(s.pool)
	row, err := q.GetPublicWebsitePost(ctx, websitedb.GetPublicWebsitePostParams{Slug: slug, Now: s.now()})
	if err != nil {
		return PublicPost{}, notFound(err)
	}
	post, err := postFrom(row)
	if err != nil {
		return PublicPost{}, err
	}
	look, err := loadLooks(ctx, q)
	return look.post(post), err
}

// PublicMaterial returns the groups of the website with their articles. Articles that look the same to a visitor (several
// manufacturers of one black PLA) are one entry, there while one of them is.
func (s *Service) PublicMaterial(ctx context.Context) ([]PublicMaterialGroup, error) {
	q := websitedb.New(s.pool)
	groups, err := listPlaces(ctx, q, placeMaterialGroup)
	if err != nil {
		return nil, err
	}
	rows, err := q.ListPublicWebsiteMaterials(ctx)
	if err != nil {
		return nil, err
	}
	articles, err := mapRows(rows, articleFrom)
	if err != nil {
		return nil, err
	}
	result := make([]PublicMaterialGroup, 0, len(groups))
	for _, group := range groups {
		result = append(result, PublicMaterialGroup{Place: group, Items: publicItems(group.Slug, articles)})
	}
	return result, nil
}

// publicArticle is an article of a type on the website. It carries no quantity, only whether there is any.
type publicArticle struct {
	Group, TypeName, Name                      string
	ColorName, ColorHex, Variant, Manufacturer *string
	Available                                  bool
	// ColorPublicName is the name of its colour on the website, PublicName its own, which counts without a colour.
	ColorPublicName, PublicName, TypePublicName, VariantPublicName *Text
}

func articleFrom(row websitedb.ListPublicWebsiteMaterialsRow) (publicArticle, error) {
	color, colorErr := decodeOptional(row.ColorPublicName)
	name, nameErr := decodeOptional(row.PublicName)
	typeName, typeErr := decodeOptional(row.TypePublicName)
	variantName, variantErr := decodeOptional(row.VariantPublicName)
	return publicArticle{
		Group: row.GroupSlug, TypeName: row.TypeName, Name: row.Name, ColorName: optional.Trimmed(row.ColorName),
		ColorHex: row.ColorHex, Variant: row.Variant, Manufacturer: row.Manufacturer, Available: row.Available,
		ColorPublicName: color, PublicName: name, TypePublicName: typeName, VariantPublicName: variantName,
	}, errors.Join(colorErr, nameErr, typeErr, variantErr)
}

// named is a name for the website. The app is English, so without an English name the one of the inventory stands in.
func named(name Text, inventory string) Text {
	if name.En == nil && inventory != "" {
		name.En = &inventory
	}
	return name
}

// publicName is the colour in its name for the website, else the colour of the inventory. An article without a colour
// has its name for the website, else the one in the inventory. The inventory puts the manufacturer into names it makes
// itself; such a name is replaced by the material type.
func publicName(article publicArticle) Text {
	maker := strings.ToLower(optional.Value(article.Manufacturer))
	switch {
	case article.ColorPublicName != nil:
		return named(*article.ColorPublicName, optional.Value(article.ColorName))
	case article.ColorName != nil:
		return Text{De: *article.ColorName}
	case article.PublicName != nil:
		return named(*article.PublicName, article.Name)
	case maker != "" && strings.Contains(strings.ToLower(article.Name), maker):
		return typeName(article)
	}
	return Text{De: article.Name}
}

func typeName(article publicArticle) Text {
	if article.TypePublicName != nil {
		return named(*article.TypePublicName, article.TypeName)
	}
	return Text{De: article.TypeName}
}

func variantName(article publicArticle) *Text {
	if article.VariantPublicName != nil {
		name := named(*article.VariantPublicName, optional.Value(article.Variant))
		return &name
	}
	if name := optional.Trimmed(article.Variant); name != nil {
		return &Text{De: *name}
	}
	return nil
}

func publicItems(group string, articles []publicArticle) []PublicMaterialItem {
	items := []PublicMaterialItem{}
	seen := map[string]int{}
	for _, article := range articles {
		if article.Group != group {
			continue
		}
		name := publicName(article)
		variant, hex := optional.Value(article.Variant), strings.ToLower(optional.Value(article.ColorHex))
		key := strings.Join([]string{article.TypeName, strings.ToLower(name.De), strings.ToLower(variant), hex}, "\x00")
		if index, found := seen[key]; found {
			items[index].Available = items[index].Available || article.Available
			continue
		}
		seen[key] = len(items)
		items = append(items, PublicMaterialItem{
			Name: name, Type: article.TypeName, Variant: optional.Trimmed(&variant), ColorHex: optional.Trimmed(&hex),
			TypeName: typeName(article), VariantName: variantName(article), Available: article.Available,
		})
	}
	return items
}
