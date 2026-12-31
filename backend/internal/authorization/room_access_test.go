package authorization

import (
	"context"
	"slices"
	"strings"
	"testing"

	authorizationdb "github.com/Basmatireis/Makerspace-Core/backend/internal/authorization/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// Which rights survive without room access is an authorization decision: reading does, and of the rest only these.
func TestOnlyReadingSignupsAndTheOwnAccountAreKeptWithoutRoomAccess(t *testing.T) {
	changing := []Permission{
		WebSignIn, OpenDaysSignup, EventsSignup, ConfigurationExport,
		PeopleUpdateSelf, PeopleProfileImageUpdateSelf, PeopleProfileImageRemoveSelf,
		AccountsPasswordEnrollSelf, AccountsPasswordRemoveSelf, AccountsEmailCodeManageSelf,
		OIDCLinkSelf, OIDCUnlinkSelf,
	}
	for _, permission := range Registry() {
		reads := slices.ContainsFunc(strings.Split(string(permission), "."), func(part string) bool {
			return part == "read" || part == "read_assignments"
		})
		if want := reads || slices.Contains(changing, permission); KeptWithoutRoomAccess(permission) != want {
			t.Errorf("%s kept without room access = %v, want %v", permission, !want, want)
		}
	}
}

func TestWithdrawnRoomAccessTakesTheRightsToChangeThings(t *testing.T) {
	withdrawn := func(permission Permission) authorizationdb.GetPrincipalRolePermissionsRow {
		row := grantRow(permission, AssuranceLow, nil)
		row.RoomAccessWithdrawn = true
		return row
	}
	rows := []authorizationdb.GetPrincipalRolePermissionsRow{
		withdrawn(OrdersRead), withdrawn(OrdersWrite), withdrawn(EventsSignup), withdrawn(WebSignIn),
	}
	principal, err := LoadPermissions(context.Background(), permissionsQuerierStub{rows: rows}, Principal{AccountID: ids.New()})
	if err != nil {
		t.Fatal(err)
	}
	if !principal.RoomAccessWithdrawn || !principal.Has(OrdersRead) || !principal.Has(EventsSignup) || !principal.MaySignInToWeb() {
		t.Fatalf("reading, signups and sign-in must stay: %v", principal.PermissionIDs())
	}
	if principal.Has(OrdersWrite) || principal.CanDelegate(PermissionGrant{
		PermissionID: OrdersWrite, Scope: GrantEverywhere, MinimumAssurance: AssuranceLow,
	}) {
		t.Fatal("a right to change things must be neither held nor delegable")
	}

	// The master role is exempt, also below strong_mfa.
	master := masterRow()
	master.RoomAccessWithdrawn = true
	principal, err = LoadPermissions(context.Background(), permissionsQuerierStub{rows: append(rows, master)}, principal)
	if err != nil {
		t.Fatal(err)
	}
	if principal.RoomAccessWithdrawn || !principal.Has(OrdersWrite) {
		t.Fatal("the master role must keep its rights")
	}
}
