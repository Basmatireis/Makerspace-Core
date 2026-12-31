package notifyrules

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// PrivacyReminderInterval is how often the scheduler looks for data requests whose answer is due soon.
	PrivacyReminderInterval = time.Hour
	// privacyReminderLead is how long before the deadline people are reminded.
	privacyReminderLead = 7 * 24 * time.Hour
	// profilePath is a person's own page in the app, websiteAccountPath the one on the website.
	profilePath        = "/profile"
	websiteAccountPath = "/konto"
)

func labelled(label string) *notifications.Action { return &notifications.Action{Label: label} }

// bothLanguages makes the mail of an event for German and for English texts.
func bothLanguages(write func(say func(german, english string) string) notifications.Mail) (notifications.Mail, *notifications.Mail) {
	german := write(func(text, _ string) string { return text })
	return write(func(_, text string) string { return text }), &german
}

func runMail(run notifyrulesdb.GetRunEventFactsRow, successful bool, duration string) *MailDetails {
	title := ""
	if run.JobTitle != nil {
		title = singleLine(*run.JobTitle)
	}
	details := &MailDetails{Note: title}
	details.Design, details.German = bothLanguages(func(say func(string, string) string) notifications.Mail {
		mail := notifications.Mail{Tone: notifications.ToneGood, Action: labelled(say("Druck ansehen", "View print"))}
		if run.Source == "recorded" {
			mail.Drawing = "filament_printer"
		}
		if title != "" {
			mail.Facts = append(mail.Facts, notifications.BoldFact(say("Druck", "Print"), title))
		}
		mail.Facts = append(mail.Facts, notifications.NewFact(say("Gerät", "Machine"), run.MachineName))
		if successful && duration != "" {
			mail.Facts = append(mail.Facts, notifications.NewFact(say("Dauer", "Duration"), duration))
		}
		if !successful {
			mail.Tone = notifications.ToneProblem
			mail.Facts = append(mail.Facts, notifications.NewFact(say("Nummer", "Number"), run.DisplayID))
		}
		return mail
	})
	if run.Source == "recorded" {
		details.OwnPage = &OwnPage{
			StaffLink: runLink(run.ID), Permission: authorization.MachineJobsRead, AppPath: PrintPageLink(run.ID),
		}
	}
	return details
}

func runLink(runID uuid.UUID) string { return "/workshop/jobs/runs/" + runID.String() }

func timelapseMail(title string) *MailDetails {
	details := &MailDetails{Note: title}
	details.Design, details.German = bothLanguages(func(say func(string, string) string) notifications.Mail {
		return notifications.Mail{
			Tone: notifications.ToneBrand, Drawing: "filament_printer",
			Action: labelled(say("Zeitraffer ansehen", "Watch timelapse")),
		}
	})
	return details
}

func trainingMail(personID uuid.UUID, training string) *MailDetails {
	details := &MailDetails{Note: training, OwnPage: &OwnPage{
		StaffLink: "/people/" + personID.String(), Permission: authorization.TrainingRecordsReadAll,
		AppPath: profilePath, WebsitePath: websiteAccountPath,
	}}
	details.Design, details.German = bothLanguages(func(say func(string, string) string) notifications.Mail {
		return notifications.Mail{
			Tone: notifications.ToneBrand, Drawing: "electronics_bench", Action: labelled(say("Zum Konto", "View account")),
		}
	})
	return details
}

func labRulesMail() *MailDetails {
	details := &MailDetails{}
	details.Design, details.German = bothLanguages(func(say func(string, string) string) notifications.Mail {
		return notifications.Mail{Tone: notifications.ToneGood, Action: labelled(say("Lesen und bestätigen", "Read and confirm"))}
	})
	return details
}

func invitationMail(invitation EventInvitation, day, clock string) *MailDetails {
	mail := notifications.Mail{
		Color: invitation.Color, Drawing: invitation.Drawing, Headline: invitation.EventName, Quote: invitation.Message,
		Action: labelled("Answer invitation"),
	}
	if mail.Drawing == "" {
		mail.Drawing = "calendar"
	}
	if invitation.Item != "" {
		mail.Facts = append(mail.Facts, notifications.NewFact("For", invitation.Item))
	}
	if day != "" {
		mail.Facts = append(mail.Facts, notifications.BoldFact("When", day, clock))
	}
	return &MailDetails{Note: invitation.EventName, Design: mail}
}

// cashCountReasons are the reasons of a difference as the cash register names them.
var cashCountReasons = map[string]string{
	"counting_error": "Counting error", "change_given_wrong": "Change given wrong",
	"receipt_not_recorded": "Receipt not recorded", "unknown": "Unknown", "other": "Other",
}

func (e *SystemEvents) cashCountMail(count notifyrulesdb.GetCashCountEventFactsRow, counter string) *MailDetails {
	sign, size := "+ ", count.Difference
	if size < 0 {
		sign, size = "– ", -size
	}
	mail := notifications.Mail{
		Tone: notifications.ToneProblem, Compact: true, Action: labelled("View cash register"),
		Facts: []notifications.Fact{
			notifications.NewFact("Expected", euros(count.Expected)), notifications.BoldFact("Counted", euros(count.Counted)),
			notifications.BoldFact("Difference", sign+euros(size)),
			notifications.NewFact("Counted on", count.CountedAt.In(e.dispatcher.location).Format("Mon 2 Jan 2006, 15:04")),
		},
	}
	add := func(label, value string) {
		if value != "" {
			mail.Facts = append(mail.Facts, notifications.NewFact(label, value))
		}
	}
	add("Counted by", counter)
	if count.Reason != nil {
		add("Reason", cashCountReasons[*count.Reason])
	}
	add("Note", singleLine(count.Note))
	add("Count", count.Reference)
	return &MailDetails{Design: mail}
}

