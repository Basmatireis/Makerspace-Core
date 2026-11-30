package visitfiles

import (
	"context"
	"errors"
	"io"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	visitfilesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// List returns the files of every open visit for staff holding visit_files.read.
func (s *Service) List(ctx context.Context, principal authorization.Principal) ([]StaffFile, error) {
	if !principal.Has(authorization.VisitFilesRead) {
		return nil, apperror.PermissionDenied
	}
	rows, err := visitfilesdb.New(s.pool).ListOpenVisitFiles(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]StaffFile, 0, len(rows))
	for _, row := range rows {
		if row.VisitID == nil {
			continue
		}
		result = append(result, StaffFile{
			ID: row.ID, VisitID: *row.VisitID, FileName: row.OriginalFilename, ContentType: row.ContentType,
			SizeBytes: row.SizeBytes, UploadedAt: row.CreatedAt, Source: SourcePhone,
		})
	}
	return result, nil
}

// Open audits the download of a file of an open visit and opens its content. The audit event names only the actor
// and the file's ID, never the file name or the person.
func (s *Service) Open(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (files.File, io.ReadCloser, error) {
	if !principal.Has(authorization.VisitFilesRead) {
		return files.File{}, nil, apperror.PermissionDenied
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return files.File{}, nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	row, err := visitfilesdb.New(tx).GetOpenVisitFile(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return files.File{}, nil, apperror.NotFound
	} else if err != nil {
		return files.File{}, nil, err
	}
	actor := principal.AccountID
	if err = audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor, Action: "visit_file.downloaded", ResourceType: "visit_file", ResourceID: &row.ID,
		RequestID: requestID,
	}); err != nil {
		return files.File{}, nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return files.File{}, nil, err
	}
	return s.files.Open(ctx, row.FileID)
}
