package integration_test

import (
	"bytes"
	"net/http"
	"net/url"
	"path"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles"
	"github.com/google/uuid"
)

type visitFilesEnv struct {
	*kioskStaffEnv
	url    string
	client *http.Client
	kiosk  manageddevices.ProvisionedDevice
}

func newVisitFilesEnv(t *testing.T) *visitFilesEnv {
	t.Helper()
	env := &visitFilesEnv{kioskStaffEnv: newKioskStaffEnv(t), client: newCookieClient(t)}
	server := env.server()
	t.Cleanup(server.Close)
	env.url = server.URL
	env.kiosk = env.createKiosk("Upload tablet")
	if err := env.configureUploads(env.kiosk.Device.ID, uploadSettings(true)); err != nil {
		t.Fatal(err)
	}
	return env
}

func uploadSettings(enabled bool) manageddevices.VisitorUploadSettings {
	return manageddevices.VisitorUploadSettings{
		Enabled: enabled, MaxFileBytes: manageddevices.DefaultUploadFileBytes,
		MaxFilesPerVisit: manageddevices.DefaultUploadFilesPerVisit, AllowedExtensions: manageddevices.DefaultUploadExtensions,
	}
}

// configureUploads applies visitor upload settings (and tap check-out) to a kiosk as the administrator.
func (env *visitFilesEnv) configureUploads(deviceID uuid.UUID, uploads manageddevices.VisitorUploadSettings) error {
	env.t.Helper()
	var version int64
	var name string
	if err := env.pool.QueryRow(env.ctx, `SELECT version, name FROM managed_devices WHERE id=$1`, deviceID).
		Scan(&version, &name); err != nil {
		env.t.Fatal(err)
	}
	settings := env.kioskSettings()
	settings.AllowTapCheckout = true
	settings.VisitorUploads = &uploads
	_, err := env.devices.UpdateConfigured(env.ctx, env.principal, deviceID, name, env.typeID, nil, settings, version, nil)
	return err
}

func (env *visitFilesEnv) checkIn(account seededAccount) uuid.UUID {
	env.t.Helper()
	visitID := ids.New()
	if _, err := env.pool.Exec(env.ctx, `
		INSERT INTO visits (id, person_id, checked_in_at, check_in_device_id, check_in_method, check_in_assurance,
		  admission_decision, checked_in_by_account_id)
		VALUES ($1, $2, now() - interval '1 minute', $3, 'password', 'normal', 'admitted', $4)`,
		visitID, account.personID, env.kiosk.Device.ID, account.accountID); err != nil {
		env.t.Fatal(err)
	}
	return visitID
}

func (env *visitFilesEnv) createLink(deviceToken string, visitID uuid.UUID) *http.Response {
	env.t.Helper()
	return doJSONWithDevice(env.t, env.client, http.MethodPost,
		env.url+"/api/v1/terminal/presence/"+visitID.String()+"/upload-links", testOrigin, "", deviceToken, nil)
}

// linkToken creates a link at the env's kiosk and returns its token.
func (env *visitFilesEnv) linkToken(visitID uuid.UUID) string {
	env.t.Helper()
	response := env.createLink(env.kiosk.Token, visitID)
	assertStatus(env.t, response, http.StatusCreated)
	var link openapi.VisitUploadLink
	decodeResponse(env.t, response, &link)
	if !strings.HasPrefix(link.Url, testOrigin+visitfiles.PhonePath) {
		env.t.Fatalf("link URL %q", link.Url)
	}
	return path.Base(link.Url)
}

