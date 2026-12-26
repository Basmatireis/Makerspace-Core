package website

import (
	"bytes"
	"context"
	"encoding/hex"
	"io"
	"maps"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/imagemeta"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
)

// Image is a picture of the media library as the website shows it; the media module owns it.
type Image struct {
	ID                                     uuid.UUID
	Name                                   string
	Width, Height                          int
	ContentType                            string
	SizeBytes                              int64
	SHA256                                 string
	Alt                                    *Text
	Credit, CreditURL, License, LicenseURL *string
	Version                                int64
	CreatedAt                              time.Time
}

// OpenedImage is an image with an open reader over its bytes.
type OpenedImage struct {
	Image  Image
	Reader io.ReadCloser
}

// pixels reads a size; the media library knows it of every image.
func pixels(value *int32) int {
	if value == nil {
		return 0
	}
	return int(*value)
}

func imageFrom(row websitedb.GetWebsiteImageRow) (Image, error) {
	alt, err := decodeOptional(row.Alt)
	return Image{
		ID: row.ID, Name: row.Name, Width: pixels(row.Width), Height: pixels(row.Height), ContentType: row.ContentType,
		SizeBytes: row.SizeBytes, SHA256: hex.EncodeToString(row.Sha256), Alt: alt, Credit: row.Credit,
		CreditURL: row.CreditUrl, License: row.License, LicenseURL: row.LicenseUrl, Version: row.Version,
		CreatedAt: row.CreatedAt.UTC(),
	}, err
}

func listImages(ctx context.Context, q *websitedb.Queries) ([]Image, error) {
	rows, err := q.ListWebsiteImages(ctx)
	if err != nil {
		return nil, err
	}
	images := make([]Image, 0, len(rows))
	for _, row := range rows {
		item, err := imageFrom(websitedb.GetWebsiteImageRow(row))
		if err != nil {
			return nil, err
		}
		images = append(images, item)
	}
	return images, nil
}

func getImage(ctx context.Context, q *websitedb.Queries, id uuid.UUID) (Image, error) {
	row, err := q.GetWebsiteImage(ctx, id)
	if err != nil {
		return Image{}, notFound(err)
	}
	return imageFrom(row)
}

// requireImages checks that what was chosen are images of the media library, not videos or fonts.
func requireImages(ctx context.Context, q *websitedb.Queries, chosen ...*uuid.UUID) error {
	wanted := map[string]struct{}{}
	for _, id := range chosen {
		if id != nil {
			wanted[id.String()] = struct{}{}
		}
	}
	if len(wanted) == 0 {
		return nil
	}
	found, err := q.CountWebsiteImages(ctx, slices.Collect(maps.Keys(wanted)))
	if err != nil {
		return err
	}
	if found != int64(len(wanted)) {
		return validation("a chosen image or colour does not exist")
	}
	return nil
}

// PublicImage opens an image something public uses; the digest in the address must be the image's.
func (s *Service) PublicImage(ctx context.Context, id uuid.UUID, digest string) (OpenedImage, error) {
	public, err := websitedb.New(s.pool).WebsiteImageIsPublic(ctx, websitedb.WebsiteImageIsPublicParams{ID: id, Now: s.now()})
	if err != nil {
		return OpenedImage{}, err
	}
	if !public {
		return OpenedImage{}, apperror.NotFound
	}
	opened, err := s.openImage(ctx, id)
	if err != nil {
		return OpenedImage{}, err
	}
	if opened.Image.SHA256 != digest {
		_ = opened.Reader.Close()
		return OpenedImage{}, apperror.NotFound
	}
	return opened, nil
}

func (s *Service) openImage(ctx context.Context, id uuid.UUID) (OpenedImage, error) {
	row, err := websitedb.New(s.pool).GetWebsiteImage(ctx, id)
	if err != nil {
		return OpenedImage{}, notFound(err)
	}
	item, err := imageFrom(row)
	if err != nil {
		return OpenedImage{}, err
	}
	_, reader, err := s.files.Open(ctx, row.FileID)
	if err != nil {
		return OpenedImage{}, err
	}
	if row.MetadataRemoved {
		return OpenedImage{Image: item, Reader: reader}, nil
	}
	// Uploaded to signage before the media library: the file may still say where the photo was taken. The address keeps
	// the checksum of the stored file.
	defer func() { _ = reader.Close() }()
	data, err := io.ReadAll(reader)
	if err != nil {
		return OpenedImage{}, err
	}
	clean, _, err := imagemeta.Strip(item.ContentType, data)
	if err != nil {
		return OpenedImage{}, apperror.NotFound
	}
	item.SizeBytes = int64(len(clean))
	return OpenedImage{Image: item, Reader: io.NopCloser(bytes.NewReader(clean))}, nil
}
