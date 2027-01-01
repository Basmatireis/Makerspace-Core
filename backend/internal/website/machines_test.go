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
			got := liveMachineFrom(row, today, today)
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

func TestLiveMachineProgressOfManualRun(t *testing.T) {
	now := time.Date(2027, 1, 1, 16, 23, 0, 0, time.UTC)
	for name, test := range map[string]struct {
		condition        string
		start, end       time.Time
		percent, minutes int
		none             bool
	}{
		"under way":       {"ok", now.Add(-29 * time.Minute), now.Add(71 * time.Minute), 29, 71, false},
		"just before end": {"ok", now.Add(-time.Hour), now.Add(10 * time.Second), 100, 1, false},
		"not yet started": {"ok", now.Add(time.Minute), now.Add(time.Hour), 0, 60, false},
		"broken":          {"out_of_order", now.Add(-time.Hour), now.Add(time.Hour), 0, 0, true},
	} {
		t.Run(name, func(t *testing.T) {
			got := liveMachineFrom(websitedb.ListWebsiteLiveMachinesRow{
				Condition: test.condition, Running: true,
				ManualStartedAt: pgtype.Timestamptz{Time: test.start, Valid: true},
				ManualEndsAt:    pgtype.Timestamptz{Time: test.end, Valid: true},
			}, now, now)
			if test.none {
				if got.ProgressPercent != nil || got.RemainingMinutes != nil {
					t.Fatalf("progress = %v, %v, want none", got.ProgressPercent, got.RemainingMinutes)
				}
				return
			}
			if got.ProgressPercent == nil || got.RemainingMinutes == nil ||
				*got.ProgressPercent != test.percent || *got.RemainingMinutes != test.minutes {
				t.Fatalf("progress = %v, %v, want %d, %d", got.ProgressPercent, got.RemainingMinutes, test.percent, test.minutes)
			}
		})
	}
}
