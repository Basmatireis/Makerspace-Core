package workinggroups

import (
	"context"
	"errors"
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
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

// statusWindowDays is the number of calendar days, today included, that daysNotOkLast90 looks at.
const statusWindowDays = 90

// SetMachineCondition sets the one status of a machine, with or without a working group. Allowed with machines.manage,
// working_groups.manage, or working_groups.read and membership in the machine's group. A retired machine answers 409.
// Setting ok clears note and date.
func (s *Service) SetMachineCondition(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
	input StatusInput,
	requestID *uuid.UUID,
) error {
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		row, err := lockOwnMachine(ctx, q, p, machineID)
		if err != nil {
			return err
		}
		if row.MachineStatus == "retired" {
			return apperror.Conflicting("machine_retired", "A retired machine has no status to set")
		}
		before := current{row.Status, row.StatusNote, dateValue(row.StatusUntil)}
		return setMachineCondition(ctx, tx, q, p, machineID, before, input, requestID)
	})
}

// lockOwnMachine locks a machine and its group and checks that the caller may look after it: machines.manage,
// working_groups.manage, or working_groups.read and membership in the machine's group.
func lockOwnMachine(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	machineID uuid.UUID,
) (workinggroupsdb.LockMachineConditionRow, error) {
	// Nobody without any of the three permissions learns whether the machine exists.
	if !maySeeMachineWork(p) {
		return workinggroupsdb.LockMachineConditionRow{}, apperror.PermissionDenied
	}
	row, err := q.LockMachineCondition(ctx, machineID)
	if err != nil {
		return row, noRows(err)
	}
	// The group lock serializes the membership check with members leaving and machines changing group.
	if row.GroupID != nil {
		if _, err := q.LockWorkingGroup(ctx, *row.GroupID); err != nil {
			return row, noRows(err)
		}
	}
	allowed, err := mayChangeMachine(ctx, q, p, row.GroupID)
	if err != nil {
		return row, err
	}
	if !allowed {
		return row, apperror.PermissionDenied
	}
	return row, nil
}

// setMachineCondition stores a new status of a locked machine with its history. The caller has checked who may.
func setMachineCondition(
	ctx context.Context,
	tx pgx.Tx,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	machineID uuid.UUID,
	before current,
	input StatusInput,
	requestID *uuid.UUID,
) error {
	return applyStatus(ctx, tx, p, input, requestID, "machine", machineID, before,
		func(next current, at time.Time, by uuid.UUID) error {
			changed, err := q.SetMachineCondition(ctx, workinggroupsdb.SetMachineConditionParams{
				Status: next.status, StatusNote: next.note, StatusUntil: dateParam(next.until),
				ChangedAt: pgtype.Timestamptz{Time: at, Valid: true}, ChangedBy: &by, MachineID: machineID,
			})
			if err != nil {
				return err
			}
			if changed == 0 {
				return apperror.NotFound
			}
			return q.InsertWorkingGroupStatusChange(ctx, workinggroupsdb.InsertWorkingGroupStatusChangeParams{
				ID: ids.New(), MachineID: &machineID, Status: next.status, ChangedAt: at, Note: next.note, ChangedByPersonID: &by,
			})
		})
}

// setPlaceStatus stores a new status of a place whose group is locked. The caller has checked who may.
func setPlaceStatus(
	ctx context.Context,
	tx pgx.Tx,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	groupID, placeID uuid.UUID,
	before current,
	input StatusInput,
	requestID *uuid.UUID,
) error {
	return applyStatus(ctx, tx, p, input, requestID, "working_group_place", placeID, before,
		func(next current, at time.Time, by uuid.UUID) error {
			changed, err := q.SetWorkingGroupPlaceStatus(ctx, workinggroupsdb.SetWorkingGroupPlaceStatusParams{
				Status: next.status, StatusNote: next.note, StatusUntil: dateParam(next.until),
				ChangedAt: pgtype.Timestamptz{Time: at, Valid: true}, ChangedBy: &by, GroupID: groupID, PlaceID: placeID,
			})
			if err != nil {
				return err
			}
			if changed == 0 {
				return apperror.NotFound
			}
			return q.InsertWorkingGroupStatusChange(ctx, workinggroupsdb.InsertWorkingGroupStatusChangeParams{
				ID: ids.New(), GroupID: &groupID, PlaceID: &placeID, Status: next.status, ChangedAt: at, Note: next.note,
				ChangedByPersonID: &by,
			})
		})
}

