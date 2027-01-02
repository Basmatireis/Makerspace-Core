package integration_test

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
)

func TestOpenVisitsNameMembershipAndOpenLabRules(t *testing.T) {
	f := newCheckInFixture(t, "warning")
	ctx := testContext(t)
	if _, err := f.codeCheckIn(t, attendance.LabRulesChoice{Defer: true}); err != nil {
		t.Fatal(err)
	}
	list := func() attendance.Visit {
		t.Helper()
		visits, err := f.attendance.List(ctx, f.master)
		if err != nil || len(visits) != 1 {
			t.Fatalf("visits = %+v, %v", visits, err)
		}
		return visits[0]
	}
	visit := list()
	if visit.Membership != roles.MembershipVisitor || visit.LabRulesOpen == nil || !*visit.LabRulesOpen {
		t.Fatalf("deferred visit = %+v", visit)
	}
	// Confirming during the visit clears the flag, although the admission decision stays a warning.
	if _, err := f.pool.Exec(ctx, `
		INSERT INTO laborordnung_confirmations(id,person_id,version_id,method,confirmed_at)
		VALUES($1,$2,$3,'kiosk',now())`, ids.New(), f.visitor.personID, f.versionID); err != nil {
		t.Fatal(err)
	}
	if visit = list(); *visit.LabRulesOpen || visit.AdmissionDecision != attendance.AdmissionWarning {
		t.Fatalf("visit after confirming = %+v", visit)
	}
	// Who confirmed the Lab Rules needs its own permission.
	e := newStaffingEnvWith(t, f.pool)
	reader := e.person("attendance-reader", e.role("Attendance readers", nil, authorization.AttendanceRead).ID)
	visits, err := f.attendance.List(ctx, reader)
	if err != nil || len(visits) != 1 || visits[0].LabRulesOpen != nil {
		t.Fatalf("visits without laborordnung.confirmations.read = %+v, %v", visits, err)
	}
}

func TestPersonAffiliationsShowOthersOnlyWhatTheCallerMayRead(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	reader := e.role("People readers", nil, authorization.PeopleReadAll)
	self := e.role("Self readers", nil, authorization.PeopleReadSelf)
	alice, bob := e.person("alice", self.ID), e.person("bob", reader.ID)
	stranger := e.person("carol", self.ID)
	groupID, organizationID, closedID := ids.New(), ids.New(), ids.New()
	e.exec(`UPDATE people SET last_visit_on='2026-10-11' WHERE id=$1`, alice.PersonID)
	e.exec(`INSERT INTO working_groups(id,name) VALUES($1,'Textile')`, groupID)
	e.exec(`INSERT INTO working_group_members(group_id,person_id,joined_at) VALUES($1,$2,now())`, groupID, alice.PersonID)
	e.exec(`INSERT INTO organizations(id,name,kind,active) VALUES($1,'Racing Team','association',true),($2,'Closed club','association',false)`,
		organizationID, closedID)
	e.exec(`INSERT INTO organization_members(organization_id,person_id) VALUES($1,$3),($2,$3)`,
		organizationID, closedID, alice.PersonID)

	own, err := e.people.Affiliations(ctx, alice, alice.PersonID)
	if err != nil {
		t.Fatal(err)
	}
	if own.LastVisitOn == nil || own.LastVisitOn.Format(time.DateOnly) != "2026-10-11" ||
		len(own.WorkingGroups) != 1 || len(own.Organizations) != 1 || own.Organizations[0] != "Racing Team" {
		t.Fatalf("own affiliations = %+v", own)
	}
	limited, err := e.people.Affiliations(ctx, bob, alice.PersonID)
	if err != nil {
		t.Fatal(err)
	}
	if limited.VisitsVisible || limited.LastVisitOn != nil || limited.WorkingGroups != nil || limited.Organizations != nil {
		t.Fatalf("affiliations without further permissions = %+v", limited)
	}
	if _, err = e.people.Affiliations(ctx, stranger, alice.PersonID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("another person's affiliations with people.read.self: %v", err)
	}
}

