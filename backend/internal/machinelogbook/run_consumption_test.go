package machinelogbook

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

func (f *jobFixture) wantStock(t *testing.T, when, spool, material string) {
	t.Helper()
	if got := f.getSpool(t).RemainingQuantity; got != spool {
		t.Fatalf("%s: spool holds %s, want %s", when, got, spool)
	}
	if got := f.quantity(t, f.material.ID); got != material {
		t.Fatalf("%s: stock is %s, want %s", when, got, material)
	}
}

// weigh sets what the fixture's spool holds.
func (f *jobFixture) weigh(t *testing.T, grams string) {
	t.Helper()
	m, err := f.s.GetMaterial(t.Context(), f.p, f.material.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.CorrectFilamentSpoolStock(t.Context(), f.p, f.spool.ID, m.InventoryVersion, f.getSpool(t).Version,
		grams, nil, f.now, "inventory_count", nil, &f.request); err != nil {
		t.Fatal(err)
	}
}

func TestManualRunMayUseMoreThanTheSpoolHolds(t *testing.T) {
	f := newJobFixture(t)
	f.weigh(t, "74.7")
	job := f.create(t, f.input(-9*time.Hour, time.Hour, "successful"))
	job = f.addRun(t, job, -8*time.Hour, time.Hour, nil, f.use("100"))
	usages := job.Runs[len(job.Runs)-1].Usages
	if len(usages) != 1 || usages[0].Quantity != "100" {
		t.Fatalf("usages = %+v", usages)
	}
	f.wantStock(t, "after the run", "0", "0")

	// The empty spool can still be booked on.
	job = f.addRun(t, job, -7*time.Hour, time.Hour, nil, f.use("5"))
	f.wantStock(t, "after another run", "0", "0")

	// Correcting the run counts from what the spool had on record before it.
	run := job.Runs[1]
	if _, err := f.s.ReplaceRunUsages(t.Context(), f.p, run.ID, run.Version, []UsageInput{f.use("60")}, &f.request); err != nil {
		t.Fatal(err)
	}
	f.wantStock(t, "after correcting the run", "14.7", "14.7")
	job = f.reload(t, job.ID)
	f.deleteRun(t, job.Runs[1], true)
	f.wantStock(t, "after deleting the run", "74.7", "74.7")
	job = f.reload(t, job.ID)
	f.deleteRun(t, job.Runs[1], true)
	f.wantStock(t, "after deleting both", "74.7", "74.7")
}

func TestDeletingARunThatOverdrewItsSpoolRestoresTheRecord(t *testing.T) {
	f := newJobFixture(t)
	f.weigh(t, "74.7")
	job := f.create(t, f.input(-9*time.Hour, time.Hour, "successful"))
	job = f.addRun(t, job, -8*time.Hour, time.Hour, nil, f.use("100"))
	f.deleteRun(t, job.Runs[1], true)
	f.wantStock(t, "after deleting the run", "74.7", "74.7")
	var value string
	if err := f.pool.QueryRow(t.Context(), `SELECT inventory_value::float8::text FROM material_balances WHERE material_id = $1`,
		f.material.ID).Scan(&value); err != nil || value != "1.494" {
		t.Fatalf("inventory value = %s, %v", value, err)
	}
}

func TestRecordedRunMayUseMoreThanTheSpoolHolds(t *testing.T) {
	h := newRunHarness(t)
	stock := *h.jobFixture
	stock.spool, stock.material = h.spool, h.material
	stock.weigh(t, "74.7")
	started, ended := at(h.now, -3*time.Hour), at(h.now, -2*time.Hour)
	runID := h.insertRun(t, runSpec{
		machine: h.machine.ID, started: started, ended: ended, fileName: "big.gcode", grams: "100", basis: "actual",
		spool: &h.spool.ID,
	})
	h.finish(t, runID, "finished", *ended)
	h.apply(t, runID, RunEventTerminalOutcome)
	if usages := h.run(t, runID).Usages; len(usages) != 1 || usages[0].Quantity != "100" {
		t.Fatalf("usages = %+v", usages)
	}
	stock.wantStock(t, "after the print", "0", "0")
}

func TestStockWithoutASpoolIsNotOverdrawnByARun(t *testing.T) {
	f := newUnitsFixture(t)
	cm := "cm"
	m := f.stock(t, f.article(t, "Cord overdrawn ", &cm), "100", "10")
	in := f.input(-2*time.Hour, time.Hour, "successful")
	in.Usages = []UsageInput{{MaterialID: m.ID, Quantity: "200"}}
	if _, err := f.s.CreateManualJob(t.Context(), f.p, in, &f.request); !apperror.IsCode(err, "insufficient_stock") {
		t.Fatalf("overdrawn loose stock: %v", err)
	}
}
