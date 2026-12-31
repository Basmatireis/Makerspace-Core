package workinggroups

import (
	"bytes"
	"context"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	// MaxPlanDays, MaxPlanUse, MaxPlanSteps, MaxPlanMachines and the other bounds match the contract and the table.
	MaxPlanDays      = 3650
	MaxPlanUse       = 100000
	MaxPlanSteps     = 50
	MaxPlanMachines  = 50
	MaxPlanMinutes   = 10000
	MaxPlanAheadDays = 365
	MaxTaskRunes     = 160
	MaxStepRunes     = 300
	MaxRecordRunes   = 2000
	// minEstimateSpan is the least time of use an estimate is based on.
	minEstimateSpan = 24 * time.Hour
)

// PlanInput is what a maintenance plan says. At least one interval is set; the one reached first counts.
type PlanInput struct {
	Task             string
	EveryDays        *int32
	EveryRunHours    *int32
	EveryRuns        *int32
	Steps            []string
	Minutes          *int32
	Part             *string
	BlocksUse        bool
	AheadDays        int32
	AssigneePersonID *uuid.UUID
}

// DueState tells how soon a maintenance is due.
type DueState string

const (
	DueLate  DueState = "late"
	DueSoon  DueState = "soon"
	DueLater DueState = "later"
)

// DueBy is the interval of a plan that comes first.
type DueBy string

const (
	ByDays     DueBy = "days"
	ByRunHours DueBy = "run_hours"
	ByRuns     DueBy = "runs"
)

// Due says when a maintenance is due. Days is nil while there is too little use to tell; Used is nil for a caller who may
// not see the use of the machine.
type Due struct {
	State DueState
	By    DueBy
	Days  *int32
	Used  *float64
	Limit int32
}

// PlanRecord is one time a plan was done, or a comment on it.
type PlanRecord struct {
	ID     uuid.UUID
	Kind   string
	Note   string
	At     time.Time
	Person *Person
}

// Plan is a maintenance plan of a machine for the caller.
type Plan struct {
	PlanInput
	ID           uuid.UUID
	MachineID    uuid.UUID
	MachineName  string
	GroupID      *uuid.UUID
	GroupName    string
	Assignee     *Person
	Due          Due
	WorkingSince *time.Time
	WorkingBy    *Person
	Records      []PlanRecord
	IsMine       bool
	CanChange    bool
	Version      int64
}

// ListPlans lists maintenance plans, the ones due first at the top. machines.read and management see every plan; with
// only working_groups.read a caller sees the plans of the machines their groups look after, without the figures of use.
// People and notes need working_groups.read or being allowed to change the plan.
func (s *Service) ListPlans(ctx context.Context, p authorization.Principal, machineID *uuid.UUID) ([]Plan, error) {
	if !p.Has(authorization.MachinesRead) && !p.Has(authorization.WorkingGroupsRead) && !p.Has(authorization.WorkingGroupsManage) {
		return nil, apperror.PermissionDenied
	}
	return s.loadPlans(ctx, workinggroupsdb.New(s.pool), p, workinggroupsdb.ListMachinePlansParams{
		MachineID: machineID, AllPlans: p.Has(authorization.MachinesRead) || p.Has(authorization.WorkingGroupsManage),
	})
}

