package machinelogbook

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/statistics"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// uniqueYear picks a far-away year in the past per test run (job aggregates treat future runs as running). Inventory history is immutable, so rows
// written by a run cannot be cleaned up and must never be seen by the next run's reports.
func uniqueYear() int {
	id := ids.New()
	return 1000 + (int(id[14])<<8|int(id[15]))%900
}

func dec(t *testing.T, value string) decimal.Decimal {
	t.Helper()
	d, err := decimal.NewFromString(value)
	if err != nil {
		t.Fatalf("%q is not a decimal: %v", value, err)
	}
	return d
}

func assertDecimal(t *testing.T, label, got, want string) {
	t.Helper()
	if !dec(t, got).Equal(dec(t, want)) {
		t.Fatalf("%s = %s, want %s", label, got, want)
	}
}

// activity is what the Statistics page gets for a period, here only the jobs of the fixture's own machines.
func (f *jobFixture) activity(t *testing.T, from, to time.Time) statistics.Activity {
	t.Helper()
	result, err := statistics.NewService(f.pool, time.UTC).Activity(t.Context(), f.p, from, to)
	if err != nil {
		t.Fatal(err)
	}
	jobs := []statistics.Job{}
	for _, job := range result.Jobs {
		if job.MachineID == f.machine.ID || job.MachineID == f.bareMachine.ID {
			jobs = append(jobs, job)
		}
	}
	result.Jobs = jobs
	return result
}

// used sums what the jobs took of one article.
func used(activity statistics.Activity, article uuid.UUID) statistics.Use {
	total := statistics.Use{ArticleID: article}
	for _, job := range activity.Jobs {
		for _, use := range job.Materials {
			if use.ArticleID == article {
				total.Quantity += use.Quantity
				total.Cost += use.Cost
				total.Lost += use.Lost
				total.LostCost += use.LostCost
				total.Charge += use.Charge
			}
		}
	}
	return total
}
