package integration_test

import (
	"bytes"
	"crypto/sha256"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
)

func (e *signageEnv) uploadPicture(staff staffSession, name string, folder any) *http.Response {
	e.t.Helper()
	path := "/media"
	if folder != nil {
		path += "?folderId=" + folder.(string)
	}
	return e.doRaw(staff.client, staff.csrf, http.MethodPost, path, signageJPEG(e.t, 16, 9),
		"X-File-Name", url.PathEscape(name), "X-File-Content-Type", "image/jpeg")
}

func (e *signageEnv) mediaFolder(staff staffSession, name string, parent any) string {
	e.t.Helper()
	return e.expect(e.as(staff, http.MethodPost, "/media/folders", map[string]any{"name": name, "parentId": parent}),
		http.StatusCreated)["id"].(string)
}

func (e *signageEnv) library(staff staffSession) map[string]map[string]any {
	e.t.Helper()
	library := e.expect(e.as(staff, http.MethodGet, "/media", nil), http.StatusOK)
	result := map[string]map[string]any{}
	for _, list := range []string{"items", "folders"} {
		for _, entry := range library[list].([]any) {
			result[entry.(map[string]any)["id"].(string)] = entry.(map[string]any)
		}
	}
	return result
}

func mediaUpdate(item map[string]any, name string, credit any) map[string]any {
	return map[string]any{
		"expectedVersion": item["version"], "name": name, "caption": item["caption"], "alt": nil, "credit": credit, "creditUrl": nil,
		"license": nil, "licenseUrl": nil,
	}
}

func TestMediaFolders(t *testing.T) {
	e := newSignageEnv(t)
	editor := e.staff("folders", authorization.WebsiteRead, authorization.WebsiteManage)
	reader := e.staff("folder-reader", authorization.WebsiteRead, authorization.SignageRead, authorization.SignageOverride)
	e.expect(e.as(reader, http.MethodPost, "/media/folders", map[string]any{"name": "No", "parentId": nil}), http.StatusForbidden)

	events := e.mediaFolder(editor, " Events ", nil)
	summer := e.mediaFolder(editor, "Summer", events)
	e.expectCode(e.as(editor, http.MethodPost, "/media/folders", map[string]any{"name": "events", "parentId": nil}),
		http.StatusConflict, "media_folder_name_taken")
	e.expectCode(e.as(editor, http.MethodPost, "/media/folders", map[string]any{"name": "Lost", "parentId": ids.New()}),
		http.StatusUnprocessableEntity, "validation_failed")
	e.expect(e.as(reader, http.MethodPut, "/media/folders/"+summer, map[string]any{"name": "No"}), http.StatusForbidden)
	renamed := e.expect(e.as(editor, http.MethodPut, "/media/folders/"+summer, map[string]any{"name": "Summer party"}), http.StatusOK)
	if renamed["name"] != "Summer party" || renamed["parentId"] != events {
		t.Fatalf("renamed = %v", renamed)
	}
	e.expect(e.as(editor, http.MethodPut, "/media/folders/"+ids.New().String(), map[string]any{"name": "x"}), http.StatusNotFound)

	inside := e.expect(e.uploadPicture(editor, "inside.jpg", summer), http.StatusCreated)
	top := e.expect(e.uploadPicture(editor, "top.jpg", nil), http.StatusCreated)
	if inside["folderId"] != summer || top["folderId"] != nil {
		t.Fatalf("uploads = %v, %v", inside, top)
	}
	e.expect(e.uploadPicture(editor, "lost.jpg", ids.New().String()), http.StatusUnprocessableEntity)
	move := map[string]any{"ids": []any{top["id"]}, "folderId": events}
	e.expect(e.as(reader, http.MethodPost, "/media/move", move), http.StatusForbidden)
	e.expect(e.as(editor, http.MethodPost, "/media/move", move), http.StatusNoContent)
	e.expect(e.as(editor, http.MethodPost, "/media/move", map[string]any{"ids": []any{top["id"], ids.New()}, "folderId": nil}),
		http.StatusNotFound)

	// Removing a folder keeps the files and folders in it, one level up.
	e.expect(e.as(reader, http.MethodDelete, "/media/folders/"+events, nil), http.StatusForbidden)
	e.expect(e.as(editor, http.MethodDelete, "/media/folders/"+events, nil), http.StatusNoContent)
	library := e.library(editor)
	if _, exists := library[events]; exists || library[top["id"].(string)]["folderId"] != nil ||
		library[summer]["parentId"] != nil || library[inside["id"].(string)]["folderId"] != summer {
		t.Fatalf("library = %v", library)
	}
	outer := e.mediaFolder(editor, "Outer", nil)
	e.mediaFolder(editor, "Summer party", outer)
	e.expectCode(e.as(editor, http.MethodDelete, "/media/folders/"+outer, nil), http.StatusConflict, "media_folder_name_taken")
	same := e.mediaFolder(editor, "Same", nil)
	e.mediaFolder(editor, "Same", same)
	e.expect(e.as(editor, http.MethodDelete, "/media/folders/"+same, nil), http.StatusNoContent)
	if e.countAudit("media_folder.deleted") != 2 || e.countAudit("media_item.moved") != 1 {
		t.Fatal("folder changes are not audited once each")
	}
}