// CreatePlans gives each of the machines a plan of its own. The caller must be allowed to look after every one of them. An
// assignee who does not fit some of the machines is left out there; one who fits none is an error.
func (s *Service) CreatePlans(
	ctx context.Context,
	p authorization.Principal,
	machineIDs []uuid.UUID,
	input PlanInput,
	requestID *uuid.UUID,
) (result []Plan, err error) {
	if !maySeeMachineWork(p) {
		return nil, apperror.PermissionDenied
	}
	wanted := uniqueIDs(machineIDs)
	if len(wanted) == 0 || len(wanted) > MaxPlanMachines {
		return nil, apperror.InvalidField("machineIds")
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		machines, err := lockOwnMachines(ctx, q, p, wanted)
		if err != nil {
			return err
		}
		if err := cleanPlan(&input); err != nil {
			return err
		}
		now := time.Now()
		created := make([]uuid.UUID, 0, len(machines))
		assigned := false
		for _, machine := range machines {
			if machine.row.MachineStatus == "retired" {
				return machineRetired()
			}
			assignee := input.AssigneePersonID
			if assignee != nil {
				fits, err := planAssigneeFits(ctx, q, p, machine.row.GroupID, *assignee)
				if err != nil {
					return err
				}
				if !fits {
					assignee = nil
				}
				assigned = assigned || fits
			}
			id := ids.New()
			creator := p.PersonID
			if err := q.CreateMachinePlan(ctx, workinggroupsdb.CreateMachinePlanParams{
				ID: id, MachineID: machine.id, Task: input.Task, EveryDays: input.EveryDays, EveryRunHours: input.EveryRunHours,
				EveryRuns: input.EveryRuns, Steps: input.Steps, Minutes: input.Minutes, Part: input.Part, BlocksUse: input.BlocksUse,
				AheadDays: input.AheadDays, AssigneePersonID: assignee, CountingSince: now, DueOn: s.planDueOn(now, input.EveryDays),
				CreatedByPersonID: &creator,
			}); err != nil {
				return err
			}
			if err := writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.created", "machine_maintenance_plan", id, requestID, planFields); err != nil {
				return err
			}
			created = append(created, id)
		}
		if input.AssigneePersonID != nil && !assigned {
			return planAssigneeError(*input.AssigneePersonID)
		}
		result, err = s.loadPlans(ctx, q, p, workinggroupsdb.ListMachinePlansParams{Ids: created, AllPlans: true})
		return err
	})
	return result, err
}

var planFields = []string{
	"task", "everyDays", "everyRunHours", "everyRuns", "steps", "minutes", "part", "blocksUse", "aheadDays", "assigneePersonId",
}

// UpdatePlan replaces what a plan says. What was counted so far stays; a new interval in days counts from the last time.
func (s *Service) UpdatePlan(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input PlanInput,
	expectedVersion int64,
	requestID *uuid.UUID,
) (Plan, error) {
	return s.changePlan(ctx, p, id, func(
		q *workinggroupsdb.Queries, tx pgx.Tx, plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow,
	) error {
		if err := cleanPlan(&input); err != nil {
			return err
		}
		if plan.Version != expectedVersion {
			return apperror.StaleWrite
		}
		// An assignee the plan already has may stay; it was checked when it was set.
		if input.AssigneePersonID != nil && !sameID(input.AssigneePersonID, plan.AssigneePersonID) {
			fits, err := planAssigneeFits(ctx, q, p, machine.GroupID, *input.AssigneePersonID)
			if err != nil {
				return err
			}
			if !fits {
				return planAssigneeError(*input.AssigneePersonID)
			}
		}
		dueOn := plan.DueOn
		if input.EveryDays == nil || plan.EveryDays == nil || *input.EveryDays != *plan.EveryDays {
			dueOn = s.planDueOn(plan.CountingSince, input.EveryDays)
		}
		if err := q.UpdateMachinePlan(ctx, workinggroupsdb.UpdateMachinePlanParams{
			ID: id, Task: input.Task, EveryDays: input.EveryDays, EveryRunHours: input.EveryRunHours, EveryRuns: input.EveryRuns,
			Steps: input.Steps, Minutes: input.Minutes, Part: input.Part, BlocksUse: input.BlocksUse, AheadDays: input.AheadDays,
			AssigneePersonID: input.AssigneePersonID, DueOn: dueOn,
		}); err != nil {
			return err
		}
		// The status the running work has set names the task.
		if holdsMachine(plan, machine) && input.Task != plan.Task {
			if err := setMachineCondition(ctx, tx, q, p, plan.MachineID, conditionOf(machine),
				StatusInput{Usage: UsageMaintenance, Note: &input.Task}, requestID); err != nil {
				return err
			}
		}
		return writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.changed", "machine_maintenance_plan", id, requestID, planFields)
	})
}

// DeletePlan deletes a plan. The records stay in the history of the machine, and work in progress ends.
func (s *Service) DeletePlan(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	return s.inPlan(ctx, p, id, func(
		q *workinggroupsdb.Queries, tx pgx.Tx, plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow,
	) error {
		if err := endPlanWork(ctx, tx, q, p, plan, machine, requestID); err != nil {
			return err
		}
		if err := q.DeleteMachinePlan(ctx, id); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.deleted", "machine_maintenance_plan", id, requestID, nil)
	})
}