func TestStandingIsOwnOrNeedsTheSupervisorDashboard(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	supervisorRole := e.role("Supervisors", level(roles.MembershipSupervisor), authorization.OpenDaysRead)
	reader := e.role("Staffing readers", nil, authorization.SupervisorDashboardRead)
	alice, bob := e.person("alice", supervisorRole.ID), e.person("bob", supervisorRole.ID)
	manager := e.person("manager", reader.ID)
	e.exec(`INSERT INTO staffing_excusals(period_id,person_id,reason) VALUES($1,$2,'Thesis')`, e.period, alice.PersonID)

	own, err := e.supervise.Standing(ctx, alice, alice.PersonID)
	if err != nil || own == nil {
		t.Fatalf("own standing = %+v, %v", own, err)
	}
	if own.PersonID != alice.PersonID || own.Excusal == nil || own.Excusal.Reason != "" {
		t.Fatalf("own standing must hide the reason of the excusal: %+v", own.Excusal)
	}
	if _, err = e.supervise.Standing(ctx, bob, alice.PersonID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("another person's standing without supervisor_dashboard.read: %v", err)
	}
	managed, err := e.supervise.Standing(ctx, manager, alice.PersonID)
	if err != nil || managed == nil || managed.Excusal == nil || managed.Excusal.Reason != "Thesis" {
		t.Fatalf("standing for the dashboard reader = %+v, %v", managed, err)
	}
	// A semester back in draft is not visible to its staff, so neither is the next day in it.
	day := e.openDay(e.now.AddDate(0, 0, 3), 2*time.Hour, 1, 0)
	e.join(day, day.supervisorRequirement, alice)
	if own, err = e.supervise.Standing(ctx, alice, alice.PersonID); err != nil || own.NextAssignment == nil {
		t.Fatalf("own next open day = %+v, %v", own, err)
	}
	e.exec(`UPDATE open_day_periods SET status='draft' WHERE id=$1`, e.period)
	if own, err = e.supervise.Standing(ctx, alice, alice.PersonID); err != nil || (own != nil && own.NextAssignment != nil) {
		t.Fatalf("next open day of a draft semester = %+v, %v", own, err)
	}
	if visitor, err := e.supervise.Standing(ctx, manager, manager.PersonID); err != nil || visitor != nil {
		t.Fatalf("a visitor without access has no standing: %+v, %v", visitor, err)
	}
}

func TestPersonAffiliationsFollowEachPermission(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	alice := e.person("alice", e.role("Nobody", nil).ID)
	for name, want := range map[authorization.Permission][3]bool{
		authorization.AttendanceRead:    {true, false, false},
		authorization.WorkingGroupsRead: {false, true, false},
		authorization.OrganizationsRead: {false, false, true},
	} {
		reader := e.person(string(name), e.role("Reads "+string(name), nil, authorization.PeopleReadAll, name).ID)
		got, err := e.people.Affiliations(ctx, reader, alice.PersonID)
		if err != nil {
			t.Fatal(err)
		}
		if shown := [3]bool{got.VisitsVisible, got.WorkingGroups != nil, got.Organizations != nil}; shown != want {
			t.Fatalf("%s shows visits, groups, organizations = %v, want %v", name, shown, want)
		}
	}
}

func TestPersonBalanceNeedsOrdersReadAndThePerson(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	orders := e.role("Orders", nil, authorization.OrdersRead, authorization.PeopleReadSelf)
	readers := e.role("Readers", nil, authorization.PeopleReadAll)
	counter := e.role("Counter", nil, authorization.OrdersRead, authorization.PeopleReadAll)
	alice, reader, cashier := e.person("alice", orders.ID), e.person("reader", readers.ID), e.person("cashier", counter.ID)
	if balance, err := e.dashboard.Balance(ctx, cashier, alice.PersonID); err != nil || balance.Total != "0.00" {
		t.Fatalf("balance = %+v, %v", balance, err)
	}
	if _, err := e.dashboard.Balance(ctx, reader, alice.PersonID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("balance without orders.read: %v", err)
	}
	if _, err := e.dashboard.Balance(ctx, alice, cashier.PersonID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("another person's balance with people.read.self: %v", err)
	}

	// Somebody else's jobs are only named with machine_jobs.read; their price always counts.
	process, machine, job, snapshot := ids.New(), ids.New(), ids.New(), ids.New()
	e.exec(`INSERT INTO processes(id,name,integration) VALUES($1,$2,'none')`, process, "Balance "+process.String())
	e.exec(`INSERT INTO machines(id,process_id,name) VALUES($1,$2,$3)`, machine, process, "Printer "+machine.String())
	e.exec(`INSERT INTO machine_jobs(id,display_id,machine_id,customer_person_id,title) VALUES($1,'J-2032-900001',$2,$3,'cv_alice.stl')`,
		job, machine, alice.PersonID)
	e.exec(`INSERT INTO machine_runs(id,display_id,machine_id,source,job_id,started_at,ended_at,outcome)
		VALUES($1,'R-2032-900001',$2,'manual',$3,now()-interval '2 hours',now()-interval '1 hour','successful')`, ids.New(), machine, job)
	e.exec(`INSERT INTO machine_job_pricing_snapshots(id,machine_job_id,revision,pricing_group_name,reason,complete,calculated_amount)
		VALUES($1,$2,1,'Members','initial',true,4)`, snapshot, job)
	e.exec(`UPDATE machine_jobs SET pricing_status='complete', active_pricing_snapshot_id=$2, calculated_price=4, effective_price=4 WHERE id=$1`,
		job, snapshot)
	operator := e.person("operator", e.role("Counter and jobs", nil,
		authorization.OrdersRead, authorization.PeopleReadAll, authorization.MachineJobsRead).ID)
	for name, want := range map[string]struct {
		reader authorization.Principal
		jobs   int
	}{"own": {alice, 1}, "cashier": {cashier, 0}, "operator": {operator, 1}} {
		balance, err := e.dashboard.Balance(ctx, want.reader, alice.PersonID)
		if err != nil || balance.Total != "4.00" || len(balance.UnbilledJobs) != want.jobs {
			t.Fatalf("%s sees balance %+v, %v; want %d jobs and 4.00", name, balance, err, want.jobs)
		}
	}
}

