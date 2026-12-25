package staffing

import (
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
)

func TestEvaluateRoomAccess(t *testing.T) {
	date := func(month time.Month, day int) time.Time { return time.Date(2026, month, day, 0, 0, 0, 0, time.UTC) }
	summer := Semester{Name: "Summer", StartsOn: date(3, 1), EndsOn: date(6, 30), SignUpBy: date(6, 30)}
	winter := Semester{Name: "Winter", StartsOn: date(10, 1), EndsOn: date(12, 31), SignUpBy: date(12, 31)}
	standing := func(semester Semester, signedUp int) *SemesterStanding {
		return &SemesterStanding{Semester: semester, SignedUp: signedUp, Minimum: membershipMinimum(2)}
	}
	recorded := func(hasAccess bool, at time.Time) *RoomAccessState {
		return &RoomAccessState{HasAccess: hasAccess, RecordedAt: at}
	}
	rules := RoomAccessRules{Trainees: true, OpenDays: true, LabRules: true}
	today := date(11, 1)

	cases := []struct {
		name   string
		rules  RoomAccessRules
		facts  RoomAccessFacts
		today  time.Time
		earned bool
		todo   RoomAccessTodo
		missed bool
	}{
		{"earned again", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor, LabRulesMet: true,
			Current: standing(winter, 2), State: recorded(false, date(7, 1))}, today, true, RoomAccessGive, false},
		{"earned but nothing recorded", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor, LabRulesMet: true,
			Current: standing(winter, 2)}, today, true, RoomAccessNone, false},
		{"no access and not earned", rules, RoomAccessFacts{Membership: roles.MembershipTrainee, LabRulesMet: true,
			Current: standing(winter, 1), State: recorded(false, date(7, 1))}, today, false, RoomAccessNone, false},
		{"open days still possible before the deadline", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			LabRulesMet: true, Current: standing(winter, 0), Previous: standing(summer, 2),
			State: recorded(true, date(4, 1))}, today, false, RoomAccessNone, false},
		{"open days missed on the last day to sign up", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			LabRulesMet: true, Current: standing(winter, 0), State: recorded(true, date(10, 5))},
			date(12, 31), false, RoomAccessNone, false},
		{"open days missed after the deadline", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			LabRulesMet: true, Current: standing(winter, 0), State: recorded(true, date(10, 5))},
			date(12, 31).AddDate(0, 0, 1), false, RoomAccessTake, false},
		{"last semester missed", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor, LabRulesMet: true,
			Current: standing(winter, 0), Previous: standing(summer, 1), State: recorded(true, date(4, 1))},
			today, false, RoomAccessTake, true},
		{"last semester missed but access given since", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			LabRulesMet: true, Current: standing(winter, 0), Previous: standing(summer, 1),
			State: recorded(true, date(10, 5))}, today, false, RoomAccessNone, false},
		{"last semester missed but signed up again", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			LabRulesMet: true, Current: standing(winter, 2), Previous: standing(summer, 0),
			State: recorded(true, date(4, 1))}, today, true, RoomAccessNone, false},
		{"lab rules outdated", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			Current: standing(winter, 2), State: recorded(true, date(10, 5))}, today, false, RoomAccessTake, false},
		{"visitor with access", rules, RoomAccessFacts{Membership: roles.MembershipVisitor, LabRulesMet: true,
			Current: standing(winter, 2), State: recorded(true, date(10, 5))}, today, false, RoomAccessTake, false},
		{"trainee when only supervisors get access", RoomAccessRules{OpenDays: true}, RoomAccessFacts{
			Membership: roles.MembershipTrainee, Current: standing(winter, 2), State: recorded(true, date(10, 5))},
			today, false, RoomAccessTake, false},
		{"photo missing", RoomAccessRules{ProfilePhoto: true}, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			State: recorded(true, date(10, 5))}, today, false, RoomAccessTake, false},
		{"open days are no condition", RoomAccessRules{}, RoomAccessFacts{Membership: roles.MembershipSupervisor,
			Current: standing(winter, 0), Previous: standing(summer, 0), State: recorded(true, date(4, 1))},
			today, true, RoomAccessNone, false},
		{"no semester", rules, RoomAccessFacts{Membership: roles.MembershipSupervisor, LabRulesMet: true,
			Previous: standing(summer, 0), State: recorded(false, date(4, 1))}, today, true, RoomAccessGive, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := EvaluateRoomAccess(tc.rules, tc.facts, tc.today, time.UTC)
			if got.Earned != tc.earned || got.Todo != tc.todo || (got.Missed != nil) != tc.missed {
				t.Fatalf("EvaluateRoomAccess = %+v, want earned %v, todo %s, missed %v", got, tc.earned, tc.todo, tc.missed)
			}
		})
	}
}
