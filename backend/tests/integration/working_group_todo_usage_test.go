package integration_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// insertMachineRun stores a recorded run of the machine from start to end; a zero end leaves it running.
func insertMachineRun(t *testing.T, pool *pgxpool.Pool, machineID uuid.UUID, start, end time.Time) {
	t.Helper()
	ctx := testContext(t)
	connectorID, assignmentID, runID := ids.New(), ids.New(), ids.New()
	for _, statement := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO printer_connectors (id, name, lifecycle) VALUES ($1::uuid, 'Usage ' || $1::uuid::text, 'active')`, []any{connectorID}},
		{`INSERT INTO printer_profiles (machine_id) VALUES ($1) ON CONFLICT DO NOTHING`, []any{machineID}},
		{`INSERT INTO printer_connector_assignments (id, connector_id, machine_id, adapter_kind) VALUES ($1, $2, $3, 'simulator')
		  ON CONFLICT DO NOTHING`, []any{assignmentID, connectorID, machineID}},
	} {
		if _, err := pool.Exec(ctx, statement.sql, statement.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err := pool.QueryRow(ctx, `SELECT id FROM printer_connector_assignments WHERE machine_id = $1 ORDER BY id LIMIT 1`,
		machineID).Scan(&assignmentID); err != nil {
		t.Fatal(err)
	}
	state, ended, lastSeen := "finished", &end, end
	if end.IsZero() {
		state, ended, lastSeen = "running", nil, time.Now()
	}
	if _, err := pool.Exec(ctx, `INSERT INTO machine_runs (id, display_id, source, assignment_id, machine_id, state, first_observed_at, last_observed_at, started_at, ended_at)
		VALUES ($1, 'R-2032-' || lpad((('x' || substr(replace($1::uuid::text, '-', ''), 17, 7))::bit(28)::int)::text, 9, '0'), 'recorded', $2, $3, $4, $5, $6, $5, $7)`,
		runID, assignmentID, machineID, state, start, lastSeen, ended); err != nil {
		t.Fatal(err)
	}
}

func TestWorkingGroupTodoFallsDueByMachineUse(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "wgt-usage")
	due := day(2030, 1, 10)
	ten, three, zero := 10, 3, 0
	// The use of the machine is a machine metric: only members who may read machines see it.
	viewer, seeded := groupPrincipal(t, pool, "wgt-usage-viewer", "working_groups.read", "machines.read")
	if _, err := f.service.AddMember(ctx, f.manager, f.group.ID, seeded.personID, nil); err != nil {
		t.Fatal(err)
	}

	// Usage thresholds need a machine of the group and stay in range; outsiders cannot add to-dos at all.
	_, err := f.service.CreateTodo(ctx, f.member, workinggroups.CreateTodoInput{GroupID: f.group.ID, Title: "x", DueOn: due, RepeatEveryRunHours: &ten}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "machine_required")
	foreign := insertWorkingGroupMachine(t, pool, "Foreign usage machine")
	_, err = f.service.CreateTodo(ctx, f.member, workinggroups.CreateTodoInput{
		GroupID: f.group.ID, Title: "x", DueOn: due, MachineID: &foreign, RepeatEveryRuns: &three,
	}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "machine_not_in_working_group")
	machine := f.machine
	_, err = f.service.CreateTodo(ctx, f.member, workinggroups.CreateTodoInput{
		GroupID: f.group.ID, Title: "x", DueOn: due, MachineID: &machine, RepeatEveryRuns: &zero,
	}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")
	_, err = f.service.CreateTodo(ctx, f.outsider, workinggroups.CreateTodoInput{
		GroupID: f.group.ID, Title: "x", DueOn: due, MachineID: &machine, RepeatEveryRuns: &three,
	}, nil)
	requireAppError(t, err, http.StatusForbidden, "")
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos`, 0)

	// A run before counting started never counts.
	now := time.Now().UTC()
	insertMachineRun(t, pool, f.machine, now.Add(-100*time.Hour), now.Add(-99*time.Hour))
	todo, err := f.service.CreateTodo(ctx, viewer, workinggroups.CreateTodoInput{
		GroupID: f.group.ID, Title: "Service the cutter", DueOn: due, MachineID: &machine, RepeatEveryRunHours: &ten, RepeatEveryRuns: &three,
	}, nil)
	if err != nil || todo.Todo.MachineID == nil || *todo.Todo.MachineID != f.machine || todo.Todo.MachineName == "" ||
		todo.Todo.Usage == nil || todo.Todo.Usage.Runs != 0 || todo.Todo.Usage.RunHours != 0 || todo.Todo.Usage.EstimatedOn != nil {
		t.Fatalf("todo = %+v usage %+v, %v", todo.Todo, todo.Todo.Usage, err)
	}

	// Three days of counting with two runs of three hours: six of ten hours and two of three runs.
	if _, err := pool.Exec(ctx, `UPDATE working_group_todos SET usage_since = now() - interval '3 days' WHERE id = $1`, todo.Todo.ID); err != nil {
		t.Fatal(err)
	}
	insertMachineRun(t, pool, f.machine, now.Add(-50*time.Hour), now.Add(-47*time.Hour))
	insertMachineRun(t, pool, f.machine, now.Add(-30*time.Hour), now.Add(-27*time.Hour))
	if hidden, err := f.service.GetTodo(ctx, f.member, todo.Todo.ID); err != nil || hidden.Todo.Usage != nil || hidden.Todo.RepeatEveryRuns == nil {
		t.Fatalf("member without machines.read = %+v, %v", hidden.Todo, err)
	}
	got, err := f.service.GetTodo(ctx, viewer, todo.Todo.ID)
	if err != nil || got.Todo.Usage == nil || got.Todo.Usage.Runs != 2 || got.Todo.Usage.RunHours != 6 ||
		got.Todo.Usage.Reached != "" || got.Todo.Usage.EstimatedOn == nil {
		t.Fatalf("usage = %+v, %v", got.Todo.Usage, err)
	}
	// The runs are nearer: 1.5 times three days from the start of counting.
	expected := got.Todo.Usage.Since.Add(108 * time.Hour)
	if estimated := *got.Todo.Usage.EstimatedOn; !estimated.Equal(time.Date(expected.Year(), expected.Month(), expected.Day(), 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("estimated = %v, want the day of %v", estimated, expected)
	}
	if changed, err := f.service.MakeUsageDueTodos(ctx); err != nil || changed != 0 {
		t.Fatalf("early pass changed %d, %v", changed, err)
	}

	// A third run that is still going reaches the runs: the to-do is due today, once.
	insertMachineRun(t, pool, f.machine, now.Add(-time.Hour), time.Time{})
	if changed, err := f.service.MakeUsageDueTodos(ctx); err != nil || changed != 1 {
		t.Fatalf("pass changed %d, %v", changed, err)
	}
	if changed, err := f.service.MakeUsageDueTodos(ctx); err != nil || changed != 0 {
		t.Fatalf("second pass changed %d, %v", changed, err)
	}
	got, err = f.service.GetTodo(ctx, viewer, todo.Todo.ID)
	today := time.Now().UTC()
	today = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	if err != nil || !got.Todo.DueOn.Equal(today) || got.Todo.Usage == nil || got.Todo.Usage.Reached != workinggroups.UsageRuns ||
		got.Todo.Usage.Runs != 3 || got.Todo.Usage.EstimatedOn != nil || got.Todo.Version != todo.Todo.Version+1 {
		t.Fatalf("reached = %+v usage %+v, %v", got.Todo, got.Todo.Usage, err)
	}
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action = 'working_group_todo.usage_reached' AND actor_type = 'system'`, 1)

	// Done: the next one keeps machine and thresholds, counts from now and is due at the pace of the cycle (three days).
	done, err := f.service.MarkTodoDone(ctx, f.member, todo.Todo.ID, nil)
	if err != nil || done.NextTodoID == nil {
		t.Fatalf("done = %+v, %v", done, err)
	}
	next, err := f.service.GetTodo(ctx, viewer, *done.NextTodoID)
	if err != nil || next.Todo.MachineID == nil || next.Todo.RepeatEveryRunHours == nil || *next.Todo.RepeatEveryRunHours != 10 ||
		next.Todo.RepeatEveryRuns == nil || *next.Todo.RepeatEveryRuns != 3 || next.Todo.RepeatEveryDays != nil ||
		next.Todo.Usage == nil || next.Todo.Usage.Runs != 0 || next.Todo.Usage.Reached != "" ||
		!next.Todo.DueOn.Equal(today.AddDate(0, 0, 3)) {
		t.Fatalf("next = %+v usage %+v, %v", next.Todo, next.Todo.Usage, err)
	}

	// Thresholds without a machine are refused; removing both stops counting.
	_, err = f.service.UpdateTodo(ctx, f.lead, next.Todo.ID, workinggroups.UpdateTodoInput{
		ExpectedVersion: next.Todo.Version, Machine: workinggroups.OptionalID{Set: true},
	}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "machine_required")
	cleared, err := f.service.UpdateTodo(ctx, f.lead, next.Todo.ID, workinggroups.UpdateTodoInput{
		ExpectedVersion: next.Todo.Version, Machine: workinggroups.OptionalID{Set: true},
		RepeatEveryRunHours: workinggroups.OptionalInt{Set: true}, RepeatEveryRuns: workinggroups.OptionalInt{Set: true},
	}, nil)
	if err != nil || cleared.Todo.MachineID != nil || cleared.Todo.Usage != nil || cleared.Todo.RepeatEveryRuns != nil {
		t.Fatalf("cleared = %+v, %v", cleared.Todo, err)
	}
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos WHERE id = '`+next.Todo.ID.String()+`' AND usage_since IS NULL`, 1)

	// Counting only starts on a machine of the group.
	_, err = f.service.UpdateTodo(ctx, f.lead, next.Todo.ID, workinggroups.UpdateTodoInput{
		ExpectedVersion: cleared.Todo.Version, Machine: workinggroups.OptionalID{Set: true, Value: &foreign},
		RepeatEveryRuns: workinggroups.OptionalInt{Set: true, Value: &three},
	}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "machine_not_in_working_group")
}

