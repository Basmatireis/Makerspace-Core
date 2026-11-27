package authorization

import (
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func TestKioskStaffPrincipalHoldsExactlyTheKioskStaffPermissions(t *testing.T) {
	device := ManagedDevice{ID: ids.New(), Name: "Entrance tablet"}
	principal := KioskStaffPrincipal(device)
	if !principal.KioskStaff || principal.Device == nil || principal.Device.ID != device.ID {
		t.Fatal("the kiosk staff principal must be the device")
	}
	if principal.Master || principal.AccountID != uuid.Nil || principal.PersonID != uuid.Nil {
		t.Fatal("the kiosk staff principal must not be a person, an account or master")
	}
	allowed := map[Permission]bool{}
	for _, permission := range KioskStaffPermissions() {
		if !Known(permission) {
			t.Errorf("kiosk staff permission %s is not registered", permission)
		}
		allowed[permission] = true
	}
	for _, permission := range Registry() {
		if principal.Has(permission) != allowed[permission] {
			t.Errorf("kiosk staff principal Has(%s)=%v", permission, principal.Has(permission))
		}
	}
}
