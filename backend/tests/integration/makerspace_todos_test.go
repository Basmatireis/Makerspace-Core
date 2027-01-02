package integration_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/google/uuid"
)

func TestMakerspaceTodosAreForTheWholeTeam(t *testing.T) {
	pool := statementPool(t)
	ctx := testContext(t)
	f := newTaskFixture(t, pool, "wgt-makerspace")
	nobody, _ := groupPrincipal(t, pool, "wgt-makerspace-nobody")

	create := func(p authorization.Principal, input workinggroups.CreateTodoInput) (workinggroups.TodoDetail, error) {
		return f.service.CreateTodo(ctx, p, input, nil)
	}
	if _, err := create(nobody, workinggroups.CreateTodoInput{Title: "x"}); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("create without read = %v", err)
	}
	// Nothing of a group fits a to-do of the whole makerspace, and one that repeats needs a date.
	seven := 7
	for name, input := range map[string]workinggroups.CreateTodoInput{
		"column":         {Title: "x", ColumnID: &f.columnTodo},
		"machine":        {Title: "x", MachineID: &f.machine},
		"repeat undated": {Title: "x", RepeatEveryDays: &seven},
	} {
		if _, err := create(f.manager, input); err == nil {
			t.Fatalf("%s was accepted", name)
		} else {
			requireAppError(t, err, http.StatusUnprocessableEntity, "")
		}
	}
	assertCount(t, pool, `SELECT count(*) FROM working_group_todos`, 0)

	// Somebody in no group adds one without a date; everybody sees, edits and discusses it.
	todo, err := create(f.outsider, workinggroups.CreateTodoInput{Title: "Empty the bin"})
	if err != nil || todo.Todo.GroupID != nil || todo.Todo.ColumnID != nil || todo.Todo.DueOn != nil || todo.Todo.GroupName != "" {
		t.Fatalf("todo = %+v, %v", todo.Todo, err)
	}
	id := todo.Todo.ID
	for _, p := range []authorization.Principal{f.outsider, f.member, f.lead, f.manager} {
		items, err := f.service.ListTodos(ctx, p, nil)
		if err != nil || len(items) != 1 || items[0].ID != id {
			t.Fatalf("todos = %+v, %v", items, err)
		}
	}
	if items, err := f.service.ListTodos(ctx, f.manager, &f.group.ID); err != nil || len(items) != 0 {
		t.Fatalf("the group's todos = %+v, %v", items, err)
	}
	if _, err := f.service.GetTodo(ctx, nobody, id); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("get without read = %v", err)
	}
	if _, err := f.service.MarkTodoDone(ctx, nobody, id, nil); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("done without read = %v", err)
	}
	if _, err := f.service.AddTodoComment(ctx, f.member, id, workinggroups.CommentInput{Text: "The blue one"}, nil); err != nil {
		t.Fatal(err)
	}

	// Everybody takes it themselves; giving it to somebody else is for leads and management.
	assign := func(p authorization.Principal, person uuid.UUID) (workinggroups.TodoDetail, error) {
		current, err := f.service.GetTodo(ctx, p, id)
		if err != nil {
			t.Fatal(err)
		}
		return f.service.UpdateTodo(ctx, p, id, workinggroups.UpdateTodoInput{
			ExpectedVersion: current.Todo.Version, Assignee: workinggroups.OptionalID{Set: true, Value: &person},
		}, nil)
	}
	if taken, err := assign(f.outsider, f.outsiderID); err != nil || !taken.Todo.IsMine {
		t.Fatalf("taking = %+v, %v", taken.Todo, err)
	}
	if _, err := assign(f.member, f.outsiderID); err != nil {
		t.Fatalf("keeping the assignee = %v", err)
	}
	if _, err := assign(f.member, f.leadID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("member assigning somebody else = %v", err)
	}
	if _, err := create(f.member, workinggroups.CreateTodoInput{Title: "x", AssigneePersonID: &f.leadID}); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("member creating for somebody else = %v", err)
	}
	if _, err := assign(f.lead, ids.New()); err == nil {
		t.Fatal("an unknown person was accepted")
	}
	given, err := assign(f.lead, f.memberID)
	if err != nil || given.Todo.Assignee == nil || given.Todo.Assignee.ID != f.memberID {
		t.Fatalf("lead assigning = %+v, %v", given.Todo, err)
	}

	// Only the assignee gives it back; nobody else takes it away or over.
	release := func(p authorization.Principal) error {
		current, err := f.service.GetTodo(ctx, p, id)
		if err != nil {
			t.Fatal(err)
		}
		given, err = f.service.UpdateTodo(ctx, p, id, workinggroups.UpdateTodoInput{
			ExpectedVersion: current.Todo.Version, Assignee: workinggroups.OptionalID{Set: true},
		}, nil)
		return err
	}
	if err := release(f.outsider); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("taking it away = %v", err)
	}
	if _, err := assign(f.outsider, f.outsiderID); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("taking it over = %v", err)
	}
	if err := release(f.member); err != nil || given.Todo.Assignee != nil {
		t.Fatalf("giving it back = %+v, %v", given.Todo, err)
	}

	// The date comes and goes, but not while the to-do repeats; a to-do of a group always has one.
	version := given.Todo.Version
	due := time.Now().UTC().AddDate(0, 0, 1).Truncate(24 * time.Hour)
	dated, err := f.service.UpdateTodo(ctx, f.outsider, id, workinggroups.UpdateTodoInput{
		ExpectedVersion: version, DueOn: workinggroups.OptionalDate{Set: true, Value: &due},
		RepeatEveryDays: workinggroups.OptionalInt{Set: true, Value: &seven},
	}, nil)
	if err != nil || dated.Todo.DueOn == nil || !dated.Todo.DueOn.Equal(due) {
		t.Fatalf("dated = %+v, %v", dated.Todo, err)
	}
	undated := workinggroups.UpdateTodoInput{ExpectedVersion: dated.Todo.Version, DueOn: workinggroups.OptionalDate{Set: true}}
	_, err = f.service.UpdateTodo(ctx, f.outsider, id, undated, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	_, err = f.service.UpdateTodo(ctx, f.outsider, id, workinggroups.UpdateTodoInput{ExpectedVersion: dated.Todo.Version, ColumnID: &f.columnTodo}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	grouped, err := create(f.member, workinggroups.CreateTodoInput{GroupID: &f.group.ID, Title: "Secret of the group", DueOn: &due})
	if err != nil {
		t.Fatal(err)
	}
	undated.ExpectedVersion = grouped.Todo.Version
	_, err = f.service.UpdateTodo(ctx, f.member, grouped.Todo.ID, undated, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")

	// Ticked off by anybody; the next one is open to everybody again.
	done, err := f.service.MarkTodoDone(ctx, f.outsider, id, nil)
	if err != nil || done.NextTodoID == nil {
		t.Fatalf("done = %+v, %v", done, err)
	}
	next, err := f.service.GetTodo(ctx, f.outsider, *done.NextTodoID)
	if err != nil || next.Todo.GroupID != nil || next.Todo.Assignee != nil || next.Todo.DueOn == nil {
		t.Fatalf("next = %+v, %v", next.Todo, err)
	}
	// Reopened and done again, no second successor appears.
	if _, err := f.service.ReopenTodo(ctx, f.member, id, nil); err != nil {
		t.Fatal(err)
	}
	if again, err := f.service.MarkTodoDone(ctx, f.member, id, nil); err != nil || again.NextTodoID != nil {
		t.Fatalf("done again = %+v, %v", again, err)
	}
	if err := f.service.DeleteTodo(ctx, f.outsider, id, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action LIKE 'working_group_todo.%' AND resource_id = $1`, 10, id)
}

func TestMakerspaceTodosTakeNoLinks(t *testing.T) {
	f := newProjectFixture(t, "wgt-nolink")
	ctx := testContext(t)
	purchase := f.buy(t, f.member, workinggroups.HowSelf, "Lens", 1, "20.00")
	todo, err := f.service.CreateTodo(ctx, f.member, workinggroups.CreateTodoInput{Title: "Tidy up"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.SetTodoLink(ctx, f.member, todo.Todo.ID, workinggroups.LinkInput{
		ExpectedVersion: todo.Todo.Version, PurchaseID: &purchase.ID,
	}, nil); !apperror.IsCode(err, "working_group_link_other_group") {
		t.Fatalf("link = %v", err)
	}
}

// A workshop screen gets the to-dos of the whole makerspace without any name; to-dos of a group never leave it, and no
// other display gets the list.
func TestSignageWorkshopScreenShowsMakerspaceTodos(t *testing.T) {
	g := newConnectorEnv(t)
	ctx := testContext(t)
	staff := g.allStaff()
	svc, admin := g.fixture.service, g.fixture.admin
	printer := g.bambu("Workshop printer", "bambu_h2d", "192.168.1.95", "30000005")
	f := newTaskFixture(t, g.pool, "wgt-screen")

	publish := func(name string, widget string) *http.Client {
		t.Helper()
		input := sceneInput(name)
		input.Blocks = widgetBlocks(json.RawMessage(widget))
		scene, err := svc.CreateScene(ctx, admin, input, nil)
		if err != nil {
			t.Fatal(err)
		}
		shown, player := g.pair(staff, name+" display", sceneList(scene.ID))
		g.expect(g.as(staff, http.MethodPost, "/signage/displays/"+shown["id"].(string)+"/publish", nil), http.StatusOK)
		return player
	}
	workshop := publish("Workshop", fmt.Sprintf(
		`{"type":"workshop","name":"Makerspace","logoMediaId":null,
		"colors":{"primary":"#534ea6","secondary":"#e87724","accent":"#ffbf00"},"appearance":"light","darkFrom":"17:00",
		"darkUntil":"08:00","machines":[{"machineId":%q,"drawing":"h2d"}]}`, printer,
	))
	clock := publish("Clock", `{"type":"clock","mode":"time"}`)
	live := func(player *http.Client) map[string]any {
		t.Helper()
		return g.expect(g.do(player, "", http.MethodGet, "/signage/player/live", nil), http.StatusOK)
	}
	create := func(p authorization.Principal, input workinggroups.CreateTodoInput) uuid.UUID {
		t.Helper()
		todo, err := f.service.CreateTodo(ctx, p, input, nil)
		if err != nil {
			t.Fatal(err)
		}
		return todo.Todo.ID
	}

	if todos, ok := live(workshop)["todos"].([]any); !ok || len(todos) != 0 {
		t.Fatalf("no to-dos: %v", live(workshop)["todos"])
	}
	now, seven := time.Now().UTC(), 7
	undated := create(f.member, workinggroups.CreateTodoInput{Title: "Empty the bin", AssigneePersonID: &f.memberID})
	dated := create(f.member, workinggroups.CreateTodoInput{Title: "Order filament", DueOn: ptr(now.AddDate(0, 0, 20))})
	create(f.member, workinggroups.CreateTodoInput{Title: "Water the plants", DueOn: ptr(now.AddDate(0, 0, 5)), RepeatEveryDays: &seven})
	create(f.member, workinggroups.CreateTodoInput{GroupID: &f.group.ID, Title: "Only for the group", DueOn: &now})

	data := live(workshop)
	todos := data["todos"].([]any)
	if len(todos) != 2 {
		t.Fatalf("todos = %v", todos)
	}
	first, second := todos[0].(map[string]any), todos[1].(map[string]any)
	if first["id"] != dated.String() || first["taken"] != false || first["dueOn"] == nil || len(first) != 4 ||
		second["id"] != undated.String() || second["title"] != "Empty the bin" || second["taken"] != true || len(second) != 3 {
		t.Fatalf("todos = %v", todos)
	}
	machines := data["machines"].([]any)
	if len(machines) != 1 || machines[0].(map[string]any)["outOfService"] != false {
		t.Fatalf("machines = %v", machines)
	}
	if other := live(clock); other["todos"] != nil {
		t.Fatalf("clock display lists to-dos: %v", other["todos"])
	}

	// A to-do just ticked off stays for a moment, so that the screen can strike it through.
	if _, err := f.service.MarkTodoDone(ctx, f.outsider, undated, nil); err != nil {
		t.Fatal(err)
	}
	if todos = live(workshop)["todos"].([]any); len(todos) != 2 || todos[1].(map[string]any)["doneAt"] == nil {
		t.Fatalf("just done = %v", todos)
	}
	if _, err := g.pool.Exec(ctx, `UPDATE working_group_todos SET done_at = done_at - interval '1 minute' WHERE id = $1`, undated); err != nil {
		t.Fatal(err)
	}
	if todos = live(workshop)["todos"].([]any); len(todos) != 1 {
		t.Fatalf("a minute later = %v", todos)
	}

	// A machine out of service says so.
	if _, err := g.pool.Exec(ctx, `UPDATE machines SET condition = 'maintenance' WHERE id = $1`, printer); err != nil {
		t.Fatal(err)
	}
	if machine := live(workshop)["machines"].([]any)[0].(map[string]any); machine["outOfService"] != true {
		t.Fatalf("machine = %v", machine)
	}
}
