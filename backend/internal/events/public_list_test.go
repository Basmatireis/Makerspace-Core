package events

import (
	"testing"

	"github.com/google/uuid"
)

// The expected colours come from accentOf in frontend/src/features/events/home/model.ts.
func TestDisplayColorMatchesTheApp(t *testing.T) {
	t.Parallel()
	for id, want := range map[string]string{
		"0192f6f8-743e-7c77-a349-cd07c3e8b001": "#6929c4",
		"0192f6f8-743e-7c77-a349-cd07c3e8b002": "#1192e8",
	} {
		if got := displayColor(uuid.MustParse(id), nil); got != want {
			t.Errorf("displayColor(%s) = %s, want %s", id, got, want)
		}
	}
	chosen := "#123456"
	if got := displayColor(uuid.New(), &chosen); got != chosen {
		t.Errorf("chosen colour = %s", got)
	}
}

func TestSummarizeRegistrations(t *testing.T) {
	t.Parallel()
	places := func(value int) *int { return &value }
	open := func(free *int) PublicAttendance {
		return PublicAttendance{PublicSignup: PublicSignupVerified, Open: true, FreePlaces: free}
	}
	full := PublicAttendance{PublicSignup: PublicSignupVerified, Full: true, FreePlaces: places(0)}
	closed := PublicAttendance{PublicSignup: PublicSignupVerified, FreePlaces: places(4)}
	members := PublicAttendance{PublicSignup: PublicSignupNone, FreePlaces: places(9)}
	for name, test := range map[string]struct {
		items []PublicAttendance
		state PublicRegistrationState
		free  *int
	}{
		"places add up over open ones": {[]PublicAttendance{open(places(3)), open(places(2)), full, closed, members}, "open", places(5)},
		"one without a limit":          {[]PublicAttendance{open(places(3)), open(nil)}, "open", nil},
		"full":                         {[]PublicAttendance{full, closed, members}, "full", places(0)},
		"closed":                       {[]PublicAttendance{closed, members}, "closed", nil},
		"only people with an account":  {[]PublicAttendance{members}, "members_only", nil},
	} {
		got := summarizeRegistrations(test.items)
		if got == nil || got.State != test.state || (got.FreePlaces == nil) != (test.free == nil) ||
			(test.free != nil && *got.FreePlaces != *test.free) {
			t.Errorf("%s = %+v", name, got)
		}
	}
	if summarizeRegistrations(nil) != nil {
		t.Error("an event without registrations has a summary")
	}
}
