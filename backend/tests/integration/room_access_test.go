package integration_test

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/supervisors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// newRoomAccessEnv uses production's query mode, which sends lists of IDs as arrays.
func newRoomAccessEnv(t *testing.T) *staffingEnv {
	t.Helper()
	return newStaffingEnvWith(t, migratedPoolMode(t, pgx.QueryExecModeCacheStatement))
}

func (e *staffingEnv) staffingRow(viewer authorization.Principal, personID uuid.UUID) *supervisors.Row {
	e.t.Helper()
	result, err := e.supervise.Get(testContext(e.t), viewer, nil)
	if err != nil {
		e.t.Fatal(err)
	}
	for _, row := range result.Supervisors {
		if row.PersonID == personID {
			return &row
		}
	}
	return nil
}

func TestRoomAccessIsRecordedInBulkAndOnlyTheLatestEntryCanBeWithdrawn(t *testing.T) {
	e := newRoomAccessEnv(t)
	ctx := testContext(t)
	supervisorRole := e.role("", level(roles.MembershipSupervisor))
	reader := e.person("access-reader", e.role("Reader", nil, authorization.SupervisorDashboardRead).ID)
	manager := e.person("access-manager", e.role("Manager", nil, authorization.OpenDaysManage).ID)
	first, second := e.person("access-first", supervisorRole.ID), e.person("access-second", supervisorRole.ID)
	both := []uuid.UUID{first.PersonID, second.PersonID, first.PersonID}

	_, err := e.staffing.RecordRoomAccess(ctx, reader, both, true, "", nil)
	expectAppCode(t, err, "permission_denied")
	_, err = e.staffing.RecordRoomAccess(ctx, manager, nil, true, "", nil)
	expectAppCode(t, err, "validation_failed")
	_, err = e.staffing.RecordRoomAccess(ctx, manager, both, true, strings.Repeat("ä", 201), nil)
	expectAppCode(t, err, "validation_failed")
	_, err = e.staffing.RecordRoomAccess(ctx, manager, append([]uuid.UUID{ids.New()}, both...), true, "", nil)
	expectAppCode(t, err, "not_found")
	assertCount(t, e.pool, `SELECT count(*) FROM room_access_entries`, 0)

	given, err := e.staffing.RecordRoomAccess(ctx, manager, both, true, "  key card 12\n", nil)
	if err != nil || len(given) != 2 {
		t.Fatalf("recorded %v, %v; want two entries", given, err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM room_access_entries WHERE has_access AND note='key card 12'`, 2)
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action='room_access.given' AND actor_account_id=$1`, 2, manager.AccountID)
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE metadata::text LIKE '%key card%'`, 0)

	// People who already have the state are left alone.
	taken, err := e.staffing.RecordRoomAccess(ctx, manager, []uuid.UUID{first.PersonID}, false, "", nil)
	if err != nil || len(taken) != 1 {
		t.Fatalf("recorded %v, %v; want one entry", taken, err)
	}
	mixed, err := e.staffing.RecordRoomAccess(ctx, manager, both, false, "", nil)
	if err != nil || len(mixed) != 1 {
		t.Fatalf("recorded %v, %v; want one entry for the second person only", mixed, err)
	}

	expectAppCode(t, e.staffing.WithdrawRoomAccess(ctx, reader, mixed, nil), "permission_denied")
	expectAppCode(t, e.staffing.WithdrawRoomAccess(ctx, manager, []uuid.UUID{ids.New()}, nil), "not_found")
	// One outdated entry refuses the whole request.
	expectAppCode(t, e.staffing.WithdrawRoomAccess(ctx, manager, []uuid.UUID{mixed[0], given[0], given[1]}, nil), "stale_write")
	assertCount(t, e.pool, `SELECT count(*) FROM room_access_entries`, 4)
	if err := e.staffing.WithdrawRoomAccess(ctx, manager, []uuid.UUID{mixed[0], taken[0]}, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action='room_access.withdrawn'`, 2)
	for _, person := range []authorization.Principal{first, second} {
		row := e.staffingRow(reader, person.PersonID)
		if row == nil || row.RoomAccess.State == nil || !row.RoomAccess.State.HasAccess {
			t.Fatalf("after withdrawing the row is %+v, want access again", row)
		}
	}
}