func TestMediaUploadPermissions(t *testing.T) {
	e := newSignageEnv(t)
	font := append([]byte("wOF2"), bytes.Repeat([]byte{0}, 200)...)
	for name, test := range map[string]struct {
		permission    authorization.Permission
		picture, font int
	}{
		"screens":       {authorization.SignageContentManage, http.StatusCreated, http.StatusCreated},
		"website":       {authorization.WebsiteManage, http.StatusCreated, http.StatusForbidden},
		"announcements": {authorization.SignageOverride, http.StatusCreated, http.StatusForbidden},
		"publisher":     {authorization.SignagePublish, http.StatusForbidden, http.StatusForbidden},
	} {
		t.Run(name, func(t *testing.T) {
			staff := e.staff("upload-"+name, test.permission)
			item := e.expect(e.uploadPicture(staff, name+".jpg", nil), test.picture)
			e.expect(e.doRaw(staff.client, staff.csrf, http.MethodPost, "/media", font,
				"X-File-Name", "a.woff2", "X-File-Content-Type", "font/woff2"), test.font)
			if test.permission == authorization.SignageOverride {
				e.expect(e.as(staff, http.MethodPut, "/media/"+item["id"].(string), mediaUpdate(item, "x", nil)), http.StatusForbidden)
				e.expect(e.as(staff, http.MethodDelete, "/media/"+item["id"].(string), nil), http.StatusForbidden)
			}
		})
	}
	// The uploader is a matter of those who work on the screens.
	for _, entry := range e.library(e.staff("upload-reader", authorization.WebsiteRead)) {
		if entry["createdByName"] != nil {
			t.Fatalf("uploader shown: %v", entry)
		}
	}
}

func TestMediaItemsRemoveWhereAPhotoWasTaken(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.allStaff()
	photo := signageJPEG(t, 40, 20)
	secret := append([]byte("Exif\x00\x00"), []byte("GPS-SECRET")...)
	segment := append([]byte{0xff, 0xe1, 0, byte(len(secret) + 2)}, secret...)
	photo = slices.Concat(photo[:2], segment, photo[2:])
	item := e.expect(e.doRaw(staff.client, staff.csrf, http.MethodPost, "/media", photo,
		"X-File-Name", "photo.jpg", "X-File-Content-Type", "image/jpeg"), http.StatusCreated)
	response := e.as(staff, http.MethodGet, "/media/"+item["id"].(string)+"/content", nil)
	stored, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if len(stored) == 0 || bytes.Contains(stored, []byte("GPS-SECRET")) || item["sizeBytes"] != float64(len(stored)) {
		t.Fatalf("stored photo = %d bytes, item %v", len(stored), item)
	}
}

