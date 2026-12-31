package notifyrules

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/google/uuid"
)

func machineRule(event string, machines ...string) string {
	list, _ := json.Marshal(machines)
	return `{
 "trigger": {"type": "event", "event": "` + event + `", "machines": ` + string(list) + `},
 "loop": null, "conditions": {"mode": "all", "items": []},
 "actions": [{"channel": "in_app", "delayMinutes": 0, "recipients": ["operator"], "title": "Done", "body": ""}],
 "escalation": null, "throttle": null
}`
}

func TestMachineScopeValidatesTriggerAndMachines(t *testing.T) {
	unknown := "0192f6f8-743e-7c77-a349-cd07c3e8a999"
	cases := []struct {
		name, raw, reason string
	}{
		{"listed machine", machineRule("timelapse_ready", knownMachine), ""},
		{"no machines", machineRule("run_finished"), ""},
		{"trigger without machine", machineRule("check_in", knownMachine), "trigger.machines: this event is not about a machine"},
		{"unknown machine", machineRule("printer_error", unknown), "trigger.machines: contains an unknown machine"},
		{"duplicate", machineRule("run_finished", knownMachine, knownMachine), "trigger.machines: lists a machine twice"},
		{"schedule", `{"trigger": {"type": "schedule", "schedule": {"repeat": "daily", "time": "08:00"}, "machines": ["` +
			knownMachine + `"]}, "loop": null, "conditions": {"mode": "all", "items": []},
			"actions": [{"channel": "in_app", "recipients": ["role:` + knownRole.String() + `"], "title": "Hi", "body": ""}],
			"escalation": null, "throttle": null}`, "trigger.machines: only an event trigger about a machine takes machines"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			d := parse(t, c.raw)
			_, err := d.Validate(central())
			if got := reason(t, err); got != c.reason {
				t.Fatalf("reason = %q, want %q", got, c.reason)
			}
		})
	}
	tooMany := make([]string, MaxMachines+1)
	for i := range tooMany {
		tooMany[i] = uuid.NewString()
	}
	d := parse(t, machineRule("run_finished", tooMany...))
	if _, err := d.Validate(central()); !strings.Contains(reason(t, err), "at most 50 machines") {
		t.Fatalf("too many machines: %v", err)
	}
}

func TestMachineScopeMatchesOnlyListedMachines(t *testing.T) {
	listed, other := uuid.New(), uuid.New()
	scoped := TriggerDef{Type: TriggerEvent, Event: "run_finished", Machines: []uuid.UUID{listed}}
	if !scoped.MatchesMachine(map[string]any{"machine": listed.String()}) {
		t.Fatal("a listed machine was skipped")
	}
	if scoped.MatchesMachine(map[string]any{"machine": other.String()}) {
		t.Fatal("another machine matched")
	}
	if scoped.MatchesMachine(map[string]any{}) {
		t.Fatal("an event without a machine matched a machine list")
	}
	all := TriggerDef{Type: TriggerEvent, Event: "run_finished"}
	if !all.MatchesMachine(map[string]any{"machine": other.String()}) || !all.MatchesMachine(nil) {
		t.Fatal("a rule without machines must match every event")
	}
}

func TestMachineScopeRoundTripsAndStaysOutWhenEmpty(t *testing.T) {
	d := parse(t, machineRule("run_finished"))
	encoded, err := d.Marshal()
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), "machines") {
		t.Fatalf("empty machine list stored: %s", encoded)
	}
	d = parse(t, machineRule("run_finished", knownMachine))
	if encoded, err = d.Marshal(); err != nil || !strings.Contains(string(encoded), `"machines":["`+knownMachine+`"]`) {
		t.Fatalf("machine list not stored: %s (%v)", encoded, err)
	}
}

func TestCatalogMarksTriggersAboutAMachine(t *testing.T) {
	for _, key := range []string{"printer_error", "run_finished", "filament_change", "timelapse_ready", "job_created"} {
		trigger, ok := LookupTrigger(key)
		if !ok || !trigger.MachineScope() {
			t.Errorf("%s should offer a machine scope", key)
		}
	}
	for _, key := range []string{"check_in", "order_created", "lab_rules_published"} {
		if trigger, _ := LookupTrigger(key); trigger.MachineScope() {
			t.Errorf("%s should not offer a machine scope", key)
		}
	}
}

