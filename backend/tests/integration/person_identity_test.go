package integration_test

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/opendays"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
)

// identityFixture has two supervisors named Lena Huber (the first with a picture and checked in) and Bo Li.
type identityFixture struct {
	t                   *testing.T
	ctx                 context.Context
	pool                *pgxpool.Pool
	lena, otherLena, bo uuid.UUID
}

func newIdentityFixture(t *testing.T) *identityFixture {
	t.Helper()
	f := &identityFixture{t: t, ctx: testContext(t), pool: migratedPool(t)}
	person := func(first, last, email string) uuid.UUID {
		id := ids.New()
		f.exec(`INSERT INTO people(id,first_name,last_name,email) VALUES($1,$2,$3,$4)`, id, first, last, email)
		f.exec(`UPDATE person_roles SET role_id=(SELECT id FROM roles WHERE system_key='supervisor') WHERE person_id=$1`, id)
		return id
	}
	f.lena = person("Lena", "Huber", "lena.huber@example.test")
	f.otherLena = person("Lena", "Huber", "huber.lena@example.test")
	f.bo = person("Bo", "Li", "bo@example.test")
	image := ids.New()
	f.exec(`INSERT INTO files(id,storage_key,original_filename,content_type,size_bytes,sha256)
		VALUES($1,'profile/lena','lena.jpg','image/jpeg',10,sha256('x'::bytea))`, image)
	f.exec(`UPDATE people SET profile_image_file_id=$2, profile_image_source='self_upload' WHERE id=$1`, f.lena, image)
	f.exec(`INSERT INTO visits(id,person_id,checked_in_at,status,check_in_method,check_in_assurance,admission_decision)
		VALUES($1,$2,now()-interval '1 hour','checked_in','supervisor','normal','admitted')`, ids.New(), f.lena)
	return f
}

func (f *identityFixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.pool.Exec(f.ctx, query, args...); err != nil {
		f.t.Fatal(err)
	}
}

// expect checks the rule every place shares: a reader of people sees address and picture, everybody else only the
// address of a shared name.
func (f *identityFixture) expect(place string, readsPeople bool, got map[uuid.UUID]identity.Details) {
	f.t.Helper()
	if len(got) != 3 {
		f.t.Fatalf("%s lists %d people, want 3", place, len(got))
	}
	for id, details := range got {
		shared := id != f.bo
		if details.SharesName != shared || (details.Email != nil) != (shared || readsPeople) ||
			details.ShowProfileImage != (readsPeople && id == f.lena) {
			f.t.Errorf("%s for readsPeople=%v: person %s = %+v", place, readsPeople, id, details)
		}
	}
}