func (env *visitFilesEnv) upload(token, name string, size int) *http.Response {
	env.t.Helper()
	request, err := http.NewRequestWithContext(testContext(env.t), http.MethodPost,
		env.url+"/api/v1/public/visit-uploads/"+token+"/files", bytes.NewReader(bytes.Repeat([]byte("x"), size)))
	if err != nil {
		env.t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/octet-stream")
	request.Header.Set("Origin", testOrigin)
	request.Header.Set("X-File-Name", url.PathEscape(name))
	response, err := env.client.Do(request)
	if err != nil {
		env.t.Fatal(err)
	}
	return response
}

func (env *visitFilesEnv) uploaded(token, name string) openapi.PublicVisitUploadFile {
	env.t.Helper()
	response := env.upload(token, name, 1024)
	assertStatus(env.t, response, http.StatusCreated)
	var file openapi.PublicVisitUploadFile
	decodeResponse(env.t, response, &file)
	return file
}

func (env *visitFilesEnv) get(path, deviceToken string) *http.Response {
	env.t.Helper()
	return doJSONWithDevice(env.t, env.client, http.MethodGet, env.url+"/api/v1"+path, "", "", deviceToken, nil)
}

func TestVisitorUploadSettingsBelongToAKiosk(t *testing.T) {
	env := newVisitFilesEnv(t)
	staffDevice, err := env.devices.Create(env.ctx, env.principal, "Office laptop", env.typeID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var version int64
	if err = env.pool.QueryRow(env.ctx, `SELECT version FROM managed_devices WHERE id=$1`, staffDevice.Device.ID).
		Scan(&version); err != nil {
		t.Fatal(err)
	}
	uploads := uploadSettings(true)
	_, err = env.devices.UpdateConfigured(env.ctx, env.principal, staffDevice.Device.ID, "Office laptop", env.typeID, nil,
		manageddevices.DeviceSettings{
			AllowedApplicationModes: []manageddevices.ApplicationMode{manageddevices.ModeStaffUI},
			CheckInMethods:          manageddevices.AllKioskMethods, CheckOutMethods: manageddevices.AllKioskMethods,
			VisitorUploads: &uploads,
		}, version, nil)
	expectAppCode(t, err, "visitor_uploads_require_kiosk")

	tooLarge := uploadSettings(true)
	tooLarge.MaxFileBytes = manageddevices.MaxUploadFileBytes + 1
	expectAppCode(t, env.configureUploads(env.kiosk.Device.ID, tooLarge), "validation_failed")
	badExtension := uploadSettings(true)
	badExtension.AllowedExtensions = []string{".stl"}
	expectAppCode(t, env.configureUploads(env.kiosk.Device.ID, badExtension), "validation_failed")

	visitor := seedAccount(t, env.pool, "upload-settings-visitor", false)
	unprivileged := authorization.Principal{AccountID: visitor.accountID, PersonID: visitor.personID}
	settings := env.kioskSettings()
	settings.VisitorUploads = &uploads
	_, err = env.devices.UpdateConfigured(env.ctx, unprivileged, env.kiosk.Device.ID, "Upload tablet", env.typeID, nil,
		settings, 1, nil)
	expectAppCode(t, err, "permission_denied")

	response := env.get("/terminal/context", env.kiosk.Token)
	assertStatus(t, response, http.StatusOK)
	var context openapi.TerminalContext
	decodeResponse(t, response, &context)
	if !context.VisitorUploadsEnabled {
		t.Fatal("the kiosk context must say that uploads are on")
	}
}

func TestKioskUploadLinkNeedsAKioskWithUploadsAndAnOpenVisit(t *testing.T) {
	env := newVisitFilesEnv(t)
	person := seedAccount(t, env.pool, "upload-link-person", false)
	visitID := env.checkIn(person)

	// A kiosk without visitor uploads and a device that is not a kiosk are refused.
	plain := env.createKiosk("Plain tablet")
	expectResponse(t, env.createLink(plain.Token, visitID), http.StatusForbidden, "visitor_uploads_disabled")
	laptop, err := env.devices.Create(env.ctx, env.principal, "Office laptop", env.typeID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	response := env.createLink(laptop.Token, visitID)
	if response.StatusCode != http.StatusForbidden {
		t.Fatalf("a device that is not a kiosk: status=%d", response.StatusCode)
	}
	_ = response.Body.Close()
	expectResponse(t, env.createLink(env.kiosk.Token, ids.New()), http.StatusNotFound, "not_found")

	token := env.linkToken(visitID)
	assertCount(t, env.pool, `SELECT count(*) FROM visit_upload_links WHERE visit_id=$1
		AND token_digest = sha256(convert_to($2, 'UTF8'))`, 1, visitID, token)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='visit_upload_link.created'
		AND actor_type='device' AND actor_device_id=$1`, 1, env.kiosk.Device.ID)

	// The phone sees the short name only.
	response = env.get("/public/visit-uploads/"+token, "")
	assertStatus(t, response, http.StatusOK)
	var info openapi.PublicVisitUpload
	decodeResponse(t, response, &info)
	if info.DisplayName != "Test P." || info.FileCount != 0 || info.Limits.MaxFiles != 10 {
		t.Fatalf("link info %+v", info)
	}

	// A visit that ended (check-out deletes it) refuses a new link, and its links end with it.
	if _, err = env.pool.Exec(env.ctx, `DELETE FROM visits WHERE id=$1`, visitID); err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.createLink(env.kiosk.Token, visitID), http.StatusNotFound, "not_found")
	expectResponse(t, env.get("/public/visit-uploads/"+token, ""), http.StatusNotFound, "upload_link_invalid")
}

func TestPublicUploadLinkEnforcesTheKioskLimits(t *testing.T) {
	env := newVisitFilesEnv(t)
	settings := uploadSettings(true)
	settings.MaxFileBytes = manageddevices.MinUploadFileBytes
	settings.MaxFilesPerVisit = 2
	if err := env.configureUploads(env.kiosk.Device.ID, settings); err != nil {
		t.Fatal(err)
	}
	person := seedAccount(t, env.pool, "upload-limits-person", false)
	visitID := env.checkIn(person)
	token := env.linkToken(visitID)

	expectResponse(t, env.upload(token, "virus.exe", 10), http.StatusUnprocessableEntity, "visit_file_type_not_allowed")
	expectResponse(t, env.upload(token, "huge.stl", int(manageddevices.MinUploadFileBytes)+1),
		http.StatusRequestEntityTooLarge, "visit_file_too_large")
	expectResponse(t, env.upload("AAAAAAAAAAAAAAAAAAAAAA", "part.stl", 10), http.StatusNotFound, "upload_link_invalid")
	assertCount(t, env.pool, `SELECT count(*) FROM visit_files WHERE visit_id=$1`, 0, visitID)

	first := env.uploaded(token, "part.STL")
	if first.FileName != "part.STL" || first.SizeBytes != 1024 {
		t.Fatalf("uploaded %+v", first)
	}
	env.uploaded(token, "drawing.pdf")
	expectResponse(t, env.upload(token, "third.png", 10), http.StatusConflict, "visit_file_limit_reached")
	assertCount(t, env.pool, `SELECT count(*) FROM files f JOIN visit_files vf ON vf.file_id=f.id
		WHERE vf.visit_id=$1 AND f.content_type IN ('model/stl', 'application/pdf')`, 2, visitID)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='visit_file.uploaded' AND actor_type='unknown'
		AND actor_account_id IS NULL AND resource_id=$1`, 1, first.Id)
	// One batch of uploads raises the notification once.
	assertCount(t, env.pool, `SELECT count(*) FROM visits WHERE id=$1 AND files_notified_at IS NOT NULL`, 1, visitID)

	// The phone lists what came through its link only.
	other := env.linkToken(visitID)
	response := env.get("/public/visit-uploads/"+other+"/files", "")
	assertStatus(t, response, http.StatusOK)
	var list openapi.PublicVisitUploadFileList
	decodeResponse(t, response, &list)
	if len(list.Items) != 0 {
		t.Fatalf("another link lists %d files", len(list.Items))
	}

	// An expired link takes nothing.
	if _, err := env.pool.Exec(env.ctx, `UPDATE visit_upload_links SET created_at=now() - interval '20 minutes',
		expires_at=now() - interval '5 minutes' WHERE visit_id=$1`, visitID); err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.upload(token, "late.stl", 10), http.StatusNotFound, "upload_link_invalid")
	expectResponse(t, env.get("/public/visit-uploads/"+token+"/files", ""), http.StatusNotFound, "upload_link_invalid")
}

// screenLink creates a link at the env's kiosk and returns its token and ID, as the upload screen keeps them.
func (env *visitFilesEnv) screenLink(visitID uuid.UUID) (string, uuid.UUID) {
	env.t.Helper()
	response := env.createLink(env.kiosk.Token, visitID)
	assertStatus(env.t, response, http.StatusCreated)
	var link openapi.VisitUploadLink
	decodeResponse(env.t, response, &link)
	return path.Base(link.Url), link.Id
}

func linkQuery(linkIDs ...uuid.UUID) string {
	values := url.Values{}
	for _, id := range linkIDs {
		values.Add("linkId", id.String())
	}
	return "?" + values.Encode()
}

// The kiosk lists and removes only the files of the links its open upload screen created, so tapping somebody's name
// later reveals none of their files.
func TestKioskListsAndRemovesOnlyTheFilesOfTheLinksOnScreen(t *testing.T) {
	env := newVisitFilesEnv(t)
	person := seedAccount(t, env.pool, "upload-kiosk-person", false)
	visitID := env.checkIn(person)
	firstToken, firstLink := env.screenLink(visitID)
	file := env.uploaded(firstToken, "bracket.3mf")
	filesPath := "/terminal/presence/" + visitID.String() + "/files"
	list := func(token string, linkIDs ...uuid.UUID) []openapi.TerminalVisitFile {
		t.Helper()
		response := env.get(filesPath+linkQuery(linkIDs...), token)
		assertStatus(t, response, http.StatusOK)
		var result openapi.TerminalVisitFileList
		decodeResponse(t, response, &result)
		return result.Items
	}
	remove := func(token string, linkIDs ...uuid.UUID) *http.Response {
		return doJSONWithDevice(t, env.client, http.MethodDelete,
			env.url+"/api/v1"+filesPath+"/"+file.Id.String()+linkQuery(linkIDs...), testOrigin, "", token, nil)
	}

	// The screen that created the link sees the file.
	if items := list(env.kiosk.Token, firstLink); len(items) != 1 || items[0].FileName != "bracket.3mf" ||
		items[0].Source != openapi.Phone {
		t.Fatalf("kiosk list %+v", items)
	}
	// Without links the request does not match the contract; more than 20 are refused too.
	expectResponse(t, env.get(filesPath, env.kiosk.Token), http.StatusBadRequest, "invalid_request")
	many := make([]uuid.UUID, visitfiles.MaxScreenLinks+1)
	for i := range many {
		many[i] = ids.New()
	}
	response := env.get(filesPath+linkQuery(many...), env.kiosk.Token)
	if response.StatusCode != http.StatusBadRequest && response.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("21 links: status=%d", response.StatusCode)
	}
	_ = response.Body.Close()

	// A later screen for the same person (somebody tapping the name again) has a new link and sees nothing.
	_, secondLink := env.screenLink(visitID)
	if items := list(env.kiosk.Token, secondLink); len(items) != 0 {
		t.Fatalf("a new screen lists %d earlier files", len(items))
	}
	expectResponse(t, remove(env.kiosk.Token, secondLink), http.StatusNotFound, "not_found")
	// An unknown link and a link of another visit show nothing either.
	if items := list(env.kiosk.Token, ids.New()); len(items) != 0 {
		t.Fatalf("an unknown link lists %d files", len(items))
	}
	other := seedAccount(t, env.pool, "upload-kiosk-other", false)
	otherVisit := env.checkIn(other)
	response = env.get("/terminal/presence/"+otherVisit.String()+"/files"+linkQuery(firstLink), env.kiosk.Token)
	assertStatus(t, response, http.StatusOK)
	var otherList openapi.TerminalVisitFileList
	decodeResponse(t, response, &otherList)
	if len(otherList.Items) != 0 {
		t.Fatalf("another visit lists %d files through a foreign link", len(otherList.Items))
	}

	// Another kiosk cannot use this kiosk's link.
	second := env.createKiosk("Second tablet")
	if err := env.configureUploads(second.Device.ID, uploadSettings(true)); err != nil {
		t.Fatal(err)
	}
	if items := list(second.Token, firstLink); len(items) != 0 {
		t.Fatalf("another kiosk lists %d files", len(items))
	}
	expectResponse(t, remove(second.Token, firstLink), http.StatusNotFound, "not_found")
	// Switching uploads off refuses the kiosk operations.
	if err := env.configureUploads(second.Device.ID, uploadSettings(false)); err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.get(filesPath+linkQuery(firstLink), second.Token), http.StatusForbidden,
		"visitor_uploads_disabled")

	// A renewed code keeps the files of the codes it replaced on the same screen, also after they expired.
	if _, err := env.pool.Exec(env.ctx, `UPDATE visit_upload_links SET created_at=now() - interval '20 minutes',
		expires_at=now() - interval '5 minutes' WHERE id=$1`, firstLink); err != nil {
		t.Fatal(err)
	}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = visitfiles.NewService(env.pool, files.NewService(env.pool, store), nil).Maintain(env.ctx); err != nil {
		t.Fatal(err)
	}
	if items := list(env.kiosk.Token, firstLink, secondLink); len(items) != 1 {
		t.Fatalf("the screen's renewed codes list %d files", len(items))
	}

	response = remove(env.kiosk.Token, secondLink, firstLink)
	assertStatus(t, response, http.StatusNoContent)
	_ = response.Body.Close()
	assertCount(t, env.pool, `SELECT count(*) FROM visit_files WHERE visit_id=$1`, 0, visitID)
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='visit_file.removed' AND actor_device_id=$1
		AND resource_id=$2`, 1, env.kiosk.Device.ID, file.Id)
}

// Expired upload links are kept for the upload screen for a while, then the maintenance job removes them; it also
// removes ended kiosk staff unlocks.
func TestVisitFilesMaintenanceRemovesOldLinksAndEndedStaffUnlocks(t *testing.T) {
	env := newVisitFilesEnv(t)
	person := seedAccount(t, env.pool, "upload-maintenance-person", false)
	visitID := env.checkIn(person)
	token, link := env.screenLink(visitID)
	file := env.uploaded(token, "old.stl")
	if _, err := env.pool.Exec(env.ctx, `UPDATE visit_upload_links SET created_at=now() - interval '13 hours',
		expires_at=now() - interval '13 hours' + interval '15 minutes' WHERE id=$1`, link); err != nil {
		t.Fatal(err)
	}
	_, fresh := env.screenLink(visitID)

	env.enableStaffTools(env.kiosk.Device.ID)
	env.staffMember("visit-files-staff", kioskStaffPIN)
	unlock, err := env.devices.UnlockStaff(env.ctx, env.deviceContext(env.kiosk.Token), kioskStaffPIN, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = env.pool.Exec(env.ctx, `UPDATE kiosk_staff_unlocks SET expires_at=now() - interval '1 hour'
		WHERE token_digest=$1`, security.DigestToken(unlock.Token)); err != nil {
		t.Fatal(err)
	}

	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	result, err := visitfiles.NewService(env.pool, files.NewService(env.pool, store), nil).Maintain(env.ctx)
	if err != nil {
		t.Fatal(err)
	}
	if result.ExpiredLinks != 1 {
		t.Fatalf("maintenance %+v", result)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visit_upload_links WHERE id=$1`, 0, link)
	assertCount(t, env.pool, `SELECT count(*) FROM visit_upload_links WHERE id=$1`, 1, fresh)
	// The file stays with the visit for the staff.
	assertCount(t, env.pool, `SELECT count(*) FROM visit_files WHERE id=$1 AND upload_link_id IS NULL`, 1, file.Id)

	removed, err := env.devices.DeleteExpiredStaffUnlocks(env.ctx)
	if err != nil {
		t.Fatal(err)
	}
	if removed != 1 {
		t.Fatalf("removed %d ended unlocks", removed)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM kiosk_staff_unlocks WHERE managed_device_id=$1`, 0, env.kiosk.Device.ID)
}

func TestVisitFileDownloadNeedsVisitFilesRead(t *testing.T) {
	env := newVisitFilesEnv(t)
	person := seedAccount(t, env.pool, "upload-download-person", false)
	visitID := env.checkIn(person)
	file := env.uploaded(env.linkToken(visitID), "plate.gcode")

	sessionFor := func(suffix, systemKey string) *http.Client {
		account := seedAccount(t, env.pool, suffix, false)
		if _, err := env.pool.Exec(env.ctx, `UPDATE person_roles SET role_id=(SELECT id FROM roles WHERE system_key=$2)
			WHERE person_id=$1 AND role_id=(SELECT id FROM roles WHERE system_key='visitor')`,
			account.personID, systemKey); err != nil {
			t.Fatal(err)
		}
		sessionToken, csrfToken := insertTestSession(t, env.pool, account)
		return clientWithSession(t, env.url, sessionToken, csrfToken)
	}
	supervisor := sessionFor("upload-supervisor", "supervisor")
	trainee := sessionFor("upload-trainee", "trainee")
	download := env.url + "/api/v1/visit-files/" + file.Id.String() + "/content"

	expectResponse(t, doJSONWithDevice(t, trainee, http.MethodGet, download, "", "", "", nil),
		http.StatusForbidden, "permission_denied")
	expectResponse(t, doJSONWithDevice(t, trainee, http.MethodGet, env.url+"/api/v1/visit-files", "", "", "", nil),
		http.StatusForbidden, "permission_denied")

	response := doJSONWithDevice(t, supervisor, http.MethodGet, env.url+"/api/v1/visit-files", "", "", "", nil)
	assertStatus(t, response, http.StatusOK)
	var list openapi.VisitFileList
	decodeResponse(t, response, &list)
	if len(list.Items) != 1 || list.Items[0].VisitId != visitID || list.Items[0].FileName != "plate.gcode" {
		t.Fatalf("staff list %+v", list.Items)
	}
	response = doJSONWithDevice(t, supervisor, http.MethodGet, download, "", "", "", nil)
	assertStatus(t, response, http.StatusOK)
	defer func() { _ = response.Body.Close() }()
	if got := response.Header.Get("Content-Disposition"); !strings.HasPrefix(got, "attachment") {
		t.Fatalf("Content-Disposition=%q", got)
	}
	if response.Header.Get("X-Content-Type-Options") != "nosniff" || response.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("download headers %v", response.Header)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM audit_events WHERE action='visit_file.downloaded'
		AND actor_type='user' AND resource_id=$1 AND metadata::text NOT LIKE '%plate%'`, 1, file.Id)
}

