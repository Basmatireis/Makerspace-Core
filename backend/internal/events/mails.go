package events

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/google/uuid"
)

// confirmationTimeout bounds how long a finished signup waits for its confirmation; the website gives up after ten
// seconds.
const confirmationTimeout = 6 * time.Second

// MailLanguage is the language of the e-mails to someone who signs up without an account.
type MailLanguage string

const (
	MailLanguageGerman  MailLanguage = "de"
	MailLanguageEnglish MailLanguage = "en"
)

// text picks the text of an event in the language; one without an English version stays German.
func (l MailLanguage) text(german, english *string) string {
	if l != MailLanguageGerman && english != nil && *english != "" {
		return *english
	}
	if german != nil {
		return *german
	}
	return ""
}

func emailCodeMessage(language MailLanguage, to, title, code string) mail.Message {
	minutes := int(emailCodeTTL / time.Minute)
	// On the website the code also signs in (SignInWithEmailCode), wherever it was asked for. The mail says so to
	// everyone, account or not.
	if language == MailLanguageGerman {
		return mail.Message{
			To:      to,
			Subject: fmt.Sprintf("Dein Code für %s: %s", title, code),
			Text: fmt.Sprintf(
				"Gib diesen Code auf der Seite von %s ein, um deine E-Mail-Adresse zu bestätigen:\n\n%s\n\n"+
					"Wenn du schon ein Konto hast, kann dich der Code auch anmelden. Gib ihn nicht weiter.\n\n"+
					"Der Code gilt %d Minuten. Wenn du ihn nicht angefordert hast, ignoriere diese E-Mail.\n",
				title, code, minutes,
			),
		}
	}
	return mail.Message{
		To:      to,
		Subject: fmt.Sprintf("Your code for %s: %s", title, code),
		Text: fmt.Sprintf(
			"Enter this code on the page of %s to confirm your e-mail address:\n\n%s\n\n"+
				"If you already have an account, the code can also sign you in. Do not pass it on.\n\n"+
				"The code is valid for %d minutes. If you did not ask for it, ignore this e-mail.\n",
			title, code, minutes,
		),
	}
}

// signupConfirmation is what a signup is for: the whole event, one programme item, or one shift, there with a position
// for helpers.
type signupConfirmation struct {
	email, managementURL              string
	sessionID, shiftID, requirementID *uuid.UUID
}

// sendSignupConfirmation mails the event, time, place and private link of a signup that was just stored, and reports
// whether that worked. The signup stays valid without the e-mail, so a failure is only logged, without the address.
func (s *Service) sendSignupConfirmation(
	ctx context.Context,
	publicID string,
	caller Caller,
	signup signupConfirmation,
	requestID *uuid.UUID,
) bool {
	if s.mailer == nil {
		return false
	}
	// The signup is stored, so its confirmation goes out even if the client has left.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), confirmationTimeout)
	defer cancel()
	failure := "event_unavailable"
	// Only what the public page shows goes into the e-mail.
	event, err := s.GetPublic(ctx, publicID)
	if err == nil {
		failure = "provider_error"
		err = s.mailer.Send(ctx, confirmationMessage(caller.Language, event, signup, s.location))
	}
	if err == nil {
		return true
	}
	if errors.Is(err, mail.ErrDisabled) {
		failure = "mail_disabled"
	}
	attrs := []any{"failure_code", failure}
	if requestID != nil {
		attrs = append(attrs, "request_id", requestID.String())
	}
	slog.WarnContext(ctx, "event signup confirmation failed", attrs...)
	return false
}

