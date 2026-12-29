package printerconnectors

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func newTrayUUID() string {
	return strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", ""))
}

// taggedLine is a one-line report of a slot that holds a tagged spool.
func (h *ingestHarness) taggedLine(name, slot, trayUUID, grams string) string {
	return fmt.Sprintf(
		`{"items":[{"slicerFilamentId":"1","estimatedQuantityGrams":%q,"method":"slicer_complete",`+
			`"calculationVersion":"bambu-3mf-v1","quality":"high","inputUnitExternalId":%q,"slotExternalId":%q,`+
			`"tagUid":"7A99DCDC00000100","trayUuid":%q}]}`,
		grams, h.unitExternal(name), slot, trayUUID,
	)
}

// taggedPrint is a finished print from a slot that holds a tagged spool.
func (h *ingestHarness) taggedPrint(name, slot, trayUUID, grams string, start time.Time) uuid.UUID {
	h.t.Helper()
	runID := ids.New()
	h.accepted(runID, "progress", start, `{"state":"printing","percent":1}`)
	h.accepted(runID, "terminal_outcome", start.Add(10*time.Minute), `{"outcome":"completed"}`)
	h.report(runID, start.Add(11*time.Minute), h.taggedLine(name, slot, trayUUID, grams), 1)
	return runID
}

// unregistered returns the open unregistered spool with the tray UUID, or nil.
func (h *ingestHarness) unregistered(trayUUID string) *machinelogbook.UnregisteredSpool {
	h.t.Helper()
	items, err := h.logbook.ListUnregisteredSpools(h.t.Context(), h.principal)
	if err != nil {
		h.t.Fatal(err)
	}
	for i := range items {
		if items[i].TrayUUID != nil && strings.EqualFold(*items[i].TrayUUID, trayUUID) {
			return &items[i]
		}
	}
	return nil
}

func (h *ingestHarness) registerTagged(materialID uuid.UUID, trayUUID, weight string) (machinelogbook.FilamentSpool, error) {
	h.t.Helper()
	material, err := h.logbook.GetMaterial(h.t.Context(), h.principal, materialID)
	if err != nil {
		h.t.Fatal(err)
	}
	price := "20"
	return h.logbook.CreateFilamentSpool(h.t.Context(), h.principal, machinelogbook.FilamentSpoolInput{
		MaterialID: materialID, InitialNetWeightG: weight, StockMode: machinelogbook.StockModeNewAcquisition,
		TotalPrice: &price, OccurredAt: time.Now().UTC(), ExpectedInventoryVersion: material.InventoryVersion,
		Identifiers: []machinelogbook.NewSpoolIdentifier{
			{Kind: machinelogbook.IdentifierBambuTrayUUID, Value: strings.ToLower(trayUUID)},
		},
	}, nil)
}

func (h *ingestHarness) consumption(runID uuid.UUID) (machinelogbook.ConsumptionState, machinelogbook.ConsumptionReason) {
	h.t.Helper()
	run, err := h.logbook.GetRun(h.t.Context(), h.principal, runID)
	if err != nil {
		h.t.Fatal(err)
	}
	if run.ConsumptionStatus.Reason == nil {
		return run.ConsumptionStatus.State, ""
	}
	return run.ConsumptionStatus.State, *run.ConsumptionStatus.Reason
}

func (h *ingestHarness) jobPrice(jobID uuid.UUID) decimal.Decimal {
	h.t.Helper()
	job, err := h.logbook.GetJob(h.t.Context(), h.principal, jobID)
	if err != nil || job.EffectivePrice == nil {
		h.t.Fatalf("job price: %v", err)
	}
	return decimal.RequireFromString(*job.EffectivePrice)
}

func (h *ingestHarness) remaining(spoolID uuid.UUID) string {
	h.t.Helper()
	spool, err := h.logbook.GetFilamentSpool(h.t.Context(), h.principal, spoolID)
	if err != nil {
		h.t.Fatal(err)
	}
	return spool.RemainingQuantity
}