// StartPlan notes that the caller works on a maintenance. A plan that takes the machine out of use sets its status to
// maintenance and remembers the one from before; only one such work runs on a machine at a time.
func (s *Service) StartPlan(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) (Plan, error) {
	return s.changePlan(ctx, p, id, func(
		q *workinggroupsdb.Queries, tx pgx.Tx, plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow,
	) error {
		if plan.WorkingSince.Valid {
			return nil
		}
		if machine.MachineStatus == "retired" {
			return machineRetired()
		}
		worker := p.PersonID
		work := workinggroupsdb.SetMachinePlanWorkParams{
			ID: id, WorkingSince: pgtype.Timestamptz{Time: time.Now(), Valid: true}, WorkingByPersonID: &worker,
		}
		if plan.BlocksUse {
			holding, err := q.MachineHasHoldingWork(ctx, workinggroupsdb.MachineHasHoldingWorkParams{MachineID: plan.MachineID, PlanID: id})
			if err != nil {
				return err
			}
			if holding {
				return apperror.Conflicting("machine_maintenance_running", "Another maintenance already keeps the machine out of use")
			}
			status := machine.Status
			work.HeldCondition, work.HeldConditionNote, work.HeldConditionUntil = &status, machine.StatusNote, machine.StatusUntil
			if err := setMachineCondition(ctx, tx, q, p, plan.MachineID, conditionOf(machine),
				StatusInput{Usage: UsageMaintenance, Note: &plan.Task}, requestID); err != nil {
				return err
			}
		}
		if err := q.SetMachinePlanWork(ctx, work); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.started", "machine_maintenance_plan", id, requestID, []string{"working"})
	})
}

// StopPlan ends the work on a maintenance without finishing it.
func (s *Service) StopPlan(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) (Plan, error) {
	return s.changePlan(ctx, p, id, func(
		q *workinggroupsdb.Queries, tx pgx.Tx, plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow,
	) error {
		if !plan.WorkingSince.Valid {
			return nil
		}
		if err := endPlanWork(ctx, tx, q, p, plan, machine, requestID); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.stopped", "machine_maintenance_plan", id, requestID, []string{"working"})
	})
}

// FinishPlan records a maintenance as done now. Every interval starts again.
func (s *Service) FinishPlan(ctx context.Context, p authorization.Principal, id uuid.UUID, note string, requestID *uuid.UUID) (Plan, error) {
	return s.changePlan(ctx, p, id, func(
		q *workinggroupsdb.Queries, tx pgx.Tx, plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow,
	) error {
		note, err := validateText(note, "note", MaxRecordRunes, false)
		if err != nil {
			return err
		}
		if err := endPlanWork(ctx, tx, q, p, plan, machine, requestID); err != nil {
			return err
		}
		now := time.Now()
		if err := insertRecord(ctx, q, p, plan.MachineID, &id, "maintenance", plan.Task, note, now); err != nil {
			return err
		}
		if err := q.RestartMachinePlan(ctx, workinggroupsdb.RestartMachinePlanParams{
			ID: id, CountingSince: now, DueOn: s.planDueOn(now, plan.EveryDays),
		}); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "machine_maintenance_plan.done", "machine_maintenance_plan", id, requestID, []string{"countingSince", "dueOn"})
	})
}

// LogRepair records something done on a machine without a plan.
func (s *Service) LogRepair(ctx context.Context, p authorization.Principal, machineID uuid.UUID, task string, requestID *uuid.UUID) error {
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := lockOwnMachine(ctx, q, p, machineID); err != nil {
			return err
		}
		task, err := validateText(task, "task", MaxTaskRunes, true)
		if err != nil {
			return err
		}
		if err := insertRecord(ctx, q, p, machineID, nil, "repair", task, "", time.Now()); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "machine.repair_logged", "machine", machineID, requestID, []string{"task"})
	})
}

func insertRecord(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	machineID uuid.UUID,
	planID *uuid.UUID,
	kind, task, note string,
	at time.Time,
) error {
	row, err := q.GetMachineHours(ctx, machineID)
	if err != nil {
		return noRows(err)
	}
	var hours *float64
	if row.HasReading || row.RunSeconds > 0 {
		value := hoursOf(row).Hours
		hours = &value
	}
	person := p.PersonID
	return q.InsertMachineRecord(ctx, workinggroupsdb.InsertMachineRecordParams{
		ID: ids.New(), MachineID: machineID, PlanID: planID, Kind: kind, Task: task, Note: note, DoneAt: at,
		DoneByPersonID: &person, MachineHours: hours,
	})
}

type planChange func(
	q *workinggroupsdb.Queries,
	tx pgx.Tx,
	plan workinggroupsdb.MachineMaintenancePlan,
	machine workinggroupsdb.LockMachineConditionRow,
) error

