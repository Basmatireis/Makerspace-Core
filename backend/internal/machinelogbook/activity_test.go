package machinelogbook

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/statistics"
	"github.com/google/uuid"
)

func TestStatisticsShowWhenJobsRanAndWhatTheyCost(t *testing.T) {
	f := newJobFixture(t)
	good := f.input(-10*time.Hour, 90*time.Minute, JobOutcomeSuccessful)
	good.Usages = []UsageInput{f.use("40")}
	paidLater := f.create(t, good)
	failed := f.input(-8*time.Hour, 30*time.Minute, JobOutcomeFailed)
	failed.Usages = []UsageInput{f.use("15")}
	f.create(t, failed)
	f.putOnOrder(t, paidLater)

	zone := time.FixedZone("Workshop", 2*3600)
	result, err := statistics.NewService(f.pool, zone).Activity(t.Context(), f.p, f.now.AddDate(0, 0, -1), f.now.AddDate(0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	jobs := map[string]statistics.Job{}
	position := -1
	for index, job := range result.Jobs {
		if job.MachineID == f.machine.ID {
			jobs[job.Outcome] = job
			if job.Reference == paidLater.DisplayID {
				position = index
			}
		}
	}
	first, second := jobs["successful"], jobs["failed"]
	start := f.now.Add(-10 * time.Hour).In(zone)
	if want := float64(start.Hour()) + float64(start.Minute())/60; first.Start.Hour != want || first.Start.Day.Day() != start.Day() {
		t.Fatalf("start = %+v, want %s in the makerspace's time zone", first.Start, start)
	}
	// The order charges 1 EUR for the job; the other one is on no order.
	if first.Hours != 1.5 || first.Charged != 1 || first.Billing != statistics.Ordered || first.ListPrice <= 1 {
		t.Fatalf("job on an order = %+v", first)
	}
	if second.Hours != 0.5 || second.Billing != statistics.NotOnOrder || second.PricingGroup == nil || *second.PricingGroup != f.group.Name {
		t.Fatalf("failed job = %+v", second)
	}
	if first.Customer == nil || second.Customer == nil || *first.Customer != *second.Customer {
		t.Fatalf("one person has two numbers: %v and %v", first.Customer, second.Customer)
	}
	if len(first.Materials) != 1 || first.Materials[0].Quantity != 40 || first.Materials[0].Lost != 0 {
		t.Fatalf("material of the successful job = %+v", first.Materials)
	}
	if len(second.Materials) != 1 || second.Materials[0].Lost != 15 || second.Materials[0].LostCost != second.Materials[0].Cost {
		t.Fatalf("material of the failed job = %+v", second.Materials)
	}
	runs := 0
	for _, run := range result.Runs {
		if run.Job != nil && *run.Job == position {
			runs++
			if run.Hours != 1.5 || run.MachineID != f.machine.ID {
				t.Fatalf("run = %+v", run)
			}
		}
	}
	if runs != 1 {
		t.Fatalf("the job has %d runs", runs)
	}
}

func TestWorkItemsByMaterialPriceGroupAndPayment(t *testing.T) {
	f := newJobFixture(t)
	with := f.input(-10*time.Hour, time.Hour, JobOutcomeSuccessful)
	with.Usages = []UsageInput{f.use("40")}
	ordered := f.create(t, with)
	f.putOnOrder(t, ordered)
	plain := f.create(t, f.input(-8*time.Hour, time.Hour, JobOutcomeSuccessful))
	free := f.adjust(t, f.create(t, f.input(-6*time.Hour, time.Hour, JobOutcomeSuccessful)), "discount_percent", "100")

	list := func(filters WorkItemFilters) map[uuid.UUID]bool {
		t.Helper()
		filters.MachineIDs, filters.Page, filters.PageSize = []uuid.UUID{f.machine.ID}, 1, 50
		items, _, err := f.s.ListWorkItems(t.Context(), f.p, filters)
		if err != nil {
			t.Fatal(err)
		}
		found := map[uuid.UUID]bool{}
		for _, item := range items {
			found[item.ID] = true
		}
		return found
	}
	for _, c := range []struct {
		name    string
		filters WorkItemFilters
		want    []uuid.UUID
	}{
		{"material type", WorkItemFilters{MaterialTypeIDs: []uuid.UUID{f.materialType.ID}}, []uuid.UUID{ordered.ID}},
		{"price group", WorkItemFilters{PricingGroups: []string{f.group.Name}}, []uuid.UUID{ordered.ID, plain.ID, free.ID}},
		{"another price group", WorkItemFilters{PricingGroups: []string{"Nobody " + f.request.String()}}, nil},
		{"not paid", WorkItemFilters{Unpaid: true}, []uuid.UUID{ordered.ID, plain.ID}},
	} {
		found := list(c.filters)
		if len(found) != len(c.want) {
			t.Errorf("%s: %d jobs, want %d", c.name, len(found), len(c.want))
		}
		for _, id := range c.want {
			if !found[id] {
				t.Errorf("%s: job %s is missing", c.name, id)
			}
		}
	}

	// Whether a job is paid is a matter of its order.
	reader := restrictedPrincipal(t, f.pool, authorization.MachineJobsRead)
	if _, _, err := f.s.ListWorkItems(t.Context(), reader, WorkItemFilters{Unpaid: true, Page: 1, PageSize: 1}); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("payment filter without orders.read: %v", err)
	}
}
