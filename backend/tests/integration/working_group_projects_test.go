package integration_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/invoicing"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	requestsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/subjectrequests/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
)

type sentMail struct {
	// to is empty for the wiRef address.
	to          string
	subject     string
	paragraphs  []string
	attachments []mailservice.Attachment
}

// wirefStub records the messages the service sends to the wiRef address.
type wirefStub struct {
	mu   sync.Mutex
	sent []sentMail
	fail bool
}

func (s *wirefStub) SendMessage(ctx context.Context, subject string, paragraphs []string, attachments []mailservice.Attachment) invoicing.Outcome {
	return s.SendMessageTo(ctx, "", subject, paragraphs, attachments)
}

func (s *wirefStub) SendMessageTo(_ context.Context, to, subject string, paragraphs []string, attachments []mailservice.Attachment) invoicing.Outcome {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail {
		return invoicing.Outcome{Status: invoicing.DeliveryFailed, FailureCode: "send_failed"}
	}
	s.sent = append(s.sent, sentMail{to, subject, paragraphs, attachments})
	return invoicing.Outcome{Status: invoicing.DeliverySent}
}

func (s *wirefStub) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.sent)
}

func (m sentMail) names() []string {
	out := make([]string, 0, len(m.attachments))
	for _, a := range m.attachments {
		out = append(out, a.Name)
	}
	return out
}

func (m sentMail) attachment(name string) []byte {
	for _, a := range m.attachments {
		if a.Name == name {
			return a.Data
		}
	}
	return nil
}

type projectFixture struct {
	financeFixture
	mail *wirefStub
}

func newProjectFixture(t *testing.T, tag string) projectFixture {
	t.Helper()
	f := projectFixture{financeFixture: newFinanceFixture(t, tag), mail: &wirefStub{}}
	f.service.WithWiRefMailer(f.mail)
	mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET request_responsible_person_id = $1`, f.finance.PersonID)
	return f
}

func is(t *testing.T, err error, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("error = %v, want %v", err, want)
	}
}

// day is a day this many days from now.
func (f projectFixture) day(ahead int) *time.Time {
	d := time.Now().UTC().AddDate(0, 0, ahead).Truncate(24 * time.Hour)
	return &d
}

func (f projectFixture) budget(source string) workinggroups.BudgetChoice {
	if source == workinggroups.BudgetGroup {
		return workinggroups.BudgetChoice{Source: source, GroupID: &f.group.ID}
	}
	return workinggroups.BudgetChoice{Source: source}
}

func (f projectFixture) setBudget(t *testing.T, p workinggroups.Project, source, reason string) workinggroups.Project {
	t.Helper()
	p, err := f.service.SetProjectBudget(testContext(t), f.finance, p.ID, p.Version, f.budget(source), reason, nil)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// formOf is the newest form of a kind.
func formOf(t *testing.T, p workinggroups.Project, kind string) workinggroups.Form {
	t.Helper()
	for _, form := range p.Forms {
		if form.Kind == kind {
			return form
		}
	}
	t.Fatalf("project %s has no %s: %+v", p.Title, kind, p.Forms)
	return workinggroups.Form{}
}

// handInRequest hands the Projektantrag of a project in on paper.
func (f projectFixture) handInRequest(t *testing.T, p workinggroups.Project) workinggroups.Project {
	t.Helper()
	form := formOf(t, p, workinggroups.FormProjectRequest)
	if _, err := f.service.SendForm(testContext(t), f.finance, form.ID, form.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	return f.get(t, p.ID)
}

func (f projectFixture) project(t *testing.T, title, itemAmount string) workinggroups.Project {
	t.Helper()
	ctx := testContext(t)
	p, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{
		GroupID: &f.group.ID,
		ProjectFields: workinggroups.ProjectFields{
			Title: title, Goal: "Build it", People: 3, PlannedIncome: "0", StartsOn: f.day(20), EndsOn: f.day(21),
			Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetGroup, GroupID: &f.group.ID},
		},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	p, err = f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: "Part", Quantity: 1, UnitPrice: itemAmount}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// planned adds a planned purchase with a link to the first item of the project.
func (f projectFixture) planned(t *testing.T, p workinggroups.Project, price string) workinggroups.Purchase {
	t.Helper()
	link := "https://shop.example/part"
	items, err := f.service.CreatePurchases(testContext(t), f.lead, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowSelf, ProjectID: &p.ID, ProjectItemID: &p.Items[0].ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Part", Link: &link, Quantity: 1, UnitPrice: price}},
	}, nil)
	if err != nil || len(items) != 1 {
		t.Fatalf("planned purchase: %v", err)
	}
	return items[0]
}

func (f projectFixture) get(t *testing.T, id uuid.UUID) workinggroups.Project {
	t.Helper()
	p, err := f.service.GetProject(testContext(t), f.finance, id)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func (f projectFixture) submit(t *testing.T, p workinggroups.Project) workinggroups.Project {
	t.Helper()
	p, err := f.service.SubmitProject(testContext(t), f.lead, p.ID, p.Version, nil)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func (f projectFixture) approve(t *testing.T, p workinggroups.Project, source string) workinggroups.Project {
	t.Helper()
	choice := f.budget(source)
	p, err := f.service.ApproveProject(testContext(t), f.finance, p.ID, workinggroups.ApproveProjectInput{ExpectedVersion: p.Version, Budget: &choice}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestWorkingGroupProjectsAreVisibleToMembersManagementAndFinanceManagersOnly(t *testing.T) {
	f := newProjectFixture(t, "wgp-vis")
	ctx := testContext(t)
	p := f.project(t, "Visible", "50")
	_, err := f.service.GetProject(ctx, f.outsider, p.ID)
	is(t, err, apperror.NotFound)
	if list, _, err := f.service.ListProjects(ctx, f.outsider, workinggroups.ProjectFilter{}); err != nil || len(list) != 0 {
		t.Fatalf("outsider sees %d projects (%v)", len(list), err)
	}
	is(t, f.service.DeleteProject(ctx, f.outsider, p.ID, nil), apperror.NotFound)
	_, err = f.service.CreateProject(ctx, f.outsider, workinggroups.CreateProjectInput{GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "x", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}}}, nil)
	is(t, err, apperror.NotFound)

	// Management acts as the lead of every group: it sees, starts, edits, submits and deletes the group's projects.
	seen, err := f.service.GetProject(ctx, f.manager, p.ID)
	if err != nil || !seen.CanEdit || !seen.CanSubmit || seen.CanDecide {
		t.Fatalf("manager project = %+v, %v", seen, err)
	}
	own, err := f.service.CreateProject(ctx, f.manager, workinggroups.CreateProjectInput{GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "By management", People: 0, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}}}, nil)
	if err != nil || own.People != 0 {
		t.Fatalf("project with 0 people = %+v, %v", own, err)
	}
	if err := f.service.DeleteProject(ctx, f.manager, own.ID, nil); err != nil {
		t.Fatal(err)
	}
	list, truncated, err := f.service.ListProjects(ctx, f.finance, workinggroups.ProjectFilter{GroupID: &f.group.ID})
	if err != nil || len(list) != 1 || truncated || len(list[0].Items) != 0 {
		t.Fatalf("finance list = %d %v %v", len(list), truncated, err)
	}
	if _, err := f.service.GetProject(ctx, f.member, p.ID); err != nil {
		t.Fatal(err)
	}
	// Without working_groups.read nothing is reachable.
	noRead, _ := groupPrincipal(t, f.pool, "wgp-vis-noread")
	_, err = f.service.GetProject(ctx, noRead, p.ID)
	is(t, err, apperror.PermissionDenied)
	// A finance manager who is no member may not start a project.
	_, err = f.service.CreateProject(ctx, f.finance, workinggroups.CreateProjectInput{GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "x", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}}}, nil)
	is(t, err, apperror.PermissionDenied)
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE action = 'working_group_project.created' AND resource_id = $1`, 1, p.ID)
}

