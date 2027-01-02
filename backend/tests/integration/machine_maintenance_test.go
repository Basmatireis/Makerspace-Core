package integration_test

import (
	"encoding/json"
	"math"
	"net/http"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	requestsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/subjectrequests/db"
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

func planInput(task string, everyDays int32) workinggroups.PlanInput {
	return workinggroups.PlanInput{Task: task, EveryDays: &everyDays, AheadDays: 7}
}

func (f taskFixture) newPlan(t *testing.T, input workinggroups.PlanInput) workinggroups.Plan {
	t.Helper()
	plans, err := f.service.CreatePlans(testContext(t), f.manager, []uuid.UUID{f.machine}, input, nil)
	if err != nil || len(plans) != 1 {
		t.Fatalf("plans = %+v, %v", plans, err)
	}
	return plans[0]
}

// Every operation of the maintenance of a machine: denied without any of the permissions, for members of other groups and,
// for a machine nobody looks after, for everybody but management; allowed for the group, management and machines.manage.
func TestMachineMaintenanceAuthorization(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-auth")
	nobody, _ := groupPrincipal(t, pool, "mm-auth-nobody", "machine_jobs.read")
	machineReader, _ := groupPrincipal(t, pool, "mm-auth-reader", "machines.read")
	machineManager, _ := groupPrincipal(t, pool, "mm-auth-machines", "machines.manage")
	lonely := insertWorkingGroupMachine(t, pool, "Lonely mm-auth")
	plan := f.newPlan(t, planInput("Oil the rails", 30))

	operations := func(p authorization.Principal, machine, plan uuid.UUID, version int64) map[string]error {
		result := map[string]error{}
		_, result["read hours"] = f.service.ReadMachineHours(ctx, p, machine, 12, nil)
		result["repair"] = f.service.LogRepair(ctx, p, machine, "New belt", nil)
		_, result["create"] = f.service.CreatePlans(ctx, p, []uuid.UUID{machine}, planInput("Clean", 7), nil)
		_, result["update"] = f.service.UpdatePlan(ctx, p, plan, planInput("Oil the rails", 30), version, nil)
		_, result["start"] = f.service.StartPlan(ctx, p, plan, nil)
		_, result["stop"] = f.service.StopPlan(ctx, p, plan, nil)
		_, result["done"] = f.service.FinishPlan(ctx, p, plan, "", nil)
		return result
	}
	for who, p := range map[string]authorization.Principal{"nobody": nobody, "machine reader": machineReader, "outsider": f.outsider} {
		for operation, err := range operations(p, f.machine, plan.ID, plan.Version) {
			t.Run(who+" "+operation, func(t *testing.T) { requireAppError(t, err, http.StatusForbidden, "permission_denied") })
		}
		requireAppError(t, f.service.DeletePlan(ctx, p, plan.ID, nil), http.StatusForbidden, "permission_denied")
	}
	// Without any of the permissions nobody learns whether something exists, and input is checked only afterwards.
	requireAppError(t, f.service.LogRepair(ctx, nobody, ids.New(), "", nil), http.StatusForbidden, "permission_denied")
	_, err := f.service.StartPlan(ctx, nobody, ids.New(), nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = f.service.CreatePlans(ctx, f.outsider, []uuid.UUID{f.machine}, workinggroups.PlanInput{}, nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = f.service.StartPlan(ctx, f.member, ids.New(), nil)
	requireAppError(t, err, http.StatusNotFound, "not_found")
	// One machine of somebody else's refuses the whole call.
	_, err = f.service.CreatePlans(ctx, f.member, []uuid.UUID{f.machine, lonely}, planInput("Clean", 7), nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	requireAppError(t, f.service.LogRepair(ctx, f.member, lonely, "New belt", nil), http.StatusForbidden, "permission_denied")
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans`, 1)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records`, 0)
	assertCount(t, pool, `SELECT count(*) FROM machine_hour_readings`, 0)

	for who, p := range map[string]authorization.Principal{"member": f.member, "manager": f.manager, "machine manager": machineManager} {
		stored, err := f.service.ListPlans(ctx, f.manager, &f.machine)
		if err != nil {
			t.Fatal(err)
		}
		version := int64(0)
		for _, item := range stored {
			if item.ID == plan.ID {
				version = item.Version
			}
		}
		for operation, err := range operations(p, f.machine, plan.ID, version) {
			if err != nil {
				t.Fatalf("%s %s: %v", who, operation, err)
			}
		}
	}
	if err := f.service.LogRepair(ctx, machineManager, lonely, "New belt", nil); err != nil {
		t.Fatal(err)
	}

	// Reading: machines.read sees every plan but neither people nor notes, a member the plans of the group without the use.
	_, err = f.service.ListPlans(ctx, nobody, nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = f.service.GetMachineHours(ctx, f.member, f.machine)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = f.service.GetMachineHistory(ctx, f.member, f.machine)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = f.service.GetMachineHistory(ctx, machineReader, ids.New())
	requireAppError(t, err, http.StatusNotFound, "not_found")
	if _, err = f.service.CreatePlans(ctx, machineManager, []uuid.UUID{lonely}, planInput("Lonely", 7), nil); err != nil {
		t.Fatal(err)
	}
	seen := func(p authorization.Principal) map[string]workinggroups.Plan {
		plans, err := f.service.ListPlans(ctx, p, nil)
		if err != nil {
			t.Fatal(err)
		}
		result := map[string]workinggroups.Plan{}
		for _, item := range plans {
			result[item.Task] = item
		}
		return result
	}
	if plans := seen(f.outsider); len(plans) != 0 {
		t.Fatalf("outsider sees %+v", plans)
	}
	member := seen(f.member)
	if _, ok := member["Lonely"]; ok || !member["Oil the rails"].CanChange || member["Oil the rails"].Due.Used != nil ||
		len(member["Oil the rails"].Records) != 3 || member["Oil the rails"].Records[0].Person == nil {
		t.Fatalf("member sees %+v", member)
	}
	reader := seen(machineReader)
	if _, ok := reader["Lonely"]; !ok || reader["Oil the rails"].CanChange || reader["Oil the rails"].Due.Used == nil ||
		reader["Oil the rails"].Records[0].Person != nil {
		t.Fatalf("machine reader sees %+v", reader)
	}
}

func TestMachineMaintenanceKeepsAndRestoresTheStatus(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-work")
	input := planInput("Change the nozzle", 30)
	input.BlocksUse, input.Steps = true, []string{" Heat up ", " ", "Turn"}
	plan := f.newPlan(t, input)
	if len(plan.Steps) != 2 || plan.Steps[0] != "Heat up" || plan.Due.State != workinggroups.DueLater || *plan.Due.Days != 30 {
		t.Fatalf("plan = %+v due %+v", plan, plan.Due)
	}
	other := f.newPlan(t, input)
	condition := func(want, note string) {
		t.Helper()
		assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = $2 AND COALESCE(condition_note, '') = $3`, 1, f.machine, want, note)
	}
	slow := "Slow"
	until := day(2031, 5, 1)
	limited := workinggroups.StatusInput{Usage: workinggroups.UsageLimited, Note: &slow, Until: &until}
	if err := f.service.SetMachineCondition(ctx, f.member, f.machine, limited, nil); err != nil {
		t.Fatal(err)
	}

	working, err := f.service.StartPlan(ctx, f.member, plan.ID, nil)
	if err != nil || working.WorkingSince == nil || working.WorkingBy == nil || working.WorkingBy.ID != f.memberID {
		t.Fatalf("working = %+v, %v", working, err)
	}
	condition("maintenance", "Change the nozzle")
	// Starting again changes nothing; a second one cannot also hold the machine.
	if again, err := f.service.StartPlan(ctx, f.lead, plan.ID, nil); err != nil || again.WorkingBy.ID != f.memberID {
		t.Fatalf("started twice = %+v, %v", again, err)
	}
	_, err = f.service.StartPlan(ctx, f.lead, other.ID, nil)
	requireAppError(t, err, http.StatusConflict, "machine_maintenance_running")
	// The status follows a new name of the task.
	input.Task = "Swap the nozzle"
	if working, err = f.service.UpdatePlan(ctx, f.member, plan.ID, input, working.Version, nil); err != nil {
		t.Fatal(err)
	}
	condition("maintenance", "Swap the nozzle")
	_, err = f.service.UpdatePlan(ctx, f.member, plan.ID, input, plan.Version, nil)
	requireAppError(t, err, http.StatusConflict, "stale_write")

	done, err := f.service.FinishPlan(ctx, f.member, plan.ID, " Used the 0.4 one ", nil)
	if err != nil || done.WorkingSince != nil || len(done.Records) != 1 || done.Records[0].Note != "Used the 0.4 one" ||
		done.Records[0].Person == nil || done.Records[0].Person.ID != f.memberID {
		t.Fatalf("done = %+v, %v", done, err)
	}
	condition("limited", "Slow")
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition_until = '2031-05-01'`, 1, f.machine)

	// A status somebody sets during the work stays.
	if _, err := f.service.StartPlan(ctx, f.member, plan.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.service.SetMachineCondition(ctx, f.lead, f.machine, workinggroups.StatusInput{Usage: workinggroups.UsageOutOfOrder}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.StopPlan(ctx, f.member, plan.ID, nil); err != nil {
		t.Fatal(err)
	}
	condition("out_of_order", "")

	// Deleting a plan ends its work and leaves what was done in the history of the machine.
	if err := f.service.SetMachineCondition(ctx, f.lead, f.machine, workinggroups.StatusInput{Usage: workinggroups.UsageOK}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.StartPlan(ctx, f.member, plan.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.service.DeletePlan(ctx, f.member, plan.ID, nil); err != nil {
		t.Fatal(err)
	}
	condition("ok", "")
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records WHERE plan_id IS NULL AND task = 'Swap the nozzle'`, 1)
	// The audit trail names no text.
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE metadata::text LIKE '%nozzle%'`, 0)

	if _, err := pool.Exec(ctx, `UPDATE machines SET status = 'retired' WHERE id = $1`, f.machine); err != nil {
		t.Fatal(err)
	}
	_, err = f.service.StartPlan(ctx, f.member, other.ID, nil)
	requireAppError(t, err, http.StatusConflict, "machine_retired")
	if plans, err := f.service.ListPlans(ctx, f.member, nil); err != nil || len(plans) != 0 {
		t.Fatalf("plans of a retired machine = %+v, %v", plans, err)
	}
}

func TestMachineMaintenanceFallsDueByUse(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-due")
	viewer, _ := groupPrincipal(t, pool, "mm-due-viewer", "machines.read")
	_, err := f.service.CreatePlans(ctx, f.member, []uuid.UUID{f.machine}, workinggroups.PlanInput{Task: "Nothing"}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "maintenance_interval_required")
	zero := int32(0)
	_, err = f.service.CreatePlans(ctx, f.member, []uuid.UUID{f.machine}, workinggroups.PlanInput{Task: "Zero", EveryRuns: &zero}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")
	_, err = f.service.CreatePlans(ctx, f.member, nil, planInput("No machine", 3), nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")

	// A run before counting started never counts, and without use nobody can tell when it is due.
	now := time.Now().UTC()
	insertMachineRun(t, pool, f.machine, now.Add(-100*time.Hour), now.Add(-99*time.Hour))
	ten, three := int32(10), int32(3)
	plan := f.newPlan(t, workinggroups.PlanInput{Task: "Service", EveryRunHours: &ten, EveryRuns: &three, AheadDays: 1})
	due := func() workinggroups.Due {
		t.Helper()
		plans, err := f.service.ListPlans(ctx, viewer, &f.machine)
		if err != nil || len(plans) != 1 {
			t.Fatalf("plans = %+v, %v", plans, err)
		}
		return plans[0].Due
	}
	if got := due(); got.State != workinggroups.DueLater || got.Days != nil || *got.Used != 0 {
		t.Fatalf("due = %+v", got)
	}
	// Three days with two of three runs and six of ten hours: the runs come first, in a day and a half.
	if _, err := pool.Exec(ctx, `UPDATE machine_maintenance_plans SET counting_since = now() - interval '3 days' WHERE id = $1`, plan.ID); err != nil {
		t.Fatal(err)
	}
	insertMachineRun(t, pool, f.machine, now.Add(-50*time.Hour), now.Add(-47*time.Hour))
	insertMachineRun(t, pool, f.machine, now.Add(-30*time.Hour), now.Add(-27*time.Hour))
	if got := due(); got.By != workinggroups.ByRuns || got.Days == nil || *got.Days != 2 || *got.Used != 2 || got.Limit != 3 || got.State != workinggroups.DueLater {
		t.Fatalf("due = %+v days %v", got, *got.Days)
	}
	// Reading four hours more than counted off the machine also counts towards the ten.
	hours, err := f.service.GetMachineHours(ctx, viewer, f.machine)
	if err != nil || hours.Hours != 7 || hours.ReadingHours != nil {
		t.Fatalf("hours = %+v, %v", hours, err)
	}
	if hours, err = f.service.ReadMachineHours(ctx, f.member, f.machine, 11, nil); err != nil || hours.Hours != 11 || hours.RunHours != 0 || *hours.ReadingHours != 11 {
		t.Fatalf("hours = %+v, %v", hours, err)
	}
	if got := due(); got.By != workinggroups.ByRunHours || *got.Days != 0 || got.State != workinggroups.DueLate || math.Abs(*got.Used-10) > 0.05 {
		t.Fatalf("due = %+v", got)
	}
	// The machine goes on from the reading: a run that is still going adds its time.
	insertMachineRun(t, pool, f.machine, now.Add(-time.Hour), time.Time{})
	if _, err := pool.Exec(ctx, `UPDATE machine_hour_readings SET read_at = now() - interval '30 minutes'`); err != nil {
		t.Fatal(err)
	}
	if hours, err = f.service.GetMachineHours(ctx, viewer, f.machine); err != nil || hours.Hours != 11.5 {
		t.Fatalf("hours = %+v, %v", hours, err)
	}
	_, err = f.service.ReadMachineHours(ctx, f.member, f.machine, -1, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")

	// Done: counting starts again, and the record keeps the hours of the machine.
	if _, err := f.service.FinishPlan(ctx, f.member, plan.ID, "", nil); err != nil {
		t.Fatal(err)
	}
	if got := due(); got.State != workinggroups.DueLater || *got.Used != 0 {
		t.Fatalf("due after done = %+v", got)
	}
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_records WHERE plan_id = $1 AND machine_hours = 11.5`, 1, plan.ID)

	// Days: soon within the days ahead, late from the day on. A new interval counts from the last time.
	days := planInput("Dust", 5)
	dust := f.newPlan(t, days)
	if dust.Due.State != workinggroups.DueSoon || *dust.Due.Days != 5 {
		t.Fatalf("dust = %+v", dust.Due)
	}
	if _, err := pool.Exec(ctx, `UPDATE machine_maintenance_plans SET counting_since = now() - interval '9 days', due_on = due_on - 9 WHERE id = $1`, dust.ID); err != nil {
		t.Fatal(err)
	}
	plans, err := f.service.ListPlans(ctx, f.member, &f.machine)
	if err != nil || plans[0].ID != dust.ID || *plans[0].Due.Days != -4 || plans[0].Due.State != workinggroups.DueLate {
		t.Fatalf("plans = %+v, %v", plans, err)
	}
	changed, err := f.service.UpdatePlan(ctx, f.member, dust.ID, planInput("Dust", 30), dust.Version, nil)
	if err != nil || *changed.Due.Days != 21 {
		t.Fatalf("changed = %+v, %v", changed.Due, err)
	}
}

func TestMachineMaintenanceAssigneesFollowTheGroup(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-assign")
	second := insertWorkingGroupMachine(t, pool, "Second mm-assign")
	assigned := planInput("Clean", 7)
	assigned.AssigneePersonID = &f.memberID
	// The member fits only the machine of the group; an outsider fits none.
	plans, err := f.service.CreatePlans(ctx, f.manager, []uuid.UUID{f.machine, second, f.machine}, assigned, nil)
	if err != nil || len(plans) != 2 {
		t.Fatalf("plans = %+v, %v", plans, err)
	}
	for _, plan := range plans {
		if (plan.Assignee != nil) != (plan.MachineID == f.machine) {
			t.Fatalf("plan = %+v", plan)
		}
	}
	foreign := planInput("Clean", 7)
	foreign.AssigneePersonID = &f.outsiderID
	_, err = f.service.CreatePlans(ctx, f.manager, []uuid.UUID{f.machine}, foreign, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "assignee_not_in_group")
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans`, 2)
	mine, err := f.service.ListPlans(ctx, f.member, nil)
	if err != nil || len(mine) != 1 || !mine[0].IsMine {
		t.Fatalf("mine = %+v, %v", mine, err)
	}
	foreignUpdate := foreign
	_, err = f.service.UpdatePlan(ctx, f.member, mine[0].ID, foreignUpdate, mine[0].Version, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "assignee_not_in_group")

	// Leaving the group gives the work back, and so does a machine that leaves it.
	if _, err := f.service.RemoveMember(ctx, f.manager, f.group.ID, f.memberID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE assignee_person_id IS NOT NULL`, 0)
	if _, err := f.service.AddMember(ctx, f.manager, f.group.ID, f.memberID, nil); err != nil {
		t.Fatal(err)
	}
	f.newPlan(t, assigned)
	setGroupMachines(t, f.service, f.manager, f.group.ID)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE assignee_person_id IS NOT NULL`, 0)
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans`, 3)
}

func TestTicketsSetTheStatusAndFollowTheMachine(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-ticket")
	lonely := insertWorkingGroupMachine(t, pool, "Lonely mm-ticket")
	report := func(machine uuid.UUID, use workinggroups.Usage, subject string) workinggroups.TicketDetail {
		t.Helper()
		detail, err := f.service.CreateTicket(ctx, f.outsider, workinggroups.CreateTicketInput{
			MachineID: &machine, Kind: workinggroups.KindProblem, Subject: subject, UseStatus: &use,
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		return detail
	}
	condition := func(machine uuid.UUID, want, note string) {
		t.Helper()
		assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = $2 AND COALESCE(condition_note, '') = $3`, 1, machine, want, note)
	}
	// The ticket finds the group of the machine, and the report sets the status although the outsider may not set it.
	first := report(f.machine, workinggroups.UsageLimited, "Cuts badly")
	if first.Ticket.GroupID == nil || *first.Ticket.GroupID != f.group.ID || *first.Ticket.UseStatus != workinggroups.UsageLimited {
		t.Fatalf("ticket = %+v", first.Ticket)
	}
	condition(f.machine, "limited", "Cuts badly")
	report(f.machine, workinggroups.UsageOutOfOrder, "Does not cut")
	condition(f.machine, "out_of_order", "Does not cut")
	// A report never makes the status better or replaces the reason for the same one.
	report(f.machine, workinggroups.UsageLimited, "Cuts a little")
	report(f.machine, workinggroups.UsageOutOfOrder, "Still nothing")
	condition(f.machine, "out_of_order", "Does not cut")
	requireAppError(t, f.service.SetMachineCondition(ctx, f.outsider, f.machine, workinggroups.StatusInput{Usage: workinggroups.UsageOK}, nil),
		http.StatusForbidden, "permission_denied")

	ok := workinggroups.UsageOK
	limited := workinggroups.UsageLimited
	for _, bad := range []workinggroups.CreateTicketInput{
		{MachineID: &f.machine, Kind: workinggroups.KindProblem, Subject: "x", UseStatus: &ok},
		{MachineID: &f.machine, Kind: workinggroups.KindQuestion, Subject: "x", UseStatus: &limited},
		{GroupID: &f.group.ID, Kind: workinggroups.KindProblem, Subject: "x", UseStatus: &limited},
		{Kind: workinggroups.KindProblem, Subject: "x"},
	} {
		_, err := f.service.CreateTicket(ctx, f.outsider, bad, nil)
		requireAppError(t, err, http.StatusUnprocessableEntity, "")
	}
	// A place works the same way.
	withPlace, err := f.service.AddPlace(ctx, f.manager, f.group.ID, workinggroups.PlaceInput{Name: "Bench"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	place := withPlace.Places[0].ID
	placeTicket, err := f.service.CreateTicket(ctx, f.outsider, workinggroups.CreateTicketInput{
		GroupID: &f.group.ID, PlaceID: &place, Kind: workinggroups.KindProblem, Subject: "Vice is loose", UseStatus: &limited,
	}, nil)
	if err != nil || placeTicket.Ticket.PlaceName == nil || *placeTicket.Ticket.PlaceName != "Bench" {
		t.Fatalf("place ticket = %+v, %v", placeTicket.Ticket, err)
	}
	assertCount(t, pool, `SELECT count(*) FROM working_group_places WHERE id = $1 AND status = 'limited' AND status_note = 'Vice is loose'`, 1, place)

	// Nobody looks after this machine: its ticket is management's until the machine gets a group.
	alone := report(lonely, workinggroups.UsageOutOfOrder, "Smells")
	if alone.Ticket.GroupID != nil || alone.Ticket.Inside {
		t.Fatalf("ticket without group = %+v", alone.Ticket)
	}
	_, err = f.service.PlanTicket(ctx, f.member, alone.Ticket.ID, workinggroups.PlanTicketInput{}, nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	planned, err := f.service.PlanTicket(ctx, f.manager, alone.Ticket.ID, workinggroups.PlanTicketInput{AssigneePersonID: &f.manager.PersonID}, nil)
	if err != nil || planned.Ticket.ColumnID != nil || planned.Ticket.Assignee == nil {
		t.Fatalf("planned = %+v, %v", planned.Ticket, err)
	}
	if err := f.service.SetMachineGroup(ctx, f.manager, lonely, &f.group.ID, nil); err != nil {
		t.Fatal(err)
	}
	adopted, err := f.service.GetTicket(ctx, f.member, alone.Ticket.ID)
	if err != nil || adopted.Ticket.GroupID == nil || *adopted.Ticket.GroupID != f.group.ID || !adopted.Ticket.Inside ||
		adopted.Ticket.ColumnID == nil || *adopted.Ticket.ColumnID != f.columnTodo {
		t.Fatalf("adopted = %+v, %v", adopted.Ticket, err)
	}
	// Claiming needs no column: the first one is taken.
	claimed, err := f.service.PlanTicket(ctx, f.member, first.Ticket.ID, workinggroups.PlanTicketInput{AssigneePersonID: &f.memberID}, nil)
	if err != nil || claimed.Ticket.ColumnID == nil || *claimed.Ticket.ColumnID != f.columnTodo {
		t.Fatalf("claimed = %+v, %v", claimed.Ticket, err)
	}
}

func TestMachineHistoryShowsPeopleOnlyToWorkingGroupReaders(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-history")
	viewer, _ := groupPrincipal(t, pool, "mm-history-viewer", "machines.read")
	insider, _ := groupPrincipal(t, pool, "mm-history-insider", "machines.read", "working_groups.read")
	f.newTicket(t, f.outsider, "Lens is dirty")
	if err := f.service.LogRepair(ctx, f.member, f.machine, "Cleaned the lens", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.ReadMachineHours(ctx, f.member, f.machine, 120, nil); err != nil {
		t.Fatal(err)
	}
	kinds := func(history workinggroups.History) map[string]workinggroups.HistoryEntry {
		result := map[string]workinggroups.HistoryEntry{}
		for _, item := range history.Items {
			result[item.Kind] = item
		}
		return result
	}
	history, err := f.service.GetMachineHistory(ctx, insider, f.machine)
	if err != nil {
		t.Fatal(err)
	}
	full := kinds(history)
	if len(full) != 4 || full["status"].Text != "Lens is dirty" || full["status"].Person == nil || *full["status"].Status != workinggroups.UsageOutOfOrder ||
		full["problem"].Note != "The lens is dirty" || *full["problem"].TicketStatus != workinggroups.StatusNew ||
		full["repair"].Text != "Cleaned the lens" || *full["hours"].Hours != 120 || full["hours"].Person.ID != f.memberID {
		t.Fatalf("history = %+v", history.Items)
	}
	if len(history.Periods) != 1 || history.Periods[0].Status != workinggroups.UsageOutOfOrder {
		t.Fatalf("periods = %+v", history.Periods)
	}
	history, err = f.service.GetMachineHistory(ctx, viewer, f.machine)
	if err != nil {
		t.Fatal(err)
	}
	reduced := kinds(history)
	if _, ok := reduced["problem"]; ok || len(reduced) != 3 || reduced["status"].Text != "" {
		t.Fatalf("history without working_groups.read = %+v", history.Items)
	}
	for kind, item := range reduced {
		if item.Person != nil || item.Note != "" {
			t.Fatalf("%s shows a person or note: %+v", kind, item)
		}
	}

	// The subject's export holds their own part.
	assigned := planInput("Dust", 7)
	assigned.AssigneePersonID = &f.memberID
	f.newPlan(t, assigned)
	document, err := requestsdb.New(pool).ExportWorkingGroupTasks(ctx, f.memberID)
	if err != nil {
		t.Fatal(err)
	}
	var export map[string][]map[string]any
	if err := json.Unmarshal(document, &export); err != nil {
		t.Fatal(err)
	}
	if len(export["maintenanceDone"]) != 1 || len(export["hourReadings"]) != 1 || len(export["maintenancePlans"]) != 1 ||
		export["maintenancePlans"][0]["assigned"] != true || len(export["statusChanges"]) != 0 {
		t.Fatalf("export = %s", document)
	}
	total, err := requestsdb.New(pool).CountWorkingGroupTasks(ctx, f.memberID)
	if err != nil || total != 3 {
		t.Fatalf("count = %d, %v", total, err)
	}
}

func TestSilentRunCanBeEnded(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	service := machinelogbook.NewService(pool, notifyrules.NewSystemEvents(nil))
	editor, _ := groupPrincipal(t, pool, "mm-silent-editor", "machine_jobs.edit")
	reader, _ := groupPrincipal(t, pool, "mm-silent-reader", "machine_jobs.read", "machines.manage")
	machine := insertWorkingGroupMachine(t, pool, "Silent printer")
	now := time.Now().UTC()
	insertMachineRun(t, pool, machine, now.Add(-5*time.Hour), time.Time{})
	if _, err := pool.Exec(ctx, `UPDATE machine_runs SET last_observed_at = now() - interval '3 hours'`); err != nil {
		t.Fatal(err)
	}
	var id uuid.UUID
	var version int64
	if err := pool.QueryRow(ctx, `SELECT id, version FROM machine_runs`).Scan(&id, &version); err != nil {
		t.Fatal(err)
	}
	_, err := service.EndSilentRun(ctx, reader, id, version, nil)
	requireAppError(t, err, http.StatusForbidden, "permission_denied")
	_, err = service.EndSilentRun(ctx, editor, ids.New(), version, nil)
	requireAppError(t, err, http.StatusNotFound, "not_found")
	_, err = service.EndSilentRun(ctx, editor, id, version+1, nil)
	requireAppError(t, err, http.StatusConflict, "stale_write")
	// While the connector is heard of, the run ends by itself.
	if _, err := pool.Exec(ctx, `UPDATE printer_connectors SET last_heartbeat_at = now()`); err != nil {
		t.Fatal(err)
	}
	_, err = service.EndSilentRun(ctx, editor, id, version, nil)
	requireAppError(t, err, http.StatusConflict, "run_still_reported")
	if _, err := pool.Exec(ctx, `UPDATE printer_connectors SET last_heartbeat_at = now() - interval '10 minutes'`); err != nil {
		t.Fatal(err)
	}
	run, err := service.EndSilentRun(ctx, editor, id, version, nil)
	if err != nil || run.EndedAt == nil {
		t.Fatalf("run = %+v, %v", run, err)
	}
	assertCount(t, pool, `SELECT count(*) FROM machine_runs WHERE state = 'unknown' AND ended_at = last_observed_at`, 1)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action = 'machine_run.ended' AND resource_id = $1`, 1, id)
	_, err = service.EndSilentRun(ctx, editor, id, version+1, nil)
	requireAppError(t, err, http.StatusConflict, "run_not_running")
}

// A connector that lost its stored state is online again but never reports the end of a run it has forgotten.
func TestRunForgottenByItsConnectorCanBeEnded(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	service := machinelogbook.NewService(pool, notifyrules.NewSystemEvents(nil))
	editor, _ := groupPrincipal(t, pool, "mm-forgotten-editor", "machine_jobs.edit", "machine_jobs.read", "machines.read")
	machine := insertWorkingGroupMachine(t, pool, "Forgetful printer")
	insertMachineRun(t, pool, machine, time.Now().UTC().Add(-20*time.Hour), time.Time{})
	if _, err := pool.Exec(ctx, `UPDATE printer_connectors SET last_heartbeat_at = now()`); err != nil {
		t.Fatal(err)
	}
	var id uuid.UUID
	var version int64
	if err := pool.QueryRow(ctx, `SELECT id, version FROM machine_runs`).Scan(&id, &version); err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct {
		name, observed, end string
		silent              bool
	}{
		{"reported lately", "1 hour", "-2 hours", false},
		{"not over yet", "13 hours", "2 hours", false},
		{"forgotten", "13 hours", "-10 hours", true},
	} {
		if _, err := pool.Exec(ctx, `UPDATE machine_runs SET last_observed_at = now() - $1::text::interval,
			estimated_end_at = now() + $2::text::interval`, step.observed, step.end); err != nil {
			t.Fatal(err)
		}
		runs, _, err := service.ListRuns(ctx, editor, machinelogbook.RunFilters{MachineID: &machine, Page: 1, PageSize: 10})
		if err != nil || len(runs) != 1 || runs[0].Silent != step.silent {
			t.Fatalf("%s: runs = %+v, %v", step.name, runs, err)
		}
		activity, err := service.MachineActivity(ctx, editor)
		if err != nil {
			t.Fatal(err)
		}
		for _, item := range activity {
			if item.MachineID == machine && (item.Current == nil || item.Current.Silent != step.silent) {
				t.Fatalf("%s: current = %+v", step.name, item.Current)
			}
		}
		_, err = service.EndSilentRun(ctx, editor, id, version, nil)
		if !step.silent {
			requireAppError(t, err, http.StatusConflict, "run_still_reported")
		} else if err != nil {
			t.Fatal(err)
		}
	}
	assertCount(t, pool, `SELECT count(*) FROM machine_runs WHERE state = 'unknown' AND ended_at = last_observed_at`, 1)
}

// What people wrote is visible to those it was meant for, and can be taken out of the history again.
func TestMachineHistoryTextsAreGuardedAndCanBeRemoved(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-texts")
	insider, _ := groupPrincipal(t, pool, "mm-texts-other-group", "machines.read", "working_groups.read")
	member, seeded := groupPrincipal(t, pool, "mm-texts-inside", "machines.read", "working_groups.read")
	if _, err := f.service.AddMember(ctx, f.manager, f.group.ID, seeded.personID, nil); err != nil {
		t.Fatal(err)
	}
	plan := f.newPlan(t, planInput("Oil the rails", 30))
	noteID := ids.New()
	if _, err := pool.Exec(ctx, `INSERT INTO machine_maintenance_records (id, machine_id, plan_id, kind, task, note, done_at)
		VALUES ($1, $2, $3, 'note', 'Oil the rails', 'Internal remark', now())`, noteID, f.machine, plan.ID); err != nil {
		t.Fatal(err)
	}
	for _, reader := range []struct {
		p    authorization.Principal
		sees int
	}{{insider, 0}, {member, 1}} {
		history, err := f.service.GetMachineHistory(ctx, reader.p, f.machine)
		if err != nil || len(history.Items) != reader.sees {
			t.Fatalf("history = %+v, %v; want %d entries", history.Items, err, reader.sees)
		}
		plans, err := f.service.ListPlans(ctx, reader.p, &f.machine)
		if err != nil || len(plans) != 1 || len(plans[0].Records) != reader.sees {
			t.Fatalf("plans = %+v, %v; want %d records", plans, err, reader.sees)
		}
	}
	requireAppError(t, f.service.RemoveHistoryEntry(ctx, member, f.machine, noteID, nil), http.StatusForbidden, "permission_denied")
	if err := f.service.RemoveHistoryEntry(ctx, f.manager, f.machine, noteID, nil); err != nil {
		t.Fatal(err)
	}
	requireAppError(t, f.service.RemoveHistoryEntry(ctx, f.manager, f.machine, noteID, nil), http.StatusNotFound, "not_found")

	// A status change stays without its note, on the machine as well.
	note := "Ada broke it"
	if err := f.service.SetMachineCondition(ctx, member, f.machine, workinggroups.StatusInput{Usage: workinggroups.UsageLimited, Note: &note}, nil); err != nil {
		t.Fatal(err)
	}
	var change uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM working_group_status_changes WHERE machine_id = $1`, f.machine).Scan(&change); err != nil {
		t.Fatal(err)
	}
	if err := f.service.RemoveHistoryEntry(ctx, f.manager, f.machine, change, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE id = $1 AND note IS NULL AND status = 'limited'`, 1, change)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = 'limited' AND condition_note IS NULL`, 1, f.machine)

	// The subject of a report goes with its ticket, also where it became the reason of a status.
	broken := workinggroups.UsageOutOfOrder
	ticket, err := f.service.CreateTicket(ctx, f.outsider, workinggroups.CreateTicketInput{
		MachineID: &f.machine, Kind: workinggroups.KindProblem, Subject: "Max broke the lens", UseStatus: &broken,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.service.DeleteTicket(ctx, f.manager, ticket.Ticket.ID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM working_group_status_changes WHERE note IS NOT NULL`, 0)
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = 'out_of_order' AND condition_note IS NULL`, 1, f.machine)
}

func TestMachineMaintenanceKeepsLimitsReportedMeanwhile(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "mm-meanwhile")
	input := planInput("Oil the rails", 30)
	input.BlocksUse = true
	input.AssigneePersonID = &f.memberID
	plan := f.newPlan(t, input)
	if _, err := f.service.StartPlan(ctx, f.member, plan.ID, nil); err != nil {
		t.Fatal(err)
	}
	limited := workinggroups.UsageLimited
	if _, err := f.service.CreateTicket(ctx, f.outsider, workinggroups.CreateTicketInput{
		MachineID: &f.machine, Kind: workinggroups.KindProblem, Subject: "Left corner is dull", UseStatus: &limited,
	}, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = 'maintenance'`, 1, f.machine)
	if _, err := f.service.FinishPlan(ctx, f.member, plan.ID, "", nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM machines WHERE id = $1 AND condition = 'limited' AND condition_note = 'Left corner is dull'`, 1, f.machine)

	// Without the group nobody of it carries the maintenance.
	if err := f.service.Delete(ctx, f.manager, f.group.ID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM machine_maintenance_plans WHERE id = $1 AND assignee_person_id IS NULL`, 1, plan.ID)
}
