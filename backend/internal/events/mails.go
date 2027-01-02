package events

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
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

func (l MailLanguage) design() notifications.Language {
	if l == MailLanguageGerman {
		return notifications.LanguageGerman
	}
	return notifications.LanguageEnglish
}

// emailCodeMail is the mail with the code that confirms an address for a signup, in the colour of the event.
func emailCodeMail(language MailLanguage, title, color, code string) notifications.Mail {
	minutes := int(emailCodeTTL / time.Minute)
	mail := notifications.Mail{Language: language.design(), Color: color, Kicker: title, Code: code}
	// On the website the code also signs in (SignInWithEmailCode), wherever it was asked for. The mail says so to
	// everyone, account or not.
	if language == MailLanguageGerman {
		mail.Subject = fmt.Sprintf("%s ist dein Code für %s", code, title)
		mail.Lead = []notifications.Paragraph{
			notifications.Plain("Gib den Code auf der Seite des Events ein. Dann ist deine Anmeldung fertig."),
		}
		mail.Footnote = fmt.Sprintf(
			"Er gilt %d Minuten. Wenn du schon ein Konto hast, kann dich der Code auch anmelden. Gib ihn nicht weiter. "+
				"Du hast ihn nicht angefordert? Dann ignoriere diese E-Mail.", minutes,
		)
		return mail
	}
	mail.Subject = fmt.Sprintf("%s is your code for %s", code, title)
	mail.Lead = []notifications.Paragraph{
		notifications.Plain("Enter the code on the page of the event to finish your signup."),
	}
	mail.Footnote = fmt.Sprintf(
		"It is valid for %d minutes. If you already have an account, the code can also sign you in. Do not pass it on. "+
			"If you did not ask for it, ignore this e-mail.", minutes,
	)
	return mail
}

// signupConfirmation is what a signup is for: the whole event, one programme item, or one shift, there with a position
// for helpers.
type signupConfirmation struct {
	email, managementURL, eventURL    string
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
		signup.eventURL = s.publicPageURL(caller, publicID)
		err = s.mailer.SendMail(
			ctx, strings.TrimSpace(signup.email), confirmationMail(caller.Language, event, signup, s.location),
		)
	}
	if err == nil {
		return true
	}
	if errors.Is(err, mailservice.ErrDisabled) {
		failure = "mail_disabled"
	}
	attrs := []any{"failure_code", failure}
	if requestID != nil {
		attrs = append(attrs, "request_id", requestID.String())
	}
	slog.WarnContext(ctx, "event signup confirmation failed", attrs...)
	return false
}

// publicPageURL is the public page of an event, on the website or in the app, wherever the visitor signs up.
func (s *Service) publicPageURL(caller Caller, publicID string) string {
	if caller.WebsiteAddress == "" {
		return strings.TrimRight(s.cfg.PublicBaseURL.String(), "/") + "/events/public/" + publicID
	}
	address := strings.TrimRight(caller.WebsiteAddress, "/") + "/events/" + publicID
	if caller.Language != "" {
		address += "?lang=" + string(caller.Language)
	}
	return address
}

// confirmationMail is the mail after a signup: what, when and where, the page of the event and the private link.
func confirmationMail(
	language MailLanguage,
	event PublicEvent,
	signup signupConfirmation,
	location *time.Location,
) notifications.Mail {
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
	what := []string{title}
	if shiftName != "" {
		what = []string{shiftName, item, title}
	} else if item != "" {
		what = []string{item, title}
	}
	mail := notifications.Mail{
		Language: language.design(), Color: event.Color, Subject: "You’re in: " + what[0], Headline: "You’re in!",
		Drawing: "calendar", Action: &notifications.Action{Label: "View event", URL: signup.eventURL},
		SecondText:   "Can’t make it? Please free your place:",
		SecondAction: &notifications.Action{Label: "Cancel my place", URL: signup.managementURL},
		Footnote:     "Don’t forward this e-mail. Anyone with the link can cancel your place.",
	}
	if event.Drawing != nil {
		mail.Drawing = *event.Drawing
	}
	whatLabel, whenLabel, whereLabel := "What", "When", "Where"
	if language == MailLanguageGerman {
		mail.Subject, mail.Headline = "Du bist dabei: "+what[0], "Du bist\ndabei!"
		mail.Action.Label, mail.SecondAction.Label = "Zum Event", "Platz absagen"
		mail.SecondText = "Du kannst doch nicht? Gib deinen Platz bitte frei:"
		mail.Footnote = "Leite diese E-Mail nicht weiter. Mit dem Link kann jeder deinen Platz absagen."
		whatLabel, whenLabel, whereLabel = "Was", "Wann", "Wo"
	}
	mail.Facts = append(mail.Facts, notifications.BoldFact(whatLabel, what...))
	if !startsAt.IsZero() {
		mail.Facts = append(mail.Facts, notifications.BoldFact(
			whenLabel, mailPeriod(language, startsAt.In(location), endsAt.In(location))...,
		))
	}
	if place != "" {
		mail.Facts = append(mail.Facts, notifications.NewFact(whereLabel, place))
	}
	return mail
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

// mailPeriod writes a period in lines: the day and the times, or start and end when they are on different days.
func mailPeriod(language MailLanguage, startsAt, endsAt time.Time) []string {
	sameDay := startsAt.Format(time.DateOnly) == endsAt.Format(time.DateOnly)
	if language == MailLanguageGerman {
		day := func(at time.Time) string {
			return fmt.Sprintf("%s, %d. %s %d", germanWeekdays[at.Weekday()], at.Day(), germanMonths[at.Month()-1], at.Year())
		}
		if sameDay {
			return []string{day(startsAt), fmt.Sprintf("%s bis %s Uhr", startsAt.Format("15:04"), endsAt.Format("15:04"))}
		}
		return []string{
			fmt.Sprintf("%s, %s Uhr", day(startsAt), startsAt.Format("15:04")),
			fmt.Sprintf("bis %s, %s Uhr", day(endsAt), endsAt.Format("15:04")),
		}
	}
	const day = "Monday, 2 January 2006"
	if sameDay {
		return []string{startsAt.Format(day), startsAt.Format("15:04") + " to " + endsAt.Format("15:04")}
	}
	return []string{startsAt.Format(day + ", 15:04"), "to " + endsAt.Format(day+", 15:04")}
}