func TestWorkingGroupProjectDenialsPerOperation(t *testing.T) {
	f := newProjectFixture(t, "wgp-deny")
	ctx := testContext(t)
	p := f.project(t, "Denials", "50")
	input := workinggroups.UpdateProjectInput{ExpectedVersion: p.Version, ProjectFields: workinggroups.ProjectFields{Title: "x", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}}}
	// A plain member may neither edit the fields nor hand in, decide, complete or change the cost plan.
	_, err := f.service.UpdateProject(ctx, f.member, p.ID, input, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.SubmitProject(ctx, f.member, p.ID, p.Version, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.CreateProjectItem(ctx, f.member, p.ID, workinggroups.ProjectItemInput{Text: "x", Quantity: 1, UnitPrice: "1"}, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.SetAwarenessConcept(ctx, f.member, p.ID, pdfUpload("c.pdf"), nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.RequestProjectAdvance(ctx, f.member, p.ID, workinggroups.AdvanceInput{ExpectedVersion: p.Version}, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.ReopenProject(ctx, f.member, p.ID, p.Version, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.StopProject(ctx, f.member, p.ID, p.Version, "no", nil)
	is(t, err, apperror.PermissionDenied)
	is(t, f.service.DeleteProject(ctx, f.member, p.ID, nil), apperror.PermissionDenied)
	// The lead is no finance manager.
	for name, call := range map[string]func() error{
		"return":  func() error { _, err := f.service.ReturnProject(ctx, f.lead, p.ID, p.Version, "no", nil); return err },
		"decline": func() error { _, err := f.service.DeclineProject(ctx, f.lead, p.ID, p.Version, "no", nil); return err },
		"approve": func() error {
			_, err := f.service.ApproveProject(ctx, f.lead, p.ID, workinggroups.ApproveProjectInput{ExpectedVersion: p.Version}, nil)
			return err
		},
		"decision": func() error {
			_, err := f.service.RecordWiRefDecision(ctx, f.lead, p.ID, workinggroups.WiRefDecisionInput{ExpectedVersion: p.Version, Number: "PA"}, nil)
			return err
		},
		"budget": func() error {
			_, err := f.service.SetProjectBudget(ctx, f.lead, p.ID, p.Version, f.budget(workinggroups.BudgetExternal), "", nil)
			return err
		},
		"request": func() error {
			_, err := f.service.CreateProjectRequestForm(ctx, f.lead, p.ID, p.Version, nil)
			return err
		},
		"advance back": func() error {
			_, err := f.service.ReturnProjectAdvance(ctx, f.lead, p.ID, p.Version, nil)
			return err
		},
		"event": func() error {
			_, err := f.service.SetProjectEvent(ctx, f.lead, p.ID, p.Version, nil, nil)
			return err
		},
	} {
		if err := call(); !errors.Is(err, apperror.PermissionDenied) {
			t.Fatalf("%s by the lead: %v", name, err)
		}
	}
	// A member who is no lead may not complete; outsiders see nothing.
	_, err = f.service.CompleteProject(ctx, f.member, p.ID, p.Version, "", nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.CompleteProject(ctx, f.outsider, p.ID, p.Version, "", nil)
	is(t, err, apperror.NotFound)
	// Wrong state is a conflict, a stale version too.
	_, err = f.service.CompleteProject(ctx, f.lead, p.ID, p.Version, "", nil)
	if !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("complete a draft: %v", err)
	}
	_, err = f.service.UpdateProject(ctx, f.lead, p.ID, workinggroups.UpdateProjectInput{ExpectedVersion: p.Version + 5, ProjectFields: input.ProjectFields}, nil)
	is(t, err, apperror.StaleWrite)
}

func TestWorkingGroupProjectChecklistGuardsTheHandIn(t *testing.T) {
	f := newProjectFixture(t, "wgp-check")
	ctx := testContext(t)
	p, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{
		GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "Open", People: 2, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.SubmitProject(ctx, f.lead, p.ID, p.Version, nil)
	var app *apperror.Error
	if !errors.As(err, &app) || app.Code != "project_checklist_open" {
		t.Fatalf("submit: %v", err)
	}
	open, _ := app.Details["open"].([]string)
	if len(open) != 3 || open[0] != "goal_missing" || open[1] != "dates_missing" || open[2] != "items_missing" {
		t.Fatalf("open = %v", open)
	}
	p, err = f.service.UpdateProject(ctx, f.lead, p.ID, workinggroups.UpdateProjectInput{
		ExpectedVersion: p.Version, ProjectFields: workinggroups.ProjectFields{
			Title: "Open", Goal: "g", People: 2, PlannedIncome: "0", StartsOn: f.day(1), EndsOn: f.day(1), Budget: f.budget(workinggroups.BudgetShared),
		},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Forty spools for 15 each are 600 together, but the price of one piece decides about the offers.
	p, err = f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: "Filament", Quantity: 40, UnitPrice: "15"}, nil)
	if err != nil || !p.Checklist.Complete || p.Items[0].NeedsOffers || p.Items[0].PlannedAmount != "600.00" || p.Items[0].UnitPrice != "15.00" || !p.WiRefNeeded {
		t.Fatalf("filament = %+v %v", p, err)
	}
	// One piece at the offers threshold needs three offers.
	p, err = f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: "Big", Quantity: 1, UnitPrice: "600"}, nil)
	if err != nil || p.Checklist.Complete || !strings.HasPrefix(p.Checklist.Open[0], "item_needs_offers:") {
		t.Fatalf("checklist = %+v %v", p.Checklist, err)
	}
	big := p.Items[1].ID
	for i, shop := range []string{"A", "B", "C"} {
		if p, err = f.service.CreateProjectOffer(ctx, f.lead, p.ID, big, workinggroups.ProjectOfferInput{Shop: shop, Price: []string{"600", "620", "640"}[i]}, nil); err != nil {
			t.Fatal(err)
		}
	}
	if !p.Checklist.Complete {
		t.Fatalf("checklist = %+v", p.Checklist)
	}
	if p = f.submit(t, p); p.Status != workinggroups.ProjectSubmitted {
		t.Fatalf("status = %s", p.Status)
	}
	// Once submitted the lead cannot edit; a finance manager returns it and the lead can edit again.
	_, err = f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: "More", Quantity: 1, UnitPrice: "1"}, nil)
	if !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("edit after hand-in: %v", err)
	}
	_, err = f.service.ReturnProject(ctx, f.finance, p.ID, p.Version, "", nil)
	if !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("return without reason: %v", err)
	}
	p, err = f.service.ReturnProject(ctx, f.finance, p.ID, p.Version, "Please add details", nil)
	if err != nil || p.Status != workinggroups.ProjectReturned || len(p.History) < 3 || p.History[len(p.History)-1].Reason != "Please add details" {
		t.Fatalf("return: %+v %v", p, err)
	}
	if _, err = f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: "More", Quantity: 1, UnitPrice: "1"}, nil); err != nil {
		t.Fatal(err)
	}
}

