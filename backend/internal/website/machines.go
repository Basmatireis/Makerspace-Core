package website

import (
	"context"
	"math"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// MachineStatus says whether a visitor can use a machine.
type MachineStatus string

const (
	MachineAvailable   MachineStatus = "available"
	MachineInUse       MachineStatus = "in_use"
	MachineMaintenance MachineStatus = "maintenance"
	MachineOutOfOrder  MachineStatus = "out_of_order"
)

// overdueRunGrace is how long after its estimated end a recorded run still counts while its connector is offline. It is
// long because estimates are off and a print goes on without the connector.
const overdueRunGrace = 12 * time.Hour

// LiveMachine is a machine whose live state the website may show, and the device of the website it belongs to. AvailableFrom is the
// expected day it works again, only set for maintenance and out of order. Limited: it can be used, but with limits.
type LiveMachine struct {
	MachineID     uuid.UUID
	Name          string
	Device        string
	Status        MachineStatus
	Limited       bool
	AvailableFrom *time.Time
	// ProgressPercent and RemainingMinutes come from the planned time of a run entered by hand; nil without one.
	ProgressPercent, RemainingMinutes *int
}

// PublicLiveMachines lists the machines whose state the website may show, in the order of their devices.
func (s *Service) PublicLiveMachines(ctx context.Context) ([]LiveMachine, error) {
	now := s.now()
	rows, err := websitedb.New(s.pool).ListWebsiteLiveMachines(ctx, websitedb.ListWebsiteLiveMachinesParams{
		Now: now, OverdueBefore: now.Add(-overdueRunGrace), OnlineSince: now.Add(-machinelogbook.ConnectorHeartbeatStale),
	})
	if err != nil {
		return nil, err
	}
	local := now.In(s.location)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	machines := make([]LiveMachine, 0, len(rows))
	for _, row := range rows {
		machines = append(machines, liveMachineFrom(row, now, today))
	}
	return machines, nil
}

// liveMachineFrom derives what a visitor sees from the machine's status and its runs. today is the date in the makerspace
// as midnight UTC, like the dates of the database.
func liveMachineFrom(row websitedb.ListWebsiteLiveMachinesRow, now, today time.Time) LiveMachine {
	machine := LiveMachine{
		MachineID: row.MachineID, Name: row.Name, Device: row.DeviceSlug, Status: MachineAvailable,
		Limited: row.Condition == "limited",
	}
	switch condition := MachineStatus(row.Condition); {
	case condition == MachineOutOfOrder || condition == MachineMaintenance:
		machine.Status = condition
		// A day that has passed without the status being cleared promises nothing any more.
		if row.ConditionUntil.Valid && !row.ConditionUntil.Time.Before(today) {
			machine.AvailableFrom = &row.ConditionUntil.Time
		}
	case row.Running:
		machine.Status = MachineInUse
		if row.ManualStartedAt.Valid && row.ManualEndsAt.Valid {
			percent, minutes := plannedProgress(row.ManualStartedAt.Time, row.ManualEndsAt.Time, now)
			machine.ProgressPercent, machine.RemainingMinutes = &percent, &minutes
		}
	}
	return machine
}

// plannedProgress is the elapsed share of a planned time in percent and the minutes left, rounded up.
func plannedProgress(start, end, now time.Time) (percent, minutes int) {
	left := max(end.Sub(now), 0)
	minutes = int(math.Ceil(left.Minutes()))
	total := end.Sub(start)
	if total <= 0 {
		return 100, minutes
	}
	return int(math.Round(100 * min(1, max(0, 1-left.Seconds()/total.Seconds())))), minutes
}

// WhilePrinting is the status given that the printer itself reports a print, which the logbook may not know about.
func (m LiveMachine) WhilePrinting() MachineStatus {
	if m.Status == MachineAvailable {
		return MachineInUse
	}
	return m.Status
}

// ReadMachines lists the devices of the website and the machines whose state they show.
func (s *Service) ReadMachines(ctx context.Context, principal authorization.Principal) ([]Place, []LiveMachine, error) {
	if err := requireRead(principal); err != nil {
		return nil, nil, err
	}
	devices, err := listPlaces(ctx, websitedb.New(s.pool), placeDevice)
	if err != nil {
		return nil, nil, err
	}
	machines, err := s.PublicLiveMachines(ctx)
	return devices, machines, err
}

// SetMachine chooses the device of the website that shows the state of a machine; nil takes the machine off. It shows
// at once and needs the right to publish.
func (s *Service) SetMachine(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	device *string,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, true); err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		found, err := q.WebsiteMachineExists(ctx, id)
		if err != nil {
			return audit.Event{}, err
		}
		if !found {
			return audit.Event{}, apperror.NotFound
		}
		event := auditEvent("website_machine.updated", "machine", id, "websiteDevice")
		if device == nil {
			return event, q.DeleteWebsiteMachine(ctx, id)
		}
		allowed, err := q.WebsiteDeviceIsAllowed(ctx, websitedb.WebsiteDeviceIsAllowedParams{Slug: *device, MachineID: id})
		if err != nil {
			return audit.Event{}, err
		}
		if !allowed {
			return audit.Event{}, validation("the website has no such device")
		}
		return event, q.PutWebsiteMachine(ctx, websitedb.PutWebsiteMachineParams{MachineID: id, DeviceSlug: *device})
	})
}
