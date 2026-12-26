// Package media owns the media library: the images, videos and fonts that screens, the website and announcements show,
// sorted into folders. What shows an item belongs to the other modules; the bytes live in the files module.
package media

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// FolderWatcher is told when the images of folders changed, inside the transaction of the change: the displays that show
// a folder as a slideshow get a new publication (signage.Service).
type FolderWatcher interface {
	FoldersChanged(ctx context.Context, tx pgx.Tx, principal authorization.Principal, folders []uuid.UUID, requestID *uuid.UUID) error
}

// Service implements the use cases of the library. Every method checks its permission; mutations write their audit
// event in the same transaction.
type Service struct {
	pool    *pgxpool.Pool
	files   *files.Service
	watcher FolderWatcher
	now     func() time.Time
}

// NewService builds the service.
func NewService(pool *pgxpool.Pool, fileService *files.Service, watcher FolderWatcher) *Service {
	return &Service{pool: pool, files: fileService, watcher: watcher, now: func() time.Time { return time.Now().UTC() }}
}

// requireRead lets those see the library who work on screens, the website or announcements.
func requireRead(principal authorization.Principal) error {
	if principal.Has(authorization.SignageRead) || principal.Has(authorization.WebsiteRead) ||
		principal.Has(authorization.SignageOverride) {
		return nil
	}
	return apperror.PermissionDenied
}

// requireManage lets those sort and change the library who edit screens or the website.
func requireManage(principal authorization.Principal) error {
	if principal.Has(authorization.SignageContentManage) || principal.Has(authorization.WebsiteManage) {
		return nil
	}
	return apperror.PermissionDenied
}

func validation(format string, args ...any) error {
	return apperror.New(http.StatusUnprocessableEntity, "validation_failed", fmt.Sprintf(format, args...))
}

func databaseError(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return err
	}
	switch {
	case pgErr.ConstraintName == "media_folders_name_idx":
		return apperror.Conflicting("media_folder_name_taken", "A folder there already has this name")
	case pgErr.ConstraintName == "media_items_folder_id_fkey", pgErr.ConstraintName == "media_folders_parent_id_fkey":
		return validation("the folder does not exist")
	case pgErr.Code == "23503" || pgErr.Code == "23001":
		return apperror.Conflict // something started to use the item in the meantime
	}
	return err
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	return err
}

func (s *Service) writeAudit(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	action, resource string,
	id uuid.UUID,
	requestID *uuid.UUID,
	fields ...string,
) error {
	actor := principal.AccountID
	return audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor, Action: action, ResourceType: resource, ResourceID: &id, RequestID: requestID,
		ChangedFields: fields,
	})
}

func texts(ids []uuid.UUID) []string {
	result := make([]string, 0, len(ids))
	for _, id := range ids {
		result = append(result, id.String())
	}
	return result
}

// distinctFolders lists the folders among places; nil stands for the top level, which no slideshow shows.
func distinctFolders(places ...*uuid.UUID) []uuid.UUID {
	var folders []uuid.UUID
	for _, place := range places {
		if place != nil && !slices.Contains(folders, *place) {
			folders = append(folders, *place)
		}
	}
	return folders
}
