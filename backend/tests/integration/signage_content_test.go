package integration_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/media"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/httpapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// signageActor creates a non-master account whose only permissions are the given ones.
func signageActor(
	t *testing.T,
	pool *pgxpool.Pool,
	suffix string,
	permissions ...authorization.Permission,
) (authorization.Principal, seededAccount) {
	t.Helper()
	ctx := testContext(t)
	account := seedAccount(t, pool, "signage-"+suffix, false)
	if len(permissions) > 0 {
		roleID := ids.New()
		if _, err := pool.Exec(
			ctx,
			`INSERT INTO roles (id, name) VALUES ($1, $2)`,
			roleID,
			"Signage "+suffix,
		); err != nil {
			t.Fatal(err)
		}
		for _, permission := range permissions {
			if _, err := pool.Exec(
				ctx,
				`INSERT INTO role_permission_grants (id, role_id, permission_id) VALUES (uuidv7(), $1, $2)`,
				roleID,
				permission,
			); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := pool.Exec(
			ctx,
			`INSERT INTO person_roles (person_id, role_id) VALUES ($1, $2)`,
			account.personID,
			roleID,
		); err != nil {
			t.Fatal(err)
		}
	}
	principal, err := authorization.LoadPermissionsFrom(
		ctx,
		pool,
		authorization.Principal{AccountID: account.accountID, PersonID: account.personID},
	)
	if err != nil {
		t.Fatal(err)
	}
	return principal, account
}

type signageFixture struct {
	pool    *pgxpool.Pool
	service *signage.Service
	media   *media.Service
	store   *storage.Local
	admin   authorization.Principal
}

func newSignageFixture(t *testing.T) signageFixture {
	t.Helper()
	pool := migratedPool(t)
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	service, err := signage.NewService(
		pool,
		config.Config{MakerspaceTimeZone: "Europe/Vienna"},
		files.NewService(pool, store),
	)
	if err != nil {
		t.Fatal(err)
	}
	account := seedAccount(t, pool, "signage-master", true)
	return signageFixture{
		pool:    pool,
		service: service,
		media:   media.NewService(pool, files.NewService(pool, store), service),
		store:   store,
		admin:   authorization.Principal{AccountID: account.accountID, PersonID: account.personID, Master: true},
	}
}

func signageJPEG(t *testing.T, width, height int) []byte {
	t.Helper()
	var buffer bytes.Buffer
	if err := jpeg.Encode(&buffer, image.NewRGBA(image.Rect(0, 0, width, height)), nil); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func signageMP4(size int) []byte {
	data := make([]byte, size)
	copy(data, []byte{0, 0, 0, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'})
	return data
}

// getMedia reads one item of the media library out of the whole list.
func (f signageFixture) getMedia(ctx context.Context, p authorization.Principal, id uuid.UUID) (media.Item, error) {
	library, err := f.media.List(ctx, p)
	if err != nil {
		return media.Item{}, err
	}
	for _, item := range library.Items {
		if item.ID == id {
			return item, nil
		}
	}
	return media.Item{}, apperror.NotFound
}

// renameMedia changes only the name; the version is read as the admin.
func (f signageFixture) renameMedia(ctx context.Context, p authorization.Principal, id uuid.UUID, name string) (media.Item, error) {
	item, err := f.getMedia(ctx, f.admin, id)
	if err != nil {
		return media.Item{}, err
	}
	return f.media.Update(ctx, p, id, item.Version, media.ItemInput{Name: name}, nil)
}

func (f signageFixture) uploadImage(t *testing.T, name string) media.Item {
	t.Helper()
	asset, err := f.media.Upload(
		testContext(t),
		f.admin,
		media.UploadInput{Name: name, ContentType: "image/jpeg", Body: bytes.NewReader(signageJPEG(t, 64, 48))},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	return asset
}

func (f signageFixture) machine(t *testing.T, name string) uuid.UUID {
	t.Helper()
	typeID, machineID := ids.New(), ids.New()
	if _, err := f.pool.Exec(
		testContext(t),
		`INSERT INTO processes (id, name, integration) VALUES ($1, $2, 'none')`,
		typeID,
		name+" type",
	); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(
		testContext(t),
		`INSERT INTO machines (id, process_id, name) VALUES ($1, $2, $3)`,
		machineID,
		typeID,
		name,
	); err != nil {
		t.Fatal(err)
	}
	return machineID
}

// display inserts a paired 16:9 display (managed device included) with the given default scene list.
func (f signageFixture) display(t *testing.T, name string, defaultScenes []signage.SceneListItem) uuid.UUID {
	t.Helper()
	ctx := testContext(t)
	typeID, deviceID, displayID := ids.New(), ids.New(), ids.New()
	if _, err := f.pool.Exec(
		ctx,
		`INSERT INTO device_types (id, name) VALUES ($1, $2)`,
		typeID,
		name+" type",
	); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(
		ctx,
		`INSERT INTO managed_devices (id, name, device_type_id, token_digest) VALUES ($1, $2, $3, decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'))`,
		deviceID,
		name,
		typeID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO signage_displays (id, managed_device_id, name, location, aspect_width, aspect_height)
		VALUES ($1, $2, $3, 'Ground floor', 16, 9)`, displayID, deviceID, name); err != nil {
		t.Fatal(err)
	}
	for position, item := range defaultScenes {
		if _, err := f.pool.Exec(ctx, `INSERT INTO signage_default_scenes (display_id, position, scene_id, seconds, transition)
			VALUES ($1, $2, $3, $4, $5)`, displayID, position, item.SceneID, item.Seconds, item.Transition); err != nil {
			t.Fatal(err)
		}
	}
	return displayID
}

// insertRule stores a rule of the display directly, showing the given scenes, and returns its id.
func (f signageFixture) insertRule(t *testing.T, displayID uuid.UUID, position int, columns string, values []any, scenes ...uuid.UUID) uuid.UUID {
	t.Helper()
	ctx := testContext(t)
	ruleID := ids.New()
	placeholders := ""
	for index := range values {
		placeholders += fmt.Sprintf(", $%d", index+4)
	}
	args := append([]any{ruleID, displayID, position}, values...)
	if _, err := f.pool.Exec(ctx, `INSERT INTO signage_rules (id, display_id, position, `+columns+`)
		VALUES ($1, $2, $3`+placeholders+`)`, args...); err != nil {
		t.Fatal(err)
	}
	for index, scene := range scenes {
		if _, err := f.pool.Exec(ctx, `INSERT INTO signage_rule_scenes (rule_id, position, scene_id, seconds, transition)
			VALUES ($1, $2, $3, 10, 'cut')`, ruleID, index, scene); err != nil {
			t.Fatal(err)
		}
	}
	return ruleID
}

// testBlockStyle is the style of the test blocks: the default look.
const testBlockStyle = `{"backgroundColor":null,"backgroundOpacity":100,"backgroundAssetId":null,"backgroundDim":0,` +
	`"textColor":null,"borderWidth":0,"borderStyle":"solid","borderColor":null,"radius":0,"shadow":"none",` +
	`"fontFamily":"inherit","fontAssetId":null,"fontWeight":"inherit","lineHeight":125,"letterSpacing":0,` +
	`"uppercase":false,"textSize":32,"padding":0,"align":"start","verticalAlign":"start","opacity":100}`

// sceneBlock is a block covering a 16:9 scene that shows the widget.
func sceneBlock(id string, widget json.RawMessage) json.RawMessage {
	return json.RawMessage(`{"id":"` + id + `","name":"Block ` + id + `","x":0,"y":0,"w":1920,"h":1080,` +
		`"hidden":false,"locked":false,"widget":` + string(widget) + `,"style":` + testBlockStyle + `}`)
}

// sceneBlocks is the JSON array of blocks.
func sceneBlocks(blocks ...json.RawMessage) json.RawMessage {
	parts := make([]string, 0, len(blocks))
	for _, block := range blocks {
		parts = append(parts, string(block))
	}
	return json.RawMessage("[" + strings.Join(parts, ",") + "]")
}

// widgetBlocks shows every widget in its own block: main, b2, b3, …
func widgetBlocks(widgets ...json.RawMessage) json.RawMessage {
	blocks := make([]json.RawMessage, 0, len(widgets))
	for index, widget := range widgets {
		id := "main"
		if index > 0 {
			id = "b" + strconv.Itoa(index+1)
		}
		blocks = append(blocks, sceneBlock(id, widget))
	}
	return sceneBlocks(blocks...)
}

func sceneInput(name string) signage.SceneInput {
	return signage.SceneInput{
		Name:            name,
		AspectRatio:     signage.AspectRatio{Width: 16, Height: 9},
		BackgroundColor: "#101820",
		BackgroundFit:   "cover",
		BackgroundDim:   20,
		Theme:           "dark",
		Blocks:          json.RawMessage(`[]`),
	}
}

func (f signageFixture) scene(t *testing.T, name string) signage.Scene {
	t.Helper()
	scene, err := f.service.CreateScene(testContext(t), f.admin, sceneInput(name), nil)
	if err != nil {
		t.Fatal(err)
	}
	return scene
}

// sceneList is a scene list showing the scenes for ten seconds each with a cut.
func sceneList(scenes ...uuid.UUID) []signage.SceneListItem {
	list := make([]signage.SceneListItem, 0, len(scenes))
	for _, id := range scenes {
		list = append(list, signage.SceneListItem{SceneID: id, Seconds: 10, Transition: signage.TransitionCut})
	}
	return list
}

func expectInUse(t *testing.T, err error, kinds ...string) {
	t.Helper()
	var appErr *apperror.Error
	if !apperror.IsCode(err, "signage_in_use") && !apperror.IsCode(err, "media_in_use") {
		t.Fatalf("error = %v, want signage_in_use or media_in_use", err)
	}
	if !errors.As(err, &appErr) {
		t.Fatalf("error = %v, want apperror", err)
	}
	references, ok := appErr.Details["references"].([]map[string]any)
	if !ok || len(references) != len(kinds) {
		t.Fatalf("references = %#v, want kinds %v", appErr.Details["references"], kinds)
	}
	for index, kind := range kinds {
		if references[index]["kind"] != kind || references[index]["name"] == "" || references[index]["id"] == "" {
			t.Fatalf("reference %d = %#v, want kind %s", index, references[index], kind)
		}
	}
}

func TestSignagePermissionsAllowedAndDenied(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	nobody, _ := signageActor(t, f.pool, "nobody")
	reader, _ := signageActor(t, f.pool, "reader", authorization.SignageRead)
	content, _ := signageActor(t, f.pool, "content", authorization.SignageContentManage)
	override, _ := signageActor(t, f.pool, "override", authorization.SignageOverride)
	manager, _ := signageActor(
		t,
		f.pool,
		"manager",
		authorization.SignageManage,
		authorization.SignagePublish,
	)

	asset := f.uploadImage(t, "seed.jpg")
	scene := f.scene(t, "Seed scene")
	template, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{Name: "Seed", Tone: "info", Title: "Hello", Body: ""},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	announcement, err := f.service.StartAnnouncement(
		ctx,
		f.admin,
		signage.AnnouncementInput{TemplateID: template.ID, AllDisplays: true},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}

	type operation struct {
		name    string
		allowed authorization.Principal
		denied  []authorization.Principal
		run     func(authorization.Principal) error
	}
	upload := func(p authorization.Principal) error {
		_, err := f.media.Upload(
			ctx,
			p,
			media.UploadInput{Name: "x.jpg", ContentType: "image/jpeg", Body: bytes.NewReader(signageJPEG(t, 8, 8))},
			nil,
		)
		return err
	}
	operations := []operation{
		{
			"list assets",
			reader,
			[]authorization.Principal{nobody, content, manager},
			func(p authorization.Principal) error { _, err := f.media.List(ctx, p); return err },
		},
		{
			"get asset",
			reader,
			[]authorization.Principal{nobody, content},
			func(p authorization.Principal) error { _, err := f.getMedia(ctx, p, asset.ID); return err },
		},
		{
			"open asset bytes",
			reader,
			[]authorization.Principal{nobody, content},
			func(p authorization.Principal) error {
				opened, err := f.media.Open(ctx, p, asset.ID)
				if err == nil {
					opened.Reader.Close()
				}
				return err
			},
		},
		{"upload asset", content, []authorization.Principal{nobody, reader, manager}, upload},
		{
			"rename asset",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				_, err := f.renameMedia(ctx, p, asset.ID, "renamed.jpg")
				return err
			},
		},
		{
			"list scenes",
			reader,
			[]authorization.Principal{nobody, content},
			func(p authorization.Principal) error { _, err := f.service.ListScenes(ctx, p); return err },
		},
		{
			"get scene",
			reader,
			[]authorization.Principal{nobody, content},
			func(p authorization.Principal) error { _, err := f.service.GetScene(ctx, p, scene.ID); return err },
		},
		{
			"create scene",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				_, err := f.service.CreateScene(ctx, p, sceneInput("Permission scene"), nil)
				return err
			},
		},
		{
			"update scene",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				_, err := f.service.UpdateScene(ctx, p, scene.ID, 99, sceneInput("Seed scene"), nil)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"list templates",
			reader,
			[]authorization.Principal{nobody, content, override},
			func(p authorization.Principal) error { _, err := f.service.ListTemplates(ctx, p); return err },
		},
		{
			"get template",
			reader,
			[]authorization.Principal{nobody, content, override},
			func(p authorization.Principal) error {
				_, err := f.service.GetTemplate(ctx, p, template.ID)
				return err
			},
		},
		{
			"create template",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				_, err := f.service.CreateTemplate(
					ctx,
					p,
					signage.TemplateInput{Name: "Permission template", Tone: "info", Title: "T"},
					nil,
				)
				return err
			},
		},
		{
			"update template",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				_, err := f.service.UpdateTemplate(
					ctx,
					p,
					template.ID,
					99,
					signage.TemplateInput{Name: "Seed", Tone: "info", Title: "Hello"},
					nil,
				)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"list announcements",
			reader,
			[]authorization.Principal{nobody, content, override},
			func(p authorization.Principal) error { _, err := f.service.ListAnnouncements(ctx, p); return err },
		},
		{
			"get announcement",
			reader,
			[]authorization.Principal{nobody, content, override},
			func(p authorization.Principal) error {
				_, err := f.service.GetAnnouncement(ctx, p, announcement.ID)
				return err
			},
		},
		{
			"start announcement",
			override,
			[]authorization.Principal{nobody, reader, content, manager},
			func(p authorization.Principal) error {
				_, err := f.service.StartAnnouncement(
					ctx,
					p,
					signage.AnnouncementInput{TemplateID: template.ID, AllDisplays: true},
					nil,
				)
				return err
			},
		},
		{
			"edit announcement",
			override,
			[]authorization.Principal{nobody, reader, content, manager},
			func(p authorization.Principal) error {
				startsAt := time.Now()
				_, err := f.service.UpdateAnnouncement(
					ctx,
					p,
					announcement.ID,
					99,
					signage.AnnouncementInput{AllDisplays: true, StartsAt: &startsAt},
					nil,
				)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"stop announcement",
			override,
			[]authorization.Principal{nobody, reader, content, manager},
			func(p authorization.Principal) error {
				err := f.service.StopAnnouncement(ctx, p, announcement.ID, 99, nil)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"delete scene",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				err := f.service.DeleteScene(ctx, p, scene.ID, 99, nil)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"delete template",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				err := f.service.DeleteTemplate(ctx, p, template.ID, 99, nil)
				if apperror.IsCode(err, "stale_write") {
					return nil
				}
				return err
			},
		},
		{
			"delete asset",
			content,
			[]authorization.Principal{nobody, reader, override, manager},
			func(p authorization.Principal) error {
				// The asset is referenced below, so an allowed caller is refused with media_in_use rather than permission_denied.
				err := f.media.Delete(ctx, p, asset.ID, nil)
				if apperror.IsCode(err, "media_in_use") {
					return nil
				}
				return err
			},
		},
	}
	// Reference the asset so the allowed delete does not remove it before other checks.
	referencing := sceneInput("Uses asset")
	referencing.BackgroundAssetID = &asset.ID
	if _, err := f.service.CreateScene(ctx, f.admin, referencing, nil); err != nil {
		t.Fatal(err)
	}
	for _, op := range operations {
		if err := op.run(op.allowed); err != nil {
			t.Errorf("%s: allowed caller failed: %v", op.name, err)
		}
		for index, denied := range op.denied {
			if err := op.run(denied); !apperror.IsCode(err, "permission_denied") {
				t.Errorf("%s: denied caller %d got %v, want permission_denied", op.name, index, err)
			}
		}
	}
	// Master is allowed everywhere without any grant.
	if _, err := f.service.ListScenes(ctx, f.admin); err != nil {
		t.Fatal(err)
	}
}

func TestSignageAssetsUploadValidationDownloadAndReferenceBlockedDelete(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)

	imageBytes := signageJPEG(t, 64, 48)
	asset, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{Name: " Poster.jpg ", ContentType: "image/jpeg", Body: bytes.NewReader(imageBytes)},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	if asset.Kind != "image" || asset.Name != "Poster.jpg" || asset.Width == nil || *asset.Width != 64 ||
		*asset.Height != 48 ||
		asset.DurationMs != nil ||
		asset.SizeBytes != int64(len(imageBytes)) ||
		len(asset.SHA256) != 64 ||
		asset.ContentType != "image/jpeg" {
		t.Fatalf("asset = %#v", asset)
	}
	opened, err := f.media.Open(ctx, f.admin, asset.ID)
	if err != nil {
		t.Fatal(err)
	}
	served, _ := io.ReadAll(opened.Reader)
	opened.Reader.Close()
	if !bytes.Equal(served, imageBytes) {
		t.Fatal("downloaded bytes differ from the upload")
	}

	width, height, duration := 1920, 1080, 90000
	video, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{
			Name:        "Loop.mp4",
			ContentType: "video/mp4",
			Width:       &width,
			Height:      &height,
			DurationMs:  &duration,
			Body:        bytes.NewReader(signageMP4(3 << 20)),
		},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	if video.Kind != "video" || *video.Width != 1920 || *video.DurationMs != 90000 || video.SizeBytes != 3<<20 {
		t.Fatalf("video = %#v", video)
	}
	bare, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{Name: "Bare.mp4", ContentType: "video/mp4", Body: bytes.NewReader(signageMP4(64))},
		nil,
	)
	if err != nil || bare.Width != nil || bare.Height != nil || bare.DurationMs != nil {
		t.Fatalf("video without dimensions = %#v, %v", bare, err)
	}
	zero := 0
	negative := -3
	for name, input := range map[string]media.UploadInput{
		"zero video width": {
			Name:        "v.mp4",
			ContentType: "video/mp4",
			Width:       &zero,
			Height:      &height,
			Body:        bytes.NewReader(signageMP4(64)),
		},
		"negative video duration": {
			Name:        "v.mp4",
			ContentType: "video/mp4",
			DurationMs:  &negative,
			Body:        bytes.NewReader(signageMP4(64)),
		},
		"width without height": {
			Name:        "v.mp4",
			ContentType: "video/mp4",
			Width:       &width,
			Body:        bytes.NewReader(signageMP4(64)),
		},
		"not an mp4":       {Name: "v.mp4", ContentType: "video/mp4", Body: bytes.NewReader(imageBytes)},
		"jpeg as png":      {Name: "p.png", ContentType: "image/png", Body: bytes.NewReader(imageBytes)},
		"garbage image":    {Name: "p.jpg", ContentType: "image/jpeg", Body: strings.NewReader("not an image")},
		"unsupported type": {Name: "p.gif", ContentType: "image/gif", Body: bytes.NewReader(imageBytes)},
		"empty":            {Name: "p.jpg", ContentType: "image/jpeg", Body: bytes.NewReader(nil)},
		"blank name":       {Name: "  ", ContentType: "image/jpeg", Body: bytes.NewReader(imageBytes)},
	} {
		if _, err := f.media.Upload(ctx, f.admin, input, nil); !apperror.IsCode(err, "validation_failed") {
			t.Errorf("%s: error = %v, want validation_failed", name, err)
		}
	}
	oversize := bytes.NewReader(make([]byte, media.MaxImageBytes+1))
	if _, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{Name: "huge.png", ContentType: "image/png", Body: oversize},
		nil,
	); !apperror.IsCode(
		err,
		"media_too_large",
	) {
		t.Fatalf("oversize image error = %v", err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM media_items`, 3)
	assertCount(t, f.pool, `SELECT count(*) FROM files`, 3)

	renamed, err := f.renameMedia(ctx, f.admin, asset.ID, "Welcome poster")
	if err != nil || renamed.Name != "Welcome poster" {
		t.Fatalf("rename = %#v, %v", renamed, err)
	}
	if _, err := f.renameMedia(ctx, f.admin, ids.New(), "x"); !apperror.IsCode(
		err,
		"not_found",
	) {
		t.Fatalf("rename unknown: %v", err)
	}
	all, err := f.media.List(ctx, f.admin)
	if err != nil || len(all.Items) != 3 {
		t.Fatalf("library = %+v, %v", all, err)
	}

	// An asset used as a scene background or inside a widget cannot be deleted.
	background := sceneInput("Background user")
	background.BackgroundAssetID = &asset.ID
	backgroundScene, err := f.service.CreateScene(ctx, f.admin, background, nil)
	if err != nil {
		t.Fatal(err)
	}
	widgetScene := sceneInput("Widget user")
	widgetScene.Blocks = widgetBlocks(json.RawMessage(`{"type":"video","mediaId":"` + video.ID.String() + `","fit":"cover"}`))
	widgetUser, err := f.service.CreateScene(ctx, f.admin, widgetScene, nil)
	if err != nil {
		t.Fatal(err)
	}
	expectInUse(t, f.media.Delete(ctx, f.admin, asset.ID, nil), "scene")
	expectInUse(t, f.media.Delete(ctx, f.admin, video.ID, nil), "scene")
	assertCount(t, f.pool, `SELECT count(*) FROM media_items`, 3)

	if err := f.service.DeleteScene(ctx, f.admin, backgroundScene.ID, backgroundScene.Version, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.media.Delete(ctx, f.admin, asset.ID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM media_items WHERE id=$1`, 0, asset.ID)
	assertCount(t, f.pool, `SELECT count(*) FROM files`, 2)
	if _, err := f.getMedia(ctx, f.admin, asset.ID); !apperror.IsCode(err, "not_found") {
		t.Fatalf("deleted asset readable: %v", err)
	}
	if err := f.service.DeleteScene(ctx, f.admin, widgetUser.ID, widgetUser.Version, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.media.Delete(ctx, f.admin, video.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.media.Delete(ctx, f.admin, video.ID, nil); !apperror.IsCode(err, "not_found") {
		t.Fatalf("second delete: %v", err)
	}

	// Audit rows carry field names only, never the original file name.
	var fields []string
	var metadata string
	if err := f.pool.QueryRow(
		ctx,
		`SELECT changed_fields, metadata::text FROM audit_events WHERE action='media_item.created' ORDER BY occurred_at LIMIT 1`,
	).Scan(&fields, &metadata); err != nil {
		t.Fatal(err)
	}
	if metadata != "{}" || strings.Contains(strings.Join(fields, ","), "Poster") {
		t.Fatalf("audit leaks content: %v %s", fields, metadata)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE action='media_item.deleted'`, 2)
}

func ptr[T any](value T) *T { return &value }

func TestSignageScenesValidationConcurrencyLayoutChangeAndReferences(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	image := f.uploadImage(t, "pic.jpg")
	video, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{Name: "v.mp4", ContentType: "video/mp4", Body: bytes.NewReader(signageMP4(64))},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	machine := f.machine(t, "Printer A")
	template, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{Name: "T", Tone: "info", Title: "Hi"},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}

	input := sceneInput("Lobby")
	input.Blocks = sceneBlocks(
		sceneBlock("left", json.RawMessage(`{"type":"image","mediaId":"`+image.ID.String()+`","fit":"cover","dim":0}`)),
		sceneBlock("right", json.RawMessage(
			`{"type":"status","machineIds":["`+machine.String()+`"],"showProgress":true,"showRemaining":false}`,
		)),
	)
	scene, err := f.service.CreateScene(ctx, f.admin, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	if scene.Version != 1 || len(scene.Blocks) != 2 || scene.Blocks[0].ID != "left" || scene.BackgroundAssetID != nil {
		t.Fatalf("scene = %#v", scene)
	}
	read, err := f.service.GetScene(ctx, f.admin, scene.ID)
	if err != nil || string(read.Blocks[0].Widget) != string(scene.Blocks[0].Widget) || read.Blocks[1].ID != "right" {
		t.Fatalf("read = %#v, %v", read, err)
	}
	blank, err := f.service.CreateScene(ctx, f.admin, sceneInput("Blank"), nil)
	if err != nil || len(blank.Blocks) != 0 {
		t.Fatalf("blank scene = %#v, %v", blank, err)
	}

	invalid := map[string]struct {
		change func(*signage.SceneInput)
	}{
		"blocks not an array": {func(i *signage.SceneInput) { i.Blocks = json.RawMessage(`{"main":{"type":"empty"}}`) }},
		"duplicate block ids": {func(i *signage.SceneInput) {
			i.Blocks = sceneBlocks(sceneBlock("a", json.RawMessage(`{"type":"empty"}`)), sceneBlock("a", json.RawMessage(`{"type":"empty"}`)))
		}},
		"zero aspect ratio": {func(i *signage.SceneInput) { i.AspectRatio = signage.AspectRatio{Width: 0, Height: 9} }},
		"irreducible ratio": {func(i *signage.SceneInput) { i.AspectRatio = signage.AspectRatio{Width: 1366, Height: 768} }},
		"bad colour":        {func(i *signage.SceneInput) { i.BackgroundColor = "red" }},
		"upper-case colour": {func(i *signage.SceneInput) { i.BackgroundColor = "#ABCDEF" }},
		"dim too high":      {func(i *signage.SceneInput) { i.BackgroundDim = 81 }},
		"bad theme":         {func(i *signage.SceneInput) { i.Theme = "blue" }},
		"empty name":        {func(i *signage.SceneInput) { i.Name = " " }},
		"block style background missing": {func(i *signage.SceneInput) {
			i.Blocks = json.RawMessage(strings.Replace(string(widgetBlocks(json.RawMessage(`{"type":"empty"}`))),
				`"backgroundAssetId":null`, `"backgroundAssetId":"`+ids.New().String()+`"`, 1))
		}},
		"block style font is an image": {func(i *signage.SceneInput) {
			i.Blocks = json.RawMessage(strings.Replace(string(widgetBlocks(json.RawMessage(`{"type":"empty"}`))),
				`"fontFamily":"inherit","fontAssetId":null`, `"fontFamily":"custom","fontAssetId":"`+image.ID.String()+`"`, 1))
		}},
		"background is a video": {func(i *signage.SceneInput) { i.BackgroundAssetID = &video.ID }},
		"background missing": {
			func(i *signage.SceneInput) { missing := ids.New(); i.BackgroundAssetID = &missing },
		},
		"image widget uses video": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(`{"type":"image","mediaId":"` + video.ID.String() + `","fit":"cover","dim":0}`))
		}},
		"video widget uses image": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(`{"type":"video","mediaId":"` + image.ID.String() + `","fit":"cover"}`))
		}},
		"missing machine": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(
				`{"type":"status","machineIds":["` + ids.New().
					String() +
					`"],"showProgress":true,"showRemaining":true}`,
			))
		}},
		"missing template": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(
				`{"type":"announcement","templateIds":["` + ids.New().
					String() +
					`"],"style":"card","whenNone":"empty","fallbackText":"","whenMany":"rotate","rotateSeconds":10}`,
			))
		}},
		"http qr": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(`{"type":"qr","url":"http://insecure.example","caption":""}`))
		}},
		"unknown widget field": {func(i *signage.SceneInput) {
			i.Blocks = widgetBlocks(json.RawMessage(`{"type":"clock","mode":"time","script":"x"}`))
		}},
	}
	for name, item := range invalid {
		candidate := sceneInput("Candidate")
		item.change(&candidate)
		if _, err := f.service.CreateScene(ctx, f.admin, candidate, nil); !apperror.IsCode(err, "validation_failed") {
			t.Errorf("create %s: error = %v, want validation_failed", name, err)
		}
		if _, err := f.service.UpdateScene(ctx, f.admin, scene.ID, scene.Version, candidate, nil); !apperror.IsCode(
			err,
			"validation_failed",
		) {
			t.Errorf("update %s: error = %v, want validation_failed", name, err)
		}
	}
	assertCount(t, f.pool, `SELECT count(*) FROM signage_scenes`, 2)

	// A widget that filters announcements by template makes the template undeletable.
	filtered := sceneInput("Announcer")
	filtered.Blocks = widgetBlocks(json.RawMessage(
		`{"type":"announcement","templateIds":["` + template.ID.String() + `"],"style":"card","whenNone":"empty","fallbackText":"","whenMany":"rotate","rotateSeconds":10}`,
	))
	announcer, err := f.service.CreateScene(ctx, f.admin, filtered, nil)
	if err != nil {
		t.Fatal(err)
	}
	expectInUse(t, f.service.DeleteTemplate(ctx, f.admin, template.ID, template.Version, nil), "scene")
	if err := f.service.DeleteScene(ctx, f.admin, announcer.ID, announcer.Version, nil); err != nil {
		t.Fatal(err)
	}

	// Optimistic concurrency.
	renamed := sceneInput("Lobby renamed")
	renamed.Blocks = input.Blocks
	updated, err := f.service.UpdateScene(ctx, f.admin, scene.ID, scene.Version, renamed, nil)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Version != 2 || updated.Name != "Lobby renamed" || len(updated.Blocks) != 2 ||
		string(updated.Blocks[0].Widget) != string(scene.Blocks[0].Widget) {
		t.Fatalf("update must keep the sent blocks: %#v", updated)
	}
	if _, err := f.service.UpdateScene(ctx, f.admin, scene.ID, scene.Version, renamed, nil); !apperror.IsCode(
		err,
		"stale_write",
	) {
		t.Fatalf("stale update: %v", err)
	}
	if err := f.service.DeleteScene(ctx, f.admin, scene.ID, scene.Version, nil); !apperror.IsCode(err, "stale_write") {
		t.Fatalf("stale delete: %v", err)
	}
	if _, err := f.service.UpdateScene(ctx, f.admin, ids.New(), 1, renamed, nil); !apperror.IsCode(
		err,
		"not_found",
	) {
		t.Fatalf("unknown scene: %v", err)
	}
	if _, err := f.service.UpdateScene(ctx, f.admin, scene.ID, 0, renamed, nil); !apperror.IsCode(
		err,
		"validation_failed",
	) {
		t.Fatalf("zero version: %v", err)
	}

	// An update replaces every block; the array order is the stacking order.
	reordered := sceneInput("Lobby renamed")
	reordered.Blocks = sceneBlocks(
		sceneBlock("right", json.RawMessage(`{"type":"clock","mode":"time"}`)),
		sceneBlock("left", json.RawMessage(`{"type":"empty"}`)),
	)
	replaced, err := f.service.UpdateScene(ctx, f.admin, scene.ID, updated.Version, reordered, nil)
	if err != nil || len(replaced.Blocks) != 2 || replaced.Blocks[0].ID != "right" ||
		string(replaced.Blocks[1].Widget) != `{"type":"empty"}` {
		t.Fatalf("replaced blocks = %#v, %v", replaced, err)
	}

	// A default scene list blocks scene deletion, and so does a rule's scene list.
	scene, _ = f.service.GetScene(ctx, f.admin, scene.ID)
	display := f.display(t, "Entrance", sceneList(scene.ID))
	expectInUse(t, f.service.DeleteScene(ctx, f.admin, scene.ID, scene.Version, nil), "display")
	ruleScene := f.scene(t, "Rule target")
	f.insertRule(t, display, 0, "condition_kind, weekdays, time_from, time_to",
		[]any{"time_window", "{1,2,3}", "08:00", "12:00"}, scene.ID, ruleScene.ID)
	expectInUse(t, f.service.DeleteScene(ctx, f.admin, ruleScene.ID, ruleScene.Version, nil), "rule")
	expectInUse(t, f.service.DeleteScene(ctx, f.admin, scene.ID, scene.Version, nil), "rule", "display")
	if _, err := f.pool.Exec(ctx, `DELETE FROM signage_rules`); err != nil {
		t.Fatal(err)
	}
	if err := f.service.DeleteScene(ctx, f.admin, ruleScene.ID, ruleScene.Version, nil); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"signage_scene.created", "signage_scene.updated", "signage_scene.deleted"} {
		var count int
		if err := f.pool.QueryRow(
			ctx,
			`SELECT count(*) FROM audit_events WHERE action=$1`,
			action,
		).Scan(&count); err != nil ||
			count == 0 {
			t.Fatalf("no audit row for %s (%v)", action, err)
		}
	}
	var fields []string
	var metadata string
	if err := f.pool.QueryRow(
		ctx,
		`SELECT changed_fields, metadata::text FROM audit_events WHERE action='signage_scene.updated' ORDER BY occurred_at LIMIT 1`,
	).Scan(&fields, &metadata); err != nil {
		t.Fatal(err)
	}
	if metadata != "{}" || strings.Contains(strings.Join(fields, ","), "Lobby") {
		t.Fatalf("scene audit leaks content: %v %s", fields, metadata)
	}
}

