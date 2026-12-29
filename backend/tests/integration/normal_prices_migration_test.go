package integration_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Migration 00199 makes the rates of the default group the normal prices. No price a group resolved before may change:
// where a normal rate of a lower level would now win, the group gets the rate it used as its own.
func TestNormalPricesMigrationKeepsResolvedPrices(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	paths, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	index := -1
	for i, path := range paths {
		if strings.HasPrefix(filepath.Base(path), "00199_") {
			index = i
		}
	}
	if index < 0 {
		t.Fatal("migration 00199 not found")
	}
	applyMigrationFiles(t, pool, paths[:index])
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	pla, silk, basic := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO material_types (id, name, unit, kind, code) VALUES ($1, 'PLA', 'g', 'filament', 'PLA')`, pla)
	exec(`INSERT INTO material_type_variants (id, material_type_id, name) VALUES ($1, $3, 'Silk'), ($2, $3, 'Basic')`, silk, basic, pla)
	// gold has its own normal price per kg, silver only the one of its variant, grey only the one of its type.
	gold, silver, grey, free := ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO materials (id, display_id, name, unit, material_type_id, variant, variant_id) VALUES
		($1, 'A-0001', 'PLA Silk Gold', 'kg', $5, 'Silk', $6), ($2, 'A-0002', 'PLA Silk Silver', 'g', $5, 'Silk', $6),
		($3, 'A-0003', 'PLA Basic Grey', 'g', $5, 'Basic', $7), ($4, 'A-0004', 'PLA Red', 'g', $5, NULL, NULL)`,
		gold, silver, grey, free, pla, silk, basic)
	external, internal, institute, empty := ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO pricing_groups (id, name, is_default) VALUES ($1, 'External', true), ($2, 'Internal', false),
		($3, 'Institute', false), ($4, 'Empty', false)`, external, internal, institute, empty)
	rule := func(group any, article, variant any, rate string) {
		t.Helper()
		if article != nil {
			exec(`INSERT INTO pricing_rules (id, pricing_group_id, kind, material_id, rate) VALUES ($1, $2, 'stock_article', $3, $4)`,
				ids.New(), group, article, rate)
			return
		}
		exec(`INSERT INTO pricing_rules (id, pricing_group_id, kind, material_type_id, material_unit, material_type_variant_id, rate)
			VALUES ($1, $2, 'material', $3, 'g', $4, $5)`, ids.New(), group, pla, variant, rate)
	}
	rule(external, nil, nil, "0.03")
	rule(external, nil, silk, "0.04")
	rule(external, gold, nil, "50")
	rule(internal, nil, nil, "0.02")
	rule(institute, nil, nil, "0.025")
	rule(institute, nil, silk, "0.035")
	member, staff, visitor := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO roles (id, name) VALUES ($1, 'Test role institute'), ($2, 'Test role staff'), ($3, 'Test role guest')`, member, staff, visitor)
	exec(`INSERT INTO role_pricing_groups (role_id, pricing_group_id, priority) VALUES ($1, $2, 10), ($3, $4, 20), ($5, $6, 30)`,
		member, institute, staff, internal, visitor, external)

	applyMigrationFiles(t, pool, paths[index:index+1])

	price := func(group, article any) string {
		t.Helper()
		var rate string
		err := pool.QueryRow(ctx, `SELECT COALESCE((SELECT trim_scale(CASE WHEN r.kind = 'stock_article' THEN r.rate
				ELSE r.rate * material_unit_factor(m.unit) / material_unit_factor(r.material_unit) END)::text
			FROM pricing_rules_in_effect e JOIN pricing_rules r ON r.id = e.pricing_rule_id JOIN materials m ON m.id = $2
			WHERE e.pricing_group_id = $1 AND (r.material_id = m.id OR (r.material_type_id = m.material_type_id
				AND (r.material_type_variant_id IS NULL OR r.material_type_variant_id = m.variant_id)))
			ORDER BY r.material_id NULLS LAST, r.material_type_variant_id NULLS LAST LIMIT 1), '')`, group, article).Scan(&rate)
		if err != nil {
			t.Fatal(err)
		}
		return rate
	}
	for _, c := range []struct {
		name           string
		group, article any
		want           string
	}{
		{"normal gold", external, gold, "50"},
		{"normal silver", external, silver, "0.04"},
		{"normal grey", external, grey, "0.03"},
		{"internal kept its type rate for gold, per kg", internal, gold, "20"},
		{"internal kept its type rate for the variant", internal, silver, "0.02"},
		{"internal grey", internal, grey, "0.02"},
		{"internal without variant", internal, free, "0.02"},
		{"institute kept its variant rate for gold, per kg", institute, gold, "35"},
		{"institute silver", institute, silver, "0.035"},
		{"institute grey", institute, grey, "0.025"},
		{"a group without rates pays the normal price", empty, gold, "50"},
		{"a group without rates pays the normal price of the type", empty, grey, "0.03"},
	} {
		if got := price(c.group, c.article); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
	// Three added rates: silk and gold for Internal, gold for Institute.
	assertCount(t, pool, `SELECT count(*) FROM pricing_rules`, 9)
	// The order of the groups follows the highest priority of their roles, and the default group needs no roles.
	assertCount(t, pool, `SELECT count(*) FROM pricing_groups a, pricing_groups b, pricing_groups c
		WHERE a.id = $1 AND b.id = $2 AND c.id = $3 AND a.position < b.position AND b.position < c.position`, 1, internal, institute, empty)
	assertCount(t, pool, `SELECT count(*) FROM role_pricing_groups`, 2)

	content, err := os.ReadFile(paths[index])
	if err != nil {
		t.Fatal(err)
	}
	_, down, _ := strings.Cut(string(content), "-- +goose Down")
	if _, err := pool.Exec(ctx, down); err != nil {
		t.Fatalf("down: %v", err)
	}
	assertCount(t, pool, `SELECT count(*) FROM role_pricing_groups a, role_pricing_groups b
		WHERE a.role_id = $1 AND b.role_id = $2 AND a.priority > b.priority`, 1, staff, member)
	applyMigrationFiles(t, pool, paths[index:index+1])
	assertCount(t, pool, `SELECT count(*) FROM pricing_rules`, 9)
}
