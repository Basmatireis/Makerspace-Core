package integration_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/httpapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type websiteFixture struct {
	pool                              *pgxpool.Pool
	service                           *website.Service
	reader, editor, publisher, nobody authorization.Principal
}

func newWebsiteFixture(t *testing.T) websiteFixture {
	t.Helper()
	pool := migratedPoolMode(t, pgx.QueryExecModeCacheStatement)
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	f := websiteFixture{pool: pool, service: website.NewService(pool, files.NewService(pool, store))}
	f.reader, _ = signageActor(t, pool, "website-reader", authorization.WebsiteRead)
	f.editor, _ = signageActor(t, pool, "website-editor", authorization.WebsiteRead, authorization.WebsiteManage)
	f.publisher, _ = signageActor(
		t, pool, "website-publisher", authorization.WebsiteRead, authorization.WebsiteManage, authorization.WebsitePublish,
	)
	f.nobody, _ = signageActor(t, pool, "website-nobody", authorization.SignageRead)
	return f
}

func germanText(text string) website.Text { return website.Text{De: text} }

func websitePostInput(title string) website.PostInput {
	return website.PostInput{Title: germanText(title), Summary: germanText("Kurz"), Body: germanText("Lang")}
}

func wantWebsiteError(t *testing.T, err error, want *apperror.Error) {
	t.Helper()
	wantAppError(t, err, want.HTTPStatus, want.Code)
}

func (f websiteFixture) uploadImage(t *testing.T, name string) website.Image {
	t.Helper()
	image, err := f.service.UploadImage(testContext(t), f.editor, name, "image/jpeg", bytes.NewReader(signageJPEG(t, 64, 48)), nil)
	if err != nil {
		t.Fatal(err)
	}
	return image
}

// setPlaces tells the app what the website has, with the slug as the name.
func (f websiteFixture) setPlaces(t *testing.T, devices, groups []string) {
	t.Helper()
	places := func(slugs []string) []website.Place {
		result := make([]website.Place, 0, len(slugs))
		for _, slug := range slugs {
			result = append(result, website.Place{Slug: slug, Name: germanText(slug)})
		}
		return result
	}
	if err := f.service.SetPlaces(testContext(t), places(devices), places(groups), nil); err != nil {
		t.Fatal(err)
	}
}

func (f websiteFixture) addMachine(t *testing.T) uuid.UUID {
	t.Helper()
	process, machine := ids.New(), ids.New()
	if _, err := f.pool.Exec(testContext(t), `INSERT INTO processes (id, name, integration) VALUES ($1, 'Website process', 'none')`, process); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(testContext(t), `INSERT INTO machines (id, process_id, name) VALUES ($1, $2, 'Website printer')`, machine, process); err != nil {
		t.Fatal(err)
	}
	return machine
}

