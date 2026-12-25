package integration_test

import (
	"path/filepath"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Migration 00188 replaces the descriptions of devices and material groups by the places the website tells the app. What
// the website shows stays the same, and nothing that was not public becomes public.
func TestWebsitePlacesMigrationKeepsWhatIsPublic(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	const name = "00188_website_places.sql"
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
	applyMigrationFiles(t, pool, before)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	expect := func(want, query string) {
		t.Helper()
		var got string
		if err := pool.QueryRow(ctx, query).Scan(&got); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
		if got != want {
			t.Fatalf("got %q, want %q: %s", got, want, query)
		}
	}

	process, live, silent, draft := ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO processes (id, name, integration) VALUES ($1, 'Website process', 'none')`, process)
	for slug, machine := range map[string]struct {
		id              any
		published, live bool
		position        int
	}{"live": {live, true, true, 0}, "silent": {silent, true, false, 1}, "draft": {draft, false, true, 2}} {
		device := ids.New()
		exec(`INSERT INTO machines (id, process_id, name) VALUES ($1, $2, $3)`, machine.id, process, slug)
		exec(`INSERT INTO website_devices (id, slug, name, category, kind, summary, published, show_live, position)
			VALUES ($1, $2, $2, '{}', '{}', '{}', $3, $4, $5)`, device, slug, machine.published, machine.live, machine.position)
		exec(`INSERT INTO website_device_machines (machine_id, device_id) VALUES ($1, $2)`, machine.id, device)
	}

	filament := ids.New()
	exec(`INSERT INTO website_material_groups (id, slug, name, shape) VALUES ($1, 'filament', '{"de": "Filament"}', 'spool')`, filament)
	shown, single := ids.New(), ids.New()
	for code, materialType := range map[string]struct {
		id  any
		all bool
	}{"WPLA": {shown, true}, "WPETG": {single, false}} {
		exec(`INSERT INTO material_types (id, name, unit, kind, code) VALUES ($1, $2, 'g', 'filament', $2)`, materialType.id, code)
		exec(`INSERT INTO website_material_types (material_type_id, group_id, show_all) VALUES ($1, $2, $3)`, materialType.id, filament, materialType.all)
	}
	for display, article := range map[string]struct{ color, name any }{
		"A-90001": {"Red", `{"de": "Rot"}`}, "A-90002": {"red", `{"de": "Rot"}`}, "A-90003": {"Red", `{"de": "Feuerrot"}`},
		"A-90004": {nil, `{"de": "Rolle"}`}, "A-90005": {nil, nil},
	} {
		id := ids.New()
		exec(`INSERT INTO materials (id, name, unit, material_type_id, color_name, display_id) VALUES ($1, $2, 'g', $3, $4, $2)`,
			id, display, shown, article.color)
		exec(`INSERT INTO website_materials (material_id, shown, name) VALUES ($1, true, $2)`, id, article.name)
	}

	applyMigrationFiles(t, pool, []string{migration})
	expect("live=live", `SELECT string_agg(m.name || '=' || w.device_slug, ',') FROM website_machines w JOIN machines m ON m.id = w.machine_id`)
	expect("live,silent", `SELECT string_agg(slug, ',' ORDER BY position) FROM website_places WHERE kind = 'device'`)
	expect("filament", `SELECT string_agg(slug, ',') FROM website_places WHERE kind = 'material_group'`)
	expect("WPLA=filament", `SELECT string_agg(t.code || '=' || w.group_slug, ',') FROM website_material_types w JOIN material_types t ON t.id = w.material_type_id`)
	expect("red=Rot", `SELECT string_agg(color || '=' || (name->>'de'), ',') FROM website_color_names`)
	expect("A-90004=Rolle", `SELECT string_agg(m.display_id || '=' || (w.name->>'de'), ',') FROM website_materials w JOIN materials m ON m.id = w.material_id`)

	// The way back restores the structure and what the names still tell.
	if err := rollbackMigration(t, pool, migration); err != nil {
		t.Fatal(err)
	}
	expect("WPLA=filament", `SELECT string_agg(t.code || '=' || g.slug, ',') FROM website_material_types w
		JOIN material_types t ON t.id = w.material_type_id JOIN website_material_groups g ON g.id = w.group_id WHERE w.show_all`)
	expect("4", `SELECT count(*)::text FROM website_materials WHERE name IS NOT NULL`)
	applyMigrationFiles(t, pool, []string{migration})
}
