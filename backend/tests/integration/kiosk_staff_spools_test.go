package integration_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printing"
	"github.com/google/uuid"
)

const (
	kioskSecondSpoolTray = "AAAA0000000000000000000000000001"
	kioskUnknownTray     = "BBBB0000000000000000000000000002"
)

// kioskSpoolsEnv adds to the jobs environment a printer profile with one AMS of four slots, a second spool of the
// article that carries a Bambu tray UUID, the first spool mounted in slot 1 and a connector that reports the trays.
type kioskSpoolsEnv struct {
	*kioskJobsEnv
	slots        [4]uuid.UUID
	secondSpool  uuid.UUID
	assignmentID uuid.UUID
}

func newKioskSpoolsEnv(t *testing.T) *kioskSpoolsEnv {
	t.Helper()
	env := &kioskSpoolsEnv{kioskJobsEnv: newKioskJobsEnv(t)}
	ctx := env.ctx
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := env.pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	unit := ids.New()
	// An FDM machine has a printer profile already; the test replaces its units and slots.
	exec(`INSERT INTO printer_profiles (machine_id) VALUES ($1) ON CONFLICT (machine_id) DO NOTHING`, env.machineID)
	exec(`DELETE FROM printer_input_units WHERE machine_id=$1`, env.machineID)
	exec(`INSERT INTO printer_input_units (id, machine_id, name, position, external_identifier) VALUES ($1, $2, 'AMS 1', 0, '0')`,
		unit, env.machineID)
	for i := range env.slots {
		env.slots[i] = ids.New()
		exec(`INSERT INTO printer_slots (id, input_unit_id, name, position, external_identifier) VALUES ($1, $2, $3, $4, $5)`,
			env.slots[i], unit, "Slot "+string(rune('1'+i)), i, string(rune('0'+i)))
	}
	price := "20.00"
	material, err := env.logbook.GetMaterial(ctx, env.principal, env.materialID)
	if err != nil {
		t.Fatal(err)
	}
	second, err := env.logbook.CreateFilamentSpool(ctx, env.principal, machinelogbook.FilamentSpoolInput{
		MaterialID: env.materialID, InitialNetWeightG: "1000", StockMode: machinelogbook.StockModeNewAcquisition,
		TotalPrice: &price, OccurredAt: time.Now().UTC().Add(-24 * time.Hour),
		ExpectedInventoryVersion: material.InventoryVersion,
		Identifiers: []machinelogbook.NewSpoolIdentifier{
			{Kind: machinelogbook.IdentifierBambuTrayUUID, Value: kioskSecondSpoolTray},
		},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.secondSpool = second.ID
	if _, err = printing.NewService(env.pool).Mount(ctx, env.principal, env.slots[0], env.spoolID, nil); err != nil {
		t.Fatal(err)
	}
	// The recorded run of the jobs environment came through the printer's connector assignment; it reports the trays.
	if err = env.pool.QueryRow(ctx, `SELECT id FROM printer_connector_assignments WHERE machine_id=$1 AND ended_at IS NULL`,
		env.machineID).Scan(&env.assignmentID); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE printer_connector_assignments SET enabled=true WHERE id=$1`, env.assignmentID)
	// Slot 1 holds the first spool in Core, the printer reads the second spool's tag; slot 2 has filament without a
	// tag, slot 3 an unknown tag, slot 4 nothing.
	env.report(
		map[string]any{"externalId": "0", "trayUuid": kioskSecondSpoolTray, "tagUid": "11223344", "materialType": "PLA",
			"colorHex": "000000", "empty": false},
		map[string]any{"externalId": "1", "materialType": "Kiosk", "colorHex": "FF0000", "empty": false},
		map[string]any{"externalId": "2", "trayUuid": kioskUnknownTray, "materialType": "PLA", "empty": false},
		map[string]any{"externalId": "3", "empty": true},
	)
	return env
}

// report stores a fresh live status of the printer with these trays of AMS 0.
func (env *kioskSpoolsEnv) report(trays ...map[string]any) {
	env.t.Helper()
	snapshot, err := json.Marshal(map[string]any{
		"state": "idle", "job": nil, "errors": []any{},
		"units": []any{map[string]any{"externalId": "0", "kind": "ams", "label": "AMS 0", "trays": trays}},
	})
	if err != nil {
		env.t.Fatal(err)
	}
	if _, err = env.pool.Exec(env.ctx, `INSERT INTO printer_live_statuses (assignment_id, machine_id, observed_at, received_at,
			configuration_version, snapshot)
		VALUES ($1, $2, now(), now(), 1, $3::text::jsonb)
		ON CONFLICT (assignment_id) DO UPDATE SET observed_at=now(), received_at=now(), snapshot=EXCLUDED.snapshot`,
		env.assignmentID, env.machineID, string(snapshot)); err != nil {
		env.t.Fatal(err)
	}
}

func (env *kioskSpoolsEnv) printer() openapi.TerminalStaffPrinter {
	env.t.Helper()
	response := env.asKiosk(http.MethodGet, "printers", nil)
	assertStatus(env.t, response, http.StatusOK)
	assertNoStoreAndRequestID(env.t, response)
	var list openapi.TerminalStaffPrinterList
	decodeResponse(env.t, response, &list)
	if len(list.Printers) != 1 || list.Printers[0].Id != env.machineID || len(list.Printers[0].Slots) != 4 {
		env.t.Fatalf("one printer with four slots: %+v", list)
	}
	return list.Printers[0]
}

func (env *kioskSpoolsEnv) conditions() [4]openapi.TerminalStaffSlotCondition {
	env.t.Helper()
	var result [4]openapi.TerminalStaffSlotCondition
	for i, slot := range env.printer().Slots {
		result[i] = slot.Condition
	}
	return result
}

func (env *kioskSpoolsEnv) expectConditions(want ...openapi.TerminalStaffSlotCondition) {
	env.t.Helper()
	got := env.conditions()
	for i := range want {
		if got[i] != want[i] {
			env.t.Fatalf("slot conditions %v, want %v", got, want)
		}
	}
}

func (env *kioskSpoolsEnv) slotPath(i int, action string) string {
	return "printer-slots/" + env.slots[i].String() + "/" + action
}

func TestKioskStaffMachinesAndSpools(t *testing.T) {
	env := newKioskSpoolsEnv(t)
	env.expectConditions(openapi.TerminalStaffSlotConditionMismatch, openapi.TerminalStaffSlotConditionUntagged, openapi.TerminalStaffSlotConditionNewTag, openapi.TerminalStaffSlotConditionEmpty)
	printer := env.printer()
	if printer.State != openapi.TerminalStaffPrinterStateIdle {
		t.Fatalf("an idle printer: %s", printer.State)
	}
	first := printer.Slots[0]
	report := first.Report.MustGet()
	if first.Spool.MustGet().Id != env.spoolID || report.Spool.MustGet().Id != env.secondSpool || !report.Tagged {
		t.Fatalf("slot 1 holds the first spool and the printer reads the second: %+v", first)
	}

	// Keep: only for the report shown; afterwards the slot is fine until the printer reports something else.
	expectResponse(t, env.asKiosk(http.MethodPost, env.slotPath(0, "keep"), map[string]any{"reportKey": "tag:other"}),
		http.StatusConflict, "report_changed")
	expectResponse(t, env.asKiosk(http.MethodPost, env.slotPath(1, "keep"), map[string]any{"reportKey": report.Key}),
		http.StatusConflict, "report_changed")
	assertStatus(t, env.asKiosk(http.MethodPost, env.slotPath(0, "keep"), map[string]any{"reportKey": report.Key}),
		http.StatusNoContent)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='printer_slot.report_kept'
		AND actor_type='device' AND actor_device_id=$1 AND actor_account_id IS NULL`, 1, env.kiosk.Device.ID)
	// Another report (filament without a tag of another material) is a mismatch again.
	env.report(
		map[string]any{"externalId": "0", "materialType": "PETG", "colorHex": "00FF00", "empty": false},
		map[string]any{"externalId": "1", "materialType": "Kiosk", "colorHex": "FF0000", "empty": false},
		map[string]any{"externalId": "2", "trayUuid": kioskUnknownTray, "materialType": "PLA", "empty": false},
	)
	env.expectConditions(openapi.TerminalStaffSlotConditionMismatch)
	// The same material without a tag in a close colour confirms the spool (its article has no colour).
	env.report(
		map[string]any{"externalId": "0", "trayUuid": kioskSecondSpoolTray, "materialType": "PLA", "empty": false},
		map[string]any{"externalId": "1", "materialType": "Kiosk", "colorHex": "FF0000", "empty": false},
		map[string]any{"externalId": "2", "trayUuid": kioskUnknownTray, "materialType": "PLA", "empty": false},
	)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine)

	// Use this: the second spool replaces the first in one step.
	mount := func(slot int, spool uuid.UUID, replace bool) *http.Response {
		return env.asKiosk(http.MethodPost, env.slotPath(slot, "mount"), map[string]any{"spoolId": spool, "replace": replace})
	}
	expectResponse(t, mount(0, env.secondSpool, false), http.StatusConflict, "slot_occupied")
	assertStatus(t, mount(0, env.secondSpool, true), http.StatusNoContent)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine)
	if env.printer().Slots[0].Spool.MustGet().Id != env.secondSpool {
		t.Fatal("slot 1 holds the second spool")
	}
	// Unmount: the tag of a known spool in an empty slot is a detected spool; Mount takes it.
	assertStatus(t, env.asKiosk(http.MethodPost, env.slotPath(0, "unmount"), nil), http.StatusNoContent)
	expectResponse(t, env.asKiosk(http.MethodPost, env.slotPath(0, "unmount"), nil), http.StatusNotFound, "not_found")
	env.expectConditions(openapi.TerminalStaffSlotConditionDetectedSpool)
	assertStatus(t, mount(0, env.secondSpool, false), http.StatusNoContent)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine)
	assertCount(t, env.pool, `SELECT count(*) FROM printer_spool_assignments WHERE mounted_by_account_id IS NULL
		AND source='manual' AND spool_id=$1`, 2, env.secondSpool)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action IN ('printer_slot.spool_mounted',
		'printer_slot.spool_unmounted') AND actor_type='device' AND actor_device_id=$1`, 3, env.kiosk.Device.ID)

	// Mounting from the table: free spools, those matching the untagged report first.
	response := env.asKiosk(http.MethodGet, env.slotPath(1, "spools"), nil)
	assertStatus(t, response, http.StatusOK)
	var free openapi.TerminalStaffFreeSpoolList
	decodeResponse(t, response, &free)
	if len(free.Spools) != 1 || free.Spools[0].Id != env.spoolID || !free.Spools[0].MatchesReport {
		t.Fatalf("the unmounted first spool matches the report: %+v", free)
	}
	expectResponse(t, env.asKiosk(http.MethodGet, "printer-slots/"+ids.New().String()+"/spools", nil),
		http.StatusNotFound, "not_found")

	// The recipient's own filament.
	expectResponse(t, env.asKiosk(http.MethodPost, env.slotPath(3, "mount-own"),
		map[string]any{"label": " ", "materialTypeId": nil}), http.StatusUnprocessableEntity, "validation_failed")
	assertStatus(t, env.asKiosk(http.MethodPost, env.slotPath(3, "mount-own"),
		map[string]any{"label": "Sunlu red", "materialTypeId": nil}), http.StatusNoContent)
	own := env.printer().Slots[3]
	if own.Condition != openapi.TerminalStaffSlotConditionOwn || own.OwnFilament.MustGet().Label.MustGet() != "Sunlu red" {
		t.Fatalf("own filament in slot 4: %+v", own)
	}
	assertStatus(t, env.asKiosk(http.MethodPost, env.slotPath(3, "unmount"), nil), http.StatusNoContent)

	// New spool without a tag: from loose stock when it covers the weight, otherwise a purchase at average cost.
	newSpoolIn := func(slot int, grams int, withTag, replace bool) *http.Response {
		return env.asKiosk(http.MethodPost, "spools", map[string]any{
			"materialId": env.materialID, "netWeightG": grams, "slotId": env.slots[slot], "withDetectedTag": withTag,
			"replace": replace,
		})
	}
	newSpool := func(slot int, grams int, withTag bool) *http.Response { return newSpoolIn(slot, grams, withTag, false) }
	expectResponse(t, newSpool(1, 500, true), http.StatusConflict, "tag_not_detected")
	expectResponse(t, newSpool(0, 500, false), http.StatusConflict, "slot_occupied")
	response = newSpool(3, 750, false)
	assertStatus(t, response, http.StatusCreated)
	var created openapi.TerminalStaffSpoolCreated
	decodeResponse(t, response, &created)
	slot := env.printer().Slots[3]
	if slot.Condition != openapi.TerminalStaffSlotConditionEmpty && slot.Condition != openapi.TerminalStaffSlotConditionFine || slot.Spool.MustGet().Id != created.Id ||
		slot.Spool.MustGet().InitialG != "750" {
		t.Fatalf("the new spool is mounted in slot 4: %+v", slot)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM inventory_transactions WHERE spool_id=$1 AND kind='purchase'
		AND total_purchase_price=15 AND actor_account_id IS NULL`, 1, created.Id)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='filament_spool.created'
		AND resource_id=$1 AND actor_type='device'`, 1, created.Id)

	// New spool with the tag the printer reads in slot 3.
	response = newSpool(2, 1000, true)
	assertStatus(t, response, http.StatusCreated)
	decodeResponse(t, response, &created)
	assertCount(t, env.pool, `SELECT count(*) FROM filament_spool_identifiers WHERE spool_id=$1
		AND kind='bambu_tray_uuid' AND value=$2`, 1, created.Id, kioskUnknownTray)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine, openapi.TerminalStaffSlotConditionUntagged, openapi.TerminalStaffSlotConditionFine)

	// Create spool on a mismatch: the printer reads an unknown tag where Core has the second spool; the new spool
	// takes the slot in the same transaction.
	const replacedTray = "CCCC0000000000000000000000000003"
	env.report(
		map[string]any{"externalId": "0", "trayUuid": replacedTray, "materialType": "PLA", "empty": false},
		map[string]any{"externalId": "1", "materialType": "Kiosk", "colorHex": "FF0000", "empty": false},
		map[string]any{"externalId": "2", "trayUuid": kioskUnknownTray, "materialType": "PLA", "empty": false},
	)
	env.expectConditions(openapi.TerminalStaffSlotConditionMismatch)
	response = newSpoolIn(0, 1000, true, true)
	assertStatus(t, response, http.StatusCreated)
	decodeResponse(t, response, &created)
	env.expectConditions(openapi.TerminalStaffSlotConditionFine)
	assertCount(t, env.pool, `SELECT count(*) FROM printer_spool_assignments WHERE spool_id=$1 AND unmounted_at IS NULL`,
		0, env.secondSpool)
	assertCount(t, env.pool, `SELECT count(*) FROM filament_spool_identifiers WHERE spool_id=$1 AND value=$2`, 1,
		created.Id, replacedTray)

	// Articles for New spool: the filament article with its package size field; no prices.
	response = env.asKiosk(http.MethodGet, "filament-articles", nil)
	assertStatus(t, response, http.StatusOK)
	var catalog openapi.TerminalStaffMaterialCatalog
	decodeResponse(t, response, &catalog)
	if len(catalog.Materials) != 1 || catalog.Materials[0].Id != env.materialID || len(catalog.MaterialTypes) != 1 {
		t.Fatalf("filament articles: %+v", catalog)
	}
}

func TestKioskStaffSpoolOperationsNeedTheKioskUnlock(t *testing.T) {
	env := newKioskSpoolsEnv(t)
	operations := []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, "printers", nil},
		{http.MethodGet, "filament-articles", nil},
		{http.MethodGet, env.slotPath(1, "spools"), nil},
		{http.MethodPost, env.slotPath(1, "mount"), map[string]any{"spoolId": env.secondSpool, "replace": true}},
		{http.MethodPost, env.slotPath(3, "mount-own"), map[string]any{"label": "Own", "materialTypeId": nil}},
		{http.MethodPost, env.slotPath(0, "unmount"), nil},
		{http.MethodPost, env.slotPath(0, "keep"), map[string]any{"reportKey": "tray_uuid:x"}},
		{http.MethodPost, "spools", map[string]any{
			"materialId": env.materialID, "netWeightG": 500, "slotId": env.slots[3], "withDetectedTag": false,
			"replace": false,
		}},
	}
	sessionToken, csrfToken := insertTestSession(t, env.pool, env.admin)
	elevateMasterSessions(t, env.pool)
	staff := clientWithSession(t, env.server.URL, sessionToken, csrfToken)
	for _, op := range operations {
		name := op.method + " " + op.path
		response := env.call(newCookieClient(t), env.kiosk.Token, op.method, op.path, op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "kiosk_staff_locked" {
			t.Errorf("%s without the unlock: %d", name, response.StatusCode)
		}
		response = doJSONWithDevice(t, staff, op.method, env.server.URL+"/api/v1/terminal/staff/"+op.path, testOrigin,
			csrfToken, "", op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "unauthenticated" {
			t.Errorf("%s with a staff session: %d", name, response.StatusCode)
		}
		response = env.call(env.kioskClient, env.other.Token, op.method, op.path, op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "kiosk_staff_locked" {
			t.Errorf("%s with another kiosk's credential: %d", name, response.StatusCode)
		}
	}
	// Nothing above changed a mount, kept a report or registered a spool.
	assertCount(t, env.pool, `SELECT count(*) FROM printer_spool_assignments`, 1)
	assertCount(t, env.pool, `SELECT count(*) FROM printer_slot_report_dismissals`, 0)
	assertCount(t, env.pool, `SELECT count(*) FROM filament_spools`, 2)

	// The kiosk services refuse every other principal, even a master holding every permission.
	printingService := printing.NewService(env.pool)
	expectAppCode(t, printingService.KioskMount(env.ctx, env.principal, env.slots[1], env.secondSpool, true, nil),
		"permission_denied")
	expectAppCode(t, printingService.KioskUnmount(env.ctx, env.principal, env.slots[0], nil), "permission_denied")
	_, err := env.logbook.KioskFilamentArticles(env.ctx, env.principal)
	expectAppCode(t, err, "permission_denied")
	// The kiosk principal holds no other printing authority.
	kiosk := authorization.KioskStaffPrincipal(authorization.ManagedDevice{ID: env.kiosk.Device.ID})
	_, err = printingService.UpdateSlot(env.ctx, kiosk, env.slots[0], "Renamed", 0, printing.SlotAvailable, nil, 1, nil)
	expectAppCode(t, err, "permission_denied")
}

// Mounting with replace a spool that is open in another slot ends that mount, and the other slot's history records it
// as an unmount in the same transaction.
func TestKioskStaffMountReplaceAuditsTheOtherSlot(t *testing.T) {
	env := newKioskSpoolsEnv(t)
	assertStatus(t, env.asKiosk(http.MethodPost, env.slotPath(1, "mount"),
		map[string]any{"spoolId": env.spoolID, "replace": true}), http.StatusNoContent)
	slots := env.printer().Slots
	if !slots[0].Spool.IsNull() || slots[1].Spool.MustGet().Id != env.spoolID {
		t.Fatalf("the spool moved from slot 1 to slot 2: %+v", slots)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='printer_slot.spool_unmounted'
		AND resource_type='printer_slot' AND resource_id=$1 AND actor_type='device' AND actor_device_id=$2`,
		1, env.slots[0], env.kiosk.Device.ID)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='printer_slot.spool_mounted'
		AND resource_id=$1 AND actor_type='device' AND actor_device_id=$2`, 1, env.slots[1], env.kiosk.Device.ID)
	assertCount(t, env.pool, `SELECT count(*) FROM printer_spool_assignments WHERE slot_id=$1 AND unmounted_at IS NULL`,
		0, env.slots[0])
}