// worse says whether a reported status is worse than the one an item has.
func worse(reported, now Usage) bool {
	rank := map[Usage]int{UsageOK: 0, UsageLimited: 1, UsageMaintenance: 2, UsageOutOfOrder: 3}
	return rank[reported] > rank[now]
}

// maySeeMachineWork is the least a caller needs to change a machine of their group; without it nobody learns whether a
// machine or plan exists.
func maySeeMachineWork(p authorization.Principal) bool {
	return p.Has(authorization.MachinesManage) || p.Has(authorization.WorkingGroupsManage) || p.Has(authorization.WorkingGroupsRead)
}

// mayChangeMachine says whether the caller may set the status of a machine looked after by groupID (nil: no group).
func mayChangeMachine(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID *uuid.UUID) (bool, error) {
	if p.Has(authorization.MachinesManage) || p.Has(authorization.WorkingGroupsManage) {
		return true, nil
	}
	if groupID == nil || !p.Has(authorization.WorkingGroupsRead) {
		return false, nil
	}
	return q.IsWorkingGroupMember(ctx, workinggroupsdb.IsWorkingGroupMemberParams{GroupID: *groupID, PersonID: p.PersonID})
}

// SetPlaceStatus sets the status of a place of the group. Inside people only; a place of another group answers 404.
// Setting ok clears note and date.
func (s *Service) SetPlaceStatus(
	ctx context.Context,
	p authorization.Principal,
	groupID, placeID uuid.UUID,
	input StatusInput,
	requestID *uuid.UUID,
) (result Group, err error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := q.LockWorkingGroup(ctx, groupID); err != nil {
			return noRows(err)
		}
		if err := requireInside(ctx, q, p, groupID); err != nil {
			return err
		}
		row, err := q.GetWorkingGroupPlaceStatus(ctx, workinggroupsdb.GetWorkingGroupPlaceStatusParams{
			GroupID: groupID, PlaceID: placeID,
		})
		if err != nil {
			return noRows(err)
		}
		before := current{row.Status, row.StatusNote, dateValue(row.StatusUntil)}
		err = setPlaceStatus(ctx, tx, q, p, groupID, placeID, before, input, requestID)
		if err != nil {
			return err
		}
		result, err = loadGroup(ctx, tx, p, groupID)
		return err
	})
	return result, err
}

type current struct {
	status string
	note   *string
	until  *time.Time
}

// applyStatus validates the new status and, when it differs from before, stores it and writes the audit event.
func applyStatus(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	input StatusInput,
	requestID *uuid.UUID,
	resourceType string,
	itemID uuid.UUID,
	before current,
	store func(next current, at time.Time, by uuid.UUID) error,
) error {
	next, err := validateStatus(input)
	if err != nil {
		return err
	}
	var fields []string
	if before.status != next.status {
		fields = append(fields, "status")
	}
	if !sameText(before.note, next.note) {
		fields = append(fields, "note")
	}
	if !sameDate(before.until, next.until) {
		fields = append(fields, "until")
	}
	if len(fields) == 0 {
		return nil
	}
	if err := store(next, time.Now().UTC(), p.PersonID); err != nil {
		// The machine or place disappeared between the check and the history row.
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" {
			return apperror.NotFound
		}
		return err
	}
	return writeTaskAudit(ctx, tx, p, resourceType+".status_changed", resourceType, itemID, requestID, fields)
}

// validateStatus checks the new status. ok carries neither note nor date.
func validateStatus(input StatusInput) (current, error) {
	if !validUsage(input.Usage) {
		return current{}, apperror.InvalidField("status")
	}
	if input.Usage == UsageOK {
		return current{status: string(UsageOK)}, nil
	}
	next := current{status: string(input.Usage), until: input.Until}
	if input.Note != nil {
		note, err := validateText(*input.Note, "note", MaxStatusNoteRun, false)
		if err != nil {
			return current{}, err
		}
		if note != "" {
			next.note = &note
		}
	}
	if next.until != nil {
		day := time.Date(next.until.Year(), next.until.Month(), next.until.Day(), 0, 0, 0, 0, time.UTC)
		next.until = &day
	}
	return next, nil
}

