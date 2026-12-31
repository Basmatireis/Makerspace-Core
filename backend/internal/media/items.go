package media

import (
	"context"
	"encoding/hex"
	"io"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	mediadb "github.com/Basmatireis/Makerspace-Core/backend/internal/media/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/imagemeta"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
)

// Kind says what an item is.
type Kind string

// The kinds of items.
const (
	KindImage Kind = "image"
	KindVideo Kind = "video"
	KindFont  Kind = "font"
)

// UseKind says what shows an item or a folder.
type UseKind string

// What can show an item (a scene, an announcement template of signage, a post or colour of the website, an
// announcement) and a folder (a scene, a display that still plays one).
const (
	UseScene        UseKind = "scene"
	UseTemplate     UseKind = "template"
	UseColor        UseKind = "color"
	UsePost         UseKind = "post"
	UseAnnouncement UseKind = "announcement"
	UseDisplay      UseKind = "display"
)

const (
	maxName        = 150
	maxCaption     = 80 // as long as a word of a poster
	maxDescription = 500
	maxCredit      = 150
	maxLicense     = 100
	maxMove        = 200
)

// Use is one thing that shows an item or a folder. Name is empty when the reader may not see it.
type Use struct {
	Kind UseKind
	ID   uuid.UUID
	Name string
}

// Caption is the short text of an image in both languages; either can be empty.
type Caption struct{ De, En string }

// Item is one file of the library.
type Item struct {
	ID                                     uuid.UUID
	Kind                                   Kind
	Name                                   string
	FolderID                               *uuid.UUID
	Width, Height, DurationMs              *int
	ContentType                            string
	SizeBytes                              int64
	SHA256                                 string
	Caption                                Caption
	Alt                                    *website.Text
	Credit, CreditURL, License, LicenseURL *string
	Version                                int64
	CreatedAt                              time.Time
	// CreatedByName is nil without the right to read signage and once the account is gone.
	CreatedByName *string
	Uses          []Use
}

// ItemInput is what can change on an item.
type ItemInput struct {
	Name                                   string
	Caption                                Caption
	Alt                                    *website.Text
	Credit, CreditURL, License, LicenseURL *string
}

// Library is everything a reader sees at once.
type Library struct {
	Items   []Item
	Folders []Folder
}

// OpenedItem is an item with an open reader over its bytes.
type OpenedItem struct {
	Item   Item
	Reader io.ReadCloser
}

func intPointer(value *int32) *int {
	if value == nil {
		return nil
	}
	converted := int(*value)
	return &converted
}

func int32Pointer(value *int) *int32 {
	if value == nil {
		return nil
	}
	converted := int32(*value)
	return &converted
}

func itemFrom(principal authorization.Principal, row mediadb.ListMediaItemsRow) (Item, error) {
	alt, err := website.DecodeOptionalText(row.Alt)
	item := Item{
		ID: row.ID, Kind: Kind(row.Kind), Name: row.Name, FolderID: row.FolderID, Width: intPointer(row.Width),
		Height: intPointer(row.Height), DurationMs: intPointer(row.DurationMs), ContentType: row.ContentType,
		SizeBytes: row.SizeBytes, SHA256: hex.EncodeToString(row.Sha256), Caption: Caption{De: row.CaptionDe, En: row.CaptionEn}, Alt: alt, Credit: row.Credit,
		CreditURL: row.CreditUrl, License: row.License, LicenseURL: row.LicenseUrl, Version: row.Version,
		CreatedAt: row.CreatedAt.UTC(), Uses: []Use{},
	}
	if row.CreatedByName != "" && principal.Has(authorization.SignageRead) {
		item.CreatedByName = &row.CreatedByName
	}
	return item, err
}

// useFrom hides the names of what the reader may not open.
func useFrom(principal authorization.Principal, kind string, id uuid.UUID, name string) Use {
	use := Use{Kind: UseKind(kind), ID: id, Name: name}
	needed := authorization.WebsiteRead
	switch use.Kind {
	case UseScene, UseTemplate, UseDisplay:
		needed = authorization.SignageRead
	}
	if !principal.Has(needed) {
		use.Name = ""
	}
	return use
}

// loadItems reads one item (with id) or all, with what uses them.
func (s *Service) loadItems(ctx context.Context, q *mediadb.Queries, principal authorization.Principal, id *uuid.UUID) ([]Item, error) {
	rows, err := q.ListMediaItems(ctx, id)
	if err != nil {
		return nil, err
	}
	uses, err := s.itemUses(ctx, q, principal, id)
	if err != nil {
		return nil, err
	}
	items := make([]Item, 0, len(rows))
	for _, row := range rows {
		item, err := itemFrom(principal, row)
		if err != nil {
			return nil, err
		}
		item.Uses = append(item.Uses, uses[item.ID]...)
		items = append(items, item)
	}
	return items, nil
}