func TestSignageTemplatesAndAnnouncementLifecycle(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	machine := f.machine(t, "Laser")
	defaults := sceneList(f.scene(t, "Default").ID)
	display := f.display(t, "Entrance", defaults)
	otherDisplay := f.display(t, "Workshop", defaults)

	input := signage.TemplateInput{
		Name:  "Machine down",
		Tone:  "warning",
		Title: "{machine} out of order",
		Body:  "Back {back_on}. Room {room}. {display} at {location}. {ends}",
		Fields: []signage.TemplateField{
			{Key: "machine", Label: "Machine", Type: "machine", Required: true},
			{Key: "back_on", Label: "Back on", Type: "datetime"},
			{Key: "room", Label: "Room", Type: "choice", Options: []string{"Wood", "Metal"}, DefaultValue: "Wood"},
		},
	}
	template, err := f.service.CreateTemplate(ctx, f.admin, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	if template.Version != 1 || len(template.Fields) != 3 || template.Fields[2].Options[1] != "Metal" {
		t.Fatalf("template = %#v", template)
	}
	for name, change := range map[string]func(*signage.TemplateInput){
		"unknown placeholder": func(i *signage.TemplateInput) { i.Body = "{nobody}" },
		"built-in key":        func(i *signage.TemplateInput) { i.Fields[0].Key = "display" },
	} {
		candidate := input
		candidate.Fields = append([]signage.TemplateField(nil), input.Fields...)
		change(&candidate)
		_, err := f.service.CreateTemplate(ctx, f.admin, candidate, nil)
		if name == "unknown placeholder" {
			expectAppCode(t, err, "unknown_placeholders")
		} else {
			expectAppCode(t, err, "validation_failed")
		}
	}
	// Editing: stale version, unknown placeholder, success.
	edited := input
	edited.Name = "Machine out of order"
	if _, err := f.service.UpdateTemplate(ctx, f.admin, template.ID, 7, edited, nil); !apperror.IsCode(
		err,
		"stale_write",
	) {
		t.Fatalf("stale template update: %v", err)
	}
	broken := edited
	broken.Title = "{unknown_thing}"
	if _, err := f.service.UpdateTemplate(ctx, f.admin, template.ID, template.Version, broken, nil); !apperror.IsCode(
		err,
		"unknown_placeholders",
	) {
		t.Fatalf("unknown placeholder on update: %v", err)
	}
	template, err = f.service.UpdateTemplate(ctx, f.admin, template.ID, template.Version, edited, nil)
	if err != nil || template.Version != 2 || template.Name != "Machine out of order" {
		t.Fatalf("template update = %#v, %v", template, err)
	}

	// Starting: validation per type and required.
	start := signage.AnnouncementInput{
		TemplateID:  template.ID,
		Values:      map[string]string{"machine": machine.String(), "back_on": "2026-10-23T09:00"},
		AllDisplays: true,
	}
	cases := map[string]func(*signage.AnnouncementInput){
		"required missing":  func(i *signage.AnnouncementInput) { i.Values = map[string]string{"back_on": "2026-10-23T09:00"} },
		"unknown key":       func(i *signage.AnnouncementInput) { i.Values["colour"] = "red" },
		"bad datetime":      func(i *signage.AnnouncementInput) { i.Values["back_on"] = "tomorrow" },
		"bad choice":        func(i *signage.AnnouncementInput) { i.Values["room"] = "Attic" },
		"machine not an id": func(i *signage.AnnouncementInput) { i.Values["machine"] = "laser" },
		"machine missing":   func(i *signage.AnnouncementInput) { i.Values["machine"] = ids.New().String() },
		"all and selected":  func(i *signage.AnnouncementInput) { i.DisplayIDs = []uuid.UUID{display} },
		"no target":         func(i *signage.AnnouncementInput) { i.AllDisplays = false },
		"display missing": func(i *signage.AnnouncementInput) {
			i.AllDisplays = false
			i.DisplayIDs = []uuid.UUID{ids.New()}
		},
		"template missing": func(i *signage.AnnouncementInput) { i.TemplateID = ids.New() },
		"end in the past":  func(i *signage.AnnouncementInput) { past := time.Now().Add(-time.Hour); i.EndsAt = &past },
		"end before start": func(i *signage.AnnouncementInput) {
			later := time.Now().Add(2 * time.Hour)
			end := time.Now().Add(time.Hour)
			i.StartsAt, i.EndsAt = &later, &end
		},
	}
	for name, change := range cases {
		candidate := start
		candidate.Values = map[string]string{"machine": machine.String(), "back_on": "2026-10-23T09:00"}
		change(&candidate)
		if _, err := f.service.StartAnnouncement(ctx, f.admin, candidate, nil); !apperror.IsCode(
			err,
			"validation_failed",
		) {
			t.Errorf("%s: error = %v, want validation_failed", name, err)
		}
	}
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements`, 0)

	// A running announcement for all displays; defaults fill missing optional values.
	running, err := f.service.StartAnnouncement(ctx, f.admin, start, nil)
	if err != nil {
		t.Fatal(err)
	}
	if running.Status != "active" || !running.AllDisplays || len(running.DisplayIDs) != 0 || running.EndsAt != nil ||
		running.Values["room"] != "Wood" ||
		running.Version != 1 {
		t.Fatalf("running = %#v", running)
	}
	if running.Rendered.Title != "Laser out of order" || running.Rendered.Tone != "warning" ||
		!strings.Contains(
			running.Rendered.Body,
			"Room Wood.",
		) || !strings.Contains(running.Rendered.Body, "{display} at {location}") || !strings.Contains(running.Rendered.Body, "until further notice") {
		t.Fatalf("rendered = %#v", running.Rendered)
	}

	// Scheduled announcement for selected displays.
	startsAt, endsAt := time.Now().Add(time.Hour), time.Now().Add(3*time.Hour)
	scheduled, err := f.service.StartAnnouncement(ctx, f.admin, signage.AnnouncementInput{
		TemplateID: template.ID, Values: map[string]string{"machine": machine.String()}, DisplayIDs: []uuid.UUID{
			otherDisplay,
			display,
			display,
		}, StartsAt: &startsAt, EndsAt: &endsAt,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if scheduled.Status != "scheduled" || scheduled.AllDisplays || len(scheduled.DisplayIDs) != 2 ||
		scheduled.EndsAt == nil ||
		strings.Contains(scheduled.Rendered.Body, "until further notice") {
		t.Fatalf("scheduled = %#v", scheduled)
	}

	// Ended announcements are hidden, and removed 30 days after they ended by the retention handler.
	ended, recent := ids.New(), ids.New()
	for id, endedAgo := range map[uuid.UUID]string{ended: "31 days", recent: "2 hours"} {
		if _, err := f.pool.Exec(
			ctx,
			`INSERT INTO signage_announcements (id, template_id, all_displays, starts_at, ends_at) VALUES ($1, $2, true, now() - interval '40 days', now() - $3::interval)`,
			id,
			template.ID,
			endedAgo,
		); err != nil {
			t.Fatal(err)
		}
		if _, err := f.pool.Exec(
			ctx,
			`INSERT INTO signage_announcement_values (announcement_id, key, value) VALUES ($1, 'machine', $2)`,
			id,
			machine.String(),
		); err != nil {
			t.Fatal(err)
		}
	}
	listed, err := f.service.ListAnnouncements(ctx, f.admin)
	if err != nil {
		t.Fatal(err)
	}
	if len(listed) != 2 || listed[0].ID != running.ID || listed[1].ID != scheduled.ID {
		t.Fatalf("listed = %#v", listed)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements WHERE id=$1`, 1, ended)
	if affected := applyRetention(t, f.pool, signage.AnnouncementRetention(), time.Now().Add(-30*24*time.Hour)); affected != 1 {
		t.Fatalf("retention affected %d, want 1", affected)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements WHERE id=$1`, 0, ended)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcement_values WHERE announcement_id=$1`, 0, ended)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements WHERE id=$1`, 1, recent)
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM audit_events WHERE action='signage_announcement.expired' AND resource_id=$1 AND actor_type='system'`,
		1,
		ended,
	)
	if _, err := f.service.GetAnnouncement(ctx, f.admin, recent); !apperror.IsCode(err, "not_found") {
		t.Fatalf("ended announcement visible: %v", err)
	}
	if _, err := f.service.UpdateAnnouncement(
		ctx,
		f.admin,
		recent,
		1,
		signage.AnnouncementInput{
			Values:      map[string]string{"machine": machine.String()},
			AllDisplays: true,
			StartsAt:    &startsAt,
		},
		nil,
	); !apperror.IsCode(
		err,
		"not_found",
	) {
		t.Fatalf("ended announcement editable: %v", err)
	}

	// Editing: stale write, changed targets and values.
	newEnd := time.Now().Add(5 * time.Hour)
	edit := signage.AnnouncementInput{
		Values:     map[string]string{"machine": machine.String(), "room": "Metal"},
		DisplayIDs: []uuid.UUID{display},
		StartsAt:   &startsAt,
		EndsAt:     &newEnd,
	}
	if _, err := f.service.UpdateAnnouncement(ctx, f.admin, scheduled.ID, 9, edit, nil); !apperror.IsCode(
		err,
		"stale_write",
	) {
		t.Fatalf("stale announcement edit: %v", err)
	}
	if _, err := f.service.UpdateAnnouncement(
		ctx,
		f.admin,
		scheduled.ID,
		scheduled.Version,
		signage.AnnouncementInput{Values: map[string]string{"machine": machine.String()}, AllDisplays: true},
		nil,
	); !apperror.IsCode(
		err,
		"validation_failed",
	) {
		t.Fatalf("edit without startsAt: %v", err)
	}
	editedAnnouncement, err := f.service.UpdateAnnouncement(ctx, f.admin, scheduled.ID, scheduled.Version, edit, nil)
	if err != nil {
		t.Fatal(err)
	}
	if editedAnnouncement.Version != 2 || len(editedAnnouncement.DisplayIDs) != 1 ||
		editedAnnouncement.DisplayIDs[0] != display ||
		editedAnnouncement.Values["room"] != "Metal" {
		t.Fatalf("edited = %#v", editedAnnouncement)
	}
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM signage_announcement_displays WHERE announcement_id=$1`,
		1,
		scheduled.ID,
	)

	// Deleting a template is blocked while announcements run, a rule filters it or a widget uses it.
	expectInUse(
		t,
		f.service.DeleteTemplate(ctx, f.admin, template.ID, template.Version, nil),
		"announcement",
		"announcement",
	)
	// Stopping hard-deletes the announcement with its values and targets.
	if err := f.service.StopAnnouncement(ctx, f.admin, scheduled.ID, 1, nil); !apperror.IsCode(err, "stale_write") {
		t.Fatalf("stale stop: %v", err)
	}
	if err := f.service.StopAnnouncement(ctx, f.admin, scheduled.ID, editedAnnouncement.Version, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.service.StopAnnouncement(ctx, f.admin, running.ID, running.Version, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM signage_announcement_values WHERE announcement_id IN ($1, $2)`,
		0,
		scheduled.ID,
		running.ID,
	)
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM signage_announcement_displays WHERE announcement_id=$1`,
		0,
		scheduled.ID,
	)
	if err := f.service.StopAnnouncement(ctx, f.admin, running.ID, running.Version, nil); !apperror.IsCode(
		err,
		"not_found",
	) {
		t.Fatalf("second stop: %v", err)
	}

	// A rule filtering this template also blocks deletion.
	scene := f.scene(t, "Rule scene")
	f.insertRule(t, display, 0, "condition_kind, announcement_template_ids",
		[]any{"announcement_active", "{" + template.ID.String() + "}"}, scene.ID)
	expectInUse(t, f.service.DeleteTemplate(ctx, f.admin, template.ID, template.Version, nil), "rule")
	if _, err := f.pool.Exec(ctx, `DELETE FROM signage_rules`); err != nil {
		t.Fatal(err)
	}
	// Only the already ended announcement is left: it is deleted together with the template.
	if err := f.service.DeleteTemplate(ctx, f.admin, template.ID, template.Version, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements`, 0)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcement_template_fields`, 0)
}

func TestSignageTemplateUpdateDropsValuesOfRemovedFields(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	template, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{Name: "Notice", Tone: "info", Title: "{a}", Body: "{b}", Fields: []signage.TemplateField{
			{Key: "a", Label: "A", Type: "text"}, {Key: "b", Label: "B", Type: "text"},
		}},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	announcement, err := f.service.StartAnnouncement(
		ctx,
		f.admin,
		signage.AnnouncementInput{
			TemplateID:  template.ID,
			Values:      map[string]string{"a": "one", "b": "two"},
			AllDisplays: true,
		},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.UpdateTemplate(
		ctx,
		f.admin,
		template.ID,
		template.Version,
		signage.TemplateInput{
			Name:   "Notice",
			Tone:   "info",
			Title:  "{a}",
			Body:   "",
			Fields: []signage.TemplateField{{Key: "a", Label: "A", Type: "text"}},
		},
		nil,
	); err != nil {
		t.Fatal(err)
	}
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM signage_announcement_values WHERE announcement_id=$1`,
		1,
		announcement.ID,
	)
	read, err := f.service.GetAnnouncement(ctx, f.admin, announcement.ID)
	if err != nil || read.Values["a"] != "one" || read.Values["b"] != "" || read.Rendered.Title != "one" {
		t.Fatalf("announcement after template edit = %#v, %v", read, err)
	}
}

