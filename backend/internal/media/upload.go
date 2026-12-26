package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"image"
	_ "image/jpeg" // registers the JPEG decoder for DecodeConfig
	_ "image/png"  // registers the PNG decoder for DecodeConfig
	"io"
	"net/http"
	"os"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	mediadb "github.com/Basmatireis/Makerspace-Core/backend/internal/media/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/imagemeta"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/google/uuid"
	_ "golang.org/x/image/webp" // registers the WebP decoder for DecodeConfig
)

const (
	// MaxImageBytes, MaxVideoBytes and MaxFontBytes are the upload limits per kind.
	MaxImageBytes int64 = 20 << 20
	MaxVideoBytes int64 = 200 << 20
	MaxFontBytes  int64 = 2 << 20

	maxImageSide   = 8192
	maxImagePixels = 40_000_000
	maxVideoSide   = 20000
	maxVideoMs     = 86_400_000
)

// woff2Magic opens every WOFF2 file.
const woff2Magic = "wOF2"

var contentTypes = map[string]Kind{
	"image/png":  KindImage,
	"image/jpeg": KindImage,
	"image/webp": KindImage,
	"video/mp4":  KindVideo,
	"font/woff2": KindFont,
}

var imageFormats = map[string]string{"image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp"}

// UploadInput describes one upload. Width, Height and DurationMs are only read for videos.
type UploadInput struct {
	Name                      string
	ContentType               string
	FolderID                  *uuid.UUID
	Width, Height, DurationMs *int
	Body                      io.Reader
}

// prepared is a checked upload that is ready to be stored.
type prepared struct {
	body                      io.Reader
	metadata                  storage.Metadata
	width, height, durationMs *int
}

// requireUpload lets who may announce something on the screens bring an image for it; videos and fonts are for those
// who edit screens.
func requireUpload(principal authorization.Principal, kind Kind) error {
	if principal.Has(authorization.SignageContentManage) {
		return nil
	}
	if kind == KindImage && (principal.Has(authorization.WebsiteManage) || principal.Has(authorization.SignageOverride)) {
		return nil
	}
	return apperror.PermissionDenied
}