func (s *Service) itemUses(
	ctx context.Context,
	q *mediadb.Queries,
	principal authorization.Principal,
	id *uuid.UUID,
) (map[uuid.UUID][]Use, error) {
	rows, err := q.ListMediaItemUses(ctx, mediadb.ListMediaItemUsesParams{ID: id, Now: s.now()})
	if err != nil {
		return nil, err
	}
	type key struct{ item, user uuid.UUID }
	seen := map[key]struct{}{}
	uses := map[uuid.UUID][]Use{}
	for _, row := range rows {
		if _, again := seen[key{row.ItemID, row.ID}]; again {
			continue // a template and its running announcements
		}
		seen[key{row.ItemID, row.ID}] = struct{}{}
		uses[row.ItemID] = append(uses[row.ItemID], useFrom(principal, row.Kind, row.ID, row.Name))
	}
	return uses, nil
}

func (s *Service) loadItem(ctx context.Context, q *mediadb.Queries, principal authorization.Principal, id uuid.UUID) (Item, error) {
	items, err := s.loadItems(ctx, q, principal, &id)
	if err != nil {
		return Item{}, err
	}
	if len(items) == 0 {
		return Item{}, apperror.NotFound
	}
	return items[0], nil
}

// List returns the library: folders by name, items in the order in which a slideshow shows a folder.
func (s *Service) List(ctx context.Context, principal authorization.Principal) (Library, error) {
	if err := requireRead(principal); err != nil {
		return Library{}, err
	}
	q := mediadb.New(s.pool)
	items, err := s.loadItems(ctx, q, principal, nil)
	if err != nil {
		return Library{}, err
	}
	folders, err := s.loadFolders(ctx, q, principal)
	return Library{Items: items, Folders: folders}, err
}

// Open opens the bytes of an item for the app.
func (s *Service) Open(ctx context.Context, principal authorization.Principal, id uuid.UUID) (OpenedItem, error) {
	if err := requireRead(principal); err != nil {
		return OpenedItem{}, err
	}
	rows, err := mediadb.New(s.pool).ListMediaItems(ctx, &id)
	if err != nil {
		return OpenedItem{}, err
	}
	if len(rows) == 0 {
		return OpenedItem{}, apperror.NotFound
	}
	item, err := itemFrom(principal, rows[0])
	if err != nil {
		return OpenedItem{}, err
	}
	_, reader, err := s.files.Open(ctx, rows[0].FileID)
	if err != nil || rows[0].MetadataRemoved || item.Kind != KindImage {
		return OpenedItem{Item: item, Reader: reader}, err
	}
	// Uploaded to signage before the library: only those who work on the screens could open it, and it may still say
	// where the photo was taken.
	reader, item.SizeBytes, err = imagemeta.StripReader(item.ContentType, reader)
	return OpenedItem{Item: item, Reader: reader}, err
}

func cleanName(value, label string, max int) (string, error) {
	name, err := website.CleanOptionalLine(&value, label, max)
	if err != nil {
		return "", err
	}
	if name == nil {
		return "", validation("%s is required", label)
	}
	return *name, nil
}

func cleanCaption(caption Caption) (Caption, error) {
	for _, text := range []*string{&caption.De, &caption.En} {
		line, err := website.CleanOptionalLine(text, "caption", maxCaption)
		if err != nil {
			return Caption{}, err
		}
		*text = ""
		if line != nil {
			*text = *line
		}
	}
	return caption, nil
}

func sameText(a, b *string) bool { return a == b || (a != nil && b != nil && *a == *b) }

func sameTexts(a, b *website.Text) bool {
	return a == b || (a != nil && b != nil && a.De == b.De && sameText(a.En, b.En))
}

