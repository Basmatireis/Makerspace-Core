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
		condition string
		until     *time.Time
		running   bool
		status    MachineStatus
		from      *time.Time
		printing  MachineStatus
	}{
		"free":                       {"ok", nil, false, MachineAvailable, nil, MachineInUse},
		"running":                    {"ok", nil, true, MachineInUse, nil, MachineInUse},
		"limited is usable":          {"limited", &back, false, MachineAvailable, nil, MachineInUse},
		"limited and running":        {"limited", &back, true, MachineInUse, nil, MachineInUse},
		"broken wins over a run":     {"out_of_order", &back, true, MachineOutOfOrder, &back, MachineOutOfOrder},
		"back today":                 {"maintenance", &today, false, MachineMaintenance, &today, MachineMaintenance},
		"no date":                    {"maintenance", nil, false, MachineMaintenance, nil, MachineMaintenance},
		"yesterday promises nothing": {"out_of_order", new(today.AddDate(0, 0, -1)), false, MachineOutOfOrder, nil, MachineOutOfOrder},
	} {
		t.Run(name, func(t *testing.T) {
			row := websitedb.ListWebsiteLiveMachinesRow{Condition: test.condition, Running: test.running}
			if test.until != nil {
				row.ConditionUntil = pgtype.Date{Time: *test.until, Valid: true}
			}
			got := liveMachineFrom(row, today)
			if got.Status != test.status || got.WhilePrinting() != test.printing {
				t.Errorf("status = %s, while printing %s", got.Status, got.WhilePrinting())
			}
			if got.Limited != (test.condition == "limited") {
				t.Errorf("limited = %t", got.Limited)
			}
			if (got.AvailableFrom == nil) != (test.from == nil) || (test.from != nil && !got.AvailableFrom.Equal(*test.from)) {
				t.Errorf("available from = %v, want %v", got.AvailableFrom, test.from)
			}
		})
	}
}
