package signage

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	signagedb "github.com/Basmatireis/Makerspace-Core/backend/internal/signage/db"
	"github.com/google/uuid"
)

// Machine is the picker view of a machine: no statistics, no external identifiers.
type Machine struct {
	ID        uuid.UUID
	Name      string
	Kind      string
	HasCamera bool
}

// ListMachines lists machines for signage pickers. Any signage permission that edits or reads
// signage content is enough; `machines.read` is deliberately not required.
func (s *Service) ListMachines(ctx context.Context, principal authorization.Principal) ([]Machine, error) {
	if !principal.Has(authorization.SignageRead) && !principal.Has(authorization.SignageManage) &&
		!principal.Has(authorization.SignageContentManage) {
		return nil, apperror.PermissionDenied
	}
	rows, err := signagedb.New(s.pool).ListSignageMachines(ctx)
	if err != nil {
		return nil, err
	}
	cameraIDs, err := signagedb.New(s.pool).ListSignageCameraMachineIDs(ctx)
	if err != nil {
		return nil, err
	}
	withCamera := make(map[uuid.UUID]struct{}, len(cameraIDs))
	for _, id := range cameraIDs {
		withCamera[id] = struct{}{}
	}
	machines := make([]Machine, 0, len(rows))
	for _, row := range rows {
		_, hasCamera := withCamera[row.ID]
		machines = append(machines, Machine{ID: row.ID, Name: row.Name, Kind: row.Kind, HasCamera: hasCamera})
	}
	return machines, nil
}

// Calendar is the upcoming public open days and events a display shows, plus the calendar block with
// every category for admin previews.
type Calendar struct {
	OpenDays []PublicOpenDay
	Events   []PublicEvent
	Block    *CalendarBlock
}

// UpcomingCalendar returns the same public-safe lists the player live endpoint carries, for admin
// previews. Any signage permission that reads or edits content is enough.
func (s *Service) UpcomingCalendar(ctx context.Context, principal authorization.Principal) (Calendar, error) {
	if !principal.Has(authorization.SignageRead) && !principal.Has(authorization.SignageManage) &&
		!principal.Has(authorization.SignageContentManage) {
		return Calendar{}, apperror.PermissionDenied
	}
	calendar := Calendar{OpenDays: []PublicOpenDay{}, Events: []PublicEvent{}}
	now := s.now()
	var err error
	if calendar.Block, err = s.buildCalendar(ctx, now, allCalendarCategories()); err != nil {
		return Calendar{}, err
	}
	if s.calendar == nil {
		return calendar, nil
	}
	if calendar.OpenDays, err = s.calendar.UpcomingOpenDays(ctx, now, liveListLimit); err != nil {
		return Calendar{}, err
	}
	if calendar.Events, err = s.calendar.UpcomingEvents(ctx, now, liveListLimit); err != nil {
		return Calendar{}, err
	}
	return calendar, nil
}

// PublicMachineStates returns the live state of the given machines for the public website, in the given order. Machines
// whose running run was opted out of signage are left out, as on every screen. The caller decides which machines are public.
func (s *Service) PublicMachineStates(ctx context.Context, machineIDs []uuid.UUID) ([]LiveMachine, error) {
	if len(machineIDs) == 0 {
		return nil, nil
	}
	now, q := s.now(), signagedb.New(s.pool)
	hidden, err := q.ListSignageHiddenMachineIDs(ctx, now)
	if err != nil {
		return nil, err
	}
	ids := uuidStrings(withoutIDs(machineIDs, hidden))
	names, err := q.ListSignageMachineNames(ctx, ids)
	if err != nil {
		return nil, err
	}
	statuses, err := q.ListSignageLiveStatuses(ctx, ids)
	if err != nil {
		return nil, err
	}
	byMachine := make(map[uuid.UUID]*signagedb.ListSignageLiveStatusesRow, len(statuses))
	for index := range statuses {
		byMachine[statuses[index].MachineID] = &statuses[index]
	}
	result := make([]LiveMachine, 0, len(names))
	for _, id := range machineIDs {
		for _, machine := range names {
			if machine.ID == id {
				result = append(result, liveMachineFrom(id, machine.Name, byMachine[id], now))
			}
		}
	}
	return result, nil
}