// requestSteps say how far a data request is and what comes next.
var requestSteps = map[string][2]string{
	"received": {"Recorded", "Verify the identity"}, "identity_verified": {"Identity verified", "Assess the request"},
	"assessed": {"Assessed", "Approve or reject"}, "approved": {"Approved", "Carry it out"},
	"executing": {"Being carried out", "Check the result"},
}

var requestChannels = map[string]string{
	"email": "by e-mail", "in_person": "in person", "letter": "by letter", "other": "",
}

// RunPrivacyReminders raises privacy_request_due for the open data requests whose answer is due within a week, once for
// each, and returns how many. Without a rule for the event nothing is marked, so a rule made later still reminds.
func (d *Dispatcher) RunPrivacyReminders(ctx context.Context, limit int) (int, error) {
	events := NewSystemEvents(d)
	for handled := range limit {
		found := false
		err := database.InTx(ctx, d.pool, func(tx pgx.Tx) error {
			q := notifyrulesdb.New(tx)
			wanted, err := q.HasEnabledRuleFor(ctx, new("privacy_request_due"))
			if err != nil || !wanted {
				return err
			}
			now := d.now()
			request, err := q.ClaimDueSubjectRequest(ctx, notifyrulesdb.ClaimDueSubjectRequestParams{
				Now: pgtypeTime(now), Horizon: now.Add(privacyReminderLead),
			})
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return fmt.Errorf("claim data request: %w", err)
			}
			found = true
			return events.privacyRequestDue(ctx, tx, request, now)
		})
		if err != nil || !found {
			return handled, err
		}
	}
	return limit, nil
}

// privacyRequestDue tells whoever may manage data requests that the answer is due. It never says who asked: the mail
// would carry that out of the application.
func (e *SystemEvents) privacyRequestDue(
	ctx context.Context,
	tx pgx.Tx,
	request notifyrulesdb.ClaimDueSubjectRequestRow,
	now time.Time,
) error {
	q := notifyrulesdb.New(tx)
	managers, err := q.ListPeopleHoldingPermission(ctx, string(authorization.PrivacyRequestsManage))
	if err != nil {
		return fmt.Errorf("resolve who handles data requests: %w", err)
	}
	recordedBy := ""
	if request.CreatedByAccountID != nil {
		if recordedBy, err = e.nameOfAccount(ctx, q, *request.CreatedByAccountID); err != nil {
			return err
		}
	}
	location := e.dispatcher.location
	kind, word := "access", "access"
	if request.Kind == "erasure" {
		kind, word = "erasure", "deletion"
	}
	left := calendarDays(now.In(location), request.DueAt.In(location))
	remaining, headline := fmt.Sprintf("%d days", left), fmt.Sprintf("%d days left\nto answer", left)
	switch {
	case left == 1:
		remaining, headline = "1 day", "1 day left\nto answer"
	case left == 0:
		remaining, headline = "today", "Answer\ndue today"
	case left < 0:
		remaining, headline = "overdue", "Answer\noverdue"
	}
	received := request.ReceivedAt.In(location).Format("Mon 2 Jan 2006")
	if channel := requestChannels[request.Channel]; channel != "" {
		received += ", " + channel
	}
	step := requestSteps[request.Status]
	mail := notifications.Mail{
		Tone: notifications.ToneProblem, Compact: true, Headline: headline, Action: labelled("Continue request"),
		Footnote: "The name is only shown in the app.",
	}
	due := request.DueAt.In(location)
	for _, fact := range []notifications.Fact{
		notifications.BoldFact("Answer by", due.Format("Mon 2 Jan 2006")), notifications.NewFact("Received", received),
		notifications.NewFact("Recorded by", recordedBy), notifications.NewFact("Done", step[0]),
		notifications.BoldFact("Next step", step[1]),
	} {
		if len(fact.Lines) > 0 {
			mail.Facts = append(mail.Facts, fact)
		}
	}
	return e.emit(ctx, tx, Event{
		Trigger:      "privacy_request_due",
		Fields:       map[string]any{"type": kind},
		Placeholders: map[string]string{"type": word, "due": due.Format("Mon 2 Jan"), "remaining": remaining},
		Recipients:   map[string][]uuid.UUID{"managers": managers},
		Link:         "/settings/privacy/requests/" + request.ID.String(),
		Mail:         &MailDetails{Note: "due " + due.Format("Mon 2 Jan"), Design: mail},
	})
}

// calendarDays counts the days from one local date to another.
func calendarDays(from, to time.Time) int {
	start := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, time.UTC)
	end := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, time.UTC)
	return int(end.Sub(start).Hours() / 24)
}

// nameOfAccount is the display name of an account's person, empty when there is none.
func (e *SystemEvents) nameOfAccount(ctx context.Context, q *notifyrulesdb.Queries, accountID uuid.UUID) (string, error) {
	people, err := q.ListPersonIDsOfAccounts(ctx, uuidStrings([]uuid.UUID{accountID}))
	if err != nil {
		return "", fmt.Errorf("resolve account: %w", err)
	}
	if len(people) == 0 {
		return "", nil
	}
	return e.nameOf(ctx, q, &people[0])
}