func TestPeopleAreToldApartWithinPermissionsWhereverTheyArePicked(t *testing.T) {
	f := newIdentityFixture(t)
	ctx, everybody := f.ctx, []uuid.UUID{f.lena, f.otherLena, f.bo}

	cfg := config.Config{
		MakerspaceTimeZone: "Europe/Vienna", HolidayCountry: "AT", HolidaySubdivision: "AT-6", HolidayLanguage: "de",
	}
	eventService, err := events.NewService(f.pool, cfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	openDayService, err := opendays.NewService(f.pool, notifyrules.NewSystemEvents(nil), cfg)
	if err != nil {
		t.Fatal(err)
	}
	logbook := machinelogbook.NewService(f.pool, notifyrules.NewSystemEvents(nil))
	groups := workinggroups.NewService(f.pool)

	group, organization := ids.New(), ids.New()
	f.exec(`INSERT INTO working_groups(id,name) VALUES($1,'Identity group')`, group)
	f.exec(`INSERT INTO organizations(id,name,kind) VALUES($1,'Identity club','company')`, organization)
	for _, id := range everybody {
		f.exec(`INSERT INTO working_group_members(group_id,person_id,joined_at) VALUES($1,$2,now())`, group, id)
		f.exec(`INSERT INTO organization_members(organization_id,person_id) VALUES($1,$2)`, organization, id)
	}
	period, day, slot, place := ids.New(), ids.New(), ids.New(), ids.New()
	f.exec(`INSERT INTO open_day_periods(id,name,starts_on,ends_on) VALUES($1,'Identity',current_date,current_date+7)`, period)
	f.exec(`INSERT INTO open_days(id,period_id,starts_at,ends_at) VALUES($1,$2,now()+interval '1 day',now()+interval '26 hours')`, day, period)
	f.exec(`INSERT INTO open_day_timeslots(id,open_day_id,starts_at,ends_at,position)
		SELECT $1,id,starts_at,ends_at,0 FROM open_days WHERE id=$2`, slot, day)
	f.exec(`INSERT INTO open_day_staff_requirements(id,open_day_id,timeslot_id,kind,required_count)
		VALUES($1,$2,$3,'supervisor',2)`, place, day, slot)
	event, attendance := ids.New(), ids.New()
	f.exec(`INSERT INTO events(id,name,public_id,status) VALUES($1,'Identity event',repeat('i',43),'confirmed')`, event)
	f.exec(`INSERT INTO event_attendance(id,event_id) VALUES($1,$2)`, attendance, event)
	for _, id := range everybody {
		f.exec(`INSERT INTO event_invitations(id,event_id,attendance_id,person_id) VALUES($1,$2,$3,$4)`, ids.New(), event, attendance, id)
	}

	// Nobody is invited to the next event yet; everybody has an account that may read it.
	nextEvent, nextAttendance := ids.New(), ids.New()
	f.exec(`INSERT INTO events(id,name,public_id,status) VALUES($1,'Next identity event',repeat('n',43),'confirmed')`, nextEvent)
	f.exec(`INSERT INTO event_attendance(id,event_id) VALUES($1,$2)`, nextAttendance, nextEvent)
	f.exec(`INSERT INTO role_permission_grants(id,role_id,permission_id)
		SELECT uuidv7(),id,'events.read' FROM roles WHERE system_key='supervisor' ON CONFLICT DO NOTHING`)
	for _, id := range everybody {
		f.exec(`INSERT INTO accounts(id,person_id,status) VALUES($1,$2,'enabled')`, ids.New(), id)
	}

	base := []string{"events.manage", "events.read", "open_days.assign", "working_groups.read", "working_groups.manage", "organizations.read"}
	staff, _ := groupPrincipal(t, f.pool, "identity-staff", base...)
	reader, _ := groupPrincipal(t, f.pool, "identity-reader", append(base, "people.read.all", "attendance.read")...)
	known := map[uuid.UUID]bool{f.lena: true, f.otherLena: true, f.bo: true}

	for _, caller := range []struct {
		principal   authorization.Principal
		readsPeople bool
	}{{staff, false}, {reader, true}} {
		p := caller.principal
		got := map[uuid.UUID]identity.Details{}
		found, err := eventService.FindPeople(ctx, p, "", false)
		if err != nil {
			t.Fatal(err)
		}
		for _, person := range found {
			if known[person.ID] {
				got[person.ID] = person.Details
			}
		}
		f.expect("event people", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		invitations, err := eventService.ListInvitations(ctx, p, event)
		if err != nil {
			t.Fatal(err)
		}
		for _, invitation := range invitations {
			got[invitation.PersonID] = invitation.Details
		}
		f.expect("invitations", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		preview, err := eventService.PreviewInvitation(ctx, p, nextEvent, events.InvitationInput{
			AttendanceID: nextAttendance, PersonIDs: everybody,
		})
		if err != nil {
			t.Fatal(err)
		}
		for _, person := range preview.People {
			got[person.PersonID] = person.Details
		}
		f.expect("invitation preview", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		eligible, err := openDayService.EligiblePeople(ctx, p, place, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, person := range eligible {
			got[person.PersonID] = person.Details
		}
		f.expect("open day candidates", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		candidates, err := groups.FindPeople(ctx, p, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, person := range candidates {
			if known[person.ID] {
				got[person.ID] = person.Details
			}
		}
		f.expect("working group candidates", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		loaded, err := groups.Get(ctx, p, group)
		if err != nil {
			t.Fatal(err)
		}
		for _, member := range loaded.Members {
			got[member.PersonID] = member.Details
		}
		f.expect("working group members", caller.readsPeople, got)

		got = map[uuid.UUID]identity.Details{}
		members, err := logbook.ListOrganizationMembers(ctx, p, organization)
		if err != nil {
			t.Fatal(err)
		}
		for _, member := range members {
			got[member.PersonID] = member.Details
		}
		f.expect("organization members", caller.readsPeople, got)

		// A part of an address finds people only for those who may read them; the whole address does for everybody.
		for _, search := range []struct {
			text  string
			found bool
		}{{"huber.lena@example.test", true}, {"uber.lena@", caller.readsPeople}} {
			byEvent, eventErr := eventService.FindPeople(ctx, p, search.text, false)
			byGroup, groupErr := groups.FindPeople(ctx, p, search.text)
			byDay, dayErr := openDayService.EligiblePeople(ctx, p, place, search.text)
			if eventErr != nil || groupErr != nil || dayErr != nil {
				t.Fatal(eventErr, groupErr, dayErr)
			}
			if (len(byEvent) == 1) != search.found || (len(byGroup) == 1) != search.found || (len(byDay) == 1) != search.found {
				t.Errorf("%q for readsPeople=%v finds %d, %d, %d", search.text, caller.readsPeople, len(byEvent), len(byGroup), len(byDay))
			}
		}
	}

	// Who is here is attendance data.
	if _, err = eventService.FindPeople(ctx, staff, "", true); !errors.Is(err, apperror.PermissionDenied) {
		t.Errorf("event people who are here without attendance.read = %v", err)
	}
	here, err := eventService.FindPeople(ctx, reader, "", true)
	if err != nil || len(here) != 1 || here[0].ID != f.lena || here[0].CheckedInAt == nil {
		t.Errorf("event people who are here = %+v, %v", here, err)
	}

	// So it is in the list of people, which needs people.read.all anyway.
	peopleService := people.NewService(f.pool, nil)
	readsPeople, _ := groupPrincipal(t, f.pool, "identity-people", "people.read.all")
	if _, err = peopleService.List(ctx, readsPeople, 1, 25, people.ListFilters{CheckedIn: true}); !errors.Is(err, apperror.PermissionDenied) {
		t.Errorf("people who are here without attendance.read = %v", err)
	}
	page, err := peopleService.List(ctx, readsPeople, 1, 25, people.ListFilters{Search: "huber"})
	if err != nil || len(page.Items) != 2 || !page.Items[0].SharesName || page.Items[0].CheckedInAt != nil || page.Items[1].CheckedInAt != nil {
		t.Errorf("people without attendance.read = %+v, %v", page.Items, err)
	}
	page, err = peopleService.List(ctx, reader, 1, 25, people.ListFilters{CheckedIn: true})
	if err != nil || page.Total != 1 || len(page.Items) != 1 || page.Items[0].ID != f.lena || page.Items[0].CheckedInAt == nil {
		t.Errorf("people who are here = %+v, %v", page, err)
	}
}

func TestKioskTellsPeopleApartWithoutContactData(t *testing.T) {
	env := newKioskJobsEnv(t)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := env.pool.Exec(env.ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	twin := ids.New()
	exec(`INSERT INTO people(id,first_name,last_name,email,last_visit_on) VALUES($1,'Zelda','Absent','twin@example.test','2026-11-03')`, twin)
	image := ids.New()
	exec(`INSERT INTO files(id,storage_key,original_filename,content_type,size_bytes,sha256)
		VALUES($1,'profile/zelda','zelda.jpg','image/jpeg',10,sha256('x'::bytea))`, image)
	exec(`UPDATE people SET profile_image_file_id=$2, profile_image_source='self_upload', last_visit_on='2026-11-04' WHERE id=$1`, env.absentID, image)

	response := env.asKiosk(http.MethodGet, "people?purpose=recipient&search=zelda", nil)
	assertStatus(t, response, http.StatusOK)
	var list openapi.TerminalStaffPersonList
	decodeResponse(t, response, &list)
	found := 0
	for _, person := range list.Items {
		switch person.PersonId {
		case env.absentID:
			found++
			// The picture is enough; the last visit is told only where nothing else helps.
			if person.ProfileImageUrl == nil || person.LastVisitOn != nil || person.CheckedInAt != nil {
				t.Errorf("person with a picture = %+v", person)
			}
		case twin:
			found++
			if person.ProfileImageUrl != nil || person.LastVisitOn == nil || person.LastVisitOn.Format("2006-01-02") != "2026-11-03" {
				t.Errorf("same name without a picture = %+v", person)
			}
		}
	}
	if found != 2 {
		t.Fatalf("both people of the name are listed: %+v", list.Items)
	}
	// An address finds nobody on a kiosk: it would confirm whose it is.
	response = env.asKiosk(http.MethodGet, "people?purpose=recipient&search=twin%40example.test", nil)
	assertStatus(t, response, http.StatusOK)
	decodeResponse(t, response, &list)
	for _, person := range list.Items {
		if person.PersonId == twin {
			t.Error("an e-mail address finds a person on the kiosk")
		}
	}

	expectResponse(t, env.asKiosk(http.MethodGet, "people/"+twin.String()+"/profile-image", nil), http.StatusNotFound, "not_found")
	// Without the unlocked staff area the kiosk reads no pictures.
	locked := env.call(newCookieClient(t), env.kiosk.Token, http.MethodGet, "people/"+env.absentID.String()+"/profile-image", nil)
	assertStatus(t, locked, http.StatusUnauthorized)
	_ = locked.Body.Close()
}
