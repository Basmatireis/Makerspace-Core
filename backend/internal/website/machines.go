package website

import (
	"context"
	"time"

	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
)

// MachineStatus says whether a visitor can use a machine.
type MachineStatus string

const (
	MachineAvailable   MachineStatus = "available"
	MachineInUse       MachineStatus = "in_use"
	MachineMaintenance MachineStatus = "maintenance"
	MachineOutOfOrder  MachineStatus = "out_of_order"
)

// LiveMachine is a machine whose live state the website may show, and the device it belongs to. AvailableFrom is the
// expected day it works again, only set for maintenance and out of order. Limited: it can be used, but with limits.
type LiveMachine struct {
	MachineID     uuid.UUID
	Device        string
	OnStartPage   bool
	Status        MachineStatus
	Limited       bool
	AvailableFrom *time.Time
}

// PublicLiveMachines lists the machines whose state the website may show, in the order of their devices.
func (s *Service) PublicLiveMachines(ctx context.Context) ([]LiveMachine, error) {
	now := s.now()
	rows, err := websitedb.New(s.pool).ListWebsiteLiveMachines(ctx, now)
	if err != nil {
		return nil, err
	}
	local := now.In(s.location)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	machines := make([]LiveMachine, 0, len(rows))
	for _, row := range rows {
		machines = append(machines, liveMachineFrom(row, today))
	}
	return machines, nil
}

// liveMachineFrom derives what a visitor sees from the machine's status and its runs. today is the date in the makerspace
// as midnight UTC, like the dates of the database.
func liveMachineFrom(row websitedb.ListWebsiteLiveMachinesRow, today time.Time) LiveMachine {
	machine := LiveMachine{
		MachineID: row.MachineID, Device: row.Slug, OnStartPage: row.OnStartPage, Status: MachineAvailable,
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
	}
	return machine
}

// WhilePrinting is the status given that the printer itself reports a print, which the logbook may not know about.
func (m LiveMachine) WhilePrinting() MachineStatus {
	if m.Status == MachineAvailable {
		return MachineInUse
	}
	return m.Status
}
