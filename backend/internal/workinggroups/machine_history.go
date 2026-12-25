package workinggroups

import (
	"context"
	"math"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// MaxHistoryRows bounds the history of a machine.
	MaxHistoryRows = 500
	// MaxMachineHours bounds a reading.
	MaxMachineHours = 1000000
)

// MachineHours are the operating hours of a machine: the last reading, if any, plus the runs since then.
type MachineHours struct {
	Hours        float64
	RunHours     float64
	ReadingHours *float64
	ReadAt       time.Time
}

func hoursOf(row workinggroupsdb.GetMachineHoursRow) MachineHours {
	run := math.Round(float64(row.RunSeconds)/360) / 10
	result := MachineHours{Hours: math.Round((row.ReadingHours+run)*10) / 10, RunHours: run}
	if row.HasReading {
		result.ReadingHours, result.ReadAt = &row.ReadingHours, row.ReadAt.UTC()
	}
	return result
}

// GetMachineHours returns the operating hours of a machine. Needs machines.read.
func (s *Service) GetMachineHours(ctx context.Context, p authorization.Principal, machineID uuid.UUID) (MachineHours, error) {
	if !p.Has(authorization.MachinesRead) {
		return MachineHours{}, apperror.PermissionDenied
	}
	row, err := workinggroupsdb.New(s.pool).GetMachineHours(ctx, machineID)
	if err != nil {
		return MachineHours{}, noRows(err)
	}
	return hoursOf(row), nil
}

// ReadMachineHours sets the operating hours to what the machine shows. The difference to what was counted so far is kept
// as a correction, so it also counts towards the maintenance due by hours.
func (s *Service) ReadMachineHours(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
	hours float64,
	requestID *uuid.UUID,
) (result MachineHours, err error) {
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := lockOwnMachine(ctx, q, p, machineID); err != nil {
			return err
		}
		if math.IsNaN(hours) || hours < 0 || hours > MaxMachineHours {
			return apperror.InvalidField("hours")
		}
		hours = math.Round(hours*10) / 10
		row, err := q.GetMachineHours(ctx, machineID)
		if err != nil {
			return noRows(err)
		}
		person := p.PersonID
		if err := q.InsertMachineHourReading(ctx, workinggroupsdb.InsertMachineHourReadingParams{
			ID: ids.New(), MachineID: machineID, Hours: hours, Correction: hours - hoursOf(row).Hours, ReadAt: time.Now(),
			ReadByPersonID: &person,
		}); err != nil {
			return err
		}
		if err := writeTaskAudit(ctx, tx, p, "machine.hours_read", "machine", machineID, requestID, []string{"hours"}); err != nil {
			return err
		}
		if row, err = q.GetMachineHours(ctx, machineID); err != nil {
			return err
		}
		result = hoursOf(row)
		return nil
	})
	return result, err
}

// HistoryEntry is one thing that happened to a machine. Status is the new status of a status change, TicketStatus the
// status a reported problem has now.
type HistoryEntry struct {
	ID           uuid.UUID
	Kind         string
	At           time.Time
	Text         string
	Note         string
	Status       *Usage
	TicketStatus *TicketStatus
	Hours        *float64
	Person       *Person
}

// StatusPeriod is a time the machine was not ok.
type StatusPeriod struct {
	Status   Usage
	From, To time.Time
}

// History is what happened to a machine, newest first, and when it was not ok within the last 90 days.
type History struct {
	Items       []HistoryEntry
	Periods     []StatusPeriod
	WindowStart time.Time
}

// GetMachineHistory needs machines.read. Reported problems, notes and people are only included with working_groups.read,
// and the comments of former to-dos (kind note) only for people who may change the maintenance of the machine.
func (s *Service) GetMachineHistory(ctx context.Context, p authorization.Principal, machineID uuid.UUID) (History, error) {
	if !p.Has(authorization.MachinesRead) {
		return History{}, apperror.PermissionDenied
	}
	q := workinggroupsdb.New(s.pool)
	groupID, err := q.GetMachineGroupID(ctx, machineID)
	if err != nil {
		return History{}, noRows(err)
	}
	inside, err := mayChangeMachine(ctx, q, p, groupID)
	if err != nil {
		return History{}, err
	}
	internal := p.Has(authorization.WorkingGroupsRead)
	rows, err := q.ListMachineHistory(ctx, workinggroupsdb.ListMachineHistoryParams{
		MachineID: &machineID, IncludeTickets: internal, RowLimit: MaxHistoryRows,
	})
	if err != nil {
		return History{}, err
	}
	now := time.Now()
	start := statusWindowStart(now, s.location)
	points, err := q.ListMachineStatusPoints(ctx, workinggroupsdb.ListMachineStatusPointsParams{MachineID: &machineID, WindowStart: start})
	if err != nil {
		return History{}, err
	}
	result := History{Items: make([]HistoryEntry, 0, len(rows)), Periods: statusPeriods(points, start, now), WindowStart: start.UTC()}
	for _, row := range rows {
		if row.Kind == "note" && !inside {
			continue
		}
		entry := HistoryEntry{ID: row.ID, Kind: row.Kind, At: row.At.UTC(), Text: row.Text, Note: row.Note, Hours: row.Hours}
		switch row.Kind {
		case "status":
			status := Usage(row.Status)
			entry.Status = &status
		case "problem":
			status := TicketStatus(row.Status)
			entry.TicketStatus = &status
		}
		if internal {
			entry.Person = personRef(row.PersonID, row.PersonName)
		} else {
			entry.Note = ""
			if row.Kind == "status" {
				entry.Text = ""
			}
		}
		result.Items = append(result.Items, entry)
	}
	return result, nil
}