// The project photos of a poster follow a folder like a slideshow, next to its logo from elsewhere.
func TestSignagePosterFollowsItsPhotoFolder(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.allStaff()
	folder := e.mediaFolder(staff, "Projects", nil)
	first := e.expect(e.uploadPicture(staff, "a.jpg", folder), http.StatusCreated)
	logo := e.expect(e.uploadPicture(staff, "logo.jpg", nil), http.StatusCreated)
	text := map[string]any{"de": "Hallo", "en": "Hello"}
	poster := map[string]any{
		"type": "poster", "name": "Makerspace", "logoMediaId": logo["id"],
		"colors":    map[string]any{"primary": "#534ea6", "secondary": "#e87724", "accent": "#ffbf00"},
		"languages": "both", "languageSeconds": 30, "appearance": "light", "darkFrom": "17:00", "darkUntil": "08:00",
		"scenes": []any{map[string]any{"kind": "photos", "seconds": 20}},
		"texts": map[string]any{
			"closedHeadline": text, "openHeadline": text, "subline": text, "photosIntro": text, "timelapseTitle": text, "calendarTitle": text,
		},
		"photoFolderId": folder, "photos": []any{}, "drawings": []any{}, "machineIds": []any{},
		"timelapseCount": 5, "timelapseMaxAgeDays": 30, "qrUrl": "",
	}
	scene := e.createScene(staff, sceneBody(map[string]any{"main": poster}))
	list := []any{map[string]any{"sceneId": scene["id"], "seconds": 10, "transition": "cut"}}
	_, seed := e.seedContent("Seed")
	display, player := e.pair(staff, "Window", seed)
	displayPath := "/signage/displays/" + display["id"].(string)
	e.expect(e.as(staff, http.MethodPut, displayPath, displayUpdate(display, e.displayVersion(staff, display["id"].(string)), nil, list, 16, 9)), http.StatusOK)
	e.expect(e.as(staff, http.MethodPost, displayPath+"/publish", nil), http.StatusOK)

	shows := func(step string, want ...map[string]any) {
		t.Helper()
		manifest := e.expect(e.do(player, "", http.MethodGet, "/signage/player/manifest", nil), http.StatusOK)["manifest"].(map[string]any)
		got, wanted := []any{}, []any{}
		for _, photo := range blockOf(manifest["scenes"].([]any)[0].(map[string]any), "main")["widget"].(map[string]any)["photos"].([]any) {
			got = append(got, photo.(map[string]any)["mediaId"])
		}
		for _, item := range want {
			wanted = append(wanted, item["id"])
		}
		if !slices.Equal(got, wanted) || len(manifest["assets"].([]any)) != len(want)+1 {
			t.Fatalf("%s: photos = %v, want %v; assets %v", step, got, wanted, manifest["assets"])
		}
		if pending := e.expect(e.as(staff, http.MethodGet, displayPath, nil), http.StatusOK)["pendingChanges"].([]any); len(pending) != 0 {
			t.Fatalf("%s: pending changes = %v", step, pending)
		}
	}
	shows("published", first)
	word := func() any {
		t.Helper()
		manifest := e.expect(e.do(player, "", http.MethodGet, "/signage/player/manifest", nil), http.StatusOK)["manifest"].(map[string]any)
		photos := blockOf(manifest["scenes"].([]any)[0].(map[string]any), "main")["widget"].(map[string]any)["photos"].([]any)
		return photos[0].(map[string]any)["caption"].(map[string]any)["de"]
	}
	captioned := mediaUpdate(first, "a.jpg", nil)
	captioned["caption"] = map[string]any{"de": " Sticken. ", "en": ""}
	website := e.staff("caption-website", authorization.WebsiteRead, authorization.WebsiteManage)
	e.expectCode(e.as(website, http.MethodPut, "/media/"+first["id"].(string), captioned), http.StatusForbidden, "media_folder_on_screens")
	if got := word(); got != "" {
		t.Fatalf("word before the caption = %q", got)
	}
	e.expect(e.as(staff, http.MethodPut, "/media/"+first["id"].(string), captioned), http.StatusOK)
	if got := word(); got != "Sticken." {
		t.Fatalf("word = %q", got)
	}
	shows("captioned", first)
	second := e.expect(e.uploadPicture(staff, "b.jpg", folder), http.StatusCreated)
	shows("added", first, second)
	e.expect(e.as(staff, http.MethodDelete, "/media/"+first["id"].(string), nil), http.StatusNoContent)
	shows("deleted", second)
	e.expectCode(e.as(staff, http.MethodDelete, "/media/folders/"+folder, nil), http.StatusConflict, "media_in_use")
}

