package events

import (
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/google/uuid"
)

func TestConfirmationMail(t *testing.T) {
	vienna, err := time.LoadLocation("Europe/Vienna")
	if err != nil {
		t.Fatal(err)
	}
	pointer := func(value string) *string { return &value }
	sessionID, shiftID, positionID := uuid.New(), uuid.New(), uuid.New()
	at := func(day, hour int) time.Time { return time.Date(2027, 3, day, hour, 0, 0, 0, time.UTC) }
	event := PublicEvent{
		Title: "Lötabend", TitleEn: pointer("Soldering night"), Location: pointer("Werkstatt"),
		Sessions: []Session{{
			ID: sessionID, Name: pointer("Löten"), Location: pointer("Hof"), LocationEn: pointer("Yard"),
			StartsAt: at(12, 15), EndsAt: at(12, 17),
		}},
		Shifts: []PublicShift{{
			Shift:        Shift{ID: shiftID, Name: "Aufbau", StartsAt: at(12, 20), EndsAt: at(13, 1)},
			Requirements: []Requirement{{ID: uuid.New(), Name: "Kassa"}, {ID: positionID, Name: "Empfang"}},
		}},
	}
	const link = "https://website.example.test/events/registration/manage?lang=de#token=secret"
	for name, test := range map[string]struct {
		language MailLanguage
		signup   signupConfirmation
		subject  string
		want     string
	}{
		"whole event in German": {
			MailLanguageGerman, signupConfirmation{}, "Du bist dabei: Lötabend",
			"Was: Lötabend\nWann: Freitag, 12. März 2027, 16:00 bis 18:00 Uhr\nWo: Werkstatt\n",
		},
		"programme item in English, German where there is no English": {
			MailLanguageEnglish, signupConfirmation{sessionID: &sessionID}, "You’re in: Löten",
			"What: Löten, Soldering night\nWhen: Friday, 12 March 2027, 16:00 to 18:00\nWhere: Yard\n",
		},
		"helper over midnight": {
			MailLanguageGerman, signupConfirmation{shiftID: &shiftID, requirementID: &positionID}, "Du bist dabei: Aufbau, Empfang",
			"Was: Aufbau, Empfang, Lötabend\n" +
				"Wann: Freitag, 12. März 2027, 21:00 Uhr, bis Samstag, 13. März 2027, 02:00 Uhr\nWo: Werkstatt\n",
		},
		"no language is English": {
			"", signupConfirmation{shiftID: &shiftID}, "You’re in: Aufbau",
			"What: Aufbau, Soldering night\nWhen: Friday, 12 March 2027, 21:00, to Saturday, 13 March 2027, 02:00\nWhere: Werkstatt\n",
		},
	} {
		t.Run(name, func(t *testing.T) {
			test.signup.managementURL = link
			mail := confirmationMail(test.language, event, test.signup, vienna)
			text, _, _ := notifications.RenderMail(notifications.Branding{}, mail)
			if mail.Subject != test.subject || !strings.Contains(text, test.want) || !strings.Contains(text, ": "+link+"\n") {
				t.Fatalf("mail = %s\n%s", mail.Subject, text)
			}
		})
	}
	// An event without a public programme or place leaves those lines out.
	mail := confirmationMail(MailLanguageGerman, PublicEvent{Title: "Lötabend"}, signupConfirmation{}, vienna)
	if len(mail.Facts) != 1 || mail.Facts[0].Label != "Was" {
		t.Fatalf("facts = %+v", mail.Facts)
	}
}