// ListStatus lists the status of every machine that is not retired and of every place, items that are not ok first, then by name.
func (s *Service) ListStatus(ctx context.Context, p authorization.Principal) ([]StatusItem, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	q := workinggroupsdb.New(s.pool)
	rows, err := q.ListWorkingGroupItemStatuses(ctx, p.PersonID)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	windowStart := statusWindowStart(now, s.location)
	changes, err := q.ListWorkingGroupStatusChangesSince(ctx, windowStart)
	if err != nil {
		return nil, err
	}
	baselines, err := q.ListWorkingGroupStatusBaselines(ctx, windowStart)
	if err != nil {
		return nil, err
	}
	history := map[uuid.UUID][]statusPoint{}
	for _, row := range baselines {
		history[row.ItemID] = append(history[row.ItemID], statusPoint{Usage(row.Status), row.ChangedAt})
	}
	for _, row := range changes {
		history[row.ItemID] = append(history[row.ItemID], statusPoint{Usage(row.Status), row.ChangedAt})
	}
	items := make([]StatusItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, StatusItem{
			Kind: row.Kind, ID: row.ItemID, Name: row.ItemName, Icon: row.ItemIcon, GroupID: row.GroupID, GroupName: row.GroupName,
			CanChange: canChangeItem(p, row.Kind, row.GroupID, row.CallerIsMember),
			State: ItemState{
				Usage: Usage(row.Status), Note: row.StatusNote, Until: dateValue(row.StatusUntil),
				ChangedAt: timeValue(row.StatusChangedAt), ChangedBy: personRef(row.ChangedByPersonID, row.ChangedByDisplayName),
			},
			DaysNotOkLast90: daysNotOk(history[row.ItemID], now, s.location),
		})
	}
	slices.SortFunc(items, func(a, b StatusItem) int {
		if (a.State.Usage == UsageOK) != (b.State.Usage == UsageOK) {
			if a.State.Usage == UsageOK {
				return 1
			}
			return -1
		}
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.ID.String(), b.ID.String())
	})
	return items, nil
}

// canChangeItem mirrors the checks of SetMachineCondition and SetPlaceStatus for one listed item.
func canChangeItem(p authorization.Principal, kind string, groupID *uuid.UUID, member bool) bool {
	if p.Has(authorization.WorkingGroupsManage) || (kind == "machine" && p.Has(authorization.MachinesManage)) {
		return true
	}
	return groupID != nil && member && !p.RoomAccessWithdrawn
}

type statusPoint struct {
	usage Usage
	at    time.Time
}

// statusWindowStart is local midnight of the first of the last 90 days.
func statusWindowStart(now time.Time, location *time.Location) time.Time {
	local := now.In(location)
	return time.Date(local.Year(), local.Month(), local.Day()-(statusWindowDays-1), 0, 0, 0, 0, location)
}

// daysNotOk counts the local calendar days of the last 90 on which the item was not ok at any moment. points are the
// changes in ascending time order; a first point before the window is the status the window starts with, and an item
// without any earlier change starts ok.
func daysNotOk(points []statusPoint, now time.Time, location *time.Location) int {
	start := statusWindowStart(now, location)
	dayOf := func(moment time.Time) int {
		local := moment.In(location)
		first := start
		a := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
		b := time.Date(first.Year(), first.Month(), first.Day(), 0, 0, 0, 0, time.UTC)
		return int(a.Sub(b).Hours() / 24)
	}
	var marked [statusWindowDays]bool
	mark := func(usage Usage, from, to time.Time) {
		if usage == UsageOK || !to.After(from) {
			return
		}
		for day := max(dayOf(from), 0); day <= dayOf(to.Add(-time.Nanosecond)) && day < statusWindowDays; day++ {
			marked[day] = true
		}
	}
	usage, cursor := UsageOK, start
	for _, point := range points {
		at := point.at
		if at.Before(start) {
			usage = point.usage
			continue
		}
		mark(usage, cursor, at)
		usage, cursor = point.usage, at
	}
	mark(usage, cursor, now)
	count := 0
	for _, on := range marked {
		if on {
			count++
		}
	}
	return count
}
