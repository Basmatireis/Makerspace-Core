package integration_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

func TestPartySearchShowsWhoIsHereAndTellsSharedNamesApartWithinPermissions(t *testing.T) {
	ctx := testContext(t)
	// Array parameters need the statement types, as in production.
	poolConfig := migratedPool(t).Config().Copy()
	poolConfig.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeCacheStatement
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	person := func(first, last, email string) uuid.UUID {
		id := ids.New()
		exec(`INSERT INTO people(id,first_name,last_name,email) VALUES($1,$2,$3,$4)`, id, first, last, email)
		return id
	}
	lena := person("Lena", "Huber", "lena.huber@example.test")
	otherLena := person("Lena", "Huber", "huber.lena@example.test")
	bo := person("Bo", "Li", "bo@example.test")
	person("Alicia", "Aigner", "alicia@example.test")
	image := ids.New()
	exec(`INSERT INTO files(id,storage_key,original_filename,content_type,size_bytes,sha256)
		VALUES($1,'profile/lena','lena.jpg','image/jpeg',10,sha256('x'::bytea))`, image)
	exec(`UPDATE people SET profile_image_file_id=$2, profile_image_source='self_upload' WHERE id=$1`, lena, image)
	for _, id := range []uuid.UUID{lena, bo} {
		exec(`INSERT INTO visits(id,person_id,checked_in_at,status,check_in_method,check_in_assurance,admission_decision)
			VALUES($1,$2,now()-interval '1 hour','checked_in','supervisor','normal','admitted')`, ids.New(), id)
	}

	service := machinelogbook.NewService(pool, notifyrules.NewSystemEvents(nil))
	creator, _ := groupPrincipal(t, pool, "picker-creator", "machine_jobs.create")
	staff, _ := groupPrincipal(t, pool, "picker-staff", "machine_jobs.create", "attendance.read", "people.read.all")
	nobody, _ := groupPrincipal(t, pool, "picker-nobody", "attendance.read")

	here := machinelogbook.PartySearch{CheckedIn: true, Limit: 200}
	parties, err := service.SearchBillingParties(ctx, staff, here)
	if err != nil || len(parties) != 2 {
		t.Fatalf("people who are here = %+v, %v", parties, err)
	}
	for _, party := range parties {
		if party.CheckedInAt == nil {
			t.Errorf("%s has no check-in time", party.DisplayName)
		}
		if party.Email == nil || party.SharesName != (party.ID == lena) {
			t.Errorf("person for a reader of people = %+v", party)
		}
	}
	if _, err = service.SearchBillingParties(ctx, creator, here); !errors.Is(err, apperror.PermissionDenied) {
		t.Errorf("who is here without attendance.read = %v", err)
	}
	if _, err = service.SearchOperators(ctx, creator, here); !errors.Is(err, apperror.PermissionDenied) {
		t.Errorf("operators who are here without attendance.read = %v", err)
	}
	if _, err = service.SearchBillingParties(ctx, nobody, here); !errors.Is(err, apperror.PermissionDenied) {
		t.Errorf("search without a lookup permission = %v", err)
	}

	search := func(text string) machinelogbook.PartySearch { return machinelogbook.PartySearch{Text: text, Limit: 25} }
	// Without attendance.read and people.read.all the shared name still carries the address, but nothing else.
	parties, err = service.SearchBillingParties(ctx, creator, search("huber"))
	if err != nil || len(parties) != 2 {
		t.Fatalf("shared name = %+v, %v", parties, err)
	}
	for _, party := range parties {
		if !party.SharesName || party.Email == nil || party.CheckedInAt != nil || party.ShowProfileImage {
			t.Errorf("shared name for a job creator = %+v", party)
		}
	}
	parties, err = service.SearchBillingParties(ctx, creator, search("alicia"))
	if err != nil || len(parties) != 1 || parties[0].Email != nil {
		t.Errorf("a unique name for a job creator carries an address: %+v, %v", parties, err)
	}
	parties, err = service.SearchBillingParties(ctx, staff, search("huber"))
	if err != nil {
		t.Fatal(err)
	}
	for _, party := range parties {
		if party.ShowProfileImage != (party.ID == lena) {
			t.Errorf("picture of %s = %v", party.ID, party.ShowProfileImage)
		}
	}

	// A part of an address finds people only for those who may read them; the whole address does for everybody.
	for _, check := range []struct {
		name  string
		text  string
		found int
	}{{"part", "uber.le", 0}, {"whole", "Huber.Lena@example.test", 1}} {
		parties, err = service.SearchBillingParties(ctx, creator, search(check.text))
		if err != nil || len(parties) != check.found {
			t.Errorf("%s of an address for a job creator = %+v, %v", check.name, parties, err)
		}
	}
	parties, err = service.SearchBillingParties(ctx, staff, search("uber.le"))
	if err != nil || len(parties) != 1 || parties[0].ID != otherLena {
		t.Errorf("part of an address for staff = %+v, %v", parties, err)
	}

	// Whole names lead, so a short one is not lost behind the limit.
	parties, err = service.SearchBillingParties(ctx, staff, machinelogbook.PartySearch{Text: "li", Limit: 1})
	if err != nil || len(parties) != 1 || parties[0].ID != bo {
		t.Errorf("whole short name = %+v, %v", parties, err)
	}

	// Orders tell their customers apart by the same rule.
	orderService := orders.NewService(pool, service)
	orderReader, _ := groupPrincipal(t, pool, "picker-orders", "orders.read")
	orderStaff, _ := groupPrincipal(t, pool, "picker-orders-staff", "orders.read", "people.read.all")
	orderOf := map[uuid.UUID]uuid.UUID{lena: ids.New(), bo: ids.New()}
	exec(`INSERT INTO orders(id,reference,customer_kind,customer_person_id) VALUES($1,'O-2026-900001','person',$2)`, orderOf[lena], lena)
	exec(`INSERT INTO orders(id,reference,customer_kind,customer_person_id) VALUES($1,'O-2026-900002','person',$2)`, orderOf[bo], bo)
	for _, check := range []struct {
		name            string
		reader          authorization.Principal
		customer        uuid.UUID
		address, shares bool
		image           bool
	}{
		{"shared name, orders only", orderReader, lena, true, true, false},
		{"unique name, orders only", orderReader, bo, false, false, false},
		{"shared name, reader of people", orderStaff, lena, true, true, true},
		{"unique name, reader of people", orderStaff, bo, true, false, false},
	} {
		order, orderErr := orderService.Get(ctx, check.reader, orderOf[check.customer])
		if orderErr != nil {
			t.Fatal(orderErr)
		}
		list, listErr := orderService.List(ctx, check.reader, "", "", &check.customer, 1, 25)
		if listErr != nil || len(list.Items) != 1 {
			t.Fatalf("%s: list = %+v, %v", check.name, list, listErr)
		}
		for _, got := range []orders.Order{order, list.Items[0]} {
			if (got.CustomerEmail != nil) != check.address || got.CustomerSharesName != check.shares ||
				got.ShowCustomerImage != check.image {
				t.Errorf("%s = %v, %v, %v", check.name, got.CustomerEmail, got.CustomerSharesName, got.ShowCustomerImage)
			}
		}
	}

	// So do jobs, for the customer and the operator, in the list and on their own; without the check-in time.
	machine := ids.New()
	job := ids.New()
	process := ids.New()
	exec(`INSERT INTO processes(id,name,integration) VALUES($1,'Picker process','none')`, process)
	exec(`INSERT INTO machines(id,process_id,name) VALUES($1,$2,'Picker machine')`, machine, process)
	exec(`INSERT INTO machine_jobs(id,display_id,machine_id,customer_person_id,operator_person_id)
		VALUES($1,'J-2026-900001',$2,$3,$4)`, job, machine, lena, bo)
	exec(`INSERT INTO machine_runs(id,display_id,machine_id,source,job_id,started_at,ended_at,outcome)
		VALUES($1,'R-2026-900001',$2,'manual',$3,now()-interval '2 hours',now()-interval '1 hour','successful')`, ids.New(), machine, job)
	jobReader, _ := groupPrincipal(t, pool, "picker-jobs", "machine_jobs.read")
	single, err := service.GetJob(ctx, jobReader, job)
	if err != nil {
		t.Fatal(err)
	}
	items, _, err := service.ListWorkItems(ctx, jobReader, machinelogbook.WorkItemFilters{Page: 1, PageSize: 25})
	if err != nil || len(items) != 1 {
		t.Fatalf("work items = %+v, %v", items, err)
	}
	for _, got := range []struct {
		customer *machinelogbook.BillingParty
		operator *machinelogbook.Operator
	}{{single.Customer, single.Operator}, {items[0].Customer, items[0].Operator}} {
		if !got.customer.SharesName || got.customer.Email == nil || got.customer.ShowProfileImage ||
			got.customer.CheckedInAt != nil || got.operator.Email != nil {
			t.Errorf("job for a reader of jobs = %+v, %+v", got.customer, got.operator)
		}
	}

	// Operators need an account; nobody who is here has one.
	operators, err := service.SearchOperators(ctx, staff, here)
	if err != nil || len(operators) != 0 {
		t.Errorf("operators who are here = %+v, %v", operators, err)
	}
}
