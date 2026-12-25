package website

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	_ "image/jpeg" // registers the JPEG decoder for DecodeConfig
	_ "image/png"  // registers the PNG decoder for DecodeConfig
	"io"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "golang.org/x/image/webp" // registers the WebP decoder for DecodeConfig
)

const (
	// MaxImageBytes is the upload limit of an image.
	MaxImageBytes int64 = 20 << 20

	maxImageSide   = 8192
	maxImagePixels = 40_000_000
	maxImageName   = 150
	maxCredit      = 150
	maxLicense     = 100
)

var imageFormats = map[string]string{"image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp"}

// Image is a picture of the website; the bytes live in the files module.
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

// ImageInput is what can change on an image.
type ImageInput struct {
	Name                                   string
	Alt                                    *Text
	Credit, CreditURL, License, LicenseURL *string
}

// OpenedImage is an image with an open reader over its bytes.
type OpenedImage struct {
	Image  Image
	Reader io.ReadCloser
}

func imageFrom(row websitedb.GetWebsiteImageRow) (Image, error) {
	alt, err := decodeOptional(row.Alt)
	return Image{
		ID: row.ID, Name: row.Name, Width: int(row.Width), Height: int(row.Height), ContentType: row.ContentType,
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

// ListImages lists the images, newest first.
func (s *Service) ListImages(ctx context.Context, principal authorization.Principal) ([]Image, error) {
	if err := requireRead(principal); err != nil {
		return nil, err
	}
	return listImages(ctx, websitedb.New(s.pool))
}

// requireImageRead lets those see the images who work on the website or on what the screens announce.
func requireImageRead(principal authorization.Principal) error {
	if principal.Has(authorization.SignageRead) || principal.Has(authorization.SignageOverride) {
		return nil
	}
	return requireRead(principal)
}

// UploadImage checks an image, removes its metadata (see stripMetadata) and stores it. An announcement on the
// screens may bring an image too, so the right to announce there is enough.
func (s *Service) UploadImage(
	ctx context.Context,
	principal authorization.Principal,
	name, contentType string,
	body io.Reader,
	requestID *uuid.UUID,
) (Image, error) {
	if err := requireManage(principal, false); err != nil && !principal.Has(authorization.SignageOverride) {
		return Image{}, err
	}
	name, err := cleanLine(name, "image name", maxImageName, false)
	if err != nil {
		return Image{}, err
	}
	if name == "" {
		return Image{}, validation("the image needs a name")
	}
	tooLarge := apperror.New(http.StatusRequestEntityTooLarge, "website_image_too_large", "Images are limited to 20 MiB")
	data, err := io.ReadAll(io.LimitReader(body, MaxImageBytes+1))
	if err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			return Image{}, tooLarge
		}
		return Image{}, apperror.New(http.StatusBadRequest, "invalid_request", "Could not read the upload")
	}
	if int64(len(data)) > MaxImageBytes {
		return Image{}, tooLarge
	}
	format, known := imageFormats[contentType]
	configuration, actual, err := image.DecodeConfig(bytes.NewReader(data))
	if !known || err != nil || actual != format {
		return Image{}, validation("the file is not a valid PNG, JPEG or WebP image")
	}
	width, height := configuration.Width, configuration.Height
	if width < 1 || height < 1 || width > maxImageSide || height > maxImageSide || width*height > maxImagePixels {
		return Image{}, validation(
			"image dimensions exceed %d pixels per side or %d megapixels", maxImageSide, maxImagePixels/1_000_000,
		)
	}
	data, orientation, err := stripMetadata(contentType, data)
	if err != nil {
		return Image{}, validation("the file is not a valid PNG, JPEG or WebP image")
	}
	if orientation >= 5 { // turned by 90 degrees
		width, height = height, width
	}

	id := ids.New()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Image{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	stored, cleanup, err := s.files.StoreReaderInTransaction(
		ctx, tx, principal, "website-"+id.String()+"."+format, contentType, bytes.NewReader(data),
		storage.Metadata{Size: int64(len(data)), SHA256: sha256.Sum256(data)}, requestID,
	)
	if err != nil {
		return Image{}, err
	}
	committed := false
	defer func() {
		if !committed {
			cleanup()
		}
	}()
	q := websitedb.New(tx)
	if err := q.CreateWebsiteImage(ctx, websitedb.CreateWebsiteImageParams{
		ID: id, FileID: stored.ID, Name: name, Width: int32(width), Height: int32(height),
	}); err != nil {
		return Image{}, databaseError(err)
	}
	if err := writeAudit(ctx, tx, principal, requestID, auditEvent("website_image.created", "website_image", id, "name", "file")); err != nil {
		return Image{}, err
	}
	result, err := getImage(ctx, q, id)
	if err != nil {
		return Image{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Image{}, err
	}
	committed = true
	return result, nil
}

// UpdateImage changes the name, description and credit of an image.
func (s *Service) UpdateImage(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input ImageInput,
	requestID *uuid.UUID,
) (Image, error) {
	if err := requireManage(principal, false); err != nil {
		return Image{}, err
	}
	name, err := cleanLine(input.Name, "image name", maxImageName, false)
	if err != nil {
		return Image{}, err
	}
	if name == "" {
		return Image{}, validation("the image needs a name")
	}
	alt, err := cleanOptionalText(input.Alt, "image description", maxSummary, false)
	if err != nil {
		return Image{}, err
	}
	credit, err := cleanOptionalLine(input.Credit, "credit", maxCredit)
	if err != nil {
		return Image{}, err
	}
	license, err := cleanOptionalLine(input.License, "licence", maxLicense)
	if err != nil {
		return Image{}, err
	}
	creditURL, err := cleanWebURL(input.CreditURL, "the credit link")
	if err != nil {
		return Image{}, err
	}
	licenseURL, err := cleanWebURL(input.LicenseURL, "the licence link")
	if err != nil {
		return Image{}, err
	}
	var result Image
	err = s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		public, err := q.WebsiteImageIsPublicOrPlanned(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if err := requireManage(principal, public); err != nil {
			return audit.Event{}, err
		}
		changed, err := q.UpdateWebsiteImage(ctx, websitedb.UpdateWebsiteImageParams{
			ID: id, ExpectedVersion: expected, Name: name, Alt: encodeOptional(alt), Credit: credit, CreditUrl: creditURL,
			License: license, LicenseUrl: licenseURL,
		})
		if err != nil {
			return audit.Event{}, err
		}
		result, err = getImage(ctx, q, id)
		if changed == 0 && err == nil {
			err = apperror.StaleWrite
		}
		return auditEvent("website_image.updated", "website_image", id, "name", "alt", "credit", "license"), err
	})
	return result, err
}

// DeleteImage removes an image nothing uses, and its bytes.
func (s *Service) DeleteImage(ctx context.Context, principal authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	if err := requireManage(principal, false); err != nil {
		return err
	}
	var fileID uuid.UUID
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		if _, err := q.LockWebsiteImage(ctx, id); err != nil {
			return audit.Event{}, notFound(err)
		}
		uses, err := q.ListWebsiteImageUses(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if len(uses) > 0 {
			references := make([]Reference, 0, len(uses))
			for _, use := range uses {
				references = append(references, Reference{Kind: use.Kind, ID: use.ID, Name: use.Name})
			}
			return audit.Event{}, inUse("The image", references)
		}
		fileID, err = q.DeleteWebsiteImage(ctx, id)
		return auditEvent("website_image.deleted", "website_image", id), err
	})
	if err != nil {
		return err
	}
	// The image is gone; removing the stored bytes is best effort and never undoes the deletion.
	_ = s.files.Delete(context.WithoutCancel(ctx), principal, fileID, requestID)
	return nil
}

// OpenImage opens the bytes for the admin preview.
func (s *Service) OpenImage(ctx context.Context, principal authorization.Principal, id uuid.UUID) (OpenedImage, error) {
	if err := requireImageRead(principal); err != nil {
		return OpenedImage{}, err
	}
	return s.openImage(ctx, id)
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
	return OpenedImage{Image: item, Reader: reader}, nil
}
