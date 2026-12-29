package integration_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// The migration to maintenance plans turns the repeating to-dos about a machine into plans with their history, keeps
// every other to-do, says how a machine can be used on its tickets, and can be rolled back.
func TestMachineMaintenanceMigrationMovesRepeatingTodos(t *testing.T) {
	pool := emptySchemaPool(t)
	all, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var migration string
	for _, path := range all {
		if strings.HasSuffix(path, "_machine_maintenance.sql") {
			migration = path
		}
	}
	if migration == "" {
		t.Fatal("the migration was not found")
	}
	var before []string
	for _, path := range all {
		if filepath.Base(path) < filepath.Base(migration) {
			before = append(before, path)
		}
	}
	applyMigrationFiles(t, pool, before)
	// Its time limit is for the test's own queries; applying the migrations can take longer on a busy runner.
	ctx := testContext(t)
	content, err := os.ReadFile(migration)
	if err != nil {
		t.Fatal(err)
	}
	up, down, found := strings.Cut(string(content), "-- +goose Down")
	if !found {
		t.Fatal("the migration has no Down section")
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}

	person, process, machine, group, column := ids.New(), ids.New(), ids.New(), ids.New(), ids.New()
	byDays, byUse, done, plain, repeating, onMachine := ids.New(), ids.New(), ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Ada', 'Lovelace', 'ada@example.test')`, person)
	exec(`INSERT INTO processes (id, name, integration) VALUES ($1, 'Laser', 'none')`, process)
	exec(`INSERT INTO machines (id, process_id, name, condition, condition_note, condition_changed_at, condition_changed_by)
		VALUES ($1, $2, 'Cutter', 'limited', 'Slow', '2026-01-02T10:00:00Z', $3)`, machine, process, person)
	exec(`INSERT INTO working_group_status_changes (id, machine_id, status, changed_at) VALUES ($1, $2, 'limited', '2026-01-02T10:00:00Z')`, ids.New(), machine)
	exec(`INSERT INTO working_groups (id, name) VALUES ($1, 'Lasers')`, group)
	exec(`INSERT INTO working_group_columns (id, group_id, name, position) VALUES ($1, $2, 'To do', 0)`, column, group)
	exec(`INSERT INTO working_group_machines (group_id, machine_id) VALUES ($1, $2)`, group, machine)
	exec(`INSERT INTO working_group_members (group_id, person_id, joined_at) VALUES ($1, $2, now())`, group, person)
	exec(`INSERT INTO working_group_todos (id, group_id, title, assignee_person_id, due_on, column_id, repeat_every_days, machine_id, repeat_every_run_hours, usage_since, done_at) VALUES
		($1, $7, 'Clean the lens', $9, '2027-02-01', $8, 30, $10, NULL, NULL, NULL),
		($2, $7, 'Service', NULL, '2027-03-01', $8, NULL, $10, 200, '2026-05-01T00:00:00Z', NULL),
		($3, $7, 'Clean the lens', $9, '2027-01-01', $8, 30, $10, NULL, NULL, '2027-01-02T09:00:00Z'),
		($4, $7, 'Buy tape', NULL, '2027-03-01', $8, NULL, NULL, NULL, NULL, NULL),
		($5, $7, 'Water the plants', NULL, '2027-03-01', $8, 7, NULL, NULL, NULL, NULL),
		($6, $7, 'Move the cutter', NULL, '2027-03-01', $8, NULL, $10, NULL, NULL, NULL)`,
		byDays, byUse, done, plain, repeating, onMachine, group, column, person, machine)
	exec(`INSERT INTO working_group_comments (id, todo_id, author_person_id, text, internal, created_at) VALUES
		($1, $2, $4, 'Use the blue cloth', true, '2026-12-01T08:00:00Z'), ($3, $5, $4, 'Two rolls', true, now())`,
		ids.New(), byDays, ids.New(), person, plain)
	// The same task in two intervals, given to somebody who is no longer in the group; the older series has a done to-do.
	former, weekly, weeklyDone, quarterly := ids.New(), ids.New(), ids.New(), ids.New()
	exec(`INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Max', 'Former', 'max@example.test')`, former)
	exec(`INSERT INTO working_group_todos (id, group_id, title, assignee_person_id, due_on, column_id, repeat_every_days, machine_id, done_at, created_at) VALUES
		($1, $4, 'Vacuum', $6, '2027-02-01', $5, 7, $7, NULL, '2026-01-01T00:00:00Z'),
		($2, $4, 'Vacuum', NULL, '2027-01-01', $5, 7, $7, '2027-01-02T09:00:00Z', '2026-01-01T00:00:00Z'),
		($3, $4, 'Vacuum', NULL, '2027-04-01', $5, 90, $7, NULL, '2026-06-01T00:00:00Z')`,
		weekly, weeklyDone, quarterly, group, column, former, machine)
	exec(`INSERT INTO working_group_tickets (id, group_id, machine_id, kind, subject, blocks_use, status) VALUES
		($1, $3, $4, 'problem', 'Broken', true, 'new'), ($2, $3, $4, 'problem', 'Dirty', false, 'new')`, ids.New(), ids.New(), group, machine)

	exec(up)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE id = $1 AND machine_id = $2 AND task = 'Clean the lens'
		AND every_days = 30 AND due_on = '2027-02-01' AND assignee_person_id = $3`, 1, byDays, machine, person)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE id = $1 AND every_days IS NULL AND every_run_hours = 200
		AND due_on IS NULL AND counting_since = '2026-05-01T00:00:00Z'`, 1, byUse)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans`, 4)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE id = $1 AND assignee_person_id IS NULL`, 1, weekly)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records WHERE id = $1 AND plan_id = $2`, 1, weeklyDone, weekly)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records WHERE kind = 'maintenance' AND plan_id = $1 AND done_at = '2027-01-02T09:00:00Z'`, 1, byDays)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records WHERE kind = 'note' AND plan_id = $1 AND note = 'Use the blue cloth'
		AND done_by_person_id = $2 AND done_at = '2026-12-01T08:00:00Z'`, 1, byDays, person)
	// Everything that is not maintenance stays a to-do.
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos`, 3)
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos WHERE id = $1 AND machine_id = $2`, 1, onMachine, machine)
	assertCount(t, pool, `SELECT count(*) FROM working_group_comments`, 1)
	assertCount(t, pool, `SELECT count(*) FROM working_group_tickets WHERE use_status = 'out_of_order'`, 1)
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE note = 'Slow' AND changed_by_person_id = $1`, 1, person)

	// The status changed while somebody worked on a plan; rolling back keeps it. A note emptied by the anonymizer goes.
	exec(`UPDATE machine_maintenance_plans SET working_since = now(), held_condition = 'ok' WHERE id = $1`, byDays)
	exec(`UPDATE machines SET condition = 'maintenance', condition_note = 'Waiting for a part' WHERE id = $1`, machine)
	exec(`INSERT INTO machine_maintenance_records (id, machine_id, plan_id, kind, task, note, done_at) VALUES ($1, $2, $3, 'note', 'Clean the lens', '', now())`,
		ids.New(), machine, byDays)

	exec(down)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = 'maintenance' AND condition_note = 'Waiting for a part'`, 1, machine)
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos WHERE id = $1 AND repeat_every_days = 30 AND due_on = '2027-02-01' AND done_at IS NULL`, 1, byDays)
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos WHERE id = $1 AND repeat_every_run_hours = 200 AND repeat_every_days IS NULL AND usage_since IS NOT NULL`, 1, byUse)
	assertCount(t, pool, `SELECT count(*) FROM working_group_comments`, 2)
	assertCount(t, pool, `SELECT count(*) FROM working_group_tickets WHERE blocks_use`, 1)

	exec(up)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans`, 4)
}