func confirmationMessage(
	language MailLanguage,
	event PublicEvent,
	signup signupConfirmation,
	location *time.Location,
) mail.Message {
	german := language == MailLanguageGerman
	title := language.text(&event.Title, event.TitleEn)
	place := language.text(event.Location, event.LocationEn)
	startsAt, endsAt := eventPeriod(event)
	var item, shiftName string
	sessionID := signup.sessionID
	for _, shift := range event.Shifts {
		if signup.shiftID == nil || shift.ID != *signup.shiftID {
			continue
		}
		shiftName, startsAt, endsAt = shift.Name, shift.StartsAt, shift.EndsAt
		for _, position := range shift.Requirements {
			if signup.requirementID != nil && position.ID == *signup.requirementID {
				shiftName += ", " + position.Name
			}
		}
		if sessionID == nil {
			sessionID = shift.SessionID
		}
	}
	for _, session := range event.Sessions {
		if sessionID == nil || session.ID != *sessionID {
			continue
		}
		item = language.text(session.Name, session.NameEn)
		if own := language.text(session.Location, session.LocationEn); own != "" {
			place = own
		}
		if signup.sessionID != nil {
			startsAt, endsAt = session.StartsAt, session.EndsAt
		}
	}
	period := ""
	if !startsAt.IsZero() {
		period = mailPeriod(language, startsAt.In(location), endsAt.In(location))
	}

	var text strings.Builder
	line := func(germanLabel, englishLabel, value string) {
		if value == "" {
			return
		}
		label := englishLabel
		if german {
			label = germanLabel
		}
		text.WriteString(label + ": " + value + "\n")
	}
	if german {
		text.WriteString("Du bist dabei!\n\n")
	} else {
		text.WriteString("You're in!\n\n")
	}
	line("Event", "Event", title)
	line("Programmpunkt", "Programme item", item)
	line("Schicht", "Shift", shiftName)
	line("Wann", "When", period)
	line("Wo", "Where", place)
	if german {
		text.WriteString("\nWenn du doch nicht kommen kannst, sag bitte über diesen Link ab. " +
			"Dann wird dein Platz für jemand anderen frei:\n\n" + signup.managementURL + "\n\n" +
			"Der Link ist nur für dich. Wer ihn hat, kann deinen Platz absagen.\n")
		return mail.Message{To: strings.TrimSpace(signup.email), Subject: "Deine Anmeldung: " + title, Text: text.String()}
	}
	text.WriteString("\nIf you can't make it, please cancel with this link, so someone else can take your place:\n\n" +
		signup.managementURL + "\n\n" +
		"The link is only for you. Anyone who has it can cancel your place.\n")
	return mail.Message{To: strings.TrimSpace(signup.email), Subject: "Your signup: " + title, Text: text.String()}
}

// eventPeriod is the time of the public programme, or of the public shifts when there is no public programme, like in
// the list of the website. It is zero for an event without either.
func eventPeriod(event PublicEvent) (startsAt, endsAt time.Time) {
	include := func(from, to time.Time) {
		if startsAt.IsZero() || from.Before(startsAt) {
			startsAt = from
		}
		if to.After(endsAt) {
			endsAt = to
		}
	}
	for _, session := range event.Sessions {
		include(session.StartsAt, session.EndsAt)
	}
	if startsAt.IsZero() {
		for _, shift := range event.Shifts {
			include(shift.StartsAt, shift.EndsAt)
		}
	}
	return startsAt, endsAt
}

var (
	germanWeekdays = [...]string{"Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"}
	germanMonths   = [...]string{
		"Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember",
	}
)

// mailPeriod writes a period; the day of the end is only named when it is another one.
func mailPeriod(language MailLanguage, startsAt, endsAt time.Time) string {
	sameDay := startsAt.Format(time.DateOnly) == endsAt.Format(time.DateOnly)
	if language == MailLanguageGerman {
		day := func(at time.Time) string {
			return fmt.Sprintf("%s, %d. %s %d", germanWeekdays[at.Weekday()], at.Day(), germanMonths[at.Month()-1], at.Year())
		}
		if sameDay {
			return fmt.Sprintf("%s, %s bis %s Uhr", day(startsAt), startsAt.Format("15:04"), endsAt.Format("15:04"))
		}
		return fmt.Sprintf(
			"%s, %s Uhr bis %s, %s Uhr", day(startsAt), startsAt.Format("15:04"), day(endsAt), endsAt.Format("15:04"),
		)
	}
	const day = "Monday, 2 January 2006, 15:04"
	if sameDay {
		return startsAt.Format(day) + " to " + endsAt.Format("15:04")
	}
	return startsAt.Format(day) + " to " + endsAt.Format(day)
}
