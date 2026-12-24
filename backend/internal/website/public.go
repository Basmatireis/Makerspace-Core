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
	Available         bool
}

// PublicMaterialGroup is a group with what there is in it.
type PublicMaterialGroup struct {
	MaterialGroup
	Items []PublicMaterialItem
}

// PublicDevice is a published device.
type PublicDevice struct {
	Device
	Image, SceneImage *Image
	MaterialGroup     *string
}

// LiveMachine names a machine whose live state the website may show, and the device it belongs to.
type LiveMachine struct {
	MachineID uuid.UUID
	Device    string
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

// PublicMaterial returns the groups with the shown articles. Articles that look the same to a visitor (several
// manufacturers of one black PLA) are one entry, there while one of them is.
func (s *Service) PublicMaterial(ctx context.Context) ([]PublicMaterialGroup, error) {
	q := websitedb.New(s.pool)
	rows, err := q.ListWebsiteMaterialGroups(ctx)
	if err != nil {
		return nil, err
	}
	groups, err := mapRows(rows, groupFrom)
	if err != nil {
		return nil, err
	}
	articleRows, err := q.ListWebsiteMaterials(ctx)
	if err != nil {
		return nil, err
	}
	articles, err := mapRows(articleRows, articleFrom)
	if err != nil {
		return nil, err
	}
	result := make([]PublicMaterialGroup, 0, len(groups))
	for _, group := range groups {
		result = append(result, PublicMaterialGroup{MaterialGroup: group, Items: publicItems(group.ID, articles)})
	}
	return result, nil
}

// publicName is the name chosen for the website, else the colour, else the name in the inventory. The inventory puts the
// manufacturer into names it makes itself; such a name is replaced by the material type.
func publicName(article MaterialArticle) Text {
	maker := strings.ToLower(optional.Value(article.Manufacturer))
	switch {
	case article.PublicName != nil:
		return *article.PublicName
	case article.ColorName != nil:
		return Text{De: *article.ColorName}
	case maker != "" && strings.Contains(strings.ToLower(article.Name), maker):
		return Text{De: article.TypeName}
	}
	return Text{De: article.Name}
}

func publicItems(groupID uuid.UUID, articles []MaterialArticle) []PublicMaterialItem {
	items := []PublicMaterialItem{}
	seen := map[string]int{}
	for _, article := range articles {
		if !article.Public || article.GroupID == nil || *article.GroupID != groupID {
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
			Available: article.Available,
		})
	}
	return items
}

// PublicDevices returns the published devices in their order.
func (s *Service) PublicDevices(ctx context.Context) ([]PublicDevice, error) {
	q := websitedb.New(s.pool)
	devices, err := listDevices(ctx, q, true)
	if err != nil {
		return nil, err
	}
	look, err := loadLooks(ctx, q)
	if err != nil {
		return nil, err
	}
	groups, err := q.ListWebsiteMaterialGroups(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]PublicDevice, 0, len(devices))
	for _, device := range devices {
		public := PublicDevice{Device: device, Image: look.image(device.ImageID), SceneImage: look.image(device.SceneImageID)}
		for _, group := range groups {
			if device.MaterialGroupID != nil && group.ID == *device.MaterialGroupID {
				public.MaterialGroup = &group.Slug
			}
		}
		result = append(result, public)
	}
	return result, nil
}

// PublicLiveMachines lists the machines whose state the website may show, in the order of their devices.
func (s *Service) PublicLiveMachines(ctx context.Context) ([]LiveMachine, error) {
	rows, err := websitedb.New(s.pool).ListWebsiteLiveMachines(ctx)
	if err != nil {
		return nil, err
	}
	machines := make([]LiveMachine, 0, len(rows))
	for _, row := range rows {
		machines = append(machines, LiveMachine{MachineID: row.MachineID, Device: row.Slug})
	}
	return machines, nil
}