// Update changes the name, caption, description and credit of an item. What the public website shows with an image that it uses
// needs the right to publish there.
func (s *Service) Update(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input ItemInput,
	requestID *uuid.UUID,
) (Item, error) {
	if err := requireManage(principal); err != nil {
		return Item{}, err
	}
	name, err := cleanName(input.Name, "the name", maxName)
	if err != nil {
		return Item{}, err
	}
	caption, err := cleanCaption(input.Caption)
	if err != nil {
		return Item{}, err
	}
	params := mediadb.UpdateMediaItemParams{
		ID: id, ExpectedVersion: expected, Name: name, CaptionDe: caption.De, CaptionEn: caption.En,
	}
	alt, err := website.CleanOptionalText(input.Alt, "image description", maxDescription, false)
	if err != nil {
		return Item{}, err
	}
	params.Alt = website.EncodeOptionalText(alt)
	if params.Credit, err = website.CleanOptionalLine(input.Credit, "credit", maxCredit); err != nil {
		return Item{}, err
	}
	if params.License, err = website.CleanOptionalLine(input.License, "licence", maxLicense); err != nil {
		return Item{}, err
	}
	if params.CreditUrl, err = website.CleanWebURL(input.CreditURL, "the credit link"); err != nil {
		return Item{}, err
	}
	if params.LicenseUrl, err = website.CleanWebURL(input.LicenseURL, "the licence link"); err != nil {
		return Item{}, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Item{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := mediadb.New(tx)
	if err := q.LockMediaFolders(ctx); err != nil {
		return Item{}, err
	}
	before, err := s.loadItem(ctx, q, principal, id)
	if err != nil {
		return Item{}, err
	}
	described := !sameTexts(before.Alt, alt) || !sameText(before.Credit, params.Credit) || !sameText(before.CreditURL, params.CreditUrl) ||
		!sameText(before.License, params.License) || !sameText(before.LicenseURL, params.LicenseUrl)
	if described {
		public, err := q.MediaItemIsPublicOrPlanned(ctx, id)
		if err != nil {
			return Item{}, err
		}
		if public && (!principal.Has(authorization.WebsiteManage) || !principal.Has(authorization.WebsitePublish)) {
			return Item{}, apperror.PermissionDenied
		}
	}
	changed, err := q.UpdateMediaItem(ctx, params)
	if err != nil {
		return Item{}, databaseError(err)
	}
	if changed == 0 {
		return Item{}, apperror.StaleWrite
	}
	// Screens show a folder by name, and posters the captions.
	if before.Kind == KindImage && (before.Name != name || before.Caption != caption) {
		if err := s.foldersChanged(ctx, tx, principal, requestID, before.FolderID); err != nil {
			return Item{}, err
		}
	}
	if err := s.writeAudit(ctx, tx, principal, "media_item.updated", "media_item", id, requestID,
		"name", "caption", "alt", "credit", "license"); err != nil {
		return Item{}, err
	}
	item, err := s.loadItem(ctx, q, principal, id)
	if err != nil {
		return Item{}, err
	}
	return item, tx.Commit(ctx)
}

// Move puts items into a folder; nil is the top level.
func (s *Service) Move(
	ctx context.Context,
	principal authorization.Principal,
	ids []uuid.UUID,
	folder *uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal); err != nil {
		return err
	}
	if len(ids) == 0 || len(ids) > maxMove {
		return validation("1 to %d files can be moved at once", maxMove)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := mediadb.New(tx)
	if err := q.LockMediaFolders(ctx); err != nil {
		return err
	}
	rows, err := q.LockMediaItems(ctx, texts(ids))
	if err != nil {
		return err
	}
	if len(rows) != len(ids) {
		return apperror.NotFound
	}
	places := []*uuid.UUID{}
	for _, row := range rows {
		if Kind(row.Kind) == KindImage && !sameID(row.FolderID, folder) {
			places = append(places, row.FolderID, folder)
		}
	}
	if err := q.MoveMediaItems(ctx, mediadb.MoveMediaItemsParams{Ids: texts(ids), FolderID: folder}); err != nil {
		return databaseError(err)
	}
	if err := s.foldersChanged(ctx, tx, principal, requestID, places...); err != nil {
		return err
	}
	for _, row := range rows {
		if err := s.writeAudit(ctx, tx, principal, "media_item.moved", "media_item", row.ID, requestID, "folderId"); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func sameID(a, b *uuid.UUID) bool { return a == b || (a != nil && b != nil && *a == *b) }

// inUse answers a deletion of something that is still shown.
func inUse(what string, uses []Use) error {
	listed := make([]map[string]any, 0, len(uses))
	for _, use := range uses {
		listed = append(listed, map[string]any{"kind": string(use.Kind), "id": use.ID.String(), "name": use.Name})
	}
	result := apperror.New(http.StatusConflict, "media_in_use", what+" is still in use")
	result.Details["references"] = listed
	return result
}

// Delete removes an item that nothing shows, and its bytes. An image in a folder that a screen shows just leaves it.
func (s *Service) Delete(ctx context.Context, principal authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	if err := requireManage(principal); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := mediadb.New(tx)
	if err := q.LockMediaFolders(ctx); err != nil {
		return err
	}
	rows, err := q.LockMediaItems(ctx, []string{id.String()})
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return apperror.NotFound
	}
	uses, err := s.itemUses(ctx, q, principal, &id)
	if err != nil {
		return err
	}
	if len(uses[id]) > 0 {
		return inUse("The file", uses[id])
	}
	if !principal.Has(authorization.SignageContentManage) {
		played, err := q.MediaItemIsPlayed(ctx, id)
		if err != nil {
			return err
		}
		if played {
			return apperror.New(http.StatusForbidden, "media_on_screens", "A display still shows this file; deleting it needs the right to edit screens")
		}
	}
	if err := q.DeleteMediaItem(ctx, id); err != nil {
		return databaseError(err)
	}
	if Kind(rows[0].Kind) == KindImage {
		if err := s.foldersChanged(ctx, tx, principal, requestID, rows[0].FolderID); err != nil {
			return err
		}
	}
	if err := s.writeAudit(ctx, tx, principal, "media_item.deleted", "media_item", id, requestID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	// The item is gone; removing the stored bytes is best effort and never undoes the deletion.
	_ = s.files.Delete(context.WithoutCancel(ctx), principal, rows[0].FileID, requestID)
	return nil
}
