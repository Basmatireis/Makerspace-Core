package integration_test

import (
	"slices"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/google/uuid"
)

// Visitors cannot staff open days or run machines, so rules about that are not listed in their settings.
func TestStaffRulesAreNotListedForVisitors(t *testing.T) {
	e := newRulesEnv(t)
	ctx := testContext(t)
	manager := e.person("staff-rules-manager", e.grant(authorization.NotificationRulesRead, authorization.NotificationRulesManage, authorization.OpenDaysRead, authorization.AttendanceRead,
		authorization.MachinesRead, authorization.VisitFilesRead, authorization.EventsRead))
	create := func(input notifyrules.RuleInput) uuid.UUID {
		t.Helper()
		input.CategoryID = &e.service
		rule, err := e.rules.CreateRule(ctx, manager, input, nil)
		if err != nil {
			t.Fatal(err)
		}
		return rule.ID
	}
	var staffOnly []uuid.UUID
	for _, event := range []string{
		"open_day_cancelled", "open_day_timeslot_changed", "open_day_timeslot_removed", "open_day_assigned_by_other",
		"open_day_unassigned_by_other", "open_day_signup",
	} {
		staffOnly = append(staffOnly, create(eventRule(event, "self")))
	}
	staffOnly = append(staffOnly, create(eventRule("place_freed", "day_team")))
	staffOnly = append(staffOnly,
		create(eventRule("printer_error", "operator")),
	)
	onDuty := create(eventRule("visit_files_uploaded", "on_duty"))
	invitation := create(eventRule("event_invitation", "self"))
	everyone := create(eventRule("check_in", "self"))

	listed := func(person authorization.Principal) []uuid.UUID {
		t.Helper()
		settings, err := e.settings(ctx, person)
		if err != nil {
			t.Fatal(err)
		}
		var ids []uuid.UUID
		for _, rule := range settings.Rules {
			ids = append(ids, rule.RuleID)
		}
		return ids
	}
	if got := listed(e.person("settings-visitor", e.membershipRole("visitor").ID)); !slices.Equal(got, []uuid.UUID{everyone}) {
		t.Fatalf("a visitor sees %v, want only %v", got, everyone)
	}
	// Somebody without a staffing membership who works with machines or events sees the rules that can reach them.
	helper := listed(e.person("settings-helper", e.membershipRole("visitor").ID,
		e.grant(authorization.MachinesRead, authorization.EventsRead)))
	if len(helper) != 3 || !slices.Contains(helper, invitation) || !slices.Contains(helper, everyone) {
		t.Fatalf("a helper sees %v", helper)
	}
	for _, membership := range []roles.Membership{"supervisor", "trainee"} {
		got := listed(e.person("settings-"+string(membership), e.membershipRole(membership).ID))
		for _, id := range append(slices.Clone(staffOnly), everyone) {
			if !slices.Contains(got, id) {
				t.Fatalf("a %s does not see rule %v", membership, id)
			}
		}
		if slices.Contains(got, onDuty) != (membership == "supervisor") {
			t.Fatalf("on duty are supervisors only, a %s sees %v", membership, got)
		}
	}
}

// The German texts are optional, survive an update that leaves them out and can be cleared.
func TestCategoryGermanTexts(t *testing.T) {
	e := newRulesEnv(t)
	ctx := testContext(t)
	manager := e.person("german-manager", e.grant(authorization.NotificationRulesRead, authorization.NotificationRulesManage, authorization.OpenDaysRead, authorization.AttendanceRead,
		authorization.MachinesRead, authorization.VisitFilesRead, authorization.EventsRead))
	name, description := " Kurse ", "Neue Kurse."
	category, err := e.rules.CreateCategory(ctx, manager, notifyrules.CategoryInput{
		Name: "Courses", NameDe: &name, DescriptionDe: &description, Basis: notifyrules.BasisConsent,
	}, nil)
	if err != nil || category.NameDe != "Kurse" || category.DescriptionDe != description {
		t.Fatalf("created %+v, %v", category, err)
	}
	category, err = e.rules.UpdateCategory(ctx, manager, category.ID, category.Version, notifyrules.CategoryInput{Name: "Classes"}, nil)
	if err != nil || category.NameDe != "Kurse" || category.DescriptionDe != description || category.TextVersion != 1 {
		t.Fatalf("an update without German texts gave %+v, %v", category, err)
	}
	empty := ""
	category, err = e.rules.UpdateCategory(ctx, manager, category.ID, category.Version, notifyrules.CategoryInput{
		Name: "Classes", NameDe: &empty, DescriptionDe: &empty,
	}, nil)
	if err != nil || category.NameDe != "" || category.DescriptionDe != "" {
		t.Fatalf("clearing the German texts gave %+v, %v", category, err)
	}
}