func TestWorkingGroupProjectWithoutWiRefRunsAndApprovesItsPlannedPurchases(t *testing.T) {
	f := newProjectFixture(t, "wgp-run")
	ctx := testContext(t)
	p := f.project(t, "Small", "80")
	pu := f.planned(t, p, "80")
	if pu.Status != workinggroups.PurchasePlanned || pu.ProjectID == nil {
		t.Fatalf("purchase = %+v", pu)
	}
	// Planned purchases count in no figure and cannot be approved on their own.
	if g := f.groupFigures(t); g.Reserved != "0.00" {
		t.Fatalf("figures = %+v", g)
	}
	_, err := f.service.ApprovePurchase(ctx, f.finance, pu.ID, pu.Version, nil)
	if !apperror.IsCode(err, "working_group_purchase_state") {
		t.Fatalf("approve planned: %v", err)
	}
	p = f.submit(t, f.get(t, p.ID))
	p = f.approve(t, p, workinggroups.BudgetGroup)
	if p.Status != workinggroups.ProjectRunning || p.WiRefNeeded || f.mail.count() != 0 || len(p.Forms) != 0 {
		t.Fatalf("project = %+v mails %d", p, f.mail.count())
	}
	if got := f.getPurchase(t, pu.ID); got.Status != workinggroups.PurchaseApproved {
		t.Fatalf("purchase status = %s", got.Status)
	}
	// The purchase is counted once: its 80 are reserved by the purchase, the project adds nothing on top.
	if g := f.groupFigures(t); g.Reserved != "80.00" {
		t.Fatalf("figures = %+v", g)
	}
	// The project threshold does not apply to purchases of a running project.
	link := "https://shop.example/big"
	big, err := f.service.CreatePurchases(ctx, f.member, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowSelf, ProjectID: &p.ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Big", Link: &link, Quantity: 1, UnitPrice: "250"}},
	}, nil)
	if err != nil || big[0].NeedsProject {
		t.Fatalf("running project purchase: %+v %v", big, err)
	}
	if _, err := f.service.ApprovePurchase(ctx, f.finance, big[0].ID, big[0].Version, nil); err != nil {
		t.Fatalf("approve in a running project: %v", err)
	}
	// Without the project the same purchase is refused.
	plain := f.buy(t, f.member, workinggroups.HowSelf, "Plain big", 1, "250")
	_, err = f.service.ApprovePurchase(ctx, f.finance, plain.ID, plain.Version, nil)
	if !apperror.IsCode(err, "purchase_needs_project") {
		t.Fatalf("plain: %v", err)
	}
	// While something is not paid yet only a finance manager closes the project.
	p = f.get(t, p.ID)
	_, err = f.service.CompleteProject(ctx, f.lead, p.ID, p.Version, "", nil)
	requireAppError(t, err, http.StatusConflict, "project_unsettled")
	p, err = f.service.CompleteProject(ctx, f.finance, p.ID, p.Version, "Done and dusted", nil)
	if err != nil || p.Status != workinggroups.ProjectCompleted || p.CompletionReport != "Done and dusted" {
		t.Fatalf("complete: %+v %v", p, err)
	}
	for _, action := range []string{"approved", "completed"} {
		assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE resource_id = $1 AND action = 'working_group_project.'||$2`, 1, p.ID, action)
	}
}

func (f projectFixture) getPurchase(t *testing.T, id uuid.UUID) workinggroups.Purchase {
	t.Helper()
	return f.financeFixture.get(t, id)
}

func TestWorkingGroupProjectNeedingTheWiRefSendsOneMailAndRecordsTheDecision(t *testing.T) {
	f := newProjectFixture(t, "wgp-wiref")
	ctx := testContext(t)
	p, offers := f.withOffers(t, "Big plan")
	item := p.Items[0].ID
	p, err := f.service.SetAwarenessConcept(ctx, f.lead, p.ID, pdfUpload("concept.pdf"), nil)
	if err != nil || !p.HasAwarenessConcept || f.mail.count() != 0 {
		t.Fatalf("concept: %+v %v", p, err)
	}
	if p = f.submit(t, p); !p.WiRefNeeded {
		t.Fatal("a planned total above the project threshold needs HTU")
	}
	p = f.approve(t, p, workinggroups.BudgetGroup)
	form := formOf(t, p, workinggroups.FormProjectRequest)
	if p.Status != workinggroups.ProjectWiRef || form.Status != workinggroups.FormSign || f.mail.count() != 0 {
		t.Fatalf("project = %+v mails %d", p, f.mail.count())
	}
	// Nothing goes out, and nothing is decided, before the form is signed.
	_, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil)
	requireAppError(t, err, http.StatusConflict, "form_unsigned")
	decision := workinggroups.WiRefDecisionInput{ExpectedVersion: p.Version, Number: "PA-2026-114"}
	_, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, decision, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_project_state")
	// Only finance managers get, sign and send the Projektantrag; members see where it is.
	for who, principal := range map[string]authorization.Principal{"member": f.member, "lead": f.lead, "manager": f.manager} {
		seen := formOf(t, mustGet(t, f, principal, p.ID), workinggroups.FormProjectRequest)
		if seen.CanSign || seen.CanSend || seen.CanAnswer {
			t.Fatalf("%s: %+v", who, seen)
		}
		_, err = f.service.SignForm(ctx, principal, form.ID, form.Version, pdfUpload("x.pdf"), nil)
		is(t, err, apperror.PermissionDenied)
		_, err = f.service.SendForm(ctx, principal, form.ID, form.Version, true, nil)
		is(t, err, apperror.PermissionDenied)
	}
	mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET awareness_email = 'awareness@example.test'`)
	t.Cleanup(func() { mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET awareness_email = ''`) })
	form = f.sign(t, f.finance, form)
	f.mail.fail = true
	_, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil)
	requireAppError(t, err, http.StatusConflict, "wiref_delivery_failed")
	f.mail.fail = false
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil || form.Status != workinggroups.FormSent || f.mail.count() != 2 {
		t.Fatalf("sent = %+v, %v, mails %d", form, err, f.mail.count())
	}
	mail := f.mail.sent[0]
	if names := strings.Join(mail.names(), "|"); mail.to != "" || mail.subject != "Projektantrag: Big plan" ||
		names != "Projektantrag Big plan.pdf|Kostenaufstellung.pdf|Angebot B - offer-b.pdf|Awarenesskonzept - concept.pdf" {
		t.Fatalf("mail %q %q", mail.subject, names)
	}
	if concept := f.mail.sent[1]; concept.to != "awareness@example.test" || strings.Join(concept.names(), "|") != "Awarenesskonzept - concept.pdf" {
		t.Fatalf("awareness mail = %+v", concept)
	}
	if plan := strings.Join(pdfPageTexts(t, mail.attachment("Kostenaufstellung.pdf")), ""); !strings.Contains(plan, "850,00") || !strings.Contains(plan, "900,00") {
		t.Fatalf("cost plan %q", plan)
	}
	_, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_form_state")

	// The decision: every item with offers needs the chosen one; the amount becomes its price.
	p = f.get(t, p.ID)
	decision.ExpectedVersion = p.Version
	_, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, decision, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	decision.ChosenOffers = []workinggroups.ChosenOffer{{ItemID: item, OfferID: offers[1]}}
	p, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, decision, nil)
	if err != nil || p.Status != workinggroups.ProjectRunning || p.WiRefNumber != "PA-2026-114" ||
		p.Items[0].ChosenOfferID == nil || *p.Items[0].ChosenOfferID != offers[1] || p.Items[0].PlannedAmount != "850.00" || p.Totals.Planned != "850.00" ||
		formOf(t, p, workinggroups.FormProjectRequest).Status != workinggroups.FormDone || p.RequestMissing {
		t.Fatalf("decision: %+v %v", p, err)
	}
	// A running project reserves its planned total in the budget that pays, and nothing when somebody else does.
	if g := f.groupFigures(t); g.Reserved != "850.00" {
		t.Fatalf("figures = %+v", g)
	}
	p = f.setBudget(t, p, workinggroups.BudgetExternal, "HTU pays")
	if g := f.groupFigures(t); g.Reserved != "0.00" || p.RequestMissing {
		t.Fatalf("external figures = %+v, project %+v", g, p)
	}
	// A concept that comes after the request goes to both addresses at once.
	if _, err := f.service.SetAwarenessConcept(ctx, f.lead, p.ID, pdfUpload("newer.pdf"), nil); err != nil || f.mail.count() != 4 ||
		f.mail.sent[2].to != "" || f.mail.sent[3].to != "awareness@example.test" {
		t.Fatalf("later concept: %v, mails %d", err, f.mail.count())
	}
	f.mail.fail = true
	_, err = f.service.SetAwarenessConcept(ctx, f.lead, p.ID, pdfUpload("newest.pdf"), nil)
	requireAppError(t, err, http.StatusConflict, "awareness_not_mailed")
	if _, _, err := f.service.OpenAwarenessConcept(ctx, f.outsider, p.ID); !errors.Is(err, apperror.NotFound) {
		t.Fatalf("outsider opens the concept: %v", err)
	}
	for _, action := range []string{"approved", "wiref_decided", "budget_changed"} {
		assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE resource_id = $1 AND action = 'working_group_project.'||$2`, 1, p.ID, action)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE resource_id = $1 AND action = 'working_group_form.sent'`, 1, form.ID)
}

// HTU sends a request back or declines it: the lead changes the plan and asks again.
func TestWorkingGroupProjectAnsweredByHTU(t *testing.T) {
	f := newProjectFixture(t, "wgp-answer")
	ctx := testContext(t)
	p, _ := f.bigWiRef(t, "Answered")
	p = f.handInRequest(t, p)
	form := formOf(t, p, workinggroups.FormProjectRequest)
	_, err := f.service.AnswerForm(ctx, f.lead, form.ID, form.Version, workinggroups.FormReturned, "Too vague", nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.AnswerForm(ctx, f.finance, form.ID, form.Version, workinggroups.FormReturned, " ", nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")
	if form, err = f.service.AnswerForm(ctx, f.finance, form.ID, form.Version, workinggroups.FormReturned, "Too vague", nil); err != nil || form.AnswerReason != "Too vague" {
		t.Fatalf("returned form = %+v, %v", form, err)
	}
	p = f.get(t, p.ID)
	if last := p.History[len(p.History)-1]; p.Status != workinggroups.ProjectReturned || last.Status != "htu_returned" || last.Reason != "Too vague" {
		t.Fatalf("returned project = %+v", p)
	}
	// Asked again it gets a new form, which HTU declines.
	p = f.handInRequest(t, f.approve(t, f.submit(t, p), workinggroups.BudgetExternal))
	form = formOf(t, p, workinggroups.FormProjectRequest)
	if _, err = f.service.AnswerForm(ctx, f.finance, form.ID, form.Version, workinggroups.FormDeclined, "", nil); err != nil {
		t.Fatal(err)
	}
	if p = f.get(t, p.ID); p.Status != workinggroups.ProjectDeclined {
		t.Fatalf("declined project = %+v", p)
	}
	_, err = f.service.ReopenProject(ctx, f.finance, p.ID, p.Version, nil)
	is(t, err, apperror.PermissionDenied)
	if p, err = f.service.ReopenProject(ctx, f.lead, p.ID, p.Version, nil); err != nil || p.Status != workinggroups.ProjectDraft || !p.CanEdit {
		t.Fatalf("reopened = %+v, %v", p, err)
	}
	if err := f.service.DeleteProject(ctx, f.lead, p.ID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM working_group_forms WHERE project_id = $1`, 0, p.ID)
}