// Upload checks and stores an image (PNG, JPEG or WebP up to 20 MiB, without its metadata), an MP4 video (up to 200
// MiB) or a WOFF2 font (up to 2 MiB).
func (s *Service) Upload(
	ctx context.Context,
	principal authorization.Principal,
	input UploadInput,
	requestID *uuid.UUID,
) (Item, error) {
	kind, known := contentTypes[input.ContentType]
	if err := requireUpload(principal, kind); err != nil {
		return Item{}, err
	}
	if !known {
		return Item{}, validation("content type must be image/png, image/jpeg, image/webp, video/mp4 or font/woff2")
	}
	name, err := cleanName(input.Name, "the name", maxName)
	if err != nil {
		return Item{}, err
	}
	var file prepared
	if kind == KindImage {
		file, err = prepareImage(input)
	} else {
		var spool *os.File
		if spool, err = os.CreateTemp("", "media-upload-*"); err != nil {
			return Item{}, err
		}
		defer func() {
			_ = spool.Close()
			_ = os.Remove(spool.Name())
		}()
		file, err = prepareSpooled(kind, input, spool)
	}
	if err != nil {
		return Item{}, err
	}

	// The blob is written first; the rows and audit events then commit in one transaction. If anything fails before
	// the commit, cleanup removes the blob. Folders are locked only after the slow part.
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Item{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	stored, cleanup, err := s.files.StoreReaderInTransaction(
		ctx, tx, principal, name, input.ContentType, file.body, file.metadata, requestID,
	)
	if err != nil {
		return Item{}, err
	}
	committed := false
	defer func() {
		if !committed {
			cleanup()
		}
	}()
	q := mediadb.New(tx)
	if err := q.LockMediaFolders(ctx); err != nil {
		return Item{}, err
	}
	id, actor := ids.New(), principal.AccountID
	if err := q.CreateMediaItem(ctx, mediadb.CreateMediaItemParams{
		ID: id, FileID: stored.ID, Kind: string(kind), Name: name, Width: int32Pointer(file.width),
		Height: int32Pointer(file.height), DurationMs: int32Pointer(file.durationMs), FolderID: input.FolderID,
		CreatedByAccountID: &actor,
	}); err != nil {
		return Item{}, databaseError(err)
	}
	if kind == KindImage {
		if err := s.foldersChanged(ctx, tx, principal, requestID, input.FolderID); err != nil {
			return Item{}, err
		}
	}
	if err := s.writeAudit(ctx, tx, principal, "media_item.created", "media_item", id, requestID,
		"kind", "name", "folderId", "file"); err != nil {
		return Item{}, err
	}
	item, err := s.loadItem(ctx, q, principal, id)
	if err != nil {
		return Item{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Item{}, err
	}
	committed = true
	return item, nil
}

func tooLarge(kind Kind) error {
	message := "Images are limited to 20 MiB"
	switch kind {
	case KindVideo:
		message = "Videos are limited to 200 MiB"
	case KindFont:
		message = "Fonts are limited to 2 MiB"
	}
	return apperror.New(http.StatusRequestEntityTooLarge, "media_too_large", message)
}

// readError tells an upload that is too large from one that broke off.
func readError(kind Kind, err error) error {
	var limit *http.MaxBytesError
	if errors.As(err, &limit) {
		return tooLarge(kind)
	}
	return apperror.New(http.StatusBadRequest, "invalid_request", "Could not read the upload")
}

// prepareImage reads an image, checks it and removes what cameras and editors wrote into it.
func prepareImage(input UploadInput) (prepared, error) {
	data, err := io.ReadAll(io.LimitReader(input.Body, MaxImageBytes+1))
	if err != nil {
		return prepared{}, readError(KindImage, err)
	}
	if int64(len(data)) > MaxImageBytes {
		return prepared{}, tooLarge(KindImage)
	}
	invalid := validation("the file is not a valid %s image", imageFormats[input.ContentType])
	configuration, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != imageFormats[input.ContentType] {
		return prepared{}, invalid
	}
	width, height := configuration.Width, configuration.Height
	if width < 1 || height < 1 || width > maxImageSide || height > maxImageSide || width*height > maxImagePixels {
		return prepared{}, validation(
			"image dimensions exceed %d pixels per side or %d megapixels", maxImageSide, maxImagePixels/1_000_000,
		)
	}
	data, orientation, err := imagemeta.Strip(input.ContentType, data)
	if err != nil {
		return prepared{}, invalid
	}
	if orientation >= 5 { // turned by 90 degrees
		width, height = height, width
	}
	return prepared{
		body: bytes.NewReader(data), metadata: storage.Metadata{Size: int64(len(data)), SHA256: sha256.Sum256(data)},
		width: &width, height: &height,
	}, nil
}

func checkSize(value *int, max int, label string) error {
	if value != nil && (*value < 1 || *value > max) {
		return validation("%s must be between 1 and %d", label, max)
	}
	return nil
}

// prepareSpooled writes a video or font to spool while hashing, so that large videos never sit in memory (the HTTP
// layer does not buffer them either, see isRawBinaryUpload).
func prepareSpooled(kind Kind, input UploadInput, spool *os.File) (prepared, error) {
	limit, header := MaxFontBytes, len(woff2Magic)
	if kind == KindVideo {
		limit, header = MaxVideoBytes, 12
		if err := errors.Join(
			checkSize(input.Width, maxVideoSide, "video width"),
			checkSize(input.Height, maxVideoSide, "video height"),
			checkSize(input.DurationMs, maxVideoMs, "video duration"),
		); err != nil {
			return prepared{}, err
		}
		if (input.Width == nil) != (input.Height == nil) {
			return prepared{}, validation("video width and height must be given together")
		}
	}
	hasher := sha256.New()
	size, err := io.Copy(io.MultiWriter(spool, hasher), io.LimitReader(input.Body, limit+1))
	if err != nil {
		return prepared{}, readError(kind, err)
	}
	if size > limit {
		return prepared{}, tooLarge(kind)
	}
	start := make([]byte, header)
	if _, err := spool.ReadAt(start, 0); err != nil && !errors.Is(err, io.EOF) {
		return prepared{}, err
	}
	if kind == KindFont && string(start) != woff2Magic {
		return prepared{}, validation("the file is not a valid WOFF2 font")
	}
	if kind == KindVideo && string(start[4:8]) != "ftyp" {
		return prepared{}, validation("the file is not a valid MP4 video")
	}
	if _, err := spool.Seek(0, io.SeekStart); err != nil {
		return prepared{}, err
	}
	result := prepared{body: spool, metadata: storage.Metadata{Size: size}}
	copy(result.metadata.SHA256[:], hasher.Sum(nil))
	if kind == KindVideo {
		result.width, result.height, result.durationMs = input.Width, input.Height, input.DurationMs
	}
	return result, nil
}
