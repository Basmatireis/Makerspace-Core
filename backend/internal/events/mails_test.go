package events

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestConfirmationMessage(t *testing.T) {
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
			MailLanguageGerman, signupConfirmation{}, "Deine Anmeldung: Lötabend",
			"Event: Lötabend\nWann: Freitag, 12. März 2027, 16:00 bis 18:00 Uhr\nWo: Werkstatt\n",
		},
		"programme item in English, German where there is no English": {
			MailLanguageEnglish, signupConfirmation{sessionID: &sessionID}, "Your signup: Soldering night",
			"Event: Soldering night\nProgramme item: Löten\nWhen: Friday, 12 March 2027, 16:00 to 18:00\nWhere: Yard\n",
		},
		"helper over midnight": {
			MailLanguageGerman, signupConfirmation{shiftID: &shiftID, requirementID: &positionID}, "Deine Anmeldung: Lötabend",
			"Event: Lötabend\nSchicht: Aufbau, Empfang\n" +
				"Wann: Freitag, 12. März 2027, 21:00 Uhr bis Samstag, 13. März 2027, 02:00 Uhr\nWo: Werkstatt\n",
		},
		"no language is English": {
			"", signupConfirmation{shiftID: &shiftID}, "Your signup: Soldering night",
			"Shift: Aufbau\nWhen: Friday, 12 March 2027, 21:00 to Saturday, 13 March 2027, 02:00\nWhere: Werkstatt\n",
		},
	} {
		t.Run(name, func(t *testing.T) {
			test.signup.email, test.signup.managementURL = "lab@example.test", link
			message := confirmationMessage(test.language, event, test.signup, vienna)
			if message.To != "lab@example.test" || message.Subject != test.subject ||
				!strings.Contains(message.Text, test.want) || !strings.Contains(message.Text, "\n"+link+"\n") {
				t.Fatalf("message = %+v", message)
			}
		})
	}
	// An event without a public programme or place leaves those lines out.
	message := confirmationMessage(MailLanguageGerman, PublicEvent{Title: "Lötabend"}, signupConfirmation{}, vienna)
	if strings.Contains(message.Text, "Wann") || strings.Contains(message.Text, "Wo:") {
		t.Fatalf("message = %q", message.Text)
	}
}