func mustGet(t *testing.T, f projectFixture, who authorization.Principal, id uuid.UUID) workinggroups.Project {
	t.Helper()
	p, err := f.service.GetProject(testContext(t), who, id)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// A project that runs without HTU needs its request after all when somebody else is to pay.
func TestWorkingGroupProjectBudgetChangeAsksForTheMissingRequest(t *testing.T) {
	f := newProjectFixture(t, "wgp-paid")
	ctx := testContext(t)
	p := f.approve(t, f.submit(t, f.project(t, "Pending", "60")), workinggroups.BudgetGroup)
	if p.Status != workinggroups.ProjectRunning || len(p.Forms) != 0 || p.RequestMissing {
		t.Fatalf("project = %+v", p)
	}
	_, err := f.service.CreateProjectRequestForm(ctx, f.finance, p.ID, p.Version, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_project_state")
	_, err = f.service.SetProjectBudget(ctx, f.finance, p.ID, p.Version-1, f.budget(workinggroups.BudgetExternal), "", nil)
	is(t, err, apperror.StaleWrite)
	missing := uuid.New()
	_, err = f.service.SetProjectBudget(ctx, f.finance, p.ID, p.Version, workinggroups.BudgetChoice{Source: workinggroups.BudgetGroup, GroupID: &missing}, "", nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "")
	if p = f.setBudget(t, p, workinggroups.BudgetExternal, ""); !p.WiRefNeeded || !p.RequestMissing {
		t.Fatalf("budget changed: %+v", p)
	}
	if p, err = f.service.CreateProjectRequestForm(ctx, f.finance, p.ID, p.Version, nil); err != nil || p.RequestMissing || p.Status != workinggroups.ProjectRunning {
		t.Fatalf("request = %+v, %v", p, err)
	}
	p = f.handInRequest(t, p)
	p, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, workinggroups.WiRefDecisionInput{ExpectedVersion: p.Version, Number: "PA-9"}, nil)
	if err != nil || p.WiRefNumber != "PA-9" || p.Status != workinggroups.ProjectRunning {
		t.Fatalf("decision = %+v, %v", p, err)
	}
}

// An event's project may have no group: whoever started it leads it, and the budget is chosen on its own.
func TestWorkingGroupProjectWithoutAGroup(t *testing.T) {
	f := newProjectFixture(t, "wgp-nogroup")
	ctx := testContext(t)
	p, err := f.service.CreateProject(ctx, f.member, workinggroups.CreateProjectInput{ProjectFields: workinggroups.ProjectFields{
		Title: "Open house", Goal: "Show the lab", People: 120, PlannedIncome: "0", StartsOn: f.day(30), EndsOn: f.day(30), Budget: f.budget(workinggroups.BudgetGroup),
	}}, nil)
	if err != nil || p.GroupID != nil || !p.CanEdit || !p.AwarenessAdvised || p.BudgetName != f.group.Name {
		t.Fatalf("project = %+v, %v", p, err)
	}
	_, err = f.service.GetProject(ctx, f.third, p.ID)
	is(t, err, apperror.NotFound)
	if p, err = f.service.CreateProjectItem(ctx, f.member, p.ID, workinggroups.ProjectItemInput{Text: "Snacks", Quantity: 10, UnitPrice: "6"}, nil); err != nil {
		t.Fatal(err)
	}
	if p, err = f.service.SubmitProject(ctx, f.member, p.ID, p.Version, nil); err != nil {
		t.Fatal(err)
	}
	p = f.approve(t, p, workinggroups.BudgetGroup)
	if g := f.groupFigures(t); p.Status != workinggroups.ProjectRunning || g.Reserved != "60.00" {
		t.Fatalf("project %+v, figures %+v", p, g)
	}
	if p, err = f.service.StopProject(ctx, f.member, p.ID, p.Version, "Called off", nil); err != nil || p.Status != workinggroups.ProjectStopped {
		t.Fatalf("stopped = %+v, %v", p, err)
	}
	if g := f.groupFigures(t); g.Reserved != "0.00" {
		t.Fatalf("figures after stopping %+v", g)
	}
	if err := f.service.DeleteProject(ctx, f.member, p.ID, nil); err != nil {
		t.Fatal(err)
	}
}

func TestWorkingGroupPurchaseConvertsToAProject(t *testing.T) {
	f := newProjectFixture(t, "wgp-conv")
	ctx := testContext(t)
	purchase := f.buy(t, f.member, workinggroups.HowSelf, "Laser tube", 1, "400")
	if !purchase.NeedsProject {
		t.Fatal("expected a purchase that needs a project")
	}
	_, err := f.service.ConvertPurchaseToProject(ctx, f.third, purchase.ID, purchase.Version, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.ConvertPurchaseToProject(ctx, f.outsider, purchase.ID, purchase.Version, nil)
	is(t, err, apperror.NotFound)
	p, err := f.service.ConvertPurchaseToProject(ctx, f.member, purchase.ID, purchase.Version, nil)
	if err != nil || p.Status != workinggroups.ProjectDraft || len(p.Items) != 1 || p.Items[0].PlannedAmount != "400.00" ||
		len(p.Items[0].Purchases) != 1 || p.Items[0].Purchases[0].Status != workinggroups.PurchasePlanned || p.Title != "Laser tube" {
		t.Fatalf("convert: %+v %v", p, err)
	}
	// A purchase planned in a (draft) project no longer needs a project.
	if got := f.getPurchase(t, purchase.ID); got.Status != workinggroups.PurchasePlanned || got.ProjectID == nil || *got.ProjectID != p.ID || got.NeedsProject {
		t.Fatalf("purchase = %+v", got)
	}
	_, err = f.service.ConvertPurchaseToProject(ctx, f.member, purchase.ID, purchase.Version+1, nil)
	if err == nil {
		t.Fatal("a converted purchase cannot be converted again")
	}
}

func TestWorkingGroupRequestDefaults(t *testing.T) {
	f := newProjectFixture(t, "wgp-sig")
	ctx := testContext(t)
	// The defaults: the responsible person must hold the finance permission.
	rules, err := f.service.GetRules(ctx, f.finance)
	if err != nil {
		t.Fatal(err)
	}
	var fin uuid.UUID
	if err := f.pool.QueryRow(ctx, `SELECT person_id FROM accounts WHERE id = $1`, f.finance.AccountID).Scan(&fin); err != nil {
		t.Fatal(err)
	}
	in := workinggroups.FinanceRulesInput{
		ExpectedVersion: rules.Version, ProjectThreshold: "100", OffersThreshold: "500",
		Request: &workinggroups.RequestDefaultsInput{UnitKind: "uv", UnitName: "HTU Studi-Lab", ResponsiblePersonID: &f.memberID, Place: "Graz", AwarenessEmail: "nobody"},
	}
	_, err = f.service.SetRules(ctx, f.finance, in, nil)
	if !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("responsible person without the permission: %v", err)
	}
	in.Request.ResponsiblePersonID = &fin
	_, err = f.service.SetRules(ctx, f.finance, in, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	in.Request.AwarenessEmail, in.Request.UnitName = "awareness@example.test", " "
	_, err = f.service.SetRules(ctx, f.finance, in, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	in.Request.UnitName = "HTU Studi-Lab"
	rules, err = f.service.SetRules(ctx, f.finance, in, nil)
	if err != nil || rules.Request.UnitKind != "uv" || rules.Request.ResponsiblePerson == nil || rules.Request.Place != "Graz" || rules.Request.AwarenessEmail != "awareness@example.test" {
		t.Fatalf("rules: %+v %v", rules, err)
	}
	mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET request_responsible_person_id = NULL, awareness_email = '', request_unit_kind = 'referat', request_unit_name = 'Makerspace'`)
}

func TestPeopleMergeMovesWorkingGroupProjectRequesters(t *testing.T) {
	f := newProjectFixture(t, "wgp-merge")
	ctx := testContext(t)
	actor, _ := groupPrincipal(t, f.pool, "wgp-merge-actor", mergePermissions...)
	target := insertGroupPerson(t, f.pool, "wgp-merge-target@example.test")
	source := insertGroupPerson(t, f.pool, "wgp-merge-source@example.test")
	project := ids.New()
	mergeExec(t, f.pool, `INSERT INTO working_group_projects(id, group_id, title, budget_source, requester_person_id) VALUES($1, $2, 'By source', 'shared', $3)`, project, f.group.ID, source)
	mergeExec(t, f.pool, `INSERT INTO working_group_project_history(id, project_id, status, actor_person_id) VALUES($1, $2, 'draft', $3)`, ids.New(), project, source)
	if _, err := people.NewService(f.pool, nil).Merge(ctx, actor, people.MergeInput{
		MergeSelection:   people.MergeSelection{TargetPersonID: target, SourcePersonIDs: []uuid.UUID{source}},
		ExpectedVersions: mergeVersions(t, f.pool, target, source),
	}, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM working_group_projects WHERE requester_person_id = $1`, 1, target)
	assertCount(t, f.pool, `SELECT count(*) FROM working_group_project_history WHERE actor_person_id = $1`, 1, target)
}

func TestSubjectRequestExportHoldsTheSubjectsProjects(t *testing.T) {
	f := newProjectFixture(t, "wgp-export")
	ctx := testContext(t)
	subject := insertGroupPerson(t, f.pool, "wgp-export-subject@example.test")
	mergeExec(t, f.pool, `INSERT INTO working_group_projects(id, group_id, title, goal, budget_source, requester_person_id) VALUES($1, $2, 'Subject project', 'Own goal', 'shared', $3)`, ids.New(), f.group.ID, subject)
	mergeExec(t, f.pool, `INSERT INTO working_group_projects(id, group_id, title, budget_source, requester_person_id) VALUES($1, $2, 'Colleague project', 'shared', $3)`, ids.New(), f.group.ID, f.memberID)
	queries := requestsdb.New(f.pool)
	count, err := queries.CountWorkingGroupFinances(ctx, subject)
	if err != nil || count != 1 {
		t.Fatalf("count = %d, %v", count, err)
	}
	document, err := queries.ExportWorkingGroupFinances(ctx, subject)
	if err != nil {
		t.Fatal(err)
	}
	var export map[string][]map[string]any
	if err := json.Unmarshal(document, &export); err != nil {
		t.Fatal(err)
	}
	if len(export["projects"]) != 1 || export["projects"][0]["title"] != "Subject project" || strings.Contains(string(document), "Colleague project") {
		t.Fatalf("export = %s", document)
	}
}

// withOffers is a draft of one item at the offers threshold with three offers, the second with a file.
func (f projectFixture) withOffers(t *testing.T, title string) (workinggroups.Project, []uuid.UUID) {
	t.Helper()
	ctx := testContext(t)
	p := f.project(t, title, "900")
	var offers []uuid.UUID
	for i, shop := range []string{"A", "B", "C"} {
		var err error
		if p, err = f.service.CreateProjectOffer(ctx, f.lead, p.ID, p.Items[0].ID, workinggroups.ProjectOfferInput{Shop: shop, Price: []string{"900", "850", "950"}[i]}, nil); err != nil {
			t.Fatal(err)
		}
		offers = append(offers, p.Items[0].Offers[i].ID)
	}
	p, err := f.service.SetProjectOfferFile(ctx, f.lead, p.ID, offers[1], pdfUpload("offer-b.pdf"), nil)
	if err != nil || !p.Items[0].Offers[1].HasFile {
		t.Fatalf("offer file: %v", err)
	}
	return p, offers
}

// bigWiRef is a project withOffers that was approved as paid by somebody else: its Projektantrag has to be signed.
func (f projectFixture) bigWiRef(t *testing.T, title string) (workinggroups.Project, []uuid.UUID) {
	t.Helper()
	p, offers := f.withOffers(t, title)
	return f.approve(t, f.submit(t, p), workinggroups.BudgetExternal), offers
}

func (f projectFixture) plannedIn(t *testing.T, who authorization.Principal, projectID uuid.UUID, itemID *uuid.UUID) error {
	t.Helper()
	link := "https://shop.example/x"
	_, err := f.service.CreatePurchases(testContext(t), who, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowSelf, ProjectID: &projectID, ProjectItemID: itemID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Thing", Link: &link, Quantity: 1, UnitPrice: "5"}},
	}, nil)
	return err
}

func TestWorkingGroupPlannedPurchasesNeedTheLeadOrRequesterAndAnOpenPlan(t *testing.T) {
	f := newProjectFixture(t, "wgp-plan")
	ctx := testContext(t)
	p := f.project(t, "Plan", "50")
	// A plain member may not plan purchases; the lead may.
	is(t, f.plannedIn(t, f.member, p.ID, &p.Items[0].ID), apperror.PermissionDenied)
	if err := f.plannedIn(t, f.lead, p.ID, &p.Items[0].ID); err != nil {
		t.Fatal(err)
	}
	// A project of another group and an item of another project are refused.
	foreign, err := f.service.CreateProject(ctx, f.otherMember, workinggroups.CreateProjectInput{
		GroupID: &f.otherGroup.ID, ProjectFields: workinggroups.ProjectFields{Title: "Foreign", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.plannedIn(t, f.lead, foreign.ID, nil); !apperror.IsCode(err, "not_found") {
		t.Fatalf("cross-group project: %v", err)
	}
	other := f.project(t, "Other", "10")
	if err := f.plannedIn(t, f.lead, p.ID, &other.Items[0].ID); !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("item of another project: %v", err)
	}
	// Handed in: no planned purchases, and the requester may not delete the existing one.
	p = f.submit(t, f.get(t, p.ID))
	if err := f.plannedIn(t, f.lead, p.ID, &p.Items[0].ID); !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("submitted project: %v", err)
	}
	planned := p.Items[0].Purchases[0].ID
	if err := f.service.DeletePurchase(ctx, f.lead, planned, nil); !apperror.IsCode(err, "working_group_purchase_state") {
		t.Fatalf("requester deleting a planned purchase of a handed-in project: %v", err)
	}
	// In the wiRef state and once completed the same holds.
	big, _ := f.bigWiRef(t, "Waiting")
	if big.Status != workinggroups.ProjectWiRef {
		t.Fatalf("status = %s", big.Status)
	}
	if err := f.plannedIn(t, f.lead, big.ID, &big.Items[0].ID); !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("wiref project: %v", err)
	}
	// A running project takes normal purchases.
	run := f.project(t, "Running", "40")
	f.planned(t, run, "40")
	run = f.approve(t, f.submit(t, f.get(t, run.ID)), workinggroups.BudgetGroup)
	if err := f.plannedIn(t, f.member, run.ID, nil); err != nil {
		t.Fatal(err)
	}
	for _, pu := range f.get(t, run.ID).Items[0].Purchases {
		if pu.Status == workinggroups.PurchasePlanned {
			t.Fatal("running projects must not get planned purchases")
		}
	}
	run, err = f.service.CompleteProject(ctx, f.finance, run.ID, f.get(t, run.ID).Version, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.plannedIn(t, f.lead, run.ID, nil); !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("completed project: %v", err)
	}
	// A finance manager may still delete it.
	if err := f.service.DeletePurchase(ctx, f.finance, planned, nil); err != nil {
		t.Fatal(err)
	}
}

func TestWorkingGroupDeleteCountsAndCleansProjectFiles(t *testing.T) {
	f := newProjectFixture(t, "wgp-gdel")
	ctx := testContext(t)
	both, _ := groupPrincipal(t, f.pool, "wgp-gdel-both", "working_groups.read", "working_groups.manage", "working_group_finances.manage")
	group := f.newGroup(t, "Projects wgp-gdel")
	stored, err := f.fileService.StoreBytes(ctx, f.finance, "r.pdf", "application/pdf", pdfBytes, nil)
	if err != nil {
		t.Fatal(err)
	}
	project := ids.New()
	mergeExec(t, f.pool, `INSERT INTO working_group_projects(id, group_id, title, budget_source, awareness_file_id) VALUES($1, $2, 'Draft', 'shared', $3)`, project, group.ID, stored.ID)
	got, err := workinggroupsdb.New(f.pool).ListWorkingGroupFileIDs(ctx, group.ID)
	if err != nil || len(got) != 1 || got[0] != stored.ID {
		t.Fatalf("file ids = %v %v", got, err)
	}
	// A draft is no finance record; a running project blocks like one.
	mergeExec(t, f.pool, `UPDATE working_group_projects SET status = 'running' WHERE id = $1`, project)
	requireAppError(t, f.service.Delete(ctx, f.manager, group.ID, nil), http.StatusConflict, "working_group_has_finances")
	mergeExec(t, f.pool, `UPDATE working_group_projects SET status = 'draft' WHERE id = $1`, project)
	if err := f.service.Delete(ctx, both, group.ID, nil); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.fileService.Open(ctx, stored.ID); err == nil {
		t.Fatal("the awareness concept must be deleted with the group")
	}
}

func TestWorkingGroupProjectMailSurvivesQuotesInNamesAndRefusesControlCharacters(t *testing.T) {
	f := newProjectFixture(t, "wgp-name")
	ctx := testContext(t)
	p := f.project(t, "Names", "900")
	for i, shop := range []string{"A", "B", "C"} {
		var err error
		if p, err = f.service.CreateProjectOffer(ctx, f.lead, p.ID, p.Items[0].ID, workinggroups.ProjectOfferInput{Shop: shop, Price: []string{"900", "850", "950"}[i]}, nil); err != nil {
			t.Fatal(err)
		}
	}
	link := "https://shop.example/m"
	items, err := f.service.CreatePurchases(ctx, f.lead, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowSelf, ProjectID: &p.ID, ProjectItemID: &p.Items[0].ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "27\" Monitor", Link: &link, Quantity: 1, UnitPrice: "900"}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.SetAttachment(ctx, f.lead, items[0].ID, pdfUpload("cart.pdf"), nil); err != nil {
		t.Fatal(err)
	}
	p = f.approve(t, f.submit(t, f.get(t, p.ID)), workinggroups.BudgetExternal)
	form := f.sign(t, f.finance, formOf(t, p, workinggroups.FormProjectRequest))
	if _, err := f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil || f.mail.count() != 1 {
		t.Fatalf("send: %v, mails %d", err, f.mail.count())
	}
	found := false
	for _, name := range f.mail.sent[0].names() {
		if strings.ContainsAny(name, "\"\\\r\n") {
			t.Fatalf("unsafe attachment name %q", name)
		}
		found = found || strings.Contains(name, "27' Monitor")
	}
	if !found {
		t.Fatalf("names = %v", f.mail.sent[0].names())
	}
	for _, bad := range []string{"line\nbreak", "tab\there", "nul\x00"} {
		if _, err := f.service.CreateProjectItem(ctx, f.lead, p.ID, workinggroups.ProjectItemInput{Text: bad, Quantity: 1, UnitPrice: "1"}, nil); err == nil {
			t.Fatalf("item text %q accepted", bad)
		}
	}
	d := f.project(t, "Draft", "1")
	if _, err := f.service.CreateProjectOffer(ctx, f.lead, d.ID, d.Items[0].ID, workinggroups.ProjectOfferInput{Shop: "bad\nshop", Price: "1"}, nil); err == nil {
		t.Fatal("shop with a line break accepted")
	}
	if _, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "a\rb", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}}}, nil); err == nil {
		t.Fatal("title with a carriage return accepted")
	}
	if _, err := f.service.CreatePurchases(ctx, f.member, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowSelf, Items: []workinggroups.PurchaseItemInput{{Item: "x\ny", Quantity: 1, UnitPrice: "1"}},
	}, nil); err == nil {
		t.Fatal("purchase item with a line break accepted")
	}
}