// TestSignageMutationsAndAuditShareOneTransaction makes the audit insert fail and checks that nothing else was kept.
func TestSignageMutationsAndAuditShareOneTransaction(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	if _, err := f.pool.Exec(
		ctx,
		`CREATE FUNCTION reject_signage_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action LIKE 'signage_%' OR NEW.action LIKE 'media_%' THEN RAISE EXCEPTION 'forced signage audit failure'; END IF; RETURN NEW; END; $$`,
	); err != nil {
		t.Fatal(err)
	}
	scene := f.scene(t, "Existing")
	template, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{
			Name:   "T",
			Tone:   "info",
			Title:  "Hi",
			Body:   "",
			Fields: []signage.TemplateField{{Key: "who", Label: "Who", Type: "text"}},
		},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	announcement, err := f.service.StartAnnouncement(
		ctx,
		f.admin,
		signage.AnnouncementInput{TemplateID: template.ID, Values: map[string]string{"who": "kept"}, AllDisplays: true},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	asset := f.uploadImage(t, "kept.jpg")
	if _, err := f.pool.Exec(
		ctx,
		`CREATE TRIGGER reject_signage_audit_insert BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_signage_audit()`,
	); err != nil {
		t.Fatal(err)
	}
	startsAt := time.Now()

	if _, err := f.service.CreateScene(ctx, f.admin, sceneInput("Never"), nil); err == nil {
		t.Fatal("scene committed without audit")
	}
	if _, err := f.service.UpdateScene(
		ctx,
		f.admin,
		scene.ID,
		scene.Version,
		sceneInput("Renamed"),
		nil,
	); err == nil {
		t.Fatal("scene update committed without audit")
	}
	if err := f.service.DeleteScene(ctx, f.admin, scene.ID, scene.Version, nil); err == nil {
		t.Fatal("scene delete committed without audit")
	}
	if _, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{Name: "Never", Tone: "info", Title: "T"},
		nil,
	); err == nil {
		t.Fatal("template committed without audit")
	}
	if _, err := f.service.UpdateTemplate(
		ctx,
		f.admin,
		template.ID,
		template.Version,
		signage.TemplateInput{Name: "Renamed", Tone: "info", Title: "T"},
		nil,
	); err == nil {
		t.Fatal("template update committed without audit")
	}
	if _, err := f.service.StartAnnouncement(
		ctx,
		f.admin,
		signage.AnnouncementInput{TemplateID: template.ID, Values: map[string]string{"who": "lost"}, AllDisplays: true},
		nil,
	); err == nil {
		t.Fatal("announcement committed without audit")
	}
	if _, err := f.service.UpdateAnnouncement(
		ctx,
		f.admin,
		announcement.ID,
		announcement.Version,
		signage.AnnouncementInput{Values: map[string]string{"who": "changed"}, AllDisplays: true, StartsAt: &startsAt},
		nil,
	); err == nil {
		t.Fatal("announcement update committed without audit")
	}
	if err := f.service.StopAnnouncement(ctx, f.admin, announcement.ID, announcement.Version, nil); err == nil {
		t.Fatal("announcement stop committed without audit")
	}
	if _, err := f.renameMedia(ctx, f.admin, asset.ID, "renamed.jpg"); err == nil {
		t.Fatal("asset rename committed without audit")
	}
	if err := f.media.Delete(ctx, f.admin, asset.ID, nil); err == nil {
		t.Fatal("asset delete committed without audit")
	}
	if _, err := f.media.Upload(
		ctx,
		f.admin,
		media.UploadInput{Name: "never.jpg", ContentType: "image/jpeg", Body: bytes.NewReader(signageJPEG(t, 8, 8))},
		nil,
	); err == nil {
		t.Fatal("asset upload committed without audit")
	}

	assertCount(t, f.pool, `SELECT count(*) FROM signage_scenes WHERE name='Existing'`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_scenes`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcement_templates WHERE name='T' AND version=1`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcement_templates`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements WHERE version=1`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcements`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM signage_announcement_values WHERE value='kept'`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM media_items WHERE name='kept.jpg'`, 1)
	assertCount(t, f.pool, `SELECT count(*) FROM media_items`, 1)
	// The failed upload also removed its stored bytes again.
	assertCount(t, f.pool, `SELECT count(*) FROM files`, 1)
}

func TestSignageAnnouncementAuditContainsFieldNamesOnly(t *testing.T) {
	f := newSignageFixture(t)
	ctx := testContext(t)
	template, err := f.service.CreateTemplate(
		ctx,
		f.admin,
		signage.TemplateInput{
			Name:   "Notice",
			Tone:   "info",
			Title:  "{who}",
			Fields: []signage.TemplateField{{Key: "who", Label: "Who", Type: "text"}},
		},
		nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.StartAnnouncement(
		ctx,
		f.admin,
		signage.AnnouncementInput{
			TemplateID:  template.ID,
			Values:      map[string]string{"who": "SECRET-MESSAGE-TEXT"},
			AllDisplays: true,
		},
		nil,
	); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := f.pool.QueryRow(
		ctx,
		`SELECT count(*) FROM audit_events WHERE (changed_fields::text || metadata::text) LIKE '%SECRET-MESSAGE-TEXT%'`,
	).Scan(&count); err != nil ||
		count != 0 {
		t.Fatalf("announcement value reached the audit log (%d, %v)", count, err)
	}
	assertCount(
		t,
		f.pool,
		`SELECT count(*) FROM audit_events WHERE action='signage_announcement.started' AND actor_type='user'`,
		1,
	)
}

func TestSignageHTTPContractUploadDownloadScenesAndPermissions(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	cfg := integrationConfig(t)
	cfg.LocalStorageRoot = t.TempDir()
	cfg.SessionCookieName = "makerspace_session"
	cfg.CSRFCookieName = "makerspace_csrf"
	_, editor := signageActor(
		t,
		pool,
		"http-editor",
		authorization.SignageRead,
		authorization.SignageContentManage,
		authorization.SignageOverride,
	)
	_, viewer := signageActor(t, pool, "http-viewer", authorization.SignageRead)
	_, outsider := signageActor(t, pool, "http-outsider", authorization.SignageContentManage)
	handler, err := httpapi.NewHandler(pool, cfg, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	login := func(account seededAccount) (*http.Client, string) {
		session, csrf := insertTestSession(t, pool, account)
		elevateMasterSessions(t, pool)
		return clientWithSession(t, server.URL, session, csrf), csrf
	}
	editorClient, editorCSRF := login(editor)
	viewerClient, viewerCSRF := login(viewer)
	outsiderClient, outsiderCSRF := login(outsider)
	origin := cfg.PublicBaseURL.String()
	api := server.URL + "/api/v1"
	send := func(client *http.Client, csrf, method, path string, body any, headers map[string]string) *http.Response {
		var reader io.Reader
		if raw, ok := body.([]byte); ok {
			reader = bytes.NewReader(raw)
		} else if body != nil {
			encoded, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			reader = bytes.NewReader(encoded)
		}
		request, err := http.NewRequestWithContext(ctx, method, api+path, reader)
		if err != nil {
			t.Fatal(err)
		}
		if _, raw := body.([]byte); raw {
			request.Header.Set("Content-Type", "application/octet-stream")
		} else if body != nil {
			request.Header.Set("Content-Type", "application/json")
		}
		request.Header.Set("Origin", origin)
		request.Header.Set("X-CSRF-Token", csrf)
		for key, value := range headers {
			request.Header.Set(key, value)
		}
		response, err := client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		return response
	}
	decode := func(response *http.Response) map[string]any {
		t.Helper()
		defer response.Body.Close()
		var value map[string]any
		if err := json.NewDecoder(response.Body).Decode(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}

	// Scenes are readable with signage.read only.
	response := send(viewerClient, viewerCSRF, http.MethodGet, "/signage/scenes", nil, nil)
	assertStatus(t, response, http.StatusOK)
	response.Body.Close()
	response = send(outsiderClient, outsiderCSRF, http.MethodGet, "/signage/scenes", nil, nil)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()

	// Upload: read-only callers are refused, content managers succeed.
	imageBytes := signageJPEG(t, 40, 30)
	uploadHeaders := map[string]string{"X-File-Name": "poster.jpg", "X-File-Content-Type": "image/jpeg"}
	response = send(viewerClient, viewerCSRF, http.MethodPost, "/media", imageBytes, uploadHeaders)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()
	response = send(
		editorClient,
		editorCSRF,
		http.MethodPost,
		"/media",
		imageBytes,
		map[string]string{"X-File-Name": "poster.jpg", "X-File-Content-Type": "application/pdf"},
	)
	assertStatus(t, response, http.StatusBadRequest)
	response.Body.Close()
	response = send(editorClient, editorCSRF, http.MethodPost, "/media", imageBytes, uploadHeaders)
	assertStatus(t, response, http.StatusCreated)
	asset := decode(response)
	assetID := asset["id"].(string)
	if asset["kind"] != "image" || asset["width"] != float64(40) || asset["height"] != float64(30) ||
		asset["durationMs"] != nil {
		t.Fatalf("asset = %#v", asset)
	}
	response = send(
		editorClient,
		editorCSRF,
		http.MethodPost,
		"/media",
		signageMP4(2<<20),
		map[string]string{
			"X-File-Name":         "clip.mp4",
			"X-File-Content-Type": "video/mp4",
			"X-Asset-Width":       "1280",
			"X-Asset-Height":      "720",
			"X-Asset-Duration-Ms": "5000",
		},
	)
	assertStatus(t, response, http.StatusCreated)
	if clip := decode(response); clip["kind"] != "video" || clip["width"] != float64(1280) ||
		clip["durationMs"] != float64(5000) {
		t.Fatalf("clip = %#v", clip)
	}

	// Download is private, uncached and sandboxed; outsiders without read cannot fetch it.
	response = send(viewerClient, viewerCSRF, http.MethodGet, "/media/"+assetID+"/content", nil, nil)
	assertStatus(t, response, http.StatusOK)
	served := readResponse(t, response)
	if !bytes.Equal(served, imageBytes) || response.Header.Get("Content-Type") != "image/jpeg" ||
		response.Header.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(response.Header.Get("Cache-Control"), "no-store") ||
		!strings.Contains(response.Header.Get("Cache-Control"), "private") ||
		!strings.Contains(response.Header.Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("download headers/bytes wrong: %v", response.Header)
	}
	response = send(outsiderClient, outsiderCSRF, http.MethodGet, "/media/"+assetID+"/content", nil, nil)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()

	// Scenes through the block schema with the union-typed widget.
	block := func(id string, widget map[string]any) map[string]any {
		var style map[string]any
		if err := json.Unmarshal([]byte(testBlockStyle), &style); err != nil {
			t.Fatal(err)
		}
		return map[string]any{
			"id": id, "name": id, "x": 0, "y": 0, "w": 960, "h": 1080, "hidden": false, "locked": false,
			"widget": widget, "style": style,
		}
	}
	scene := map[string]any{
		"name":            "Welcome",
		"aspectRatio":     map[string]any{"width": 16, "height": 9},
		"backgroundColor": "#102030",
		"backgroundFit":   "cover",
		"backgroundDim":   10,
		"theme":           "dark",
		"blocks": []any{
			block("left", map[string]any{"type": "image", "mediaId": assetID, "fit": "cover", "dim": 0}),
			block("right", map[string]any{"type": "qr", "url": "https://makerspace.example/join", "caption": "Join"}),
		},
	}
	response = send(viewerClient, viewerCSRF, http.MethodPost, "/signage/scenes", scene, nil)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()
	response = send(editorClient, editorCSRF, http.MethodPost, "/signage/scenes", scene, nil)
	assertStatus(t, response, http.StatusCreated)
	created := decode(response)
	sceneID := created["id"].(string)
	if created["version"] != float64(1) || blockOf(created, "left")["widget"].(map[string]any)["mediaId"] != assetID ||
		blockOf(created, "right")["widget"].(map[string]any)["url"] != "https://makerspace.example/join" {
		t.Fatalf("created scene = %#v", created)
	}
	bad := map[string]any{}
	for key, value := range scene {
		bad[key] = value
	}
	bad["blocks"] = []any{block("left", map[string]any{"type": "clock", "mode": "time", "html": "<b>"})}
	response = send(editorClient, editorCSRF, http.MethodPost, "/signage/scenes", bad, nil)
	if response.StatusCode != http.StatusBadRequest && response.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("unknown widget field status = %d", response.StatusCode)
	}
	response.Body.Close()
	bad["blocks"] = []any{block("left", map[string]any{"type": "qr", "url": "http://plain.example", "caption": ""})}
	response = send(editorClient, editorCSRF, http.MethodPost, "/signage/scenes", bad, nil)
	if response.StatusCode != http.StatusBadRequest && response.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("http QR status = %d", response.StatusCode)
	}
	response.Body.Close()

	// An update replaces the blocks; stale versions conflict.
	update := map[string]any{
		"expectedVersion": 1,
		"name":            "Welcome",
		"aspectRatio":     map[string]any{"width": 16, "height": 9},
		"blocks":          []any{scene["blocks"].([]any)[1], scene["blocks"].([]any)[0]},
		"backgroundColor": "#102030",
		"backgroundFit":   "cover",
		"backgroundDim":   10,
		"theme":           "dark",
		"fontFamily":      "sans",
		"fontAssetId":     nil,
	}
	response = send(editorClient, editorCSRF, http.MethodPut, "/signage/scenes/"+sceneID, update, nil)
	assertStatus(t, response, http.StatusOK)
	moved := decode(response)["blocks"].([]any)
	if len(moved) != 2 || moved[0].(map[string]any)["id"] != "right" || moved[1].(map[string]any)["id"] != "left" {
		t.Fatalf("updated blocks = %#v", moved)
	}
	response = send(editorClient, editorCSRF, http.MethodPut, "/signage/scenes/"+sceneID, update, nil)
	assertStatus(t, response, http.StatusConflict)
	if conflict := decode(response); conflict["code"] != "stale_write" {
		t.Fatalf("stale write body = %#v", conflict)
	}

	// Deleting a referenced asset is a 409 listing the scene.
	response = send(editorClient, editorCSRF, http.MethodDelete, "/media/"+assetID, nil, nil)
	assertStatus(t, response, http.StatusConflict)
	conflict := decode(response)
	details, _ := conflict["details"].(map[string]any)
	references, _ := details["references"].([]any)
	if conflict["code"] != "media_in_use" || len(references) != 1 ||
		references[0].(map[string]any)["id"] != sceneID ||
		references[0].(map[string]any)["kind"] != "scene" {
		t.Fatalf("in-use body = %#v", conflict)
	}
	response = send(outsiderClient, outsiderCSRF, http.MethodGet, "/signage/scenes", nil, nil)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()

	// Template and announcement round trip over HTTP.
	response = send(editorClient, editorCSRF, http.MethodPost, "/signage/announcement-templates", map[string]any{
		"name": "Closed", "tone": "warning", "title": "Closed until {back_on}", "body": "{ends}",
		"fields": []any{
			map[string]any{
				"key":          "back_on",
				"label":        "Back on",
				"type":         "time",
				"required":     true,
				"defaultValue": "",
				"helperText":   "",
				"options":      []any{},
			},
		},
	}, nil)
	assertStatus(t, response, http.StatusCreated)
	templateID := decode(response)["id"].(string)
	response = send(
		editorClient,
		editorCSRF,
		http.MethodPost,
		"/signage/announcements",
		map[string]any{
			"templateId":  templateID,
			"values":      map[string]any{"back_on": "14:30"},
			"allDisplays": true,
			"displayIds":  []any{},
			"groupIds":    []any{},
		},
		nil,
	)
	assertStatus(t, response, http.StatusCreated)
	announcement := decode(response)
	rendered := announcement["rendered"].(map[string]any)
	if announcement["status"] != "active" || rendered["title"] != "Closed until 14:30" ||
		rendered["body"] != "until further notice" ||
		announcement["endsAt"] != nil {
		t.Fatalf("announcement = %#v", announcement)
	}
	response = send(
		viewerClient,
		viewerCSRF,
		http.MethodPost,
		"/signage/announcements",
		map[string]any{
			"templateId":  templateID,
			"values":      map[string]any{"back_on": "14:30"},
			"allDisplays": true,
			"displayIds":  []any{},
			"groupIds":    []any{},
		},
		nil,
	)
	assertStatus(t, response, http.StatusForbidden)
	response.Body.Close()
	response = send(viewerClient, viewerCSRF, http.MethodGet, "/signage/announcements", nil, nil)
	assertStatus(t, response, http.StatusOK)
	if items := decode(response)["items"].([]any); len(items) != 1 {
		t.Fatalf("announcement list = %#v", items)
	}
	response = send(
		editorClient,
		editorCSRF,
		http.MethodDelete,
		"/signage/announcements/"+announcement["id"].(string),
		map[string]any{"expectedVersion": 1},
		nil,
	)
	assertStatus(t, response, http.StatusNoContent)
	response.Body.Close()
	response = send(
		editorClient,
		editorCSRF,
		http.MethodGet,
		"/signage/announcements/"+announcement["id"].(string),
		nil,
		nil,
	)
	assertStatus(t, response, http.StatusNotFound)
	response.Body.Close()
}

var _ = context.Background
