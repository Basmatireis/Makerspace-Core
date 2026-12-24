package website

import (
	"testing"
	"time"

	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/jackc/pgx/v5/pgtype"
)

func TestLiveMachineStatus(t *testing.T) {
	today := time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)
	back := today.AddDate(0, 0, 21)
	for name, test := range map[string]struct {
		logbook, group string
		until          *time.Time
		running        bool
		status         MachineStatus
		from           *time.Time
		printing       MachineStatus
	}{
		"free":                       {"active", "ok", nil, false, MachineAvailable, nil, MachineInUse},
		"running":                    {"active", "ok", nil, true, MachineInUse, nil, MachineInUse},
		"limited is usable":          {"active", "limited", &back, false, MachineAvailable, nil, MachineInUse},
		"broken wins over a run":     {"active", "out_of_order", &back, true, MachineOutOfOrder, &back, MachineOutOfOrder},
		"back today":                 {"active", "maintenance", &today, false, MachineMaintenance, &today, MachineMaintenance},
		"no date":                    {"active", "maintenance", nil, false, MachineMaintenance, nil, MachineMaintenance},
		"group wins over logbook":    {"maintenance", "out_of_order", &back, false, MachineOutOfOrder, &back, MachineOutOfOrder},
		"logbook knows no date":      {"maintenance", "limited", &back, true, MachineMaintenance, nil, MachineMaintenance},
		"yesterday promises nothing": {"active", "out_of_order", new(today.AddDate(0, 0, -1)), false, MachineOutOfOrder, nil, MachineOutOfOrder},
	} {
		t.Run(name, func(t *testing.T) {
			row := websitedb.ListWebsiteLiveMachinesRow{MachineStatus: test.logbook, UsageStatus: test.group, Running: test.running}
			if test.until != nil {
				row.StatusUntil = pgtype.Date{Time: *test.until, Valid: true}
			}
			got := liveMachineFrom(row, today)
			if got.Status != test.status || got.WhilePrinting() != test.printing {
				t.Errorf("status = %s, while printing %s", got.Status, got.WhilePrinting())
			}
			if (got.AvailableFrom == nil) != (test.from == nil) || (test.from != nil && !got.AvailableFrom.Equal(*test.from)) {
				t.Errorf("available from = %v, want %v", got.AvailableFrom, test.from)
			}
		})
	}
}