// The offers HTU chose from go along with the invoice of what was bought, and only with that one.
func TestWorkingGroupInvoiceMailCarriesTheOffersOfItsItems(t *testing.T) {
	f := newProjectFixture(t, "wgp-invoffer")
	ctx := testContext(t)
	p, offers := f.withOffers(t, "Scope")
	if _, err := f.service.SetProjectOfferFile(ctx, f.lead, p.ID, offers[2], pdfUpload("offer-c.pdf"), nil); err != nil {
		t.Fatal(err)
	}
	p = f.approve(t, f.submit(t, f.get(t, p.ID)), workinggroups.BudgetExternal)
	p = f.handInRequest(t, p)
	p, err := f.service.RecordWiRefDecision(ctx, f.finance, p.ID, workinggroups.WiRefDecisionInput{
		ExpectedVersion: p.Version, Number: "PA-7", ChosenOffers: []workinggroups.ChosenOffer{{ItemID: p.Items[0].ID, OfferID: offers[1]}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	invoice := func(item string, price string, itemID *uuid.UUID) workinggroups.Form {
		t.Helper()
		bought, err := f.service.CreatePurchases(ctx, f.lead, workinggroups.CreatePurchasesInput{
			GroupID: &f.group.ID, How: workinggroups.HowSelf, ProjectID: &p.ID, ProjectItemID: itemID,
			Items: []workinggroups.PurchaseItemInput{{Item: item, Quantity: 1, UnitPrice: price}},
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if bought[0].Status == workinggroups.PurchaseWanted {
			f.financeFixture.approve(t, bought[0].ID)
		}
		form, err := f.handIn(t, f.lead, bought[0].ID, price)
		if err != nil {
			t.Fatal(err)
		}
		return form
	}
	form := invoice("Part", "840", &p.Items[0].ID)
	if form.OfferFiles != 2 {
		t.Fatalf("offer files = %d", form.OfferFiles)
	}
	form = f.sign(t, f.finance, form)
	if _, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil || f.mail.count() != 1 {
		t.Fatalf("send: %v, mails %d", err, f.mail.count())
	}
	names := strings.Join(f.mail.sent[0].names(), "|")
	if !strings.HasSuffix(names, "|Angebot B - offer-b.pdf|Angebot C - offer-c.pdf") || !strings.Contains(f.mail.sent[0].paragraphs[0], "Angeboten") {
		t.Fatalf("mail %q %q", names, f.mail.sent[0].paragraphs)
	}
	if other := invoice("Screws", "5", nil); other.OfferFiles != 0 {
		t.Fatalf("a purchase outside the plan carries %d offers", other.OfferFiles)
	}
}

func TestWorkingGroupProjectIdsOfAnotherProjectAreRefused(t *testing.T) {
	f := newProjectFixture(t, "wgp-cross")
	ctx := testContext(t)
	p1, offers1 := f.withOffers(t, "One")
	p1 = f.submit(t, p1)
	p2, offers2 := f.bigWiRef(t, "Two")
	// Operations on project one with the item or offer of project two do not find them.
	_, err := f.service.SetProjectOfferFile(ctx, f.finance, p1.ID, offers2[1], pdfUpload("x.pdf"), nil)
	is(t, err, apperror.NotFound)
	_, _, err = f.service.OpenProjectOfferFile(ctx, f.finance, p1.ID, offers2[1])
	is(t, err, apperror.NotFound)
	_, err = f.service.DeleteProjectOffer(ctx, f.finance, p1.ID, offers2[0], nil)
	is(t, err, apperror.NotFound)
	_, err = f.service.UpdateProjectItem(ctx, f.finance, p1.ID, p2.Items[0].ID, workinggroups.ProjectItemInput{Text: "x", Quantity: 1, UnitPrice: "1"}, nil)
	is(t, err, apperror.NotFound)
	_, err = f.service.DeleteProjectItem(ctx, f.finance, p1.ID, p2.Items[0].ID, nil)
	is(t, err, apperror.NotFound)
	_, err = f.service.CreateProjectOffer(ctx, f.finance, p1.ID, p2.Items[0].ID, workinggroups.ProjectOfferInput{Shop: "x", Price: "1"}, nil)
	is(t, err, apperror.NotFound)
	// The plan cannot change while it is written on the Projektantrag.
	p1 = f.approve(t, f.get(t, p1.ID), workinggroups.BudgetExternal)
	_, err = f.service.DeleteProjectItem(ctx, f.finance, p1.ID, p1.Items[0].ID, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_project_state")
	// The decision cannot choose an offer of another project.
	p1 = f.handInRequest(t, p1)
	_, err = f.service.RecordWiRefDecision(ctx, f.finance, p1.ID, workinggroups.WiRefDecisionInput{
		ExpectedVersion: f.get(t, p1.ID).Version, Number: "PA-1",
		ChosenOffers: []workinggroups.ChosenOffer{{ItemID: p1.Items[0].ID, OfferID: offers2[1]}},
	}, nil)
	if !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("foreign offer: %v", err)
	}
	// Reading: outsiders see nothing, a plain member may read the offer and the Projektantrag, which shows no account number.
	_, _, err = f.service.OpenProjectOfferFile(ctx, f.outsider, p1.ID, offers1[1])
	is(t, err, apperror.NotFound)
	if _, reader, err := f.service.OpenProjectOfferFile(ctx, f.member, p1.ID, offers1[1]); err != nil {
		t.Fatal(err)
	} else {
		_ = reader.Close()
	}
	if _, _, err = f.service.OpenFormPDF(ctx, f.member, formOf(t, p2, workinggroups.FormProjectRequest).ID); err != nil {
		t.Fatal(err)
	}
	_, _, err = f.service.OpenFormPDF(ctx, f.outsider, formOf(t, p2, workinggroups.FormProjectRequest).ID)
	is(t, err, apperror.NotFound)
}

func TestWorkingGroupProjectItemOffersWaiverIsForFinanceManagersAndReplacesTheOffers(t *testing.T) {
	f := newProjectFixture(t, "wgp-waive")
	ctx := testContext(t)
	p := f.project(t, "Waiver", "600")
	item := p.Items[0].ID
	if !p.Items[0].NeedsOffers || p.Items[0].OffersWaived {
		t.Fatalf("item = %+v", p.Items[0])
	}
	// Only finance managers may make the exception; outsiders do not see the project.
	_, err := f.service.SetProjectItemOffersWaiver(ctx, f.lead, p.ID, item, p.Version, true, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.member, p.ID, item, p.Version, true, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.outsider, p.ID, item, p.Version, true, nil)
	is(t, err, apperror.NotFound)
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, item, p.Version+3, true, nil)
	is(t, err, apperror.StaleWrite)
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, ids.New(), p.Version, true, nil)
	is(t, err, apperror.NotFound)
	other := f.project(t, "Other", "600")
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, other.Items[0].ID, p.Version, true, nil)
	is(t, err, apperror.NotFound)

	// An exempt item is like one below the threshold.
	p, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, item, p.Version, true, nil)
	if err != nil || !p.Items[0].OffersWaived || p.Items[0].NeedsOffers ||
		!p.Checklist.Complete {
		t.Fatalf("waived: %+v %v", p, err)
	}
	last := p.History[len(p.History)-1]
	if last.Status != "offers_waived" || last.Reason != "Part" {
		t.Fatalf("history = %+v", last)
	}
	// A finance manager may edit the exempt item and keep the exception.
	p, err = f.service.UpdateProjectItem(ctx, f.finance, p.ID, item, workinggroups.ProjectItemInput{Text: "Part", Quantity: 1, UnitPrice: "650"}, nil)
	if err != nil || !p.Items[0].OffersWaived {
		t.Fatalf("finance edit: %+v %v", p.Items[0], err)
	}
	// When the lead changes what the item costs, the exception ends.
	p, err = f.service.UpdateProjectItem(ctx, f.lead, p.ID, item, workinggroups.ProjectItemInput{Text: "Part", Quantity: 1, UnitPrice: "25000"}, nil)
	if err != nil || p.Items[0].OffersWaived || !p.Items[0].NeedsOffers || p.History[len(p.History)-1].Status != "offers_required" {
		t.Fatalf("lead edit: %+v %v", p.Items[0], err)
	}
	p, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, item, p.Version, true, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Lifting the exception asks for the three offers again.
	p, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, item, p.Version, false, nil)
	if err != nil || p.Items[0].OffersWaived || !p.Items[0].NeedsOffers || p.Checklist.Complete ||
		p.History[len(p.History)-1].Status != "offers_required" {
		t.Fatalf("lifted: %+v %v", p, err)
	}
	p, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, p.ID, item, p.Version, true, nil)
	if err != nil {
		t.Fatal(err)
	}
	p = f.submit(t, p)
	// After the hand-in the finance manager can still change it, the lead cannot.
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.lead, p.ID, item, p.Version, false, nil)
	is(t, err, apperror.PermissionDenied)

	// The wiRef decision does not ask for an offer of an exempt item.
	w, _ := f.bigWiRef(t, "Waived at the wiRef")
	w, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, w.ID, w.Items[0].ID, w.Version, true, nil)
	if err != nil {
		t.Fatal(err)
	}
	w = f.handInRequest(t, w)
	w, err = f.service.RecordWiRefDecision(ctx, f.finance, w.ID, workinggroups.WiRefDecisionInput{ExpectedVersion: w.Version, Number: "PA-W"}, nil)
	if err != nil || w.Status != workinggroups.ProjectRunning {
		t.Fatalf("decision: %+v %v", w, err)
	}
	// A completed project keeps its plan.
	w, err = f.service.CompleteProject(ctx, f.finance, w.ID, w.Version, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.SetProjectItemOffersWaiver(ctx, f.finance, w.ID, w.Items[0].ID, w.Version, false, nil)
	if !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("waive after completion: %v", err)
	}
}

