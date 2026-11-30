package visitfiles

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"unicode"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	visitfilesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const maxFileNameRunes = 200

type liveLink struct {
	row    visitfilesdb.GetLiveUploadLinkRow
	limits Limits
}

// takeRead counts a read of a public link per source address.
func (s *Service) takeRead(sourceIP string) error {
	if !s.readsPerIP.Take(ratelimit.KeyForIP(sourceIP), s.now()) {
		return errRateLimited()
	}
	return nil
}

func (s *Service) liveLink(ctx context.Context, q *visitfilesdb.Queries, token string) (liveLink, error) {
	digest := linkDigest(token)
	if digest == nil {
		return liveLink{}, errLinkInvalid()
	}
	row, err := q.GetLiveUploadLink(ctx, visitfilesdb.GetLiveUploadLinkParams{TokenDigest: digest, Now: s.now()})
	if errors.Is(err, pgx.ErrNoRows) {
		return liveLink{}, errLinkInvalid()
	}
	if err != nil {
		return liveLink{}, err
	}
	return liveLink{row: row, limits: Limits{
		MaxFileBytes: row.UploadMaxFileBytes, MaxFiles: row.UploadMaxFilesPerVisit,
		AllowedExtensions: row.UploadAllowedExtensions,
	}}, nil
}

// Public describes an upload link to the phone: the person's short name and the limits, nothing else.
func (s *Service) Public(ctx context.Context, token, sourceIP string) (PublicUpload, error) {
	if err := s.takeRead(sourceIP); err != nil {
		return PublicUpload{}, err
	}
	q := visitfilesdb.New(s.pool)
	link, err := s.liveLink(ctx, q, token)
	if err != nil {
		return PublicUpload{}, err
	}
	count, err := q.CountVisitFiles(ctx, &link.row.VisitID)
	if err != nil {
		return PublicUpload{}, err
	}
	return PublicUpload{
		DisplayName: shortName(link.row.FirstName, link.row.LastName), ExpiresAt: link.row.ExpiresAt,
		Limits: link.limits, FileCount: count,
	}, nil
}

// PublicFiles lists the files sent through this link only.
func (s *Service) PublicFiles(ctx context.Context, token, sourceIP string) ([]PublicFile, error) {
	if err := s.takeRead(sourceIP); err != nil {
		return nil, err
	}
	q := visitfilesdb.New(s.pool)
	link, err := s.liveLink(ctx, q, token)
	if err != nil {
		return nil, err
	}
	rows, err := q.ListLinkFiles(ctx, &link.row.ID)
	if err != nil {
		return nil, err
	}
	result := make([]PublicFile, 0, len(rows))
	for _, row := range rows {
		result = append(result, PublicFile{
			ID: row.ID, FileName: row.OriginalFilename, SizeBytes: row.SizeBytes, UploadedAt: row.CreatedAt,
		})
	}
	return result, nil
}

func validation(message string) error {
	return apperror.New(http.StatusUnprocessableEntity, "validation_failed", message)
}

func errTypeNotAllowed() error {
	return apperror.New(
		http.StatusUnprocessableEntity,
		"visit_file_type_not_allowed",
		"This kind of file is not accepted here",
	)
}

func errTooLarge() error {
	return apperror.New(http.StatusRequestEntityTooLarge, "visit_file_too_large", "The file is larger than allowed")
}

func errLimitReached() error {
	return apperror.New(http.StatusConflict, "visit_file_limit_reached", "The visit already holds the most files allowed")
}