func TestVisitFilesGoWithEveryCheckOutAndVoid(t *testing.T) {
	env := newVisitFilesEnv(t)
	verifier := identityVerifier{people: map[string]seededAccount{}}
	service := attendance.NewService(env.pool, verifier, nil, nil)
	device := manageddevices.DeviceContext{ID: env.kiosk.Device.ID}

	keyOf := func(fileID uuid.UUID) string {
		t.Helper()
		var key string
		if err := env.pool.QueryRow(env.ctx, `SELECT f.storage_key FROM files f JOIN visit_files vf ON vf.file_id=f.id
			WHERE vf.id=$1`, fileID).Scan(&key); err != nil {
			t.Fatal(err)
		}
		return key
	}
	// expectGone checks that the file row, its link and the visit are gone and the blob is queued for deletion.
	expectGone := func(visitID uuid.UUID, fileID uuid.UUID, key string) {
		t.Helper()
		assertCount(t, env.pool, `SELECT count(*) FROM visit_files WHERE id=$1`, 0, fileID)
		assertCount(t, env.pool, `SELECT count(*) FROM files WHERE storage_key=$1`, 0, key)
		assertCount(t, env.pool, `SELECT count(*) FROM file_blob_deletions WHERE storage_key=$1`, 1, key)
		assertCount(t, env.pool, `SELECT count(*) FROM visit_upload_links WHERE visit_id=$1`, 0, visitID)
		assertCount(t, env.pool, `SELECT count(*) FROM visits WHERE id=$1`, 0, visitID)
	}

	self := seedAccount(t, env.pool, "upload-self", false)
	verifier.people["upload-self@example.test"] = self
	selfVisit := env.checkIn(self)
	selfFile := env.uploaded(env.linkToken(selfVisit), "a.stl")
	selfKey := keyOf(selfFile.Id)
	if _, err := service.PasswordCheckOut(env.ctx, device, "upload-self@example.test", "secret", "test", nil); err != nil {
		t.Fatal(err)
	}
	expectGone(selfVisit, selfFile.Id, selfKey)

	tapped := seedAccount(t, env.pool, "upload-tap", false)
	tapVisit := env.checkIn(tapped)
	tapFile := env.uploaded(env.linkToken(tapVisit), "b.stl")
	tapKey := keyOf(tapFile.Id)
	response := doJSONWithDevice(t, env.client, http.MethodPost,
		env.url+"/api/v1/terminal/presence/"+tapVisit.String()+"/check-out", testOrigin, "", env.kiosk.Token, nil)
	assertStatus(t, response, http.StatusOK)
	_ = response.Body.Close()
	expectGone(tapVisit, tapFile.Id, tapKey)

	supervised := seedAccount(t, env.pool, "upload-supervised", false)
	supervisedVisit := env.checkIn(supervised)
	supervisedFile := env.uploaded(env.linkToken(supervisedVisit), "c.stl")
	supervisedKey := keyOf(supervisedFile.Id)
	staff := env.principal
	staff.Assurance = authorization.AssuranceNormal
	if _, err := service.SupervisedCheckOut(env.ctx, staff, supervisedVisit, nil); err != nil {
		t.Fatal(err)
	}
	expectGone(supervisedVisit, supervisedFile.Id, supervisedKey)

	voided := seedAccount(t, env.pool, "upload-void", false)
	voidVisit := env.checkIn(voided)
	voidFile := env.uploaded(env.linkToken(voidVisit), "d.stl")
	voidKey := keyOf(voidFile.Id)
	if _, err := service.Void(env.ctx, env.principal, voidVisit, 1, "Wrong person", nil); err != nil {
		t.Fatal(err)
	}
	expectGone(voidVisit, voidFile.Id, voidKey)

	// A visit removed without a check-out leaves its files to the maintenance loop.
	orphan := seedAccount(t, env.pool, "upload-orphan", false)
	orphanVisit := env.checkIn(orphan)
	orphanFile := env.uploaded(env.linkToken(orphanVisit), "e.stl")
	orphanKey := keyOf(orphanFile.Id)
	if _, err := env.pool.Exec(env.ctx, `DELETE FROM visits WHERE id=$1`, orphanVisit); err != nil {
		t.Fatal(err)
	}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	maintenance := visitfiles.NewService(env.pool, files.NewService(env.pool, store), nil)
	result, err := maintenance.Maintain(env.ctx)
	if err != nil {
		t.Fatal(err)
	}
	if result.OrphanedFiles < 1 {
		t.Fatalf("maintenance %+v", result)
	}
	assertCount(t, env.pool, `SELECT count(*) FROM visit_files WHERE id=$1`, 0, orphanFile.Id)
	assertCount(t, env.pool, `SELECT count(*) FROM file_blob_deletions WHERE storage_key=$1`, 1, orphanKey)
}