// Purchases of a project paid from an external source never count against the group budget: neither while they are
// approved (reserved) nor once they are bought (spent). Purchases outside the project still count.
func TestWorkingGroupExternallyPaidProjectLeavesTheGroupBudgetAlone(t *testing.T) {
	f := newProjectFixture(t, "wgp-ext")
	p := f.project(t, "Sponsored", "60")
	pu := f.planned(t, p, "60")
	p = f.approve(t, f.submit(t, f.get(t, p.ID)), workinggroups.BudgetGroup)
	if g := f.groupFigures(t); g.Reserved != "60.00" || g.Spent != "0.00" {
		t.Fatalf("group-paid figures = %+v", g)
	}
	f.setBudget(t, p, workinggroups.BudgetExternal, "Sponsor pays")
	if g := f.groupFigures(t); g.Reserved != "0.00" || g.Spent != "0.00" {
		t.Fatalf("external figures while approved = %+v", g)
	}
	if _, err := f.handIn(t, f.lead, pu.ID, "58.00"); err != nil {
		t.Fatal(err)
	}
	if g := f.groupFigures(t); g.Reserved != "0.00" || g.Spent != "0.00" || g.Free != g.Given {
		t.Fatalf("external figures once bought = %+v", g)
	}
	// A purchase of the group outside the project still counts.
	plain := f.financeFixture.approve(t, f.buy(t, f.member, workinggroups.HowSelf, "Glue", 1, "5.00").ID)
	if g := f.groupFigures(t); g.Reserved != "5.00" || plain.Status != workinggroups.PurchaseApproved {
		t.Fatalf("figures with a plain purchase = %+v", g)
	}
}

