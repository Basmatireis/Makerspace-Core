package signage

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	signagedb "github.com/Basmatireis/Makerspace-Core/backend/internal/signage/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// folderWidget is a widget that can show the images of a folder instead of single ones.
type folderWidget interface {
	folder() *uuid.UUID
	// lists says whether the widget lists images itself.
	lists() bool
	setImages(images []folderImage)
}

// folderImage is an image of a folder with its caption.
type folderImage struct {
	id      uuid.UUID
	caption posterText
}

// readFolderWidget reads a widget that shows the images of a folder.
func readFolderWidget(raw RawWidget) (folderWidget, bool) {
	var head widgetType
	if json.Unmarshal(raw, &head) != nil {
		return nil, false
	}
	var widget folderWidget
	switch head.Type {
	case WidgetSlideshow:
		widget = &slideshowW{}
	case WidgetPoster:
		widget = &posterW{}
	default:
		return nil, false
	}
	if json.Unmarshal(raw, widget) != nil || widget.folder() == nil {
		return nil, false
	}
	return widget, true
}

// resolveFolders gives every widget that shows a folder the images that are in it now, so that a player only ever sees a
// list of images. The blocks of the scenes are replaced, not changed in place.
func resolveFolders(ctx context.Context, q *signagedb.Queries, scenes []ManifestScene) error {
	var folders []uuid.UUID
	for _, scene := range scenes {
		for _, raw := range visibleWidgets(scene.Blocks) {
			if widget, ok := readFolderWidget(raw); ok {
				folders = append(folders, *widget.folder())
			}
		}
	}
	if len(folders) == 0 {
		return nil
	}
	rows, err := q.ListSignageFolderImages(ctx, signagedb.ListSignageFolderImagesParams{
		FolderIds: uuidStrings(distinct(folders)), MaxImages: maxFolderImages,
	})
	if err != nil {
		return err
	}
	images := map[uuid.UUID][]folderImage{}
	for _, row := range rows {
		images[row.FolderID] = append(images[row.FolderID], folderImage{
			id: row.ID, caption: posterText{De: row.CaptionDe, En: row.CaptionEn},
		})
	}
	for index := range scenes {
		blocks := slices.Clone(scenes[index].Blocks)
		for at, block := range blocks {
			widget, ok := readFolderWidget(block.Widget)
			if !ok || block.Hidden {
				continue
			}
			widget.setImages(images[*widget.folder()])
			raw, err := json.Marshal(widget)
			if err != nil {
				return err
			}
			blocks[at].Widget = raw
		}
		scenes[index].Blocks = blocks
	}
	return nil
}

// FoldersChanged gives the displays whose publication shows one of the folders a new one with the images that are in
// the folder now; everything else stays as it was published. It runs in the transaction of the media library that
// changed the folders and holds its lock on them.
func (s *Service) FoldersChanged(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	folders []uuid.UUID,
	requestID *uuid.UUID,
) error {
	q := signagedb.New(tx)
	displays, err := q.ListDisplaysShowingFolders(ctx, uuidStrings(folders))
	if err != nil {
		return err
	}
	for _, id := range displays {
		if _, err := lockDisplay(ctx, q, id); errors.Is(err, apperror.NotFound) {
			continue // deleted in the meantime
		} else if err != nil {
			return err
		}
		manifest, ok, err := s.latestManifest(ctx, q, id)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		changed, err := refreshFolders(ctx, q, &manifest)
		if err != nil {
			return err
		}
		if !changed {
			continue
		}
		if err := s.storePublication(ctx, q, principal, id, manifest); err != nil {
			return err
		}
		if err := writeAudit(ctx, tx, principal, "signage_display.folder_updated", "signage_display", id, requestID,
			[]string{"revision"}); err != nil {
			return err
		}
	}
	return nil
}

// refreshFolders resolves the folders of a publication again and says whether that changed anything.
func refreshFolders(ctx context.Context, q *signagedb.Queries, manifest *Manifest) (bool, error) {
	scenes := slices.Clone(manifest.Scenes)
	if err := resolveFolders(ctx, q, scenes); err != nil {
		return false, err
	}
	known := make(map[uuid.UUID]ManifestAsset, len(manifest.Assets))
	for _, asset := range manifest.Assets {
		known[asset.ID] = asset
	}
	reached := map[uuid.UUID]struct{}{}
	missing := map[uuid.UUID]struct{}{}
	for _, scene := range scenes {
		ids, err := sceneAssetIDs(scene)
		if err != nil {
			return false, err
		}
		for _, id := range ids {
			reached[id] = struct{}{}
			if _, ok := known[id]; !ok {
				missing[id] = struct{}{}
			}
		}
	}
	if len(missing) > 0 {
		rows, err := q.ListSignageAssetsByIDs(ctx, uuidStrings(sortedIDs(missing)))
		if err != nil {
			return false, err
		}
		for _, row := range rows {
			known[row.ID] = manifestAsset(row)
		}
	}
	assets := make([]ManifestAsset, 0, len(reached))
	for _, id := range sortedIDs(reached) {
		if asset, ok := known[id]; ok {
			assets = append(assets, asset)
		}
	}
	if sameFolderImages(manifest.Scenes, scenes) && reflect.DeepEqual(manifest.Assets, assets) {
		return false, nil
	}
	manifest.Scenes, manifest.Assets = scenes, assets
	return true, nil
}

// sameFolderImages compares the images and captions that the widgets with a folder show in two states of the same scenes.
func sameFolderImages(before, after []ManifestScene) bool {
	for index := range before {
		for at := range before[index].Blocks {
			old, ok := readFolderWidget(before[index].Blocks[at].Widget)
			if !ok {
				continue
			}
			next, ok := readFolderWidget(after[index].Blocks[at].Widget)
			if !ok || !reflect.DeepEqual(old, next) {
				return false
			}
		}
	}
	return true
}