func TestStaffingShowsWhoShouldGetOrLoseRoomAccess(t *testing.T) {
	e := newRoomAccessEnv(t)
	ctx := testContext(t)
	supervisorRole := e.role("", level(roles.MembershipSupervisor), authorization.OpenDaysRead)
	reader := e.person("todo-reader", e.role("Reader", nil, authorization.SupervisorDashboardRead).ID)
	groupReader := e.person("todo-groups",
		e.role("Groups", nil, authorization.SupervisorDashboardRead, authorization.WorkingGroupsRead).ID)
	peopleReader := e.person("todo-people",
		e.role("People", nil, authorization.SupervisorDashboardRead, authorization.PeopleReadAll).ID)
	earned, missed := e.person("todo-earned", supervisorRole.ID), e.person("todo-missed", supervisorRole.ID)
	visitor, hidden := e.person("todo-visitor"), e.person("todo-hidden")

	for _, offset := range []int{-5, 5} {
		day := e.openDay(e.now.AddDate(0, 0, offset), time.Hour, 1, 0)
		e.join(day, day.supervisorRequirement, earned)
	}
	// The semester before: nobody staffed it, and only the missed person still has access from then.
	before := e.newPeriod("Before", "published", e.now.AddDate(0, 0, -200), e.now.AddDate(0, 0, -100))
	entry := `INSERT INTO room_access_entries(id,person_id,has_access,note,recorded_by_account_id,recorded_at) VALUES($1,$2,$3,'old card',$4,$5)`
	e.exec(entry, ids.New(), earned.PersonID, false, e.master.AccountID, e.now.AddDate(0, 0, -90))
	e.exec(entry, ids.New(), missed.PersonID, true, e.master.AccountID, e.now.AddDate(0, 0, -150))
	e.exec(entry, ids.New(), visitor.PersonID, true, e.master.AccountID, e.now.AddDate(0, 0, -150))
	e.exec(entry, ids.New(), hidden.PersonID, false, e.master.AccountID, e.now.AddDate(0, 0, -150))
	group := ids.New()
	e.exec(`INSERT INTO working_groups(id,name) VALUES($1,'Laser group')`, group)
	e.exec(`INSERT INTO working_group_members(group_id,person_id,joined_at) VALUES($1,$2,now())`, group, earned.PersonID)

	if row := e.staffingRow(reader, earned.PersonID); row.RoomAccess.Todo != staffing.RoomAccessGive ||
		!row.RoomAccess.Earned || row.RoomAccess.Current.SignedUp != 2 || len(row.WorkingGroups) != 0 {
		t.Fatalf("earned row = %+v", row)
	}
	if row := e.staffingRow(groupReader, earned.PersonID); len(row.WorkingGroups) != 1 || row.WorkingGroups[0] != "Laser group" {
		t.Fatalf("working groups = %v", row.WorkingGroups)
	}
	if row := e.staffingRow(reader, missed.PersonID); row.RoomAccess.Todo != staffing.RoomAccessTake ||
		row.RoomAccess.Missed == nil || row.RoomAccess.Missed.Semester.ID != before {
		t.Fatalf("missed row = %+v", row)
	}
	if row := e.staffingRow(reader, visitor.PersonID); row == nil || row.Membership != roles.MembershipVisitor ||
		row.RoomAccess.Todo != staffing.RoomAccessTake {
		t.Fatalf("visitor row = %+v", row)
	}
	if row := e.staffingRow(reader, hidden.PersonID); row != nil {
		t.Fatal("a visitor without access is listed")
	}
	result, err := e.supervise.Get(ctx, reader, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Totals.Supervisors != 2 {
		t.Fatalf("totals = %+v, want the visitor left out", result.Totals)
	}

	_, err = e.supervise.Person(ctx, hidden, earned.PersonID)
	expectAppCode(t, err, "permission_denied")
	_, err = e.supervise.Person(ctx, peopleReader, hidden.PersonID)
	expectAppCode(t, err, "not_found")
	details, err := e.supervise.Person(ctx, reader, missed.PersonID)
	if err != nil {
		t.Fatal(err)
	}
	if details.Email != nil || len(details.RoomAccessHistory) != 1 || details.RoomAccessHistory[0].Note != "old card" ||
		details.RoomAccessHistory[0].RecordedBy == "" || len(details.EarlierSemesters) != 1 ||
		details.EarlierSemesters[0].Semester.ID != before || details.EarlierSemesters[0].Staffed != 0 {
		t.Fatalf("details = %+v", details)
	}
	e.exec(`UPDATE people SET email='missed@example.test' WHERE id=$1`, missed.PersonID)
	details, err = e.supervise.Person(ctx, peopleReader, missed.PersonID)
	if err != nil || details.Email == nil {
		t.Fatalf("a people reader gets no email: %+v, %v", details, err)
	}

	// An excusal counts as reached open days; a recorded change starts a new history entry.
	if _, err := e.staffing.SetExcusal(ctx, e.master, e.period, missed.PersonID, "", nil); err != nil {
		t.Fatal(err)
	}
	if row := e.staffingRow(reader, missed.PersonID); row.RoomAccess.Todo != staffing.RoomAccessNone || !row.RoomAccess.Earned {
		t.Fatalf("excused row = %+v", row)
	}
}

func TestRoomAccessRulesStayUnchangedWhenLeftOut(t *testing.T) {
	e := newRoomAccessEnv(t)
	ctx := testContext(t)
	input := defaultRulesInput(1)
	input.RoomAccess = &staffing.RoomAccessRules{ProfilePhoto: true}
	updated, err := e.staffing.UpdateRules(ctx, e.master, input, nil)
	if err != nil || updated.RoomAccess != *input.RoomAccess {
		t.Fatalf("rules = %+v, %v", updated, err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action='staffing_rules.updated' AND changed_fields @> ARRAY['roomAccess']`, 1)
	unchanged, err := e.staffing.UpdateRules(ctx, e.master, defaultRulesInput(2), nil)
	if err != nil || unchanged.RoomAccess != *input.RoomAccess {
		t.Fatalf("rules after leaving room access out = %+v, %v", unchanged, err)
	}
}

// Somebody recorded without room access keeps reading and signing up; every other change is refused, also what being
// in a working group allows. Without a record, and for the master role, nothing changes.
func TestRecordedWithoutRoomAccessOnlyReadsAndSignsUp(t *testing.T) {
	pool := migratedPoolMode(t, pgx.QueryExecModeCacheStatement)
	e := newStaffingEnvWith(t, pool)
	const origin = "http://makerspace.example.test"
	server := newManagedDeviceHTTPServer(t, pool, origin)
	defer server.Close()

	manager := e.person("limit-manager", e.role("Access manager", nil, authorization.OpenDaysManage).ID)
	staffRole := e.role("Limited staff", nil, authorization.WebSignIn, authorization.WorkingGroupsRead,
		authorization.OrdersRead, authorization.OrdersWrite, authorization.EventsRead, authorization.EventsSignup)
	account := seedAccount(t, pool, "limit-staff", false)
	master := seedAccount(t, pool, "limit-master", true)
	groupID := ids.New()
	e.exec(`INSERT INTO person_roles(person_id,role_id) VALUES($1,$2)`, account.personID, staffRole.ID)
	e.exec(`INSERT INTO working_groups(id,name) VALUES($1,'Limited group')`, groupID)
	e.exec(`INSERT INTO working_group_members(group_id,person_id,is_lead,joined_at) VALUES($1,$2,true,now())`, groupID, account.personID)

	call := func(who seededAccount, method, path, body string) (int, string) {
		t.Helper()
		sessionToken, csrfToken := insertTestSession(t, pool, who)
		request, err := http.NewRequestWithContext(testContext(t), method, server.URL+"/api/v1"+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Origin", origin)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-CSRF-Token", csrfToken)
		request.AddCookie(&http.Cookie{Name: "makerspace_session", Value: sessionToken})
		request.AddCookie(&http.Cookie{Name: "makerspace_csrf", Value: csrfToken})
		response, err := server.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		content, err := io.ReadAll(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		return response.StatusCode, string(content)
	}
	pin := func(who seededAccount) (int, string) {
		return call(who, http.MethodPost, "/working-group-notes", `{"groupId":"`+groupID.String()+`","public":false,"text":"Hello"}`)
	}

	if status, body := pin(account); status != http.StatusCreated {
		t.Fatalf("not recorded must restrict nothing: %d %s", status, body)
	}
	if _, err := e.staffing.RecordRoomAccess(
		testContext(t), manager, []uuid.UUID{account.personID, master.personID}, false, "", nil,
	); err != nil {
		t.Fatal(err)
	}
	if status, body := pin(account); status != http.StatusForbidden || !strings.Contains(body, "room_access_required") {
		t.Fatalf("the lead of a group without room access pinned a note: %d %s", status, body)
	}
	if status, body := call(account, http.MethodPost, "/orders", `{}`); status != http.StatusForbidden {
		t.Fatalf("an order without room access: %d %s", status, body)
	}
	if status, body := call(account, http.MethodGet, "/orders", ""); status != http.StatusOK {
		t.Fatalf("reading orders: %d %s", status, body)
	}
	status, body := call(account, http.MethodGet, "/working-groups/"+groupID.String(), "")
	if status != http.StatusOK || !strings.Contains(body, `"canEdit":false`) {
		t.Fatalf("reading the own group: %d %s", status, body)
	}
	_, body = call(account, http.MethodGet, "/auth/me", "")
	if !strings.Contains(body, `"roomAccessWithdrawn":true`) || !strings.Contains(body, `"events.signup"`) ||
		strings.Contains(body, `"permissions":[`) && strings.Contains(body, `"orders.write"`) {
		t.Fatalf("own permissions: %s", body)
	}
	// The request passes to the event service, which does not know this event.
	path := "/events/" + ids.New().String() + "/attendance/" + ids.New().String() + "/register"
	if status, body := call(account, http.MethodPost, path, ""); status != http.StatusNotFound {
		t.Fatalf("registering for an event: %d %s", status, body)
	}
	if _, body := call(master, http.MethodGet, "/auth/me", ""); !strings.Contains(body, `"roomAccessWithdrawn":false`) {
		t.Fatalf("the master role must stay unrestricted: %s", body)
	}

	if _, err := e.staffing.RecordRoomAccess(testContext(t), manager, []uuid.UUID{account.personID}, true, "", nil); err != nil {
		t.Fatal(err)
	}
	if status, body := pin(account); status != http.StatusCreated {
		t.Fatalf("access given again must restore everything: %d %s", status, body)
	}
}