// inPlan runs one change of a plan under the lock of its machine and group, which every change of a plan takes.
func (s *Service) inPlan(ctx context.Context, p authorization.Principal, id uuid.UUID, change planChange) error {
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error { return inPlanTx(ctx, tx, p, id, change) })
}

func inPlanTx(ctx context.Context, tx pgx.Tx, p authorization.Principal, id uuid.UUID, change planChange) error {
	if !maySeeMachineWork(p) {
		return apperror.PermissionDenied
	}
	q := workinggroupsdb.New(tx)
	machineID, err := q.GetMachinePlanMachine(ctx, id)
	if err != nil {
		return noRows(err)
	}
	machine, err := lockOwnMachine(ctx, q, p, machineID)
	if err != nil {
		return err
	}
	plan, err := q.GetMachinePlan(ctx, id)
	if err != nil {
		return noRows(err)
	}
	return change(q, tx, plan, machine)
}

// changePlan is inPlan and returns the plan afterwards.
func (s *Service) changePlan(ctx context.Context, p authorization.Principal, id uuid.UUID, change planChange) (result Plan, err error) {
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := inPlanTx(ctx, tx, p, id, change); err != nil {
			return err
		}
		plans, err := s.loadPlans(ctx, workinggroupsdb.New(tx), p, workinggroupsdb.ListMachinePlansParams{ID: &id, AllPlans: true})
		if err != nil {
			return err
		}
		if len(plans) == 0 {
			return apperror.NotFound
		}
		result = plans[0]
		return nil
	})
	return result, err
}

// endPlanWork ends the work on a plan, if any, and gives the machine back the status from before, unless somebody has set
// another one in the meantime.
func endPlanWork(
	ctx context.Context,
	tx pgx.Tx,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	plan workinggroupsdb.MachineMaintenancePlan,
	machine workinggroupsdb.LockMachineConditionRow,
	requestID *uuid.UUID,
) error {
	if !plan.WorkingSince.Valid {
		return nil
	}
	if holdsMachine(plan, machine) {
		if err := setMachineCondition(ctx, tx, q, p, plan.MachineID, conditionOf(machine), StatusInput{
			Usage: Usage(*plan.HeldCondition), Note: plan.HeldConditionNote, Until: dateValue(plan.HeldConditionUntil),
		}, requestID); err != nil {
			return err
		}
	}
	return q.SetMachinePlanWork(ctx, workinggroupsdb.SetMachinePlanWorkParams{ID: plan.ID})
}

// holdsMachine says whether the status of the machine is still the one the work on the plan has set.
func holdsMachine(plan workinggroupsdb.MachineMaintenancePlan, machine workinggroupsdb.LockMachineConditionRow) bool {
	return plan.HeldCondition != nil && machine.Status == string(UsageMaintenance) && sameText(machine.StatusNote, &plan.Task)
}

func conditionOf(row workinggroupsdb.LockMachineConditionRow) current {
	return current{row.Status, row.StatusNote, dateValue(row.StatusUntil)}
}

type lockedMachine struct {
	id  uuid.UUID
	row workinggroupsdb.LockMachineConditionRow
}

// lockOwnMachines is lockOwnMachine for several machines: all machines in id order, then all groups in id order, so two
// overlapping calls cannot deadlock.
func lockOwnMachines(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	machineIDs []uuid.UUID,
) ([]lockedMachine, error) {
	if !maySeeMachineWork(p) {
		return nil, apperror.PermissionDenied
	}
	sorted := slices.Clone(machineIDs)
	sortIDs(sorted)
	machines := make([]lockedMachine, 0, len(sorted))
	var groups []uuid.UUID
	for _, id := range sorted {
		row, err := q.LockMachineCondition(ctx, id)
		if err != nil {
			return nil, noRows(err)
		}
		machines = append(machines, lockedMachine{id, row})
		if row.GroupID != nil && !slices.Contains(groups, *row.GroupID) {
			groups = append(groups, *row.GroupID)
		}
	}
	if err := lockGroups(ctx, q, groups); err != nil {
		return nil, err
	}
	for _, machine := range machines {
		allowed, err := mayChangeMachine(ctx, q, p, machine.row.GroupID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, apperror.PermissionDenied
		}
	}
	return machines, nil
}