func TestPrintsOfAnUnregisteredSpoolAreBookedWhenItIsRegistered(t *testing.T) {
	h := newIngestHarness(t)
	slot, tray := "0", newTrayUUID()
	h.newSlot("Unknown", slot)
	known := h.mountSpool("Article", nil, time.Now().Add(-5*time.Hour))
	article := h.materialOfSpool(known)
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	h.reportSnapshot(time.Now().UTC(), fmt.Sprintf(
		`{"units":[{"externalId":%q,"label":"AMS","kind":"ams","trays":[{"externalId":"0","materialType":"PLA",`+
			`"subBrand":"PLA Basic","colorHex":"1A2B3C","productCode":"A00-K0","rfid":true,"trayUuid":%q,"empty":false}]}]}`,
		h.unitExternal("Unknown"), tray,
	))
	first := h.taggedPrint("Unknown", slot, tray, "40", t0)
	second := h.taggedPrint("Unknown", slot, tray, "12.5", t0.Add(time.Hour))

	job := h.pricedJobOfRun(first, h.typeOfSpool(known))

	open := h.unregistered(tray)
	if open == nil || open.UsedG != "52.5" || len(open.Runs) != 2 || open.Runs[0].ID != second ||
		open.SubBrand == nil || *open.SubBrand != "PLA Basic" || *open.ColorHex != "1A2B3C" || *open.ProductCode != "A00-K0" {
		t.Fatalf("unregistered spool = %+v", open)
	}
	if state, reason := h.consumption(first); state != machinelogbook.ConsumptionMissing ||
		reason != machinelogbook.ReasonSpoolNotRegistered {
		t.Fatalf("status before = %s %s", state, reason)
	}
	if net := h.ledgerNet(first); net != "0.000" {
		t.Fatalf("an unconfirmed spool moved stock: %s", net)
	}

	spool, err := h.registerTagged(article, tray, "900")
	if err != nil {
		t.Fatal(err)
	}
	if spool.RemainingQuantity != "900" || spool.InitialNetWeightG != "952.5" {
		t.Fatalf("spool holds %s of %s", spool.RemainingQuantity, spool.InitialNetWeightG)
	}
	for run, grams := range map[uuid.UUID]string{first: "40.000", second: "12.500"} {
		if usages, _ := h.activeUsages(run); len(usages) != 1 || usages[spool.ID] != grams {
			t.Fatalf("usages = %v, want %s", usages, grams)
		}
		if state, _ := h.consumption(run); state != machinelogbook.ConsumptionRecorded {
			t.Fatalf("status after = %s", state)
		}
	}
	if price := h.jobPrice(job.ID).Sub(decimal.RequireFromString(*job.EffectivePrice)); !price.Equal(decimal.NewFromInt(4)) {
		t.Fatalf("40 g at 0.10 raised the price by %s", price)
	}
	if h.unregistered(tray) != nil {
		t.Fatal("a registered spool is still listed")
	}
	// A corrected report of a print before the registration stays on the spool and is not counted twice.
	h.report(first, t0.Add(12*time.Minute), h.taggedLine("Unknown", slot, tray, "45"), 2)
	if usages, _ := h.activeUsages(first); usages[spool.ID] != "45.000" || h.remaining(spool.ID) != "895" {
		t.Fatalf("usages after revision = %v, remaining %s", usages, h.remaining(spool.ID))
	}
}

// A spool that is used up by the time somebody registers it holds nothing; without earlier prints that is refused.
func TestAnEmptySpoolIsRegisteredOnlyWithEarlierPrints(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Empty", "0")
	article := h.materialOfSpool(h.mountSpool("Article", nil, time.Now().Add(-5*time.Hour)))
	if _, err := h.registerTagged(article, newTrayUUID(), "0"); !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("empty spool without prints: %v", err)
	}
	h.taggedPrint("Empty", "0", tray, "30", time.Now().UTC().Add(-time.Hour))
	spool, err := h.registerTagged(article, tray, "0")
	if err != nil || spool.RemainingQuantity != "0" || spool.InitialNetWeightG != "30" {
		t.Fatalf("spool = %+v err=%v", spool, err)
	}
}

