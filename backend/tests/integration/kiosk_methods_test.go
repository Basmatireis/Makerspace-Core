package integration_test

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// methodVerifier accepts every credential, answers with the method it was asked to verify and records each check, so
// the tests can tell that a refused method never reached credential verification.
type methodVerifier struct {
	identity auth.VerifiedIdentity
	checked  *[]string
}

func (v methodVerifier) verified(method string) (auth.VerifiedIdentity, error) {
	*v.checked = append(*v.checked, method)
	identity := v.identity
	identity.Method = method
	return identity, nil
}

func (v methodVerifier) VerifyPasswordForAttendance(context.Context, string, string, string) (auth.VerifiedIdentity, error) {
	return v.verified("password")
}

func (v methodVerifier) VerifyPINForAttendance(context.Context, string, string, string) (auth.VerifiedIdentity, error) {
	return v.verified("pin")
}

func (v methodVerifier) VerifyEmailCodeForAttendance(context.Context, string, string, string) (auth.VerifiedIdentity, error) {
	return v.verified("email_code")
}

func (v methodVerifier) RequestCheckInEmailCode(context.Context, string, auth.CheckInCodeRequest, *uuid.UUID) error {
	*v.checked = append(*v.checked, "request_email_code")
	return nil
}

func (methodVerifier) ConsumeVerifiedTx(context.Context, pgx.Tx, auth.VerifiedIdentity) error {
	return nil
}