func lockGroups(ctx context.Context, q *workinggroupsdb.Queries, groupIDs []uuid.UUID) error {
	sortIDs(groupIDs)
	for _, id := range groupIDs {
		if _, err := q.LockWorkingGroup(ctx, id); err != nil {
			return noRows(err)
		}
	}
	return nil
}

func sortIDs(values []uuid.UUID) {
	slices.SortFunc(values, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
}

func uniqueIDs(values []uuid.UUID) []uuid.UUID {
	result := make([]uuid.UUID, 0, len(values))
	for _, value := range values {
		if !slices.Contains(result, value) {
			result = append(result, value)
		}
	}
	return result
}

// planAssigneeFits allows the caller and the members of the group that looks after the machine.
func planAssigneeFits(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID *uuid.UUID, personID uuid.UUID) (bool, error) {
	if personID == p.PersonID {
		return true, nil
	}
	if groupID == nil {
		return false, nil
	}
	return q.IsWorkingGroupMember(ctx, workinggroupsdb.IsWorkingGroupMemberParams{GroupID: *groupID, PersonID: personID})
}

func planAssigneeError(personID uuid.UUID) error {
	return withDetail(
		apperror.New(http.StatusUnprocessableEntity, "assignee_not_in_group", "The assignee is not a member of the group that looks after the machine"),
		"personId", personID,
	)
}

func machineRetired() error {
	return apperror.Conflicting("machine_retired", "The machine is retired")
}

func cleanPlan(input *PlanInput) error {
	task, err := validateText(input.Task, "task", MaxTaskRunes, true)
	if err != nil {
		return err
	}
	input.Task = task
	for _, bound := range []struct {
		field string
		value *int32
		most  int32
	}{
		{"everyDays", input.EveryDays, MaxPlanDays}, {"everyRunHours", input.EveryRunHours, MaxPlanUse},
		{"everyRuns", input.EveryRuns, MaxPlanUse}, {"minutes", input.Minutes, MaxPlanMinutes},
	} {
		if bound.value != nil && (*bound.value < 1 || *bound.value > bound.most) {
			return apperror.InvalidField(bound.field)
		}
	}
	if input.EveryDays == nil && input.EveryRunHours == nil && input.EveryRuns == nil {
		return apperror.New(http.StatusUnprocessableEntity, "maintenance_interval_required", "A maintenance plan needs an interval")
	}
	if input.AheadDays < 0 || input.AheadDays > MaxPlanAheadDays {
		return apperror.InvalidField("aheadDays")
	}
	if input.Part != nil {
		part, err := validateText(*input.Part, "part", MaxTaskRunes, false)
		if err != nil {
			return err
		}
		input.Part = &part
		if part == "" {
			input.Part = nil
		}
	}
	steps := make([]string, 0, len(input.Steps))
	for _, value := range input.Steps {
		step, err := validateText(value, "steps", MaxStepRunes, false)
		if err != nil {
			return err
		}
		if step != "" {
			steps = append(steps, step)
		}
	}
	if len(steps) > MaxPlanSteps {
		return apperror.InvalidField("steps")
	}
	input.Steps = steps
	return nil
}

// planDueOn is the local day an interval in days after a moment; no date without such an interval.
func (s *Service) planDueOn(since time.Time, everyDays *int32) pgtype.Date {
	if everyDays == nil {
		return pgtype.Date{}
	}
	day := localDay(since, s.location).AddDate(0, 0, int(*everyDays))
	return dateParam(&day)
}

func localDay(moment time.Time, location *time.Location) time.Time {
	local := moment.In(location)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}

// loadPlans reads plans with their last records, the ones due first at the top.
func (s *Service) loadPlans(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	params workinggroupsdb.ListMachinePlansParams,
) ([]Plan, error) {
	params.CallerPersonID = p.PersonID
	rows, err := q.ListMachinePlans(ctx, params)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	plans := make([]Plan, 0, len(rows))
	index := make(map[uuid.UUID]int, len(rows))
	planIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		canChange := p.Has(authorization.MachinesManage) || p.Has(authorization.WorkingGroupsManage) ||
			(p.Has(authorization.WorkingGroupsRead) && row.CallerIsMember && !p.RoomAccessWithdrawn)
		plan := Plan{
			PlanInput: PlanInput{
				Task: row.Task, EveryDays: row.EveryDays, EveryRunHours: row.EveryRunHours, EveryRuns: row.EveryRuns, Steps: row.Steps,
				Minutes: row.Minutes, Part: row.Part, BlocksUse: row.BlocksUse, AheadDays: row.AheadDays,
			},
			ID: row.ID, MachineID: row.MachineID, MachineName: row.MachineName, GroupID: row.GroupID, GroupName: row.GroupName,
			Due: planDue(row, now, s.location), WorkingSince: timeValue(row.WorkingSince), Records: []PlanRecord{},
			IsMine: row.AssigneePersonID != nil && *row.AssigneePersonID == p.PersonID, CanChange: canChange, Version: row.Version,
		}
		if !p.Has(authorization.MachinesRead) {
			plan.Due.Used = nil
		}
		if canChange || p.Has(authorization.WorkingGroupsRead) {
			plan.AssigneePersonID = row.AssigneePersonID
			plan.Assignee = personRef(row.AssigneePersonID, row.AssigneeName)
			plan.WorkingBy = personRef(row.WorkingByPersonID, row.WorkingByName)
		}
		index[row.ID] = len(plans)
		planIDs = append(planIDs, row.ID)
		plans = append(plans, plan)
	}
	if len(plans) == 0 {
		return plans, nil
	}
	records, err := q.ListMachinePlanRecords(ctx, planIDs)
	if err != nil {
		return nil, err
	}
	for _, row := range records {
		plan := &plans[index[*row.PlanID]]
		record := PlanRecord{ID: row.ID, Kind: row.Kind, At: row.DoneAt.UTC()}
		// Notes were comments of the group's to-dos, which only the group and management see.
		if row.Kind == "note" && !plan.CanChange {
			continue
		}
		if plan.CanChange || p.Has(authorization.WorkingGroupsRead) {
			record.Note, record.Person = row.Note, personRef(row.DoneByPersonID, row.DoneByName)
		}
		plan.Records = append(plan.Records, record)
	}
	slices.SortStableFunc(plans, func(a, b Plan) int {
		if c := compareDays(a.Due.Days, b.Due.Days); c != 0 {
			return c
		}
		return strings.Compare(strings.ToLower(a.MachineName), strings.ToLower(b.MachineName))
	})
	// The estimated day of a plan by use would tell how much the machine runs.
	if !p.Has(authorization.MachinesRead) {
		for i := range plans {
			if plans[i].Due.By != ByDays {
				plans[i].Due.Days = nil
			}
		}
	}
	return plans, nil
}