func TestWorkingGroupTodoSeriesStopsCountingAMachineThatLeftTheGroup(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "wgt-usage-left")
	machine, seven, fifty := f.machine, 7, 50
	todo, err := f.service.CreateTodo(ctx, f.member, workinggroups.CreateTodoInput{
		GroupID: f.group.ID, Title: "Lubricate the rods", DueOn: day(2030, 1, 10), RepeatEveryDays: &seven,
		MachineID: &machine, RepeatEveryRuns: &fifty,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.SetMachines(ctx, f.manager, f.group.ID, []uuid.UUID{}, nil); err != nil {
		t.Fatal(err)
	}
	done, err := f.service.MarkTodoDone(ctx, f.member, todo.Todo.ID, nil)
	if err != nil || done.NextTodoID == nil {
		t.Fatalf("done = %+v, %v", done, err)
	}
	next, err := f.service.GetTodo(ctx, f.member, *done.NextTodoID)
	if err != nil || next.Todo.MachineID != nil || next.Todo.RepeatEveryRuns != nil || next.Todo.RepeatEveryDays == nil || *next.Todo.RepeatEveryDays != 7 {
		t.Fatalf("next = %+v, %v", next.Todo, err)
	}
	// An outsider never gets the to-do or its machine.
	_, err = f.service.GetTodo(ctx, f.outsider, todo.Todo.ID)
	requireAppError(t, err, http.StatusNotFound, "")
}