// A slideshow of a folder follows the folder: nobody publishes again.
func TestSignageSlideshowOfAFolderFollowsIt(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.allStaff()
	website := e.staff("website-only", authorization.WebsiteRead, authorization.WebsiteManage)
	folder, other := e.mediaFolder(staff, "Entrance", nil), e.mediaFolder(staff, "Other", nil)
	second := e.expect(e.uploadPicture(staff, "b.jpg", folder), http.StatusCreated)
	first := e.expect(e.uploadPicture(staff, "A.jpg", folder), http.StatusCreated)
	e.expect(e.doRaw(staff.client, staff.csrf, http.MethodPost, "/media?folderId="+folder, signageMP4(64),
		"X-File-Name", "clip.mp4", "X-File-Content-Type", "video/mp4"), http.StatusCreated)

	slideshow := map[string]any{"type": "slideshow", "folderId": folder, "mediaIds": []any{}, "seconds": 8}
	both := map[string]any{"type": "slideshow", "folderId": folder, "mediaIds": []any{first["id"]}, "seconds": 8}
	e.expectCode(e.as(staff, http.MethodPost, "/signage/scenes", sceneBody(map[string]any{"main": both})),
		http.StatusUnprocessableEntity, "validation_failed")
	unknown := map[string]any{"type": "slideshow", "folderId": ids.New(), "mediaIds": []any{}, "seconds": 8}
	e.expectCode(e.as(staff, http.MethodPost, "/signage/scenes", sceneBody(map[string]any{"main": unknown})),
		http.StatusUnprocessableEntity, "validation_failed")
	scene := e.createScene(staff, sceneBody(map[string]any{"main": slideshow}))
	list := []any{map[string]any{"sceneId": scene["id"], "seconds": 10, "transition": "cut"}}
	_, seed := e.seedContent("Seed")
	display, player := e.pair(staff, "Entrance", seed)
	displayPath := "/signage/displays/" + display["id"].(string)
	e.expect(e.as(staff, http.MethodPut, displayPath, displayUpdate(display, e.displayVersion(staff, display["id"].(string)), nil, list, 16, 9)), http.StatusOK)
	e.expect(e.as(staff, http.MethodPost, displayPath+"/publish", nil), http.StatusOK)

	revision := 0.0
	shows := func(step string, changed bool, want ...map[string]any) {
		t.Helper()
		manifest := e.expect(e.do(player, "", http.MethodGet, "/signage/player/manifest", nil), http.StatusOK)["manifest"].(map[string]any)
		wanted := []any{}
		for _, item := range want {
			wanted = append(wanted, item["id"])
		}
		got := blockOf(manifest["scenes"].([]any)[0].(map[string]any), "main")["widget"].(map[string]any)["mediaIds"].([]any)
		if !slices.Equal(got, wanted) || len(manifest["assets"].([]any)) != len(want) {
			t.Fatalf("%s: pictures = %v, want %v; assets %v", step, got, wanted, manifest["assets"])
		}
		if next := manifest["revision"].(float64); (next > revision) != changed {
			t.Fatalf("%s: revision %v after %v", step, next, revision)
		} else {
			revision = next
		}
		if pending := e.expect(e.as(staff, http.MethodGet, displayPath, nil), http.StatusOK)["pendingChanges"].([]any); len(pending) != 0 {
			t.Fatalf("%s: pending changes = %v", step, pending)
		}
	}
	shows("published", true, first, second)

	third := e.expect(e.uploadPicture(staff, "c.jpg", folder), http.StatusCreated)
	shows("added", true, first, second, third)
	response := e.do(player, "", http.MethodGet, "/signage/player/assets/"+third["id"].(string)+"/"+third["sha256"].(string), nil)
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("the player cannot load the new picture: %d", response.StatusCode)
	}
	e.expect(e.uploadPicture(staff, "elsewhere.jpg", other), http.StatusCreated)
	shows("another folder", false, first, second, third)
	first = e.expect(e.as(staff, http.MethodPut, "/media/"+first["id"].(string), mediaUpdate(first, "z.jpg", nil)), http.StatusOK)
	shows("renamed", true, second, third, first)
	first = e.expect(e.as(staff, http.MethodPut, "/media/"+first["id"].(string), mediaUpdate(first, "z.jpg", "Somebody")), http.StatusOK)
	shows("credited", false, second, third, first)
	e.expect(e.as(staff, http.MethodPost, "/media/move", map[string]any{"ids": []any{second["id"]}, "folderId": other}), http.StatusNoContent)
	shows("moved away", true, third, first)
	e.expect(e.as(staff, http.MethodDelete, "/media/"+third["id"].(string), nil), http.StatusNoContent)
	shows("deleted", true, first)
	if got := e.countAudit("signage_display.folder_updated"); got != 4 {
		t.Fatalf("audited updates = %d, want 4", got)
	}

	// Who only works on the website or announces something does not change what a screen shows.
	override := e.staff("override-only", authorization.SignageOverride)
	e.expectCode(e.uploadPicture(website, "d.jpg", folder), http.StatusForbidden, "media_folder_on_screens")
	e.expectCode(e.uploadPicture(override, "d.jpg", folder), http.StatusForbidden, "media_folder_on_screens")
	e.expect(e.as(website, http.MethodPost, "/media/move", map[string]any{"ids": []any{second["id"]}, "folderId": folder}), http.StatusForbidden)
	e.expect(e.as(website, http.MethodPost, "/media/move", map[string]any{"ids": []any{first["id"]}, "folderId": nil}), http.StatusForbidden)
	e.expect(e.as(website, http.MethodDelete, "/media/"+first["id"].(string), nil), http.StatusForbidden)
	e.expect(e.as(website, http.MethodPut, "/media/"+first["id"].(string), mediaUpdate(first, "0.jpg", "Somebody")), http.StatusForbidden)
	shows("refused", false, first)

	inner := e.mediaFolder(website, "Inner", folder)
	e.expect(e.as(website, http.MethodDelete, "/media/folders/"+inner, nil), http.StatusNoContent)
	inner = e.mediaFolder(website, "Inner", folder)
	e.expect(e.uploadPicture(website, "inner.jpg", inner), http.StatusCreated)
	e.expectCode(e.as(website, http.MethodDelete, "/media/folders/"+inner, nil), http.StatusForbidden, "media_folder_on_screens")

	// The folder stays while a screen shows it; the website's staff learn that, not which screen.
	blocked := e.expect(e.as(website, http.MethodDelete, "/media/folders/"+folder, nil), http.StatusConflict)
	references := blocked["details"].(map[string]any)["references"].([]any)
	if blocked["code"] != "media_in_use" || len(references) != 2 || references[0].(map[string]any)["name"] != "" {
		t.Fatalf("blocked = %v", blocked)
	}
	uses := e.library(staff)[folder]["uses"].([]any)
	if len(uses) != 2 || uses[0].(map[string]any)["kind"] != "scene" || uses[0].(map[string]any)["name"] != scene["name"] ||
		uses[1].(map[string]any)["kind"] != "display" {
		t.Fatalf("uses = %v", uses)
	}
}