// compareDays puts what nobody can tell yet last.
func compareDays(a, b *int32) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	}
	return int(*a) - int(*b)
}

// planDue finds the interval of a plan that comes first. Hours and runs are estimated at the pace since the last time.
func planDue(row workinggroupsdb.ListMachinePlansRow, now time.Time, location *time.Location) Due {
	var options []Due
	if row.EveryDays != nil && row.DueOn.Valid {
		days := int32(row.DueOn.Time.Sub(localDay(now, location)).Hours() / 24)
		used := math.Max(0, float64(*row.EveryDays-days))
		options = append(options, Due{By: ByDays, Days: &days, Used: &used, Limit: *row.EveryDays})
	}
	elapsed := now.Sub(row.CountingSince)
	if row.EveryRunHours != nil {
		used := float64(row.UsedSeconds) / 3600
		due := Due{By: ByRunHours, Days: daysAtPace(elapsed, used, *row.EveryRunHours), Limit: *row.EveryRunHours}
		used = math.Round(used*10) / 10
		due.Used = &used
		options = append(options, due)
	}
	if row.EveryRuns != nil {
		used := float64(row.UsedRuns)
		options = append(options, Due{By: ByRuns, Days: daysAtPace(elapsed, used, *row.EveryRuns), Used: &used, Limit: *row.EveryRuns})
	}
	first := slices.MinFunc(options, func(a, b Due) int { return compareDays(a.Days, b.Days) })
	switch {
	case first.Days == nil || *first.Days > row.AheadDays && *first.Days > 0:
		first.State = DueLater
	case *first.Days <= 0:
		first.State = DueLate
	default:
		first.State = DueSoon
	}
	return first
}

// daysAtPace is how many days are left until limit at the pace of the use so far: 0 once it is reached, nil with less
// than a day of counting or without use.
func daysAtPace(elapsed time.Duration, used float64, limit int32) *int32 {
	if used >= float64(limit) {
		return new(int32)
	}
	if elapsed < minEstimateSpan || used <= 0 {
		return nil
	}
	left := math.Ceil((float64(limit) - used) / used * elapsed.Hours() / 24)
	days := int32(math.Min(left, MaxPlanDays))
	return &days
}