func TestPersonStatisticsShowEachPartWithItsPermission(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	supervisorRole := e.role("Supervisors", level(roles.MembershipSupervisor), authorization.OpenDaysRead, authorization.PeopleReadSelf)
	alice, bob := e.person("alice", supervisorRole.ID), e.person("bob", supervisorRole.ID)
	day := e.openDay(e.now.AddDate(0, 0, -10), 4*time.Hour, 1, 0, supervisorRole.ID)
	e.join(day, day.supervisorRequirement, alice)
	e.shift("Past event", true, "open", e.now.AddDate(0, 0, -5), 90*time.Minute, alice, "active")

	own, err := e.dashboard.PersonStatistics(ctx, alice, alice.PersonID)
	if err != nil || own.OpenDays == nil || own.OpenDays.Staffed != 1 || own.Shifts == nil || own.Shifts.Shifts != 1 ||
		own.LastStaffedAt == nil || own.Membership == nil || own.Jobs != nil || own.RecentOrders != nil {
		t.Fatalf("own statistics = %+v, %v", own, err)
	}
	if _, err = e.dashboard.PersonStatistics(ctx, bob, alice.PersonID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("another person's statistics with people.read.self: %v", err)
	}

	for permission, want := range map[authorization.Permission][4]bool{
		authorization.PeopleReadSelf:          {},
		authorization.SupervisorDashboardRead: {true, false, false, false},
		authorization.EventsReadAssignments:   {}, // needs events.read too
		authorization.MachineJobsRead:         {false, false, true, false},
		authorization.OrdersRead:              {false, false, false, true},
	} {
		reader := e.person(string(permission), e.role("Reads "+string(permission), nil, authorization.PeopleReadAll, permission).ID)
		got, err := e.dashboard.PersonStatistics(ctx, reader, alice.PersonID)
		if err != nil {
			t.Fatal(err)
		}
		shown := [4]bool{got.OpenDays != nil, got.Shifts != nil, got.Jobs != nil && got.RecentJobs != nil, got.RecentOrders != nil}
		if shown != want {
			t.Fatalf("%s shows open days, shifts, jobs, orders = %v, want %v", permission, shown, want)
		}
		if got.Shifts == nil && got.LastStaffedAt != nil && got.LastStaffedAt.After(e.now.AddDate(0, 0, -9)) {
			t.Fatalf("%s learns the time of a shift it may not see: %v", permission, got.LastStaffedAt)
		}
	}

	// Who reads events and sees their helpers sees the shifts.
	helpers := e.person("helpers", e.role("Helpers", nil,
		authorization.PeopleReadAll, authorization.EventsRead, authorization.EventsReadAssignments).ID)
	if got, err := e.dashboard.PersonStatistics(ctx, helpers, alice.PersonID); err != nil || got.Shifts == nil || got.Shifts.Shifts != 1 {
		t.Fatalf("shifts for who sees the helpers = %+v, %v", got, err)
	}

	// The figures are those of the person on the page, never the reader's own.
	manager := e.person("manager", e.role("All", nil, authorization.PeopleReadAll, authorization.SupervisorDashboardRead).ID)
	got, err := e.dashboard.PersonStatistics(ctx, manager, alice.PersonID)
	if err != nil || got.OpenDays.Staffed != 1 || got.OpenDays.Duration != 4*time.Hour || got.Membership == nil ||
		got.Membership.Membership != roles.MembershipSupervisor {
		t.Fatalf("statistics for the manager = %+v, %v", got, err)
	}
	if _, err = e.dashboard.PersonStatistics(ctx, manager, ids.New()); !apperror.IsCode(err, "not_found") {
		t.Fatalf("statistics of nobody: %v", err)
	}
}