// A screen that dropped a picture in its draft is still played as it was published.
func TestMediaThatADisplayStillPlays(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.allStaff()
	website := e.staff("website-only", authorization.WebsiteRead, authorization.WebsiteManage)
	picture := e.expect(e.uploadPicture(staff, "a.jpg", nil), http.StatusCreated)
	path := "/media/" + picture["id"].(string)
	scene := e.createScene(staff, sceneBody(map[string]any{"main": map[string]any{
		"type": "slideshow", "mediaIds": []any{picture["id"]}, "seconds": 8,
	}}))
	_, seed := e.seedContent("Seed")
	display, _ := e.pair(staff, "Entrance", seed)
	displayPath := "/signage/displays/" + display["id"].(string)
	list := []any{map[string]any{"sceneId": scene["id"], "seconds": 10, "transition": "cut"}}
	e.expect(e.as(staff, http.MethodPut, displayPath, displayUpdate(display, e.displayVersion(staff, display["id"].(string)), nil, list, 16, 9)), http.StatusOK)
	e.expect(e.as(staff, http.MethodPost, displayPath+"/publish", nil), http.StatusOK)
	e.expectCode(e.as(website, http.MethodDelete, path, nil), http.StatusConflict, "media_in_use")
	if _, err := e.pool.Exec(testContext(t), `UPDATE signage_scenes SET blocks = '[]' WHERE id = $1`, scene["id"]); err != nil {
		t.Fatal(err)
	}
	e.expectCode(e.as(website, http.MethodDelete, path, nil), http.StatusForbidden, "media_on_screens")
	e.expect(e.as(staff, http.MethodDelete, path, nil), http.StatusNoContent)
}

// Pictures uploaded to signage before the library may still say where they were taken; nobody gets that any more.
func TestMediaFromBeforeTheLibrary(t *testing.T) {
	e := newSignageEnv(t)
	staff := e.allStaff()
	picture := e.expect(e.uploadPicture(staff, "old.jpg", nil), http.StatusCreated)
	id := picture["id"].(string)
	secret := []byte("Exif\x00\x00GPS-SECRET")
	photo := signageJPEG(t, 16, 9)
	photo = slices.Concat(photo[:2], []byte{0xff, 0xe1, 0, byte(len(secret) + 2)}, secret, photo[2:])
	ctx := testContext(t)
	var key string
	if err := e.pool.QueryRow(ctx, `UPDATE media_items m SET metadata_removed = false FROM files f WHERE f.id = m.file_id AND m.id = $1 RETURNING f.storage_key`, id).Scan(&key); err != nil {
		t.Fatal(err)
	}
	if err := e.fixture.store.Delete(ctx, key); err != nil {
		t.Fatal(err)
	}
	if err := e.fixture.store.Put(ctx, key, bytes.NewReader(photo), storage.Metadata{Size: int64(len(photo)), SHA256: sha256.Sum256(photo)}); err != nil {
		t.Fatal(err)
	}
	color := `UPDATE website_colors SET default_image_id = $1 WHERE id = (SELECT id FROM website_colors LIMIT 1)`
	if _, err := e.pool.Exec(ctx, color, id); err != nil {
		t.Fatal(err)
	}
	response := e.as(staff, http.MethodGet, "/media/"+id+"/content", nil)
	served, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != http.StatusOK || len(served) == 0 || bytes.Contains(served, []byte("GPS-SECRET")) {
		t.Fatalf("served %d bytes with status %d", len(served), response.StatusCode)
	}
}

