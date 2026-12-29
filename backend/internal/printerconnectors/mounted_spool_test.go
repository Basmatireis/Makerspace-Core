package printerconnectors

import (
	"fmt"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func (h *ingestHarness) giveTag(spoolID uuid.UUID, trayUUID string, at time.Time) {
	h.t.Helper()
	if _, err := h.pool.Exec(
		h.t.Context(),
		`INSERT INTO filament_spool_identifiers (id, spool_id, kind, value, created_at) VALUES ($1, $2, 'bambu_tray_uuid', $3, $4)`,
		ids.New(), spoolID, trayUUID, at,
	); err != nil {
		h.t.Fatal(err)
	}
}

func TestATagOutranksTheMountedSpool(t *testing.T) {
	h := newIngestHarness(t)
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	slot := "0"
	mounted := h.mountSpool("Mounted", &slot, t0.Add(-time.Hour))
	other := h.mountSpool("Other", nil, t0.Add(-time.Hour))
	mountedTag, otherTag, unknownTag := newTrayUUID(), newTrayUUID(), newTrayUUID()
	h.giveTag(mounted, mountedTag, t0.Add(-time.Hour))
	h.giveTag(other, otherTag, t0.Add(-time.Hour))

	// The printer reads another registered spool: the print is booked on it at once.
	run := h.taggedPrint("Mounted", slot, otherTag, "10", t0)
	if usages, _ := h.activeUsages(run); len(usages) != 1 || usages[other] != "10.000" {
		t.Fatalf("usages = %v", usages)
	}
	// It reads a tag nobody registered: the print waits for that spool instead of using the mounted one.
	run = h.taggedPrint("Mounted", slot, unknownTag, "12", t0.Add(30*time.Minute))
	if usages, _ := h.activeUsages(run); len(usages) != 0 {
		t.Fatalf("usages = %v", usages)
	}
	if open := h.unregistered(unknownTag); open == nil || open.UsedG != "12" {
		t.Fatalf("unregistered = %+v", open)
	}
	if _, reason := h.consumption(run); reason != machinelogbook.ReasonSpoolNotRegistered {
		t.Fatal(reason)
	}
	run = h.taggedPrint("Mounted", slot, mountedTag, "5", t0.Add(time.Hour))
	if usages, _ := h.activeUsages(run); usages[mounted] != "5.000" {
		t.Fatalf("usages = %v", usages)
	}
}

// A mounted spool without a tag may be the one the printer reads, unless it is clearly another filament.
func TestAnUntaggedMountedSpoolKeepsPrintsThatFit(t *testing.T) {
	h := newIngestHarness(t)
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	slot := "0"
	mounted := h.mountSpool("Plain", &slot, t0.Add(-time.Hour))
	if _, err := h.pool.Exec(
		t.Context(), `UPDATE materials SET color_hex = '#FFFFFF' WHERE id = $1`, h.materialOfSpool(mounted),
	); err != nil {
		t.Fatal(err)
	}
	read := func(material, color, tray string) {
		h.reportSnapshot(time.Now().UTC(), fmt.Sprintf(
			`{"units":[{"externalId":%q,"label":"AMS","kind":"ams","trays":[{"externalId":"0","materialType":%q,`+
				`"colorHex":%q,"rfid":true,"trayUuid":%q,"empty":false}]}]}`, h.unitExternal("Plain"), material, color, tray,
		))
	}
	for i, c := range []struct {
		material, color string
		booked          bool
	}{{"PLA", "F5F5F0", true}, {"PETG", "FFFFFF", false}, {"PLA", "101010", false}} {
		tray := newTrayUUID()
		read(c.material, c.color, tray)
		run := h.taggedPrint("Plain", slot, tray, "7", t0.Add(time.Duration(i)*30*time.Minute))
		usages, _ := h.activeUsages(run)
		if (usages[mounted] == "7.000") != c.booked || (h.unregistered(tray) != nil) == c.booked {
			t.Fatalf("%+v: usages %v", c, usages)
		}
	}
}

func TestPrintsMoveToAnotherSpool(t *testing.T) {
	h := newIngestHarness(t)
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	slot := "0"
	wrong := h.mountSpool("Wrong", &slot, t0.Add(-time.Hour))
	right := h.mountSpool("Right", nil, t0.Add(-time.Hour))
	first := h.taggedPrint("Wrong", slot, "", "40", t0)
	second := h.taggedPrint("Wrong", slot, "", "10", t0.Add(30*time.Minute))
	job := h.pricedJobOfRun(first, h.typeOfSpool(right))

	prints, err := h.logbook.ListSpoolPrints(t.Context(), h.principal, wrong)
	if err != nil || len(prints) != 2 || prints[0].RunID != second || prints[1].QuantityG != "40" ||
		prints[1].JobID == nil || *prints[1].JobID != job.ID {
		t.Fatalf("%v %+v", err, prints)
	}
	rebook := func(p authorization.Principal, runs ...uuid.UUID) error {
		return h.logbook.RebookSpoolPrints(t.Context(), p, wrong, right, runs, nil)
	}
	reader := authorization.Principal{AccountID: h.principal.AccountID, PersonID: h.principal.PersonID}
	if err = rebook(reader, first); !apperror.IsCode(err, "permission_denied") {
		t.Fatal(err)
	}
	if err = rebook(h.principal, first); err != nil {
		t.Fatal(err)
	}
	if usages, _ := h.activeUsages(first); len(usages) != 1 || usages[right] != "40.000" {
		t.Fatalf("usages = %v", usages)
	}
	if h.remaining(wrong) != "990" || h.remaining(right) != "960" {
		t.Fatalf("remaining %s and %s", h.remaining(wrong), h.remaining(right))
	}
	// The job had no price for the first article; it is charged for the article of the other spool now.
	if job.EffectivePrice != nil || !h.jobPrice(job.ID).IsPositive() {
		t.Fatalf("price %s, before %v", h.jobPrice(job.ID), job.EffectivePrice)
	}
	// One print that is not on the spool any more stops the whole request.
	if err = rebook(h.principal, second, first); !apperror.IsCode(err, "print_not_on_spool") {
		t.Fatal(err)
	}
	if usages, _ := h.activeUsages(second); usages[wrong] != "10.000" {
		t.Fatalf("usages = %v", usages)
	}
}

func TestSpoolGetsTheRightArticle(t *testing.T) {
	h := newIngestHarness(t)
	t0 := time.Now().UTC().Truncate(time.Second).Add(-3 * time.Hour)
	slot := "0"
	wrong := h.mountSpool("Wrong", &slot, t0.Add(-time.Hour))
	other := h.mountSpool("Right", nil, t0.Add(-time.Hour))
	tray := newTrayUUID()
	if _, err := h.logbook.AddFilamentSpoolIdentifier(t.Context(), h.principal, wrong, "bambu_tray_uuid", tray, nil); err != nil {
		t.Fatal(err)
	}
	run := h.taggedPrint("Wrong", slot, "", "40", t0)
	right := h.materialOfSpool(other)
	before, err := h.logbook.GetFilamentSpool(t.Context(), h.principal, wrong)
	if err != nil {
		t.Fatal(err)
	}
	change := func(p authorization.Principal, version int64) (machinelogbook.FilamentSpool, error) {
		return h.logbook.ChangeSpoolArticle(t.Context(), p, wrong, right, version, nil)
	}
	reader := authorization.Principal{AccountID: h.principal.AccountID, PersonID: h.principal.PersonID}
	if _, err = change(reader, before.Version); !apperror.IsCode(err, "permission_denied") {
		t.Fatal(err)
	}
	if _, err = change(h.principal, before.Version+1); !apperror.IsCode(err, apperror.StaleWrite.Code) {
		t.Fatal(err)
	}
	after, err := change(h.principal, before.Version)
	if err != nil {
		t.Fatal(err)
	}
	if after.MaterialID != right || after.RemainingQuantity != "960" || len(after.Identifiers) != 1 ||
		after.MountedOn == nil || after.MountedOn.SlotID != before.MountedOn.SlotID {
		t.Fatalf("%+v", after)
	}
	if usages, _ := h.activeUsages(run); len(usages) != 1 || usages[after.ID] != "40.000" {
		t.Fatalf("usages = %v", usages)
	}
	old, err := h.logbook.GetFilamentSpool(t.Context(), h.principal, wrong)
	if err != nil || old.Lifecycle != machinelogbook.SpoolArchived || h.remaining(wrong) != "0" {
		t.Fatalf("%v %+v", err, old)
	}

	reading := "PLA Matte|FF0000"
	accepted, err := h.logbook.AcceptSpoolReading(t.Context(), h.principal, after.ID, &reading, after.Version, nil)
	if err != nil || accepted.AcceptedReading == nil || *accepted.AcceptedReading != reading {
		t.Fatalf("%v %+v", err, accepted)
	}
}