// RemoveHistoryEntry removes what somebody wrote in the history of a machine, for texts that should not be there. A
// record goes for good; a status change stays without its note, because the days out of use are counted from it. Needs
// machines.manage or working_groups.manage.
func (s *Service) RemoveHistoryEntry(ctx context.Context, p authorization.Principal, machineID, entryID uuid.UUID, requestID *uuid.UUID) error {
	if !p.Has(authorization.MachinesManage) && !p.Has(authorization.WorkingGroupsManage) {
		return apperror.PermissionDenied
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := q.LockMachineCondition(ctx, machineID); err != nil {
			return noRows(err)
		}
		removed, err := q.DeleteMachineRecord(ctx, workinggroupsdb.DeleteMachineRecordParams{ID: entryID, MachineID: machineID})
		if err != nil {
			return err
		}
		if removed == 0 {
			removed, err = q.ClearMachineStatusNote(ctx, workinggroupsdb.ClearMachineStatusNoteParams{ID: entryID, MachineID: machineID})
			if err != nil {
				return err
			}
		}
		if removed == 0 {
			return apperror.NotFound
		}
		return writeTaskAudit(ctx, tx, p, "machine.history_entry_removed", "machine", machineID, requestID, []string{"history"})
	})
}

// statusPeriods turns the status changes since the window started, and the last one before it, into the times the
// machine was not ok. A machine without an earlier change starts ok.
func statusPeriods(points []workinggroupsdb.ListMachineStatusPointsRow, start, now time.Time) []StatusPeriod {
	periods := []StatusPeriod{}
	status, from := UsageOK, start
	add := func(to time.Time) {
		if status != UsageOK && to.After(from) {
			periods = append(periods, StatusPeriod{Status: status, From: from.UTC(), To: to.UTC()})
		}
	}
	for _, point := range points {
		at := point.ChangedAt
		if at.Before(start) {
			at = start
		}
		// A change of only the note or date keeps the period going.
		if Usage(point.Status) == status {
			continue
		}
		add(at)
		status, from = Usage(point.Status), at
	}
	add(now)
	return periods
}

// SetMachineGroup sets the group that looks after a machine; nil means nobody. Needs machines.manage or
// working_groups.manage. Problems reported while the machine had no group go to the new one, and people outside it no longer
// carry the machine's maintenance.
func (s *Service) SetMachineGroup(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
	groupID *uuid.UUID,
	requestID *uuid.UUID,
) error {
	if !p.Has(authorization.MachinesManage) && !p.Has(authorization.WorkingGroupsManage) {
		return apperror.PermissionDenied
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		row, err := q.LockMachineCondition(ctx, machineID)
		if err != nil {
			return noRows(err)
		}
		if sameID(row.GroupID, groupID) {
			return nil
		}
		var groups []uuid.UUID
		for _, id := range []*uuid.UUID{row.GroupID, groupID} {
			if id != nil {
				groups = append(groups, *id)
			}
		}
		if err := lockGroups(ctx, q, slices.Clone(groups)); err != nil {
			return err
		}
		if _, err := q.RemoveMachineFromWorkingGroup(ctx, machineID); err != nil {
			return err
		}
		if groupID != nil {
			count, err := q.CountWorkingGroupMachines(ctx, *groupID)
			if err != nil {
				return err
			}
			if count >= MaxMachines {
				return apperror.Invalid("too many machines")
			}
			if err := q.AddWorkingGroupMachine(ctx, workinggroupsdb.AddWorkingGroupMachineParams{GroupID: *groupID, MachineID: machineID}); err != nil {
				return err
			}
			if err := q.AdoptMachineTickets(ctx, workinggroupsdb.AdoptMachineTicketsParams{GroupID: groupID, MachineID: &machineID}); err != nil {
				return err
			}
		}
		if err := q.ClearMachinePlanAssignees(ctx, machineID); err != nil {
			return err
		}
		// Both groups see the change in their activity.
		for _, id := range groups {
			if err := writeAudit(ctx, tx, p, "working_group_machines.changed", id, requestID, []string{"machineIds"}); err != nil {
				return err
			}
		}
		return writeTaskAudit(ctx, tx, p, "machine.working_group_changed", "machine", machineID, requestID, []string{"workingGroupId"})
	})
}
