package integration_test

import (
	"path/filepath"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

// Migration 00194 gives the devices of renamed displays the current name and keeps device names unique.
func TestSignageDeviceNamesMigrationFreesOldNames(t *testing.T) {
	pool := emptySchemaPool(t)
	ctx := testContext(t)
	all, err := filepath.Glob(filepath.Join(filepath.Dir(orderedMigrationFiles(t)[0]), "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	var before []string
	var migration string
	for _, path := range all {
		if matched, _ := filepath.Match("*_signage_device_names.sql", filepath.Base(path)); matched {
			migration = path
			break
		}
		before = append(before, path)
	}
	applyMigrationFiles(t, pool, before)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	deviceType := ids.New()
	exec(`INSERT INTO device_types (id, name) VALUES ($1, 'Test type')`, deviceType)
	device := func(name string) uuid.UUID {
		id := ids.New()
		exec(`INSERT INTO managed_devices (id, name, device_type_id, token_digest)
			VALUES ($1, $2, $3, sha256(convert_to($2, 'UTF8')))`, id, name, deviceType)
		return id
	}
	display := func(deviceName, name string) (uuid.UUID, uuid.UUID) {
		deviceID, id := device(deviceName), ids.New()
		exec(`INSERT INTO signage_displays (id, managed_device_id, name, aspect_width, aspect_height)
			VALUES ($1, $2, $3, 16, 9)`, id, deviceID, name)
		return deviceID, id
	}
	tablet := device("Tablet")
	renamed, _ := display("Firefox", "Window")
	swapped, _ := display("Hall", "Firefox")
	clash, clashID := display("Old", "tablet")
	unchanged, _ := display("Same", "Same")

	applyMigrationFiles(t, pool, []string{migration})
	for id, want := range map[uuid.UUID]string{
		tablet: "Tablet", renamed: "Window", swapped: "Firefox", unchanged: "Same",
		clash: "tablet (" + clashID.String() + ")",
	} {
		var got string
		if err := pool.QueryRow(ctx, `SELECT name FROM managed_devices WHERE id = $1`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("device name = %q, want %q", got, want)
		}
	}
}