// Management acts as the lead: it hands in and completes projects and hands in receipts, but every decision stays
// with finance managers and the request form is not shown to it.
func TestWorkingGroupManagementActsAsLeadButDoesNotDecide(t *testing.T) {
	f := newProjectFixture(t, "wgp-mgmt")
	ctx := testContext(t)
	p := f.project(t, "Managed", "40")
	pu := f.planned(t, p, "40")
	p, err := f.service.SubmitProject(ctx, f.manager, p.ID, f.get(t, p.ID).Version, nil)
	if err != nil || p.Status != workinggroups.ProjectSubmitted {
		t.Fatalf("manager hands in: %+v %v", p, err)
	}
	_, err = f.service.ReturnProject(ctx, f.manager, p.ID, p.Version, "No", nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.DeclineProject(ctx, f.manager, p.ID, p.Version, "No", nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.ApproveProject(ctx, f.manager, p.ID, workinggroups.ApproveProjectInput{ExpectedVersion: p.Version}, nil)
	is(t, err, apperror.PermissionDenied)
	p = f.approve(t, p, workinggroups.BudgetGroup)
	_, err = f.service.SetProjectBudget(ctx, f.manager, p.ID, p.Version, f.budget(workinggroups.BudgetExternal), "", nil)
	is(t, err, apperror.PermissionDenied)
	if seen := mustGet(t, f, f.manager, p.ID); seen.CanComplete || seen.CanDecide {
		t.Fatalf("manager view = %+v", seen)
	}

	pu = f.getPurchase(t, pu.ID)
	_, err = f.service.DeclinePurchase(ctx, f.manager, pu.ID, pu.Version, nil, nil)
	is(t, err, apperror.PermissionDenied)
	form, err := f.handIn(t, f.manager, pu.ID, "39.00")
	if err != nil {
		t.Fatalf("manager hands in the invoice: %v", err)
	}
	_, err = f.service.SendForm(ctx, f.manager, form.ID, form.Version, true, nil)
	is(t, err, apperror.PermissionDenied)
	// The lead closes the project once everything is paid.
	_, err = f.service.CompleteProject(ctx, f.manager, p.ID, f.get(t, p.ID).Version, "Done", nil)
	requireAppError(t, err, http.StatusConflict, "project_unsettled")
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.FinishForm(ctx, f.finance, form.ID, form.Version, nil); err != nil {
		t.Fatal(err)
	}

	if p, err = f.service.CompleteProject(ctx, f.manager, p.ID, f.get(t, p.ID).Version, "Done", nil); err != nil || p.Status != workinggroups.ProjectCompleted {
		t.Fatalf("manager completes: %+v %v", p, err)
	}
	periods, err := f.service.ListPeriods(ctx, f.manager)
	if err != nil || len(periods) == 0 {
		t.Fatalf("periods = %+v, %v", periods, err)
	}
	for _, period := range periods {
		if period.TotalAmount != "" {
			t.Fatalf("manager sees the period total: %+v", period)
		}
	}
}

// Who pays a project cannot change once one of its counted purchases is in a closed period: the closed figures stay.
func TestWorkingGroupProjectBudgetCannotChangeClosedPeriodFigures(t *testing.T) {
	f := newProjectFixture(t, "wgp-closed")
	ctx := testContext(t)
	p := f.project(t, "Closed", "30")
	f.planned(t, p, "30")
	p = f.approve(t, f.submit(t, f.get(t, p.ID)), workinggroups.BudgetGroup)
	before := f.groupFigures(t)
	if _, err := f.service.ClosePeriod(ctx, f.finance, f.period.ID, f.period.Version, nil); err != nil {
		t.Fatal(err)
	}
	_, err := f.service.SetProjectBudget(ctx, f.finance, p.ID, p.Version, f.budget(workinggroups.BudgetExternal), "", nil)
	if !apperror.IsCode(err, "budget_period_closed") {
		t.Fatalf("budget after closing = %v", err)
	}
	if after := f.groupFigures(t); after != before {
		t.Fatalf("closed figures changed: %+v -> %+v", before, after)
	}
}

func TestWorkingGroupPurchaseInADraftWithoutAnItemBringsItsOwnPlanLine(t *testing.T) {
	f := newProjectFixture(t, "wgp-ownline")
	ctx := testContext(t)
	p, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{
		GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "Rack", Goal: "g", PlannedIncome: "0", StartsOn: f.day(1), EndsOn: f.day(1), Budget: f.budget(workinggroups.BudgetShared)},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// A bare shop address is read as https.
	bare := "  3djake.com/filament "
	bought, err := f.service.CreatePurchases(ctx, f.lead, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowCentral, ProjectID: &p.ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Filament", Link: &bare, Quantity: 5, UnitPrice: "16"}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if bought[0].Link == nil || *bought[0].Link != "https://3djake.com/filament" || bought[0].ProjectItemID == nil {
		t.Fatalf("purchase = %+v", bought[0])
	}
	p = f.get(t, p.ID)
	if len(p.Items) != 1 || p.Items[0].Text != "Filament" || p.Items[0].PlannedAmount != "80.00" || p.Items[0].ID != *bought[0].ProjectItemID {
		t.Fatalf("items = %+v", p.Items)
	}
	if len(p.Checklist.Open) != 0 {
		t.Fatalf("checklist = %+v", p.Checklist)
	}
	insecure := "http://shop.example"
	_, err = f.service.CreatePurchases(ctx, f.lead, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowCentral, ProjectID: &p.ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Nozzle", Link: &insecure, Quantity: 1, UnitPrice: "5"}},
	}, nil)
	if !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("http link: %v", err)
	}
}