func cleanFileName(raw string) (string, error) {
	name := strings.TrimSpace(raw)
	// A client may send a path; only the last element is the file's name.
	if index := strings.LastIndexAny(name, `/\`); index >= 0 {
		name = strings.TrimSpace(name[index+1:])
	}
	if name == "" || name == "." || name == ".." || len([]rune(name)) > maxFileNameRunes {
		return "", validation("The file name is missing or too long")
	}
	for _, character := range name {
		if unicode.IsControl(character) {
			return "", validation("The file name contains control characters")
		}
	}
	return name, nil
}

// Upload stores one file sent through a link. The body is streamed to a temporary file and refused as soon as it
// passes the kiosk's size limit, so an oversized upload is never held in memory or kept. The blob is written before
// the transaction; the transaction re-checks the link, the open visit and the file count under the visit's lock.
func (s *Service) Upload(
	ctx context.Context,
	token, sourceIP, fileName string,
	body io.Reader,
	requestID *uuid.UUID,
) (PublicFile, error) {
	now := s.now()
	if !s.uploadsPerIP.Take(ratelimit.KeyForIP(sourceIP), now) {
		return PublicFile{}, errRateLimited()
	}
	digest := linkDigest(token)
	if digest == nil {
		return PublicFile{}, errLinkInvalid()
	}
	if !s.uploadsPerLink.Take(string(digest), now) {
		return PublicFile{}, errRateLimited()
	}
	q := visitfilesdb.New(s.pool)
	link, err := s.liveLink(ctx, q, token)
	if err != nil {
		return PublicFile{}, err
	}
	name, err := cleanFileName(fileName)
	if err != nil {
		return PublicFile{}, err
	}
	extension := extensionOf(name)
	if extension == "" || !slices.Contains(link.limits.AllowedExtensions, extension) {
		return PublicFile{}, errTypeNotAllowed()
	}
	// Refuse early when the visit is full, before reading the body; the transaction checks again.
	count, err := q.CountVisitFiles(ctx, &link.row.VisitID)
	if err != nil {
		return PublicFile{}, err
	}
	if count >= int64(link.limits.MaxFiles) {
		return PublicFile{}, errLimitReached()
	}
	spool, err := os.CreateTemp("", "visit-upload-*")
	if err != nil {
		return PublicFile{}, err
	}
	defer func() {
		_ = spool.Close()
		_ = os.Remove(spool.Name())
	}()
	hasher := sha256.New()
	size, err := io.Copy(io.MultiWriter(spool, hasher), io.LimitReader(body, link.limits.MaxFileBytes+1))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return PublicFile{}, errTooLarge()
		}
		return PublicFile{}, apperror.New(http.StatusBadRequest, "invalid_request", "Could not read the upload")
	}
	if size > link.limits.MaxFileBytes {
		return PublicFile{}, errTooLarge()
	}
	if size == 0 {
		return PublicFile{}, validation("The file is empty")
	}
	if _, err = spool.Seek(0, io.SeekStart); err != nil {
		return PublicFile{}, err
	}
	var sum [sha256.Size]byte
	copy(sum[:], hasher.Sum(nil))
	staged, err := s.files.PutSystemBlob(ctx, name, contentTypeFor(extension), spool, storage.Metadata{Size: size, SHA256: sum})
	if err != nil {
		return PublicFile{}, err
	}
	committed := false
	defer func() {
		if !committed {
			staged.Discard()
		}
	}()
	result, err := s.recordUpload(ctx, token, staged, requestID)
	if err != nil {
		return PublicFile{}, err
	}
	committed = true
	return result, nil
}

// recordUpload commits a staged blob as a file of the link's visit. Under the visit's lock it checks again that the
// link is live, the visit open and not full, then writes the file, its visit link and the audit events, and raises
// visit_files_uploaded unless it fired for this visit within NotifyInterval.
func (s *Service) recordUpload(
	ctx context.Context,
	token string,
	staged *files.StagedBlob,
	requestID *uuid.UUID,
) (PublicFile, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return PublicFile{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := visitfilesdb.New(tx)
	link, err := s.liveLink(ctx, q, token)
	if err != nil {
		return PublicFile{}, err
	}
	visit, err := q.LockOpenVisit(ctx, link.row.VisitID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicFile{}, errLinkInvalid()
	} else if err != nil {
		return PublicFile{}, err
	}
	count, err := q.CountVisitFiles(ctx, &link.row.VisitID)
	if err != nil {
		return PublicFile{}, err
	}
	if count >= int64(link.limits.MaxFiles) {
		return PublicFile{}, errLimitReached()
	}
	stored, err := staged.Commit(ctx, tx, requestID)
	if err != nil {
		return PublicFile{}, err
	}
	now := s.now()
	row, err := q.CreateVisitFile(ctx, visitfilesdb.CreateVisitFileParams{
		ID: ids.New(), VisitID: &link.row.VisitID, FileID: stored.ID, ManagedDeviceID: &link.row.ManagedDeviceID,
		UploadLinkID: &link.row.ID, CreatedAt: now,
	})
	if err != nil {
		return PublicFile{}, err
	}
	// Nobody signed in sends the file: the holder of the link is unknown, and the event carries only IDs.
	if err = audit.Write(ctx, tx, audit.Event{
		ActorType: audit.ActorUnknown, Action: "visit_file.uploaded", ResourceType: "visit_file",
		ResourceID: &row.ID, RequestID: requestID,
	}); err != nil {
		return PublicFile{}, err
	}
	if s.notices != nil && (!visit.FilesNotifiedAt.Valid || !visit.FilesNotifiedAt.Time.After(now.Add(-NotifyInterval))) {
		if err = s.notices.VisitFilesUploaded(
			ctx, tx, shortName(link.row.FirstName, link.row.LastName), int(count+1),
		); err != nil {
			return PublicFile{}, err
		}
		if err = q.MarkVisitFilesNotified(ctx, visitfilesdb.MarkVisitFilesNotifiedParams{
			ID: link.row.VisitID, NotifiedAt: pgtype.Timestamptz{Time: now, Valid: true},
		}); err != nil {
			return PublicFile{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return PublicFile{}, err
	}
	return PublicFile{ID: row.ID, FileName: stored.OriginalFilename, SizeBytes: stored.Size, UploadedAt: row.CreatedAt}, nil
}
