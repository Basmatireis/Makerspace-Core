package integration_test

import (
	"path/filepath"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Migration 00183 removes web embeds with everything they own and leaves device displays, their content and the
// shared group untouched. Rolling back restores the structure, without the embeds.
func TestRemovingSignageWebEmbedsKeepsDeviceDisplays(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	const name = "00183_drop_signage_web_embeds.sql"
	all, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var before []string
	var migration string
	for _, path := range all {
		switch base := filepath.Base(path); {
		case base < name:
			before = append(before, path)
		case base == name:
			migration = path
		}
	}
	if migration == "" {
		t.Fatal("migration 00183 not found")
	}
	applyMigrationFiles(t, pool, before)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	expect := func(want int, query string, args ...any) {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, query, args...).Scan(&n); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
		if n != want {
			t.Fatalf("got %d, want %d: %s", n, want, query)
		}
	}

	sceneID, groupID, typeID, deviceID := ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO signage_scenes (id, name, aspect_width, aspect_height, background_color, theme, blocks)
		VALUES ($1, 'Wide', 16, 9, '#101820', 'dark', '[]')`, sceneID)
	exec(`INSERT INTO signage_display_groups (id, name, aspect_width, aspect_height) VALUES ($1, 'Hall', 16, 9)`, groupID)
	exec(`INSERT INTO device_types (id, name) VALUES ($1, 'Screen')`, typeID)
	exec(`INSERT INTO managed_devices (id, name, device_type_id, token_digest)
		VALUES ($1, 'Entrance', $2, sha256('entrance'))`, deviceID, typeID)
	displayID, embedID := ids.New(), ids.New()
	exec(`INSERT INTO signage_displays (id, managed_device_id, name, aspect_width, aspect_height)
		VALUES ($1, $2, 'Entrance', 16, 9)`, displayID, deviceID)
	exec(`INSERT INTO signage_displays (id, kind, name, aspect_width, aspect_height, visible_from_outside, group_id)
		VALUES ($1, 'web_embed', 'Website', 16, 9, true, $2)`, embedID, groupID)
	exec(`INSERT INTO signage_web_embeds (display_id, embed_key, allowed_origins)
		VALUES ($1, 'abcdefghijklmnopqrstuvwxyz012345', '{https://www.example.org}')`, embedID)
	templateID, announcementID := ids.New(), ids.New()
	exec(`INSERT INTO signage_announcement_templates (id, name, tone, title) VALUES ($1, 'Notice', 'info', 'Hi')`, templateID)
	exec(`INSERT INTO signage_announcements (id, template_id, all_displays, starts_at) VALUES ($1, $2, false, now())`,
		announcementID, templateID)
	for _, id := range []any{displayID, embedID} {
		exec(`INSERT INTO signage_default_scenes (display_id, position, scene_id, seconds, transition)
			VALUES ($1, 0, $2, 10, 'cut')`, id, sceneID)
		exec(`INSERT INTO signage_publications (id, display_id, revision, manifest, manifest_sha256, published_at)
			VALUES ($1, $2, 1, '{}', sha256('{}'), now())`, ids.New(), id)
		exec(`INSERT INTO signage_announcement_displays (announcement_id, display_id) VALUES ($1, $2)`, announcementID, id)
	}

	applyMigrationFiles(t, pool, []string{migration})
	expect(1, `SELECT count(*) FROM signage_displays`)
	expect(1, `SELECT count(*) FROM signage_displays WHERE id = $1 AND managed_device_id = $2`, displayID, deviceID)
	for _, table := range []string{"signage_default_scenes", "signage_publications", "signage_announcement_displays"} {
		expect(1, `SELECT count(*) FROM `+table)
		expect(1, `SELECT count(*) FROM `+table+` WHERE display_id = $1`, displayID)
	}
	expect(1, `SELECT count(*) FROM signage_display_groups`)
	expect(0, `SELECT count(*) FROM information_schema.tables
		WHERE table_schema = current_schema() AND table_name = 'signage_web_embeds'`)

	if err := rollbackMigration(t, pool, migration); err != nil {
		t.Fatal(err)
	}
	expect(1, `SELECT count(*) FROM signage_displays WHERE id = $1 AND kind = 'device'`, displayID)
	expect(0, `SELECT count(*) FROM signage_web_embeds`)
	applyMigrationFiles(t, pool, []string{migration})
	expect(1, `SELECT count(*) FROM signage_displays`)
}