func TestWebsitePostsNeedThePublishRightForWhatIsPublic(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)

	if _, err := f.service.ListPosts(ctx, f.nobody); err == nil {
		t.Fatal("posts were listed without website.read")
	}
	_, err := f.service.CreatePost(ctx, f.reader, websitePostInput("Nein"), nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)

	post, err := f.service.CreatePost(ctx, f.editor, websitePostInput("Neue Geräte"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if post.Slug != "neue-geraete" || post.ColorID == uuid.Nil || post.PublishedAt != nil {
		t.Fatalf("post = %+v", post)
	}
	second, err := f.service.CreatePost(ctx, f.editor, websitePostInput("Neue Geräte"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if second.Slug != "neue-geraete-2" || second.ColorID == post.ColorID {
		t.Errorf("the second post has slug %q and the colour of the first: %t", second.Slug, second.ColorID == post.ColorID)
	}

	// A draft is not public.
	_, err = f.service.PublicPost(ctx, post.Slug)
	wantWebsiteError(t, err, apperror.NotFound)
	now := time.Now().UTC()
	_, err = f.service.SetPostPublication(ctx, f.editor, post.ID, post.Version, &now, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)

	// A planned post is not public yet, but only people who may publish can change it.
	later := now.Add(time.Hour)
	planned, err := f.service.SetPostPublication(ctx, f.publisher, post.ID, post.Version, &later, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.PublicPost(ctx, post.Slug)
	wantWebsiteError(t, err, apperror.NotFound)
	_, err = f.service.UpdatePost(ctx, f.editor, post.ID, planned.Version, websitePostInput("Heimlich"), nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)

	banner := f.uploadImage(t, "geplant.jpg")
	withBanner := websitePostInput("Geplant")
	withBanner.BannerImageID = &banner.ID
	pattern := "lathe"
	withBanner.Pattern = &pattern
	planned, err = f.service.UpdatePost(ctx, f.publisher, post.ID, planned.Version, withBanner, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.UpdateImage(ctx, f.editor, banner.ID, banner.Version, website.ImageInput{Name: "x"}, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	publishOnly, _ := signageActor(t, f.pool, "website-publish-only", authorization.WebsitePublish)
	_, err = f.service.SetPostPublication(ctx, publishOnly, post.ID, planned.Version, nil, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)

	earlier := now.Add(-time.Hour)
	published, err := f.service.SetPostPublication(ctx, f.publisher, post.ID, planned.Version, &earlier, nil)
	if err != nil {
		t.Fatal(err)
	}
	if public, err := f.service.PublicPost(ctx, post.Slug); err != nil || public.Pattern == nil || *public.Pattern != pattern {
		t.Fatalf("public post = %+v, %v", public, err)
	}
	wantWebsiteError(t, f.service.DeletePost(ctx, f.editor, post.ID, published.Version, nil), apperror.PermissionDenied)
	_, err = f.service.UpdatePost(ctx, f.publisher, post.ID, post.Version, websitePostInput("Alt"), nil)
	wantWebsiteError(t, err, apperror.StaleWrite)
	_, posts, total, err := f.service.PublicNews(ctx, 10, 0)
	if err != nil || total != 1 || len(posts) != 1 || posts[0].Slug != post.Slug {
		t.Fatalf("public posts = %+v (%d), %v", posts, total, err)
	}
	withdrawn, err := f.service.SetPostPublication(ctx, f.publisher, post.ID, published.Version, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.PublicPost(ctx, post.Slug)
	wantWebsiteError(t, err, apperror.NotFound)
	if err := f.service.DeletePost(ctx, f.editor, post.ID, withdrawn.Version, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE action LIKE 'website_post.%' AND resource_id = $1`, 6, post.ID)
}

func TestWebsiteReadsNeedTheReadPermission(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	image := f.uploadImage(t, "bild.jpg")
	post, err := f.service.CreatePost(ctx, f.editor, websitePostInput("Entwurf"), nil)
	if err != nil {
		t.Fatal(err)
	}
	for name, read := range map[string]func() error{
		"post":       func() error { _, err := f.service.GetPost(ctx, f.nobody, post.ID); return err },
		"notices":    func() error { _, err := f.service.ListNotices(ctx, f.nobody); return err },
		"images":     func() error { _, err := f.service.ListImages(ctx, f.nobody); return err },
		"image data": func() error { _, err := f.service.OpenImage(ctx, f.nobody, image.ID); return err },
		"colours":    func() error { _, err := f.service.ListColors(ctx, f.nobody); return err },
		"material":   func() error { _, err := f.service.ReadMaterial(ctx, f.nobody); return err },
		"machines":   func() error { _, _, err := f.service.ReadMachines(ctx, f.nobody); return err },
	} {
		t.Run(name, func(t *testing.T) { wantWebsiteError(t, read(), apperror.PermissionDenied) })
	}
}

func TestWebsiteNoticeShowsOnlyInItsTime(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	now := time.Now().UTC()
	input := website.NoticeInput{
		Title: germanText("Zu"), Description: germanText("Heute geschlossen"), Published: true,
		StartsAt: now.Add(-time.Hour), EndsAt: now.Add(time.Hour),
	}
	_, err := f.service.CreateNotice(ctx, f.editor, input, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	current, err := f.service.CreateNotice(ctx, f.publisher, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	draft := input
	draft.Published, draft.StartsAt, draft.Title = false, now.Add(-time.Minute), germanText("Entwurf")
	if _, err := f.service.CreateNotice(ctx, f.editor, draft, nil); err != nil {
		t.Fatal(err)
	}
	past := input
	past.StartsAt, past.EndsAt = now.Add(-30*time.Minute), now.Add(-time.Minute)
	if _, err := f.service.CreateNotice(ctx, f.publisher, past, nil); err != nil {
		t.Fatal(err)
	}
	notice, _, _, err := f.service.PublicNews(ctx, 10, 0)
	if err != nil || notice == nil || notice.ID != current.ID || notice.Color == "" {
		t.Fatalf("notice = %+v, %v", notice, err)
	}
	_, err = f.service.UpdateNotice(ctx, f.editor, current.ID, current.Version, draft, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	wantWebsiteError(t, f.service.DeleteNotice(ctx, f.editor, current.ID, current.Version, nil), apperror.PermissionDenied)
	if err := f.service.DeleteNotice(ctx, f.publisher, current.ID, current.Version, nil); err != nil {
		t.Fatal(err)
	}
	if notice, _, _, err = f.service.PublicNews(ctx, 10, 0); err != nil || notice != nil {
		t.Fatalf("notice after deletion = %+v, %v", notice, err)
	}
}

func TestWebsiteImagesArePublicOnlyWhileUsed(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	_, err := f.service.UploadImage(ctx, f.reader, "x.jpg", "image/jpeg", bytes.NewReader(signageJPEG(t, 8, 8)), nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	_, err = f.service.UploadImage(ctx, f.editor, "x.png", "image/png", bytes.NewReader(signageJPEG(t, 8, 8)), nil)
	wantAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")

	image := f.uploadImage(t, "standard.jpg")
	_, err = f.service.PublicImage(ctx, image.ID, image.SHA256)
	wantWebsiteError(t, err, apperror.NotFound)

	// The default image of a colour is the cover of a published post without its own.
	colors, err := f.service.ListColors(ctx, f.reader)
	if err != nil || len(colors) != 4 {
		t.Fatalf("colours = %+v, %v", colors, err)
	}
	colorInput := website.ColorInput{Name: colors[0].Name, Hex: colors[0].Hex, DefaultImageID: &image.ID}
	_, err = f.service.UpdateColor(ctx, f.editor, colors[0].ID, colors[0].Version, colorInput, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	if _, err := f.service.UpdateColor(ctx, f.publisher, colors[0].ID, colors[0].Version, colorInput, nil); err != nil {
		t.Fatal(err)
	}
	input := websitePostInput("Mit Farbe")
	input.ColorID = &colors[0].ID
	post, err := f.service.CreatePost(ctx, f.editor, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Add(-time.Minute)
	if _, err := f.service.SetPostPublication(ctx, f.publisher, post.ID, post.Version, &now, nil); err != nil {
		t.Fatal(err)
	}
	public, err := f.service.PublicPost(ctx, post.Slug)
	if err != nil || public.Cover == nil || public.Cover.ID != image.ID || public.Banner != nil {
		t.Fatalf("public post = %+v, %v", public, err)
	}
	opened, err := f.service.PublicImage(ctx, image.ID, image.SHA256)
	if err != nil {
		t.Fatal(err)
	}
	_ = opened.Reader.Close()
	_, err = f.service.PublicImage(ctx, image.ID, strings.Repeat("0", 64))
	wantWebsiteError(t, err, apperror.NotFound)
	_, err = f.service.UpdateImage(ctx, f.editor, image.ID, image.Version, website.ImageInput{Name: "x"}, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)

	wantAppError(t, f.service.DeleteImage(ctx, f.publisher, image.ID, nil), http.StatusConflict, "website_in_use")
	wantAppError(t, f.service.DeleteColor(ctx, f.publisher, colors[0].ID, nil), http.StatusConflict, "website_in_use")
	wantWebsiteError(t, f.service.DeleteColor(ctx, f.editor, colors[1].ID, nil), apperror.PermissionDenied)
	unused := f.uploadImage(t, "frei.jpg")
	if err := f.service.DeleteImage(ctx, f.editor, unused.ID, nil); err != nil {
		t.Fatal(err)
	}
	for _, color := range colors[1:] {
		if err := f.service.DeleteColor(ctx, f.publisher, color.ID, nil); err != nil {
			t.Fatal(err)
		}
	}
	wantAppError(t, f.service.DeleteColor(ctx, f.publisher, colors[0].ID, nil), http.StatusConflict, "website_last_color")
}

func TestWebsiteMaterialIsHiddenUntilChosen(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	typeID, black, red := ids.New(), ids.New(), ids.New()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO material_types (id, name, unit, kind, code) VALUES ($1, 'Website PLA', 'g', 'filament', 'WPLA')`, typeID)
	for id, color := range map[uuid.UUID]string{black: "Schwarz", red: "Rot"} {
		exec(`INSERT INTO materials (id, name, unit, material_type_id, color_name, display_id) VALUES ($1, $2, 'g', $3, $4, 'A-' || (90000 + length($4)))`, id, "PLA "+color, typeID, color)
	}
	exec(`INSERT INTO material_balances (material_id, quantity, inventory_value, average_unit_cost) VALUES ($1, 100, 1, 0.01), ($2, 0, 0, 0)`, black, red)

	filament := "filament"
	set := func(who authorization.Principal, id uuid.UUID, group *string, name *website.Text, variants ...website.VariantName) error {
		return f.service.SetMaterialType(ctx, who, id, group, name, variants, nil)
	}
	wantAppError(t, set(f.publisher, typeID, &filament, nil), http.StatusUnprocessableEntity, "validation_failed")
	f.setPlaces(t, nil, []string{filament, "folie"})
	items := func() []website.PublicMaterialItem {
		t.Helper()
		groups, err := f.service.PublicMaterial(ctx)
		if err != nil || len(groups) != 2 || groups[0].Slug != filament || len(groups[1].Items) != 0 {
			t.Fatalf("groups = %+v, %v", groups, err)
		}
		return groups[0].Items
	}
	if got := items(); len(got) != 0 {
		t.Fatalf("material was public without a choice: %+v", got)
	}
	wantWebsiteError(t, set(f.editor, typeID, &filament, nil), apperror.PermissionDenied)
	wantWebsiteError(t, set(f.publisher, ids.New(), &filament, nil), apperror.NotFound)
	if err := set(f.publisher, typeID, &filament, nil); err != nil {
		t.Fatal(err)
	}
	if got := items(); len(got) != 2 || got[0].Name.De != "Rot" || got[0].Available || !got[1].Available {
		t.Fatalf("items = %+v", got)
	}

	// One name for a colour, however its letters are written.
	name := germanText("Tiefschwarz")
	wantWebsiteError(t, f.service.SetColorName(ctx, f.editor, "Schwarz", &name, nil), apperror.PermissionDenied)
	wantAppError(t, f.service.SetColorName(ctx, f.publisher, " ", &name, nil), http.StatusUnprocessableEntity, "validation_failed")
	if err := f.service.SetColorName(ctx, f.publisher, " SCHWARZ", &name, nil); err != nil {
		t.Fatal(err)
	}
	if got := items(); got[1].Name.De != "Tiefschwarz" {
		t.Fatalf("items = %+v", got)
	}
	// An article without a colour has its own name.
	exec(`UPDATE materials SET color_name = NULL WHERE id = $1`, red)
	own := germanText("Rolle")
	wantWebsiteError(t, f.service.SetMaterialArticle(ctx, f.editor, red, &own, nil), apperror.PermissionDenied)
	wantWebsiteError(t, f.service.SetMaterialArticle(ctx, f.publisher, ids.New(), &own, nil), apperror.NotFound)
	if err := f.service.SetMaterialArticle(ctx, f.publisher, red, &own, nil); err != nil {
		t.Fatal(err)
	}
	if got := items(); got[0].Name.De != "Rolle" {
		t.Fatalf("items = %+v", got)
	}
	material, err := f.service.ReadMaterial(ctx, f.reader)
	if err != nil || len(material.Groups) != 2 || len(material.Articles) != 1 || len(material.Colors) != 1 || material.Colors[0].Color != "schwarz" {
		t.Fatalf("material = %+v, %v", material, err)
	}
	if err := errors.Join(
		f.service.SetMaterialArticle(ctx, f.publisher, red, nil, nil), f.service.SetColorName(ctx, f.publisher, "schwarz", nil, nil),
	); err != nil {
		t.Fatal(err)
	}
	if got := items(); got[0].Name.De != "PLA Rot" || got[1].Name.De != "Schwarz" {
		t.Fatalf("names after clearing = %+v", got)
	}

	// Names of the type and its variants, without them those of the inventory.
	variant, foreignType, foreign := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO material_type_variants (id, material_type_id, name) VALUES ($1, $2, 'Matte')`, variant, typeID)
	exec(`UPDATE materials SET variant_id = $1, variant = 'Matte' WHERE id = $2`, variant, black)
	exec(`INSERT INTO material_types (id, name, unit, kind, code) VALUES ($1, 'Website PETG', 'g', 'filament', 'WPETG')`, foreignType)
	exec(`INSERT INTO material_type_variants (id, material_type_id, name) VALUES ($1, $2, 'HF')`, foreign, foreignType)
	if got := items()[1]; got.TypeName.De != "Website PLA" || got.VariantName == nil || got.VariantName.De != "Matte" {
		t.Fatalf("names without a choice = %+v", got)
	}
	typeName, variantName := germanText("Biokunststoff"), germanText("Matt")
	wantAppError(t, set(f.publisher, typeID, &filament, &typeName, website.VariantName{ID: foreign}),
		http.StatusUnprocessableEntity, "validation_failed")
	if err := set(f.publisher, typeID, &filament, &typeName, website.VariantName{ID: variant, Name: &variantName}); err != nil {
		t.Fatal(err)
	}
	got := items()[1]
	if got.TypeName.De != "Biokunststoff" || got.VariantName.De != "Matt" || got.Type != "Website PLA" || *got.Variant != "Matte" {
		t.Fatalf("named item = %+v", got)
	}

	// A group the website leaves out for a while keeps its types, and they can still be edited.
	f.setPlaces(t, nil, []string{"folie"})
	if err := set(f.publisher, typeID, &filament, nil, website.VariantName{ID: variant}); err != nil {
		t.Fatal(err)
	}
	f.setPlaces(t, nil, []string{filament, "folie"})
	if got := items(); len(got) != 2 || got[1].TypeName.De != "Website PLA" || got[1].VariantName.De != "Matte" {
		t.Fatalf("names after clearing = %+v", got)
	}
	if err := set(f.publisher, typeID, nil, nil); err != nil {
		t.Fatal(err)
	}
	if got := items(); len(got) != 0 {
		t.Fatalf("still public: %+v", got)
	}
}

func TestWebsiteMachinesShowOnADevice(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	machine, device, unknown := f.addMachine(t), "bambu-lab-p1s", "toaster"
	f.setPlaces(t, []string{"drehbank", device}, nil)
	wantWebsiteError(t, f.service.SetMachine(ctx, f.editor, machine, &device, nil), apperror.PermissionDenied)
	wantWebsiteError(t, f.service.SetMachine(ctx, f.publisher, ids.New(), &device, nil), apperror.NotFound)
	wantAppError(t, f.service.SetMachine(ctx, f.publisher, machine, &unknown, nil), http.StatusUnprocessableEntity, "validation_failed")
	check := func(want int) {
		t.Helper()
		devices, machines, err := f.service.ReadMachines(ctx, f.reader)
		if err != nil || len(devices) == 0 || len(machines) != want || (want == 1 && machines[0].Device != device) {
			t.Fatalf("devices = %+v, machines = %+v, %v", devices, machines, err)
		}
	}
	check(0)
	if err := f.service.SetMachine(ctx, f.publisher, machine, &device, nil); err != nil {
		t.Fatal(err)
	}
	check(1)
	// The choice waits while the website leaves the device out.
	f.setPlaces(t, []string{"drehbank"}, nil)
	check(0)
	f.setPlaces(t, []string{device}, nil)
	check(1)
	if err := f.service.SetMachine(ctx, f.publisher, machine, nil, nil); err != nil {
		t.Fatal(err)
	}
	check(0)
	twice := []website.Place{{Slug: device, Name: germanText("P1S")}, {Slug: device, Name: germanText("P1S")}}
	wantAppError(t, f.service.SetPlaces(ctx, twice, nil, nil), http.StatusUnprocessableEntity, "validation_failed")
}

func TestPublicWebsiteMachineStatus(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	handler, err := httpapi.NewHandler(f.pool, config.Config{
		PublicBaseURL: &url.URL{Scheme: "http", Host: "makerspace.example.test"}, SessionCookieName: "makerspace_session",
		CSRFCookieName: "makerspace_csrf", SessionIdleTTL: time.Hour, SessionAbsoluteTTL: time.Hour, PasswordResetTTL: time.Hour,
		MakerspaceTimeZone: "Europe/Vienna",
	}, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	machine, hidden, group := f.addMachine(t), ids.New(), ids.New()
	exec(`INSERT INTO machines (id, process_id, name) SELECT $1, process_id, 'Internal machine' FROM machines WHERE id = $2`, hidden, machine)
	exec(`INSERT INTO working_groups (id, name) VALUES ($1, 'Website group')`, group)
	exec(`INSERT INTO working_group_machines (group_id, machine_id) VALUES ($1, $2)`, group, machine)
	device := "shown"
	f.setPlaces(t, []string{device}, nil)
	if err := f.service.SetMachine(ctx, f.publisher, machine, &device, nil); err != nil {
		t.Fatal(err)
	}

	client := newCookieClient(t)
	read := func() []byte {
		t.Helper()
		response := doJSON(t, client, http.MethodGet, server.URL+"/api/v1/public/website/machines", "", "", nil)
		defer response.Body.Close()
		assertStatus(t, response, http.StatusOK)
		body, err := io.ReadAll(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		return body
	}
	check := func(when, status, availableFrom string) {
		t.Helper()
		body := read()
		// The whole answer: nothing of the run, the note, the group or the other machine may appear in it.
		want := `{"items":[{"availableFrom":` + availableFrom + `,"device":"shown","limited":` + strconv.FormatBool(when == "limited") +
			`,"name":"Website printer",` +
			`"progressPercent":null,"remainingMinutes":null,"state":"unknown","status":"` + status + `"}]}`
		var got, expected any
		if err := errors.Join(json.Unmarshal(body, &got), json.Unmarshal([]byte(want), &expected)); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, expected) {
			t.Fatalf("%s: got %s, want %s", when, body, want)
		}
	}
	setStatus := func(status, until string) {
		t.Helper()
		exec(`UPDATE machines SET condition = $2, condition_note = 'Secret note', condition_until = NULLIF($3, '')::date
			WHERE id = $1`, machine, status, until)
	}

	check("no run", "available", "null")
	person, job, run := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Secret', 'Person', 'secret@example.org')`, person)
	exec(`INSERT INTO machine_jobs (id, display_id, machine_id, customer_person_id, title)
		VALUES ($1, 'J-2026-999999', $2, $3, 'Secret job')`, job, machine, person)
	exec(`INSERT INTO machine_runs (id, display_id, machine_id, source, job_id, started_at, ended_at, history_complete)
		VALUES ($1, 'R-2026-999999', $2, 'manual', $3, now() - interval '1 hour', now() + interval '1 hour', true)`, run, machine, job)
	check("run entered by hand", "in_use", "null")
	// A run hidden from signage, by itself or through its job, does not show up here either.
	for _, table := range []string{"machine_runs", "machine_jobs"} {
		exec(`UPDATE ` + table + ` SET hidden_from_signage = true`)
		if body := strings.TrimSpace(string(read())); body != `{"items":[]}` {
			t.Fatalf("hidden by %s: %s", table, body)
		}
		exec(`UPDATE ` + table + ` SET hidden_from_signage = false`)
	}
	setStatus("limited", "2999-01-20")
	check("limited", "in_use", "null")
	setStatus("out_of_order", "2999-01-20")
	check("broken", "out_of_order", `"2999-01-20"`)
	setStatus("maintenance", "2020-01-20")
	check("overdue", "maintenance", "null")
	exec(`UPDATE machines SET condition = 'ok', condition_note = NULL, condition_until = NULL WHERE id = $1`, machine)
	exec(`UPDATE machine_runs SET ended_at = now() - interval '1 minute' WHERE id = $1`, run)
	check("run over", "available", "null")

	// A recorded run stays open when the connector fails during the print.
	connector, assignment, recorded := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO printer_profiles (machine_id) VALUES ($1) ON CONFLICT DO NOTHING`, machine)
	exec(`INSERT INTO printer_connectors (id, name) VALUES ($1, 'Website connector')`, connector)
	exec(`INSERT INTO printer_connector_assignments (id, connector_id, machine_id, adapter_kind) VALUES ($1, $2, $3, 'simulator')`,
		assignment, connector, machine)
	exec(`INSERT INTO machine_runs (id, display_id, machine_id, source, assignment_id, state, started_at, first_observed_at, last_observed_at)
		VALUES ($1, 'R-2026-999998', $2, 'recorded', $3, 'running', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days')`,
		recorded, machine, assignment)
	for _, test := range []struct{ name, estimatedEnd, heartbeat, runtime, status string }{
		{"connector offline, end unknown", "", "1 day", "connected", "in_use"},
		{"connector offline, end not long ago", "11 hours", "1 day", "connected", "in_use"},
		{"connector offline, end long ago", "13 hours", "1 day", "connected", "available"},
		{"connector online, end long ago", "13 hours", "10 seconds", "connected", "in_use"},
		{"printer disconnected, end long ago", "13 hours", "10 seconds", "disconnected", "available"},
	} {
		exec(`UPDATE machine_runs SET estimated_end_at = now() - NULLIF($2, '')::interval WHERE id = $1`, recorded, test.estimatedEnd)
		exec(`UPDATE printer_connectors SET last_heartbeat_at = now() - $2::interval WHERE id = $1`, connector, test.heartbeat)
		exec(`UPDATE printer_connector_assignments SET runtime_state = $2 WHERE id = $1`, assignment, test.runtime)
		check(test.name, test.status, "null")
	}
	exec(`UPDATE printer_connector_assignments SET ended_at = now() WHERE id = $1`, assignment)
	check("connector removed, end long ago", "available", "null")
}

func TestPublicWebsiteOverHTTP(t *testing.T) {
	f := newWebsiteFixture(t)
	ctx := testContext(t)
	baseURL, err := url.Parse("http://makerspace.example.test")
	if err != nil {
		t.Fatal(err)
	}
	handler, err := httpapi.NewHandler(f.pool, config.Config{
		PublicBaseURL: baseURL, SessionCookieName: "makerspace_session", CSRFCookieName: "makerspace_csrf",
		SessionIdleTTL: time.Hour, SessionAbsoluteTTL: time.Hour, PasswordResetTTL: time.Hour, MakerspaceTimeZone: "Europe/Vienna",
	}, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	machine, device := f.addMachine(t), "p1s"
	f.setPlaces(t, []string{device}, []string{"filament"})
	if err := f.service.SetMachine(ctx, f.publisher, machine, &device, nil); err != nil {
		t.Fatal(err)
	}

	client := newCookieClient(t)
	get := func(path string, status int, into any) {
		t.Helper()
		response := doJSON(t, client, http.MethodGet, server.URL+"/api/v1/public/website"+path, "", "", nil)
		defer response.Body.Close()
		assertStatus(t, response, status)
		if into != nil {
			if err := json.NewDecoder(response.Body).Decode(into); err != nil {
				t.Fatal(err)
			}
		}
	}
	var machines openapi.PublicWebsiteMachines
	get("/machines", http.StatusOK, &machines)
	if len(machines.Items) != 1 || machines.Items[0].Device != "p1s" || machines.Items[0].Name != "Website printer" {
		t.Fatalf("machines = %+v", machines)
	}
	get("/news", http.StatusOK, nil)
	get("/material", http.StatusOK, nil)
	get("/calendar?from=2026-12-01&to=2027-01-31", http.StatusOK, nil)
	get("/calendar?from=2026-12-01&to=2028-12-01", http.StatusUnprocessableEntity, nil)
	get("/posts/gibt-es-nicht", http.StatusNotFound, nil)
	get("/images/"+ids.New().String()+"/"+strings.Repeat("a", 64), http.StatusNotFound, nil)
	response := doJSON(t, client, http.MethodGet, server.URL+"/api/v1/website/posts", "", "", nil)
	defer response.Body.Close()
	assertStatus(t, response, http.StatusUnauthorized)
}
