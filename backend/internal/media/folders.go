package media

import (
	"context"
	"slices"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	mediadb "github.com/Basmatireis/Makerspace-Core/backend/internal/media/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const maxFolderName = 100

// Folder is a folder of the library; ParentID is nil at the top level. Uses are the screens whose slideshow shows it
// and the displays that play such a screen.
type Folder struct {
	ID       uuid.UUID
	Name     string
	ParentID *uuid.UUID
	Uses     []Use
}

func (s *Service) loadFolders(ctx context.Context, q *mediadb.Queries, principal authorization.Principal) ([]Folder, error) {
	rows, err := q.ListMediaFolders(ctx)
	if err != nil {
		return nil, err
	}
	uses, err := folderUses(ctx, q, principal)
	if err != nil {
		return nil, err
	}
	folders := make([]Folder, 0, len(rows))
	for _, row := range rows {
		folders = append(folders, Folder{
			ID: row.ID, Name: row.Name, ParentID: row.ParentID, Uses: append([]Use{}, uses[row.ID]...),
		})
	}
	return folders, nil
}

func folderUses(ctx context.Context, q *mediadb.Queries, principal authorization.Principal) (map[uuid.UUID][]Use, error) {
	rows, err := q.ListMediaFolderUses(ctx)
	if err != nil {
		return nil, err
	}
	uses := map[uuid.UUID][]Use{}
	for _, row := range rows {
		uses[row.FolderID] = append(uses[row.FolderID], useFrom(principal, row.Kind, row.ID, row.Name))
	}
	return uses, nil
}

// foldersChanged follows a change to the images of places. Who changes what a screen shows needs the right to edit
// screens; the displays that show one of the folders then get a new publication. The caller holds LockMediaFolders.
func (s *Service) foldersChanged(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	requestID *uuid.UUID,
	places ...*uuid.UUID,
) error {
	changed := distinctFolders(places...)
	if len(changed) == 0 {
		return nil
	}
	uses, err := folderUses(ctx, mediadb.New(tx), principal)
	if err != nil {
		return err
	}
	for _, folder := range changed {
		if len(uses[folder]) > 0 && !principal.Has(authorization.SignageContentManage) {
			return apperror.New(403, "media_folder_on_screens", "A screen shows this folder; changing it needs the right to edit screens")
		}
	}
	return s.watcher.FoldersChanged(ctx, tx, principal, changed, requestID)
}

// changeFolder runs a change of a folder with its audit event and returns the folder as it is then.
func (s *Service) changeFolder(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	action string,
	requestID *uuid.UUID,
	fields []string,
	run func(q *mediadb.Queries, tx pgx.Tx) error,
) (Folder, error) {
	if err := requireManage(principal); err != nil {
		return Folder{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Folder{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := mediadb.New(tx)
	if err := q.LockMediaFolders(ctx); err != nil {
		return Folder{}, err
	}
	if err := run(q, tx); err != nil {
		return Folder{}, databaseError(err)
	}
	if err := s.writeAudit(ctx, tx, principal, action, "media_folder", id, requestID, fields...); err != nil {
		return Folder{}, err
	}
	folders, err := s.loadFolders(ctx, q, principal)
	if err != nil {
		return Folder{}, err
	}
	var result Folder
	for _, folder := range folders {
		if folder.ID == id {
			result = folder
		}
	}
	return result, tx.Commit(ctx)
}

// CreateFolder adds a folder inside parent; nil is the top level.
func (s *Service) CreateFolder(
	ctx context.Context,
	principal authorization.Principal,
	name string,
	parent *uuid.UUID,
	requestID *uuid.UUID,
) (Folder, error) {
	id := ids.New()
	return s.changeFolder(ctx, principal, id, "media_folder.created", requestID, []string{"name", "parentId"},
		func(q *mediadb.Queries, _ pgx.Tx) error {
			name, err := cleanName(name, "the name of the folder", maxFolderName)
			if err != nil {
				return err
			}
			return q.CreateMediaFolder(ctx, mediadb.CreateMediaFolderParams{ID: id, Name: name, ParentID: parent})
		})
}

// RenameFolder changes the name of a folder.
func (s *Service) RenameFolder(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	name string,
	requestID *uuid.UUID,
) (Folder, error) {
	return s.changeFolder(ctx, principal, id, "media_folder.renamed", requestID, []string{"name"},
		func(q *mediadb.Queries, _ pgx.Tx) error {
			name, err := cleanName(name, "the name of the folder", maxFolderName)
			if err != nil {
				return err
			}
			changed, err := q.RenameMediaFolder(ctx, mediadb.RenameMediaFolderParams{ID: id, Name: name})
			if err == nil && changed == 0 {
				return apperror.NotFound
			}
			return err
		})
}

// DeleteFolder removes a folder that no slideshow shows. What is in it moves one level up.
func (s *Service) DeleteFolder(ctx context.Context, principal authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	_, err := s.changeFolder(ctx, principal, id, "media_folder.deleted", requestID, nil,
		func(q *mediadb.Queries, tx pgx.Tx) error {
			folder, err := q.GetMediaFolderForUpdate(ctx, id)
			if err != nil {
				return notFound(err)
			}
			uses, err := folderUses(ctx, q, principal)
			if err != nil {
				return err
			}
			if len(uses[id]) > 0 {
				return inUse("The folder", uses[id])
			}
			// A folder inside may have the same name and takes its place.
			if _, err := q.RenameMediaFolder(ctx, mediadb.RenameMediaFolderParams{ID: id, Name: id.String()}); err != nil {
				return err
			}
			if err := q.MoveMediaSubfolders(ctx, mediadb.MoveMediaSubfoldersParams{ID: id, ParentID: folder.ParentID}); err != nil {
				return err
			}
			moved, err := q.MoveMediaFolderContents(ctx, mediadb.MoveMediaFolderContentsParams{ID: id, ParentID: folder.ParentID})
			if err != nil {
				return err
			}
			if err := q.DeleteMediaFolder(ctx, id); err != nil {
				return err
			}
			if !slices.Contains(moved, string(KindImage)) {
				return nil
			}
			return s.foldersChanged(ctx, tx, principal, requestID, folder.ParentID)
		})
	return err
}
