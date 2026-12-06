package integration_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// kioskJobsEnv is a makerspace with a printer, a filament article on a spool, two people checked in and one who is
// not, and two kiosks with staff tools.
type kioskJobsEnv struct {
	*kioskStaffEnv
	logbook              *machinelogbook.Service
	server               *httptest.Server
	kiosk, other         manageddevices.ProvisionedDevice
	machineID            uuid.UUID
	materialID, spoolID  uuid.UUID
	recipient, operator  seededAccount
	absentID             uuid.UUID
	recordedRunID        uuid.UUID
	kioskClient, otherCl *http.Client
}

func newKioskJobsEnv(t *testing.T) *kioskJobsEnv {
	t.Helper()
	env := &kioskJobsEnv{kioskStaffEnv: newKioskStaffEnv(t)}
	// The extended protocol, like production: inventory queries pass uuid arrays.
	poolConfig := env.pool.Config().Copy()
	poolConfig.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeCacheStatement
	pool, err := pgxpool.NewWithConfig(env.ctx, poolConfig)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	env.pool = pool
	env.logbook = machinelogbook.NewService(env.pool, notifyrules.NewSystemEvents(nil))
	ctx, master := env.ctx, env.principal
	if _, err = env.logbook.CreatePricingGroup(ctx, master, "Kiosk members", nil, true, nil); err != nil {
		t.Fatal(err)
	}
	process, err := env.logbook.CreateProcess(ctx, master, "Kiosk printing", machinelogbook.IntegrationFDMPrinter, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	machine, err := env.logbook.CreateMachine(ctx, master, process.ID, "Kiosk printer", "active", nil, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.machineID = machine.ID
	materialType, err := env.logbook.CreateMaterialType(
		ctx, master, "Kiosk PLA", machinelogbook.KindFilament, "g", []uuid.UUID{process.ID}, nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	diameter := "1.75"
	material, err := env.logbook.CreateMaterial(ctx, master, machinelogbook.MaterialInput{
		Name: "Kiosk PLA black", MaterialTypeID: materialType.ID, FilamentDiameterMM: &diameter,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.materialID = material.ID
	price := "20.00"
	spool, err := env.logbook.CreateFilamentSpool(ctx, master, machinelogbook.FilamentSpoolInput{
		MaterialID: material.ID, InitialNetWeightG: "1000", StockMode: machinelogbook.StockModeNewAcquisition,
		TotalPrice: &price, OccurredAt: time.Now().UTC().Add(-48 * time.Hour),
		ExpectedInventoryVersion: material.InventoryVersion,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	env.spoolID = spool.ID
	env.recipient = seedAccount(t, env.pool, "kiosk-jobs-recipient", false)
	env.operator = seedAccount(t, env.pool, "kiosk-jobs-operator", false)
	for _, person := range []seededAccount{env.recipient, env.operator} {
		if _, err = env.pool.Exec(ctx, `
			INSERT INTO visits (id, person_id, checked_in_at, check_in_method, check_in_assurance, admission_decision)
			VALUES ($1, $2, now() - interval '1 hour', 'password', 'normal', 'admitted')`, ids.New(), person.personID,
		); err != nil {
			t.Fatal(err)
		}
	}
	env.absentID = ids.New()
	if _, err = env.pool.Exec(ctx, `INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Zelda', 'Absent', 'zelda@example.test')`,
		env.absentID); err != nil {
		t.Fatal(err)
	}
	env.recordedRunID = insertRecordedRun(t, env.pool, machine.ID).id

	env.kiosk = env.createKiosk("Entrance tablet")
	env.other = env.createKiosk("Workshop tablet")
	env.enableStaffTools(env.kiosk.Device.ID)
	env.enableStaffTools(env.other.Device.ID)
	env.staffMember("kiosk-jobs-staff", kioskStaffPIN)
	env.server = env.kioskStaffEnv.server()
	t.Cleanup(env.server.Close)
	env.kioskClient = env.unlocked(env.kiosk.Token, kioskStaffPIN)
	env.otherCl = env.unlocked(env.other.Token, kioskStaffPIN)
	return env
}

// unlocked is a browser of the kiosk holding its staff area's unlock cookie.
func (env *kioskJobsEnv) unlocked(deviceToken, pin string) *http.Client {
	env.t.Helper()
	client := newCookieClient(env.t)
	response := doJSONWithDevice(env.t, client, http.MethodPost, env.server.URL+"/api/v1/terminal/staff/unlock",
		testOrigin, "", deviceToken, map[string]string{"pin": pin})
	assertStatus(env.t, response, http.StatusOK)
	_ = response.Body.Close()
	return client
}

func (env *kioskJobsEnv) call(client *http.Client, deviceToken, method, path string, body any) *http.Response {
	env.t.Helper()
	return doJSONWithDevice(env.t, client, method, env.server.URL+"/api/v1/terminal/staff/"+path, testOrigin, "",
		deviceToken, body)
}

func (env *kioskJobsEnv) asKiosk(method, path string, body any) *http.Response {
	env.t.Helper()
	return env.call(env.kioskClient, env.kiosk.Token, method, path, body)
}

func (env *kioskJobsEnv) expectJob(response *http.Response, status int) openapi.TerminalStaffJob {
	env.t.Helper()
	assertStatus(env.t, response, status)
	text := readResponse(env.t, response)
	if strings.Contains(strings.ToLower(string(text)), "price") {
		env.t.Fatalf("a kiosk job must not carry prices: %s", text)
	}
	var job openapi.TerminalStaffJob
	decodeBytes(env.t, text, &job)
	return job
}

func (env *kioskJobsEnv) spoolRun(startsAt *time.Time, minutes int, outcome string, quantity string) map[string]any {
	run := map[string]any{
		"durationMinutes": minutes,
		"usage": map[string]any{
			"source": "stock", "materialId": env.materialID, "spoolId": env.spoolID, "quantity": quantity,
		},
	}
	if startsAt != nil {
		run["startsAt"] = startsAt.UTC().Format(time.RFC3339)
	}
	if outcome != "" {
		run["outcome"] = outcome
	}
	return run
}

func (env *kioskJobsEnv) newJobBody(title string) map[string]any {
	start := time.Now().UTC().Add(-2 * time.Hour)
	return map[string]any{
		"machineId": env.machineID, "title": title, "notes": "Two pieces",
		"recipientPersonId": env.recipient.personID, "operatorPersonId": env.operator.personID,
		"run": env.spoolRun(&start, 30, "successful", "25"),
	}
}

func (env *kioskJobsEnv) spoolRemaining() string {
	env.t.Helper()
	var remaining string
	if err := env.pool.QueryRow(env.ctx, `SELECT filament_spool_remaining($1)::numeric::text`, env.spoolID).
		Scan(&remaining); err != nil {
		env.t.Fatal(err)
	}
	return strings.TrimRight(strings.TrimRight(remaining, "0"), ".")
}

func TestKioskStaffJobsCreateClaimAndCorrectRuns(t *testing.T) {
	env := newKioskJobsEnv(t)

	var list openapi.TerminalStaffJobList
	response := env.asKiosk(http.MethodGet, "jobs", nil)
	assertStatus(t, response, http.StatusOK)
	assertNoStoreAndRequestID(t, response)
	decodeResponse(t, response, &list)
	if len(list.Jobs) != 0 || len(list.ClaimableRuns) != 1 || list.ClaimableRuns[0].Id != env.recordedRunID {
		t.Fatalf("a new kiosk lists no jobs and the unassigned run: %+v", list)
	}

	// People: those checked in without a search; others only after three letters; operators need an account.
	people := func(query string) []openapi.TerminalStaffPerson {
		t.Helper()
		response := env.asKiosk(http.MethodGet, "people?"+query, nil)
		assertStatus(t, response, http.StatusOK)
		text := readResponse(t, response)
		if strings.Contains(string(text), "@example.test") || strings.Contains(string(text), "email") {
			t.Fatalf("people on the kiosk must carry no e-mail: %s", text)
		}
		var result openapi.TerminalStaffPersonList
		decodeBytes(t, text, &result)
		return result.Items
	}
	has := func(items []openapi.TerminalStaffPerson, id uuid.UUID) bool {
		for _, item := range items {
			if item.PersonId == id {
				return true
			}
		}
		return false
	}
	present := people("purpose=recipient")
	if !has(present, env.recipient.personID) || !has(present, env.operator.personID) || has(present, env.absentID) {
		t.Fatalf("without a search only the people checked in: %+v", present)
	}
	if has(people("purpose=recipient&search=Ze"), env.absentID) {
		t.Fatal("two letters must not search everyone")
	}
	if !has(people("purpose=recipient&search=Zel"), env.absentID) {
		t.Fatal("three letters search everyone")
	}
	if has(people("purpose=operator&search=Zel"), env.absentID) {
		t.Fatal("an operator needs an enabled account")
	}

	var machines openapi.TerminalStaffMachineList
	response = env.asKiosk(http.MethodGet, "machines", nil)
	assertStatus(t, response, http.StatusOK)
	decodeResponse(t, response, &machines)
	if len(machines.Items) != 1 || machines.Items[0].Id != env.machineID {
		t.Fatalf("machines: %+v", machines)
	}
	response = env.asKiosk(http.MethodGet, "machines/"+env.machineID.String()+"/materials", nil)
	assertStatus(t, response, http.StatusOK)
	text := readResponse(t, response)
	if strings.Contains(strings.ToLower(string(text)), "price") || strings.Contains(string(text), "rate") {
		t.Fatalf("the material picker of the kiosk must carry no prices: %s", text)
	}
	var catalog openapi.TerminalStaffMaterialCatalog
	decodeBytes(t, text, &catalog)
	if len(catalog.Materials) != 1 || catalog.Materials[0].Id != env.materialID || len(catalog.Spools) != 1 ||
		catalog.Spools[0].Id != env.spoolID || len(catalog.MaterialTypes) != 1 {
		t.Fatalf("material catalog: %+v", catalog)
	}

	// Filament from stock needs its spool.
	body := env.newJobBody("Phone stand")
	body["run"].(map[string]any)["usage"] = map[string]any{"source": "stock", "materialId": env.materialID, "quantity": "25"}
	expectResponse(t, env.asKiosk(http.MethodPost, "jobs", body), http.StatusUnprocessableEntity, "kiosk_spool_required")

	job := env.expectJob(env.asKiosk(http.MethodPost, "jobs", env.newJobBody("Phone stand")), http.StatusCreated)
	if len(job.Runs) != 1 || job.Status != openapi.MachineJobStatusSuccessful || job.Runs[0].Usages[0].Quantity == "" {
		t.Fatalf("created job: %+v", job)
	}
	if got := env.spoolRemaining(); got != "975" {
		t.Fatalf("the run must book its material from the spool at once: %s left", got)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM machine_jobs WHERE id=$1 AND created_by_device_id=$2`, 1,
		job.Id, env.kiosk.Device.ID)
	assertCount(t, env.pool, `SELECT count(*) FROM machine_jobs WHERE id=$1 AND operator_person_id=$2 AND customer_person_id=$3`,
		1, job.Id, env.operator.personID, env.recipient.personID)
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='machine_job.created' AND resource_id=$1 AND actor_type='device'
		  AND actor_device_id=$2 AND actor_account_id IS NULL`, 1, job.Id, env.kiosk.Device.ID)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE actor_type='system' AND resource_id=$1`, 0, job.Id)

	// A second run with the recipient's own material, starting now: nothing is booked.
	job = env.expectJob(env.asKiosk(http.MethodPost, "jobs/"+job.Id.String()+"/runs", map[string]any{
		"expectedJobVersion": job.Version,
		"run": map[string]any{
			"durationMinutes": 60,
			"usage":           map[string]any{"source": "own", "label": "PLA Sunlu", "quantity": "10"},
		},
	}), http.StatusOK)
	if len(job.Runs) != 2 || job.Status != openapi.MachineJobStatusRunning || env.spoolRemaining() != "975" {
		t.Fatalf("job after adding a run: %+v (%s left)", job, env.spoolRemaining())
	}
	var first, second openapi.TerminalStaffRun
	for _, run := range job.Runs {
		if run.Usages[0].Ownership == openapi.TerminalStaffUsageOwnershipExternal {
			second = run
		} else {
			first = run
		}
	}

	// Correcting the first run books the difference in the same transaction.
	start := time.Now().UTC().Add(-3 * time.Hour)
	job = env.expectJob(env.asKiosk(http.MethodPut, fmt.Sprintf("jobs/%s/runs/%s", job.Id, first.Id), map[string]any{
		"expectedVersion": first.Version, "run": env.spoolRun(&start, 45, "failed", "40"),
	}), http.StatusOK)
	if got := env.spoolRemaining(); got != "960" {
		t.Fatalf("correcting the run must rebook its material: %s left", got)
	}
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='machine_run.updated' AND resource_id=$1 AND actor_device_id=$2
		  AND 'usages' = ANY(changed_fields)`, 1, first.Id, env.kiosk.Device.ID)
	// Stale versions are refused.
	expectResponse(t, env.asKiosk(http.MethodPut, fmt.Sprintf("jobs/%s/runs/%s", job.Id, first.Id), map[string]any{
		"expectedVersion": first.Version, "run": env.spoolRun(&start, 45, "failed", "40"),
	}), http.StatusConflict, "stale_write")

	job = env.expectJob(env.asKiosk(http.MethodDelete,
		fmt.Sprintf("jobs/%s/runs/%s?expectedVersion=%d", job.Id, second.Id, second.Version), nil), http.StatusOK)
	if len(job.Runs) != 1 {
		t.Fatalf("job after removing a run: %+v", job)
	}
	assertCount(t, env.pool, `
		SELECT count(*) FROM audit_events WHERE action='machine_run.deleted' AND resource_id=$1 AND actor_device_id=$2`,
		1, second.Id, env.kiosk.Device.ID)
	expectResponse(t, env.asKiosk(http.MethodDelete,
		fmt.Sprintf("jobs/%s/runs/%s?expectedVersion=%d", job.Id, job.Runs[0].Id, job.Runs[0].Version), nil),
		http.StatusConflict, "last_run")

	job = env.expectJob(env.asKiosk(http.MethodPut, "jobs/"+job.Id.String(), map[string]any{
		"expectedVersion": job.Version, "title": "Phone stand, 2 pieces", "notes": nil,
		"recipientPersonId": env.operator.personID, "operatorPersonId": env.recipient.personID,
	}), http.StatusOK)
	if title, _ := job.Title.Get(); title != "Phone stand, 2 pieces" || job.Notes.IsSpecified() && !job.Notes.IsNull() {
		t.Fatalf("job after editing: %+v", job)
	}
	if recipient, _ := job.Recipient.Get(); recipient.PersonId != env.operator.personID {
		t.Fatalf("recipient after editing: %+v", job.Recipient)
	}

	// Claiming the recorded run creates a job of this kiosk.
	claimed := env.expectJob(env.asKiosk(http.MethodPost, "runs/"+env.recordedRunID.String()+"/claim", map[string]any{
		"recipientPersonId": env.recipient.personID, "operatorPersonId": env.operator.personID,
	}), http.StatusCreated)
	if len(claimed.Runs) != 1 || claimed.Runs[0].Id != env.recordedRunID {
		t.Fatalf("claimed job: %+v", claimed)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM machine_jobs WHERE id=$1 AND created_by_device_id=$2`, 1,
		claimed.Id, env.kiosk.Device.ID)
	expectResponse(t, env.asKiosk(http.MethodPost, "runs/"+env.recordedRunID.String()+"/claim", map[string]any{
		"recipientPersonId": env.recipient.personID, "operatorPersonId": env.operator.personID,
	}), http.StatusConflict, "run_already_assigned")
	// Recorded runs are changed in the app, not on the kiosk.
	expectResponse(t, env.asKiosk(http.MethodDelete,
		fmt.Sprintf("jobs/%s/runs/%s?expectedVersion=%d", claimed.Id, env.recordedRunID, claimed.Runs[0].Version), nil),
		http.StatusConflict, "kiosk_run_recorded")

	response = env.asKiosk(http.MethodGet, "jobs", nil)
	assertStatus(t, response, http.StatusOK)
	decodeResponse(t, response, &list)
	if len(list.Jobs) != 2 || list.Jobs[0].Id != claimed.Id || list.Jobs[1].RunCount != 1 || len(list.ClaimableRuns) != 0 {
		t.Fatalf("jobs after claiming: %+v", list)
	}
}

func TestKioskStaffJobOperationsNeedTheUnlockOfTheKioskThatOwnsTheJob(t *testing.T) {
	env := newKioskJobsEnv(t)
	job := env.expectJob(env.asKiosk(http.MethodPost, "jobs", env.newJobBody("Bracket")), http.StatusCreated)
	runID := job.Runs[0].Id
	start := time.Now().UTC().Add(-time.Hour)
	runPath := fmt.Sprintf("jobs/%s/runs/%s", job.Id, runID)
	claim := map[string]any{"recipientPersonId": env.recipient.personID, "operatorPersonId": env.operator.personID}
	type operation struct {
		method, path string
		body         any
		jobScoped    bool
	}
	operations := []operation{
		{http.MethodGet, "jobs", nil, false},
		{http.MethodPost, "jobs", env.newJobBody("Other"), false},
		{http.MethodGet, "jobs/" + job.Id.String(), nil, true},
		{http.MethodPut, "jobs/" + job.Id.String(), map[string]any{
			"expectedVersion": job.Version, "title": "Taken over", "notes": nil,
			"recipientPersonId": env.recipient.personID, "operatorPersonId": env.operator.personID,
		}, true},
		{http.MethodPost, "jobs/" + job.Id.String() + "/runs", map[string]any{
			"expectedJobVersion": job.Version, "run": env.spoolRun(&start, 10, "successful", "1"),
		}, true},
		{http.MethodPut, runPath, map[string]any{
			"expectedVersion": job.Runs[0].Version, "run": env.spoolRun(&start, 10, "successful", "1"),
		}, true},
		{http.MethodDelete, fmt.Sprintf("%s?expectedVersion=%d", runPath, job.Runs[0].Version), nil, true},
		{http.MethodPost, "runs/" + env.recordedRunID.String() + "/claim", claim, false},
		{http.MethodGet, "people?purpose=recipient", nil, false},
		{http.MethodGet, "machines", nil, false},
		{http.MethodGet, "machines/" + env.machineID.String() + "/materials", nil, false},
	}

	sessionToken, csrfToken := insertTestSession(t, env.pool, env.admin)
	elevateMasterSessions(t, env.pool)
	staff := clientWithSession(t, env.server.URL, sessionToken, csrfToken)
	for _, op := range operations {
		name := op.method + " " + op.path
		// The kiosk's credential without its unlock.
		response := env.call(newCookieClient(t), env.kiosk.Token, op.method, op.path, op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "kiosk_staff_locked" {
			t.Errorf("%s without the unlock: %d", name, response.StatusCode)
		}
		// A staff session, even a master's, is not the kiosk.
		response = doJSONWithDevice(t, staff, op.method, env.server.URL+"/api/v1/terminal/staff/"+op.path, testOrigin,
			csrfToken, "", op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "unauthenticated" {
			t.Errorf("%s with a staff session: %d", name, response.StatusCode)
		}
		// The unlock of one kiosk with the credential of another.
		response = env.call(env.kioskClient, env.other.Token, op.method, op.path, op.body)
		if response.StatusCode != http.StatusUnauthorized || responseCode(t, response) != "kiosk_staff_locked" {
			t.Errorf("%s with another kiosk's credential: %d", name, response.StatusCode)
		}
		if op.jobScoped {
			// Another unlocked kiosk cannot reach this kiosk's job.
			response = env.call(env.otherCl, env.other.Token, op.method, op.path, op.body)
			if response.StatusCode != http.StatusNotFound {
				t.Errorf("%s on another kiosk's job: %d", name, response.StatusCode)
			}
			_ = response.Body.Close()
		}
	}
	// Nothing above changed the job or booked material.
	assertCount(t, env.pool, `SELECT count(*) FROM machine_runs WHERE job_id=$1 AND deleted_at IS NULL`, 1, job.Id)
	assertCount(t, env.pool, `SELECT count(*) FROM machine_jobs WHERE title='Taken over'`, 0)
	assertCount(t, env.pool, `SELECT count(*) FROM machine_runs WHERE id=$1 AND job_id IS NULL`, 1, env.recordedRunID)

	var list openapi.TerminalStaffJobList
	response := env.call(env.otherCl, env.other.Token, http.MethodGet, "jobs", nil)
	assertStatus(t, response, http.StatusOK)
	decodeResponse(t, response, &list)
	if len(list.Jobs) != 0 {
		t.Fatalf("another kiosk lists only its own jobs: %+v", list.Jobs)
	}

	// A job created in the app is not the kiosk's.
	appJob, err := env.logbook.CreateManualJob(env.ctx, env.principal, machinelogbook.JobInput{
		MachineID: env.machineID, StartsAt: start, EndsAt: start.Add(10 * time.Minute),
		Customer:         machinelogbook.PartyReference{Kind: machinelogbook.PartyPerson, ID: env.recipient.personID},
		OperatorPersonID: env.operator.personID,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.asKiosk(http.MethodGet, "jobs/"+appJob.ID.String(), nil), http.StatusNotFound, "not_found")

	// After twelve hours the kiosk's own job is out of reach and out of the list.
	if _, err = env.pool.Exec(env.ctx, `UPDATE machine_jobs SET created_at = now() - interval '13 hours' WHERE id=$1`,
		job.Id); err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.asKiosk(http.MethodGet, "jobs/"+job.Id.String(), nil), http.StatusNotFound, "not_found")
	response = env.asKiosk(http.MethodGet, "jobs", nil)
	assertStatus(t, response, http.StatusOK)
	decodeResponse(t, response, &list)
	if len(list.Jobs) != 0 {
		t.Fatalf("a job older than twelve hours is not listed: %+v", list.Jobs)
	}
	// Runs older than a day cannot be claimed.
	if _, err = env.pool.Exec(env.ctx, `UPDATE machine_runs SET started_at = now() - interval '25 hours',
		first_observed_at = now() - interval '25 hours' WHERE id=$1`, env.recordedRunID); err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.asKiosk(http.MethodPost, "runs/"+env.recordedRunID.String()+"/claim", claim),
		http.StatusNotFound, "not_found")
}

func TestKioskStaffJobServiceRefusesEveryOtherPrincipal(t *testing.T) {
	env := newKioskJobsEnv(t)
	// A master holds every permission, but the kiosk operations belong to a kiosk's staff area only.
	_, err := env.logbook.KioskJobs(env.ctx, env.principal)
	expectAppCode(t, err, "permission_denied")
	_, err = env.logbook.KioskPeople(env.ctx, env.principal, "", machinelogbook.KioskPersonRecipient)
	expectAppCode(t, err, "permission_denied")
	_, err = env.logbook.KioskCreateJob(env.ctx, env.principal, machinelogbook.KioskJobInput{}, nil)
	expectAppCode(t, err, "permission_denied")

	kiosk := authorization.KioskStaffPrincipal(authorization.ManagedDevice{ID: env.kiosk.Device.ID})
	if _, err = env.logbook.KioskJobs(env.ctx, kiosk); err != nil {
		t.Fatal(err)
	}
	// The kiosk principal holds no other logbook authority.
	err = env.logbook.DeleteJob(env.ctx, kiosk, ids.New(), machinelogbook.DeleteJobInput{ExpectedVersion: 1}, nil)
	expectAppCode(t, err, "permission_denied")
}

func decodeBytes(t *testing.T, data []byte, target any) {
	t.Helper()
	if err := json.Unmarshal(data, target); err != nil {
		t.Fatalf("decode %s: %v", data, err)
	}
}
