package integration_test

import (
	"path/filepath"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Migration 00193 turns requests and advances that are on their way into forms, keeps every budget where it was, and
// deletes the drawn signatures with their files.
func TestWorkingGroupFormsMigrationKeepsBudgetsAndRequests(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	all, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var before []string
	var migration string
	for _, path := range all {
		if matched, _ := filepath.Match("*_working_group_htu_forms.sql", filepath.Base(path)); matched {
			migration = path
			break
		}
		before = append(before, path)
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
	person, group := ids.New(), ids.New()
	exec(`INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Mira', 'Test', 'mira@example.test')`, person)
	exec(`INSERT INTO working_groups (id, name) VALUES ($1, 'Printing')`, group)
	file := func(key string) any {
		id := ids.New()
		exec(`INSERT INTO files (id, storage_key, original_filename, content_type, size_bytes, sha256)
			VALUES ($1, $2, $2, 'image/png', 1, decode(repeat('00', 32), 'hex'))`, id, key)
		return id
	}
	exec(`INSERT INTO working_group_finance_signatures (person_id, file_id) VALUES ($1, $2)`, person, file("saved"))
	project := func(title, status string, paidFrom, sent, signature, pdf, advance any) {
		id := ids.New()
		exec(`INSERT INTO working_group_projects (id, group_id, title, goal, benefit, status, paid_from, wiref_request_sent_at,
			request_signature_file_id, request_pdf_file_id, advance_requested, advance_status, requester_person_id)
			VALUES ($1, $2, $3, 'Goal', 'Benefit', $4, $5, $6::text::timestamptz, $7, $8, $9::text IS NOT NULL, $9, $10)`,
			id, group, title, status, paidFrom, sent, signature, pdf, advance, person)
		exec(`INSERT INTO working_group_project_items (id, project_id, position, text, planned_amount) VALUES ($1, $2, 0, 'Part', 250)`, ids.New(), id)
	}
	project("draft", "draft", nil, nil, nil, nil, nil)
	project("unsent", "wiref", "group", nil, file("drawn"), nil, nil)
	project("sent", "wiref", "external", "2026-10-01", file("drawn2"), file("pdf"), nil)
	project("running", "running", "group", "2026-09-01", nil, nil, "asked")
	project("completed", "completed", "group", "2026-08-01", nil, nil, "received")

	applyMigrationFiles(t, pool, []string{migration})
	expect("completed=group,draft=group,running=group,sent=external,unsent=group",
		`SELECT string_agg(title || '=' || budget_source, ',' ORDER BY title) FROM working_group_projects`)
	expect("Goal\nBenefit", `SELECT min(goal) FROM working_group_projects`)
	expect("completed=done,running=done,sent=sent,unsent=sign",
		`SELECT string_agg(title || '=' || status, ',' ORDER BY title) FROM working_group_forms WHERE kind = 'project_request'`)
	expect("completed=done=250.00,running=sent=250.00",
		`SELECT string_agg(title || '=' || status || '=' || advance_amount, ',' ORDER BY title) FROM working_group_forms WHERE kind = 'advance'`)
	expect("pdf", `SELECT string_agg(storage_key, ',') FROM files`)
	expect("drawn,drawn2,saved", `SELECT string_agg(storage_key, ',' ORDER BY storage_key) FROM file_blob_deletions`)

	exec(`UPDATE working_group_projects SET status = 'stopped' WHERE title = 'running'`)
	if err := rollbackMigration(t, pool, migration); err != nil {
		t.Fatal(err)
	}
	expect("completed=group=received,draft=-=-,running=group=asked,sent=external=-,unsent=group=-",
		`SELECT string_agg(title || '=' || COALESCE(paid_from, '-') || '=' || COALESCE(advance_status, '-'), ',' ORDER BY title) FROM working_group_projects`)
	applyMigrationFiles(t, pool, []string{migration})
}