func TestMailTextsDropThePrintPageForPeopleWithoutAPassword(t *testing.T) {
	d := NewDispatcher(nil, nil).WithPublicBaseURL("https://lab.example.test/")
	run := uuid.New()
	address := d.printPageAddress(run)
	if address != "https://lab.example.test/prints/"+run.String() {
		t.Fatalf("address = %q", address)
	}
	action := Action{Title: "Timelapse ready", Body: "Watch it: " + address + "\nThanks"}
	mail := d.newMailTexts(action, PrintPageLink(run), "Rule")
	subject, body, link := mail.forRecipient(true)
	if subject != "Timelapse ready" || body != action.Body || link == nil || *link != PrintPageLink(run) {
		t.Fatalf("password holder: %q %q %v", subject, body, link)
	}
	subject, body, link = mail.forRecipient(false)
	if subject != "Timelapse ready" || body != "Watch it: \nThanks" || link != nil {
		t.Fatalf("without password: %q %q %v", subject, body, link)
	}

	// A body that is only the address falls back to the subject; other links stay for everybody.
	mail = d.newMailTexts(Action{Title: address, Body: address}, "/workshop/jobs/runs/x", "Rule name")
	subject, body, link = mail.forRecipient(false)
	if subject != "Rule name" || body != "Rule name" || link == nil || *link != "/workshop/jobs/runs/x" {
		t.Fatalf("only address: %q %q %v", subject, body, link)
	}

	// Mails that do not mention a print page are the same for everybody.
	mail = d.newMailTexts(Action{Title: "Hi", Body: "Plain"}, "/workshop", "Rule")
	if mail.printPage {
		t.Fatal("a mail without a print page was treated as one")
	}
}

func TestMailsLeadVisitorsToTheWebsite(t *testing.T) {
	d := NewDispatcher(nil, nil).WithPublicBaseURL("https://lab.example.test/").WithWebsite(nil, "/account/prints/")
	run, visitor, staff := uuid.New(), uuid.New(), uuid.New()
	const website = "https://www.example.test"
	page := website + "/account/prints/" + run.String()
	compose := func(action Action, link string, details *MailDetails, person *uuid.UUID) queuedMail {
		t.Helper()
		c := &mailComposer{
			dispatcher: d, action: action, details: details, common: d.newMailTexts(action, link, "Rule"),
			staff: map[uuid.UUID]bool{staff: true}, passwords: map[uuid.UUID]bool{staff: true}, website: website,
			websiteMembers: map[uuid.UUID]bool{visitor: true},
		}
		c.own = c.common
		if own := c.ownPage(); own != nil {
			c.own = d.newMailTexts(action, own.AppPath, "Rule")
			c.own.printPage, c.own.plainLink = true, nil
		}
		mail, err := c.forPerson(person)
		if err != nil {
			t.Fatal(err)
		}
		return mail
	}
	design := func(mail queuedMail) notifications.Mail {
		t.Helper()
		var result notifications.Mail
		if mail.details == nil {
			t.Fatalf("mail without details: %+v", mail)
		}
		if err := json.Unmarshal([]byte(*mail.details), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}

	inText := Action{Title: "Timelapse ready", Body: "Watch it: " + d.printPageAddress(run) + "\nThanks"}
	mail := compose(inText, PrintPageLink(run), nil, &visitor)
	if mail.body != "Watch it: "+page+"\nThanks" || mail.link != nil || design(mail).Action.URL != page {
		t.Fatalf("print page = %+v", mail)
	}

	// The staff page of a run becomes the recipient's own page.
	details := runMail(notifyrulesdb.GetRunEventFactsRow{
		ID: run, Source: "recorded", DisplayID: "R-1", MachineName: "X1C", JobTitle: new("Lamp"),
	}, true, "2 h")
	action := Action{Title: "Dein Druck ist fertig", Body: "Hol ihn ab.\n\nEnglish: Your print is ready."}
	mail = compose(action, runLink(run), details, &visitor)
	shown := design(mail)
	if mail.subject != "Dein Druck ist fertig: Lamp" || shown.Headline != "Dein Druck ist fertig" || mail.link != nil ||
		shown.Action.URL != page || shown.Action.Label != "Druck ansehen" || shown.Facts[0].Label != "Druck" {
		t.Fatalf("visitor's mail = %+v, %+v", mail, shown)
	}
	action.Body = "Your print is ready."
	mail = compose(action, runLink(run), details, &staff)
	if shown = design(mail); *mail.link != runLink(run) || shown.Action.URL != "" || shown.Action.Label != "View print" {
		t.Fatalf("staff mail = %+v, %+v", mail, shown)
	}
	// An organization and a person who cannot sign in anywhere get no button.
	stranger := uuid.New()
	for _, person := range []*uuid.UUID{nil, &stranger} {
		if mail = compose(action, runLink(run), details, person); mail.link != nil || design(mail).Action.URL != "" {
			t.Fatalf("mail without a sign-in = %+v", mail)
		}
	}
	mail = compose(action, "/people/"+visitor.String(), trainingMail(visitor, "Laser"), &visitor)
	if design(mail).Action.URL != website+"/konto" {
		t.Fatalf("training mail = %+v", mail)
	}
}