func TestKioskChecksInOnlyByEmailCodeAndOutOnlyByTap(t *testing.T) {
	f := newCheckInFixture(t, "not_required")
	ctx := testContext(t)
	var checked []string
	service := attendance.NewService(f.pool, methodVerifier{
		identity: auth.VerifiedIdentity{
			AccountID: f.visitor.accountID, PersonID: f.visitor.personID, Assurance: authorization.AssuranceLow,
		},
		checked: &checked,
	}, f.labRules, nil)
	none := attendance.LabRulesChoice{}

	// Check-in with a PIN is refused before the PIN is checked; the emailed code checks in.
	if _, err := service.PINCheckIn(ctx, f.device, "kiosk.visitor", "123456", "t", none, nil); !apperror.IsCode(
		err, "attendance_method_not_allowed",
	) || len(checked) != 0 {
		t.Fatalf("PIN check-in: err=%v, checked=%v", err, checked)
	}
	result, err := service.EmailCodeCheckIn(ctx, f.device, "kiosk-visitor@example.test", "123456", "t", none, nil)
	if err != nil || result.Visit == nil {
		t.Fatalf("email code check-in = %+v, %v", result, err)
	}
	if err = service.RequestEmailCode(ctx, f.device, "kiosk-visitor@example.test", nil); err != nil {
		t.Fatalf("email code request: %v", err)
	}

	// Check-out is a tap on the name: no credential is asked for.
	checked = nil
	visit, err := service.PublicCheckOut(ctx, f.device, result.Visit.ID, nil)
	if err != nil || visit.CheckOutMethod == nil || *visit.CheckOutMethod != "public_tap" || len(checked) != 0 {
		t.Fatalf("tap check-out = %+v, %v, checked=%v", visit, err, checked)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM visits WHERE person_id=$1 AND status='checked_in'`, 0, f.visitor.personID)
}

func TestDeviceSettingsCheckInByEmailCodeAndOutByTap(t *testing.T) {
	e := newCheckoutEnv(t, true)
	device := e.device.Device
	// Whatever methods a caller names, the kiosk checks in by emailed code and out by a tap only.
	updated, err := e.devices.UpdateConfigured(e.ctx, e.principal, device.ID, device.Name, device.DeviceTypeID, nil,
		manageddevices.DeviceSettings{
			SessionPolicyID: device.SessionPolicyID, KioskEnabled: true,
			AllowedApplicationModes: []manageddevices.ApplicationMode{"visitor_terminal"},
			CheckInMethods:          []manageddevices.KioskMethod{"password", "pin"},
			CheckOutMethods:         manageddevices.AllKioskMethods, AllowTapCheckout: false, KioskResetSeconds: 60,
		}, device.Version, nil)
	if err != nil || !slices.Equal(updated.CheckInMethods, manageddevices.CheckInKioskMethods) ||
		len(updated.CheckOutMethods) != 0 || !updated.AllowTapCheckout {
		t.Fatalf("updated = %+v, %v", updated, err)
	}
	kiosk, err := e.attendance.KioskContext(e.ctx, e.deviceContext(e.device))
	if err != nil || !slices.Equal(kiosk.CheckInMethods, manageddevices.CheckInKioskMethods) ||
		len(kiosk.CheckOutMethods) != 0 || !kiosk.AllowTapCheckout {
		t.Fatalf("kiosk = %+v, %v", kiosk, err)
	}
	// The database refuses any other way to check in or out as well.
	for _, statement := range []string{
		`UPDATE managed_devices SET allow_tap_checkout=false WHERE id=$1`,
		`UPDATE managed_devices SET check_out_methods=ARRAY['email_code'] WHERE id=$1`,
		`UPDATE managed_devices SET check_in_methods=ARRAY['email_code','password'] WHERE id=$1`,
	} {
		_, err = e.pool.Exec(e.ctx, statement, device.ID)
		expectPostgresCode(t, err, "23514")
	}
}

// TestKioskMethodsMigrationKeepsWhatTheAssuranceAccepted checks 00133: the assurance levels become the method sets
// they accepted, and Down turns the sets back into levels.
func TestKioskMethodsMigrationKeepsWhatTheAssuranceAccepted(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	const name = "00133_kiosk_methods_tap_surveys.sql"
	var before []string
	var migration string
	for _, path := range allMigrationFiles(t) {
		switch {
		case filepath.Base(path) < "00133_":
			before = append(before, path)
		case filepath.Base(path) == name:
			migration = path
		}
	}
	if migration == "" {
		t.Fatal(name + " is missing")
	}
	applyMigrationFiles(t, pool, before)
	deviceType := ids.New()
	if _, err := pool.Exec(ctx, `INSERT INTO device_types(id,name) VALUES($1,'Tablet')`, deviceType); err != nil {
		t.Fatal(err)
	}
	devices := map[string]uuid.UUID{}
	for i, levels := range [][2]string{{"low", "low"}, {"normal", "low"}, {"strong", "normal"}} {
		id := ids.New()
		devices[levels[0]+"/"+levels[1]] = id
		if _, err := pool.Exec(ctx, `INSERT INTO managed_devices(id,name,device_type_id,token_digest,check_in_assurance,
			check_out_assurance) VALUES($1,$2,$3,$4,$5,$6)`, id, "Tablet "+levels[0], deviceType,
			bytes.Repeat([]byte{byte(i + 1)}, 32), levels[0], levels[1]); err != nil {
			t.Fatal(err)
		}
	}
	content, err := os.ReadFile(migration)
	if err != nil {
		t.Fatal(err)
	}
	up, down, found := strings.Cut(string(content), "-- +goose Down")
	if !found {
		t.Fatal(name + " has no Down section")
	}
	if _, err = pool.Exec(ctx, up); err != nil {
		t.Fatal(err)
	}
	want := map[string][2]string{
		"low/low":       {"{email_code,pin,password}", "{email_code,pin,password}"},
		"normal/low":    {"{email_code,password}", "{email_code,pin,password}"},
		"strong/normal": {"{password}", "{email_code,password}"},
	}
	for key, id := range devices {
		var checkIn, checkOut string
		if err = pool.QueryRow(ctx, `SELECT check_in_methods::text, check_out_methods::text FROM managed_devices WHERE id=$1`,
			id).Scan(&checkIn, &checkOut); err != nil {
			t.Fatal(err)
		}
		if checkIn != want[key][0] || checkOut != want[key][1] {
			t.Fatalf("%s became %s / %s", key, checkIn, checkOut)
		}
	}
	if _, err = pool.Exec(ctx, down); err != nil {
		t.Fatal(err)
	}
	var levels string
	if err = pool.QueryRow(ctx, `SELECT check_in_assurance || '/' || check_out_assurance FROM managed_devices WHERE id=$1`,
		devices["normal/low"]).Scan(&levels); err != nil || levels != "normal/low" {
		t.Fatalf("down = %q, %v", levels, err)
	}
}