// A print that a known spool started and an unregistered one finished: only the second part waits, and registering
// the spool leaves the booking of the first part alone.
func TestRegisteringBooksOnlyTheSegmentsOfTheSpool(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	rig := h.newRefillRig("Mixed", "none")
	other := "3"
	report := fmt.Sprintf(
		`{"items":[{"slicerFilamentId":"1","estimatedQuantityGrams":"30","method":"slicer_complete",`+
			`"calculationVersion":"bambu-3mf-v1","quality":"high","segments":[`+
			`{"inputUnitExternalId":%q,"slotExternalId":%q,"startedAt":%q,"estimatedQuantityGrams":"20","split":"gcode_layer"},`+
			`{"inputUnitExternalId":%q,"slotExternalId":%q,"startedAt":%q,"estimatedQuantityGrams":"10","split":"gcode_layer","trayUuid":%q}]}]}`,
		rig.unit, rig.slot, rig.start.Format(time.RFC3339), rig.unit, other, rig.start.Add(20*time.Minute).Format(time.RFC3339), tray,
	)
	runID := h.print(rig, report)
	if state, reason := h.consumption(runID); state != machinelogbook.ConsumptionPartial ||
		reason != machinelogbook.ReasonSpoolNotRegistered {
		t.Fatalf("status = %s %s", state, reason)
	}
	before := h.remaining(rig.first)
	spool, err := h.registerTagged(h.materialOfSpool(rig.first), tray, "500")
	if err != nil {
		t.Fatal(err)
	}
	usages, _ := h.activeUsages(runID)
	if len(usages) != 2 || usages[rig.first] != "20.000" || usages[spool.ID] != "10.000" {
		t.Fatalf("usages = %v", usages)
	}
	if h.remaining(rig.first) != before || h.remaining(spool.ID) != "500" {
		t.Fatalf("remaining %s (was %s) and %s", h.remaining(rig.first), before, h.remaining(spool.ID))
	}
	var rows int
	if err = h.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM machine_run_usages WHERE run_id=$1 AND spool_id=$2`, runID, rig.first).Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("the first spool was booked again: %d %v", rows, err)
	}
}

func TestAnUnregisteredSpoolOfACustomerIsNeverCharged(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Customer", "0")
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	first := h.taggedPrint("Customer", "0", tray, "40", t0)
	open := h.unregistered(tray)
	if open == nil {
		t.Fatal("spool not listed")
	}
	for name, principal := range map[string]authorization.Principal{
		"spools only": h.principalWith("spools", authorization.FilamentSpoolsManage),
		"jobs only":   h.principalWith("jobs", authorization.MachineJobsEdit),
	} {
		if err := h.logbook.MarkUnregisteredSpoolAsCustomer(t.Context(), principal, open.ID, nil); !apperror.IsCode(err, "permission_denied") {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if err := h.logbook.MarkUnregisteredSpoolAsCustomer(t.Context(), h.principal, open.ID, nil); err != nil {
		t.Fatal(err)
	}
	second := h.taggedPrint("Customer", "0", tray, "7", t0.Add(time.Hour))
	for run, grams := range map[uuid.UUID]string{first: "40", second: "7"} {
		detail, err := h.logbook.GetRun(t.Context(), h.principal, run)
		if err != nil {
			t.Fatal(err)
		}
		if len(detail.Usages) != 1 || detail.Usages[0].Ownership != machinelogbook.OwnershipExternal ||
			detail.Usages[0].Quantity != grams || detail.ConsumptionStatus.State != machinelogbook.ConsumptionRecorded {
			t.Fatalf("run = %+v", detail.MachineRun)
		}
	}
	if h.unregistered(tray) != nil {
		t.Fatal("a customer's spool is still listed")
	}
	if err := h.logbook.MarkUnregisteredSpoolAsCustomer(t.Context(), h.principal, ids.New(), nil); !apperror.IsCode(err, "not_found") {
		t.Fatalf("unknown spool: %v", err)
	}
}

// Registering a customer's spool later leaves its earlier prints with the customer, also when one is reported again.
func TestRegisteringACustomersSpoolKeepsItsEarlierPrints(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Former", "0")
	material := h.materialOfSpool(h.newSpool("Former stock", nil, time.Now().UTC().Add(-24*time.Hour)))
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	runID := h.taggedPrint("Former", "0", tray, "40", t0)
	open := h.unregistered(tray)
	if open == nil {
		t.Fatal("spool not listed")
	}
	if err := h.logbook.MarkUnregisteredSpoolAsCustomer(t.Context(), h.principal, open.ID, nil); err != nil {
		t.Fatal(err)
	}
	spool, err := h.registerTagged(material, tray, "500")
	if err != nil {
		t.Fatal(err)
	}
	h.report(runID, t0.Add(2*time.Hour), h.taggedLine("Former", "0", tray, "42"), 2)
	detail, err := h.logbook.GetRun(t.Context(), h.principal, runID)
	if err != nil {
		t.Fatal(err)
	}
	if len(detail.Usages) != 1 || detail.Usages[0].Ownership != machinelogbook.OwnershipExternal ||
		detail.Usages[0].Quantity != "42" || detail.ConsumptionStatus.State != machinelogbook.ConsumptionRecorded {
		t.Fatalf("run = %+v", detail.MachineRun)
	}
	if got := h.remaining(spool.ID); got != "500" {
		t.Fatalf("remaining = %s", got)
	}
}

// What staff entered for a run stays, and the run no longer waits for its spool.
func TestStaffUsageOutranksAnUnregisteredSpool(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Staff", "0")
	known := h.mountSpool("Known", nil, time.Now().Add(-5*time.Hour))
	runID := h.taggedPrint("Staff", "0", tray, "40", time.Now().UTC().Add(-time.Hour))
	material := h.materialOfSpool(known)
	if _, err := h.logbook.ReplaceRunUsages(t.Context(), h.principal, runID, h.run(runID).version, []machinelogbook.UsageInput{{
		MaterialID: material, SpoolID: &known, Ownership: machinelogbook.OwnershipMakerspace, Quantity: "40",
		QuantityBasis: machinelogbook.QuantityBasisEstimated,
	}}, nil); err != nil {
		t.Fatal(err)
	}
	if h.unregistered(tray) != nil {
		t.Fatal("a settled print still waits")
	}
	spool, err := h.registerTagged(material, tray, "900")
	if err != nil || spool.InitialNetWeightG != "900" {
		t.Fatalf("spool = %+v err=%v", spool, err)
	}
	if usages, _ := h.activeUsages(runID); len(usages) != 1 || usages[known] != "40.000" {
		t.Fatalf("usages = %v", usages)
	}
}

// Tagging a spool Core already has books its prints on it.
func TestTaggingAKnownSpoolBooksItsEarlierPrints(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Tagging", "0")
	known := h.mountSpool("Known", nil, time.Now().Add(-5*time.Hour))
	runID := h.taggedPrint("Tagging", "0", tray, "40", time.Now().UTC().Add(-time.Hour))
	if _, err := h.logbook.AddFilamentSpoolIdentifier(
		t.Context(), h.principal, known, machinelogbook.IdentifierBambuTrayUUID, tray, nil,
	); err != nil {
		t.Fatal(err)
	}
	if usages, _ := h.activeUsages(runID); usages[known] != "40.000" || h.remaining(known) != "960" {
		t.Fatalf("usages = %v, remaining %s", usages, h.remaining(known))
	}
}

// A report that arrives before the run ends is booked once, when the run ends.
func TestRegisteringBeforeTheRunEndsBooksItOnce(t *testing.T) {
	h := newIngestHarness(t)
	tray := newTrayUUID()
	h.newSlot("Running", "0")
	article := h.materialOfSpool(h.mountSpool("Article", nil, time.Now().Add(-5*time.Hour)))
	start := time.Now().UTC().Add(-time.Hour)
	runID := ids.New()
	h.accepted(runID, "progress", start, `{"state":"printing","percent":1}`)
	h.report(runID, start.Add(10*time.Minute), h.taggedLine("Running", "0", tray, "40"), 1)
	spool, err := h.registerTagged(article, tray, "900")
	if err != nil {
		t.Fatal(err)
	}
	if usages, _ := h.activeUsages(runID); len(usages) != 0 {
		t.Fatalf("a running print was booked: %v", usages)
	}
	h.accepted(runID, "terminal_outcome", start.Add(11*time.Minute), `{"outcome":"completed"}`)
	if usages, _ := h.activeUsages(runID); usages[spool.ID] != "40.000" || h.remaining(spool.ID) != "900" {
		t.Fatalf("usages = %v, remaining %s", usages, h.remaining(spool.ID))
	}
}

func TestListingUnregisteredSpoolsNeedsEveryReadPermission(t *testing.T) {
	h := newIngestHarness(t)
	all := []authorization.Permission{authorization.InventoryRead, authorization.MachinesRead, authorization.MachineJobsRead}
	if _, err := h.logbook.ListUnregisteredSpools(t.Context(), h.principalWith("all", all...)); err != nil {
		t.Fatal(err)
	}
	for i := range all {
		some := append(append([]authorization.Permission{}, all[:i]...), all[i+1:]...)
		if _, err := h.logbook.ListUnregisteredSpools(
			t.Context(), h.principalWith(fmt.Sprintf("without-%d", i), some...),
		); !apperror.IsCode(err, "permission_denied") {
			t.Fatalf("without %s: %v", all[i], err)
		}
	}
}
