package integration_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Migration 00170 moves the working-group status of machines onto the machines, turns the machine status maintenance
// into the condition maintenance where the group had set nothing, keeps the history with the machine, and can be
// rolled back.
func TestMachineConditionMigrationMovesStatusOntoMachines(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	all, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var before []string
	var migration string
	for _, path := range all {
		switch name := filepath.Base(path); {
		case name < "00170_":
			before = append(before, path)
		case name == "00170_machine_condition.sql":
			migration = path
		}
	}
	if migration == "" {
		t.Fatal("00170_machine_condition.sql not found")
	}
	applyMigrationFiles(t, pool, before)
	content, err := os.ReadFile(migration)
	if err != nil {
		t.Fatal(err)
	}
	up, down, found := strings.Cut(string(content), "-- +goose Down")
	if !found {
		t.Fatal("00170 has no Down section")
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}

	person, process, group, place := ids.New(), ids.New(), ids.New(), ids.New()
	limited, loose, broken := ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Ada', 'Lovelace', 'ada@example.test')`, person)
	exec(`INSERT INTO processes (id, name, integration) VALUES ($1, 'Laser', 'none')`, process)
	exec(`INSERT INTO machines (id, process_id, name, status) VALUES
		($1, $4, 'Limited', 'active'), ($2, $4, 'Loose', 'maintenance'), ($3, $4, 'Broken', 'maintenance')`,
		limited, loose, broken, process)
	exec(`INSERT INTO working_groups (id, name) VALUES ($1, 'Lasers')`, group)
	exec(`INSERT INTO working_group_machines (group_id, machine_id, status, status_note, status_changed_at, status_changed_by)
		VALUES ($1, $2, 'limited', 'Slow', now(), $4), ($1, $3, 'out_of_order', 'Tube broken', now(), $4)`,
		group, limited, broken, person)
	exec(`INSERT INTO working_group_status_changes (id, group_id, machine_id, status, changed_at) VALUES ($1, $2, $3, 'limited', now())`,
		ids.New(), group, limited)
	exec(`INSERT INTO working_group_places (id, group_id, name, status) VALUES ($1, $2, 'Bench', 'maintenance')`, place, group)
	exec(`INSERT INTO working_group_status_changes (id, group_id, place_id, status, changed_at) VALUES ($1, $2, $3, 'maintenance', now())`,
		ids.New(), group, place)

	exec(up)
	// The group's status moves onto its machines; a logbook maintenance without one becomes the condition maintenance.
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND status = 'active' AND condition = 'limited'
		AND condition_note = 'Slow' AND condition_changed_by = $2`, 1, limited, person)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND status = 'active' AND condition = 'maintenance'
		AND condition_changed_at IS NOT NULL AND condition_changed_by IS NULL`, 1, loose)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND status = 'active' AND condition = 'out_of_order'
		AND condition_note = 'Tube broken'`, 1, broken)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE status = 'maintenance'`, 0)
	// Machine history carries no group any more; the place keeps its group.
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE machine_id = $1 AND group_id IS NULL`, 1, limited)
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE machine_id = $1 AND status = 'maintenance'`, 1, loose)
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE place_id = $1 AND group_id = $2`, 1, place, group)
	if _, err := pool.Exec(ctx, `UPDATE machines SET status = 'maintenance' WHERE id = $1`, limited); err == nil {
		t.Fatal("the machine status maintenance is still accepted")
	}

	exec(down)
	// Rolled back: grouped machines get their status back, maintenance and out of order go back to the logbook status,
	// and the history of the machine without a group is dropped.
	assertCount(t, pool, `SELECT count(*) FROM working_group_machines WHERE machine_id = $1 AND status = 'limited'
		AND status_note = 'Slow'`, 1, limited)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE status = 'maintenance'`, 2)
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE machine_id = $1`, 0, loose)
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE group_id IS NULL`, 0)

	exec(up)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE condition <> 'ok'`, 3)
}