func TestWorkingGroupPurchaseOutsideThePlanCanBePutIntoIt(t *testing.T) {
	f := newProjectFixture(t, "wgp-toplan")
	ctx := testContext(t)
	p, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{
		GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "Rack", Goal: "g", People: 1, PlannedIncome: "0", StartsOn: f.day(1), EndsOn: f.day(1), Budget: f.budget(workinggroups.BudgetShared)},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	link := "https://shop.example/filament"
	bought, err := f.service.CreatePurchases(ctx, f.lead, workinggroups.CreatePurchasesInput{
		GroupID: &f.group.ID, How: workinggroups.HowCentral, ProjectID: &p.ID,
		Items: []workinggroups.PurchaseItemInput{{Item: "Filament", Link: &link, Quantity: 5, UnitPrice: "16"}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// A purchase planned before purchases brought their own line belongs to no item.
	if _, err := f.pool.Exec(ctx, `UPDATE working_group_purchases SET project_item_id = NULL WHERE id = $1`, bought[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `DELETE FROM working_group_project_items WHERE project_id = $1`, p.ID); err != nil {
		t.Fatal(err)
	}
	_, err = f.service.AddPurchaseToPlan(ctx, f.member, p.ID, bought[0].ID, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.AddPurchaseToPlan(ctx, f.outsider, p.ID, bought[0].ID, nil)
	is(t, err, apperror.NotFound)
	// A declined purchase stays out of the plan, and no item is left behind.
	if _, err := f.pool.Exec(ctx, `UPDATE working_group_purchases SET status = 'declined' WHERE id = $1`, bought[0].ID); err != nil {
		t.Fatal(err)
	}
	_, err = f.service.AddPurchaseToPlan(ctx, f.lead, p.ID, bought[0].ID, nil)
	if !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("declined: %v", err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM working_group_project_items WHERE project_id = $1`, 0, p.ID)
	if _, err := f.pool.Exec(ctx, `UPDATE working_group_purchases SET status = 'planned' WHERE id = $1`, bought[0].ID); err != nil {
		t.Fatal(err)
	}
	other, err := f.service.CreateProject(ctx, f.lead, workinggroups.CreateProjectInput{
		GroupID: &f.group.ID, ProjectFields: workinggroups.ProjectFields{Title: "Other", People: 1, PlannedIncome: "0", Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetShared}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.AddPurchaseToPlan(ctx, f.lead, other.ID, bought[0].ID, nil)
	is(t, err, apperror.NotFound)

	p, err = f.service.AddPurchaseToPlan(ctx, f.lead, p.ID, bought[0].ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Items) != 1 || p.Items[0].Text != "Filament" || p.Items[0].PlannedAmount != "80.00" ||
		p.Items[0].Link == nil || *p.Items[0].Link != link || len(p.Items[0].Purchases) != 1 || len(p.Checklist.Open) != 0 {
		t.Fatalf("project = %+v", p)
	}
	_, err = f.service.AddPurchaseToPlan(ctx, f.lead, p.ID, bought[0].ID, nil)
	if !apperror.IsCode(err, "working_group_project_state") {
		t.Fatalf("second time: %v", err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE action = 'working_group_purchase.planned' AND resource_id = $1`, 1, bought[0].ID)
}