// Migration 00192 puts the images of the website and the assets of signage into one table and keeps every id.
func TestMediaLibraryMigration(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	files, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	at := slices.IndexFunc(files, func(path string) bool { return filepath.Base(path) == "00192_media_library.sql" })
	applyMigrationFiles(t, pool, files[:at])
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	file := func() any {
		id := ids.New()
		exec(`INSERT INTO files (id, storage_key, original_filename, content_type, size_bytes, sha256)
			VALUES ($1, $2, 'a.jpg', 'image/jpeg', 1, decode(repeat('ab', 32), 'hex'))`, id, id.String())
		return id
	}
	poster, website := ids.New(), ids.New()
	exec(`INSERT INTO signage_assets (id, file_id, kind, name, width, height) VALUES ($1, $2, 'image', 'poster', 4, 3)`, poster, file())
	exec(`INSERT INTO website_images (id, file_id, name, width, height, credit) VALUES ($1, $2, 'cover', 4, 3, 'Somebody')`, website, file())
	exec(`UPDATE website_colors SET default_image_id = $1 WHERE id = (SELECT id FROM website_colors LIMIT 1)`, website)

	expect := func(want, query string) {
		t.Helper()
		var got string
		if err := pool.QueryRow(ctx, query).Scan(&got); err != nil || got != want {
			t.Fatalf("got %q (%v), want %q: %s", got, err, want, query)
		}
	}
	applyMigrationFiles(t, pool, files[at:at+1])
	expect("cover/Website/true, poster/-/false", `SELECT string_agg(m.name || '/' || COALESCE(f.name, '-') || '/' || m.metadata_removed, ', ' ORDER BY m.name)
		FROM media_items m LEFT JOIN media_folders f ON f.id = m.folder_id`)
	expect("cover", `SELECT m.name FROM website_colors c JOIN media_items m ON m.id = c.default_image_id`)

	// Back again: the picture of the website returns, and a slideshow of a folder loses the folder.
	folder, scene := ids.New(), ids.New()
	exec(`INSERT INTO media_folders (id, name) VALUES ($1, 'Show')`, folder)
	exec(`INSERT INTO signage_scenes (id, name, aspect_width, aspect_height, background_color, theme, blocks) VALUES ($1, 'S', 16, 9, '#101820', 'dark', jsonb_build_array(jsonb_build_object(
		'id', 'main', 'widget', jsonb_build_object('type', 'slideshow', 'folderId', $2::text, 'mediaIds', '[]'::jsonb, 'seconds', 8))))`, scene, folder.String())
	source, err := os.ReadFile(files[at])
	if err != nil {
		t.Fatal(err)
	}
	down := bytes.SplitN(source, []byte("-- +goose Down"), 2)[1]
	// A file that may still say where a photo was taken does not become public by going back.
	exec(`UPDATE website_colors SET default_image_id = $1 WHERE default_image_id = $2`, poster, website)
	if _, err := pool.Exec(ctx, string(down)); err == nil {
		t.Fatal("going back publishes a file with its metadata")
	}
	exec(`UPDATE website_colors SET default_image_id = $1 WHERE default_image_id = $2`, website, poster)
	exec(string(down))
	expect("poster", `SELECT string_agg(name, ',') FROM signage_assets`)
	expect("cover/Somebody", `SELECT i.name || '/' || i.credit FROM website_colors c JOIN website_images i ON i.id = c.default_image_id`)
	expect(`{"type": "slideshow", "seconds": 8, "mediaIds": []}`, `SELECT (blocks->0->'widget')::text FROM signage_scenes`)
}
