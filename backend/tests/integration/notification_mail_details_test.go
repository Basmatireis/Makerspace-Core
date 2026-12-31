package integration_test

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type queuedMail struct {
	subject, body string
	design        notifications.Mail
}

// facts are the lines of the mail's facts under their labels.
func (m queuedMail) facts() map[string]string {
	facts := map[string]string{}
	for _, fact := range m.design.Facts {
		lines := make([]string, 0, len(fact.Lines))
		for _, line := range fact.Lines {
			lines = append(lines, line.Text)
		}
		facts[fact.Label] = strings.Join(lines, " | ")
	}
	return facts
}

// latestMail is the newest mail queued for the person.
func latestMail(t *testing.T, pool *pgxpool.Pool, person uuid.UUID) queuedMail {
	t.Helper()
	var mail queuedMail
	var details []byte
	if err := pool.QueryRow(testContext(t), `SELECT subject, body, details FROM notification_mail_outbox
		WHERE person_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1`, person).Scan(&mail.subject, &mail.body, &details); err != nil {
		t.Fatal(err)
	}
	if len(details) > 0 {
		if err := json.Unmarshal(details, &mail.design); err != nil {
			t.Fatal(err)
		}
	}
	return mail
}

func TestOpenDayMailsTellEachPersonTheirOwnFacts(t *testing.T) {
	e := newNoticeEnv(t)
	ctx := testContext(t)
	start := morningIn(e.now, 5)
	day := e.openDay(start, 2*time.Hour, 3, 0)
	second := e.addSlot(day, start.Add(3*time.Hour), time.Hour)
	later := e.openDay(morningIn(e.now, 9), 2*time.Hour, 3, 0)
	e.holdSlot(day, day.timeslot, day.supervisorRequirement, e.bob)
	e.holdSlot(day, second.id, second.supervisorRequirement, e.carol)
	e.holdSlot(later, later.timeslot, later.supervisorRequirement, e.alice)
	e.exec(`UPDATE people SET first_name='Bob', last_name='Berger' WHERE id=$1`, e.bob.PersonID)

	if _, err := e.opendays.Assign(ctx, e.manager, day.id, day.supervisorRequirement, e.alice.PersonID, nil); err != nil {
		t.Fatal(err)
	}
	assigned := latestMail(t, e.pool, e.alice.PersonID)
	facts := assigned.facts()
	if facts["Your time"] == "" || facts["Your place"] != "Supervisor" || facts["With you"] != "Bob Berger" ||
		!strings.Contains(assigned.subject, start.Format("Mon 2 Jan")) ||
		assigned.design.Action.URL != "/open-days/"+e.period.String()+"/days/"+day.id.String() {
		t.Fatalf("mail about the assignment = %+v", assigned)
	}

	periodVersion, dayVersion := e.versions(day.id)
	if _, err := e.opendays.CancelOpenDay(ctx, e.manager, day.id, periodVersion, dayVersion, nil); err != nil {
		t.Fatal(err)
	}
	alice, bob := latestMail(t, e.pool, e.alice.PersonID), latestMail(t, e.pool, e.bob.PersonID)
	if next := alice.facts()["Next duty"]; !strings.HasPrefix(next, morningIn(e.now, 9).Format("Mon 2 Jan 2006")) {
		t.Fatalf("Alice's next duty = %q", next)
	}
	if next, found := bob.facts()["Next duty"]; found {
		t.Fatalf("Bob has no other duty, but the mail names %q", next)
	}
}

func TestPrivacyReminderComesOnceWithoutTheName(t *testing.T) {
	e := newDispatchEnv(t)
	e.exec(`UPDATE mail_configuration SET enabled=true`)
	officer := e.person("officer", e.grant(authorization.PrivacyRequestsManage, authorization.NotificationRulesManage))
	e.manager = officer
	other := e.person("other", e.grant(authorization.MachinesRead))
	subject := e.person("subject")
	e.exec(`UPDATE people SET last_name='Subjectname' WHERE id=$1`, subject.PersonID)
	request := ids.New()
	e.exec(`INSERT INTO privacy_subject_requests(id,kind,status,subject_person_id,reference,channel,received_at,due_at)
		VALUES($1,'erasure','identity_verified',$2,'T-1','email',$3,$4),($5,'access','received',$2,'T-2','email',$3,$6),
			($7,'access','completed',$2,'T-3','email',$3,$4)`,
		request, subject.PersonID, e.clock.AddDate(0, 0, -25), e.clock.AddDate(0, 0, 5), ids.New(), e.clock.AddDate(0, 0, 20), ids.New())
	run := func(want int) {
		t.Helper()
		if handled, err := e.dispatcher.RunPrivacyReminders(testContext(t), 50); err != nil || handled != want {
			t.Fatalf("reminders = %d, %v; want %d", handled, err, want)
		}
	}
	run(0) // No rule yet: nothing is marked, so the rule below still reminds.
	rule := e.newRule(e.service, func(input *notifyrules.RuleInput) {
		input.Definition.Trigger.Event = "privacy_request_due"
	}, notifyrules.Action{
		Channel: notifyrules.ChannelEmail, Recipients: []string{"managers"},
		Title: "A {type} request must be answered", Body: "{remaining} left, until {due}.",
	})
	run(1)
	run(0)
	if e.mails(officer, rule.ID) != 1 || e.mails(other, rule.ID) != 0 || e.mails(subject, rule.ID) != 0 {
		t.Fatal("the reminder must reach exactly the people who handle data requests")
	}
	var details string
	if err := e.pool.QueryRow(testContext(t), `SELECT details::text FROM notification_mail_outbox WHERE person_id=$1`, officer.PersonID).
		Scan(&details); err != nil {
		t.Fatal(err)
	}
	mail := latestMail(t, e.pool, officer.PersonID)
	if strings.Contains(details+mail.subject+mail.body, "Subjectname") || !strings.HasPrefix(mail.body, "5 days left") ||
		mail.facts()["Next step"] != "Assess the request" {
		t.Fatalf("mail = %+v", mail)
	}
}
