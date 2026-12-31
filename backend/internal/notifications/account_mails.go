package notifications

import (
	"context"
	"fmt"
	"net/url"
	"time"
)

// fragmentLink builds a landing-page link that carries the email address and one-time code in the
// URL fragment. Fragments are not sent to servers, so the code stays out of access logs.
func (s *Service) fragmentLink(ctx context.Context, path, email, code string) string {
	return s.mail.BaseURL(ctx) + path + "#email=" + url.QueryEscape(email) + "&code=" + url.QueryEscape(code)
}

var germanMonths = [...]string{
	"Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember",
}

// until writes the end of something's validity: the time of today, else the date with the time.
func until(language Language, value time.Time) string {
	value = value.In(viennaLocation)
	clock := value.Format("15:04")
	today := time.Now().In(viennaLocation).Format(time.DateOnly) == value.Format(time.DateOnly)
	if language == LanguageGerman {
		if today {
			return clock + " Uhr"
		}
		return day(language, value) + ", " + clock + " Uhr"
	}
	if today {
		return clock
	}
	return day(language, value) + ", " + clock
}

func day(language Language, value time.Time) string {
	value = value.In(viennaLocation)
	if language == LanguageGerman {
		return fmt.Sprintf("%d. %s %d", value.Day(), germanMonths[value.Month()-1], value.Year())
	}
	return value.Format("2 January 2006")
}

func (s *Service) SendPasswordReset(ctx context.Context, to, code string, expiresAt time.Time) error {
	return s.SendMail(ctx, to, Mail{
		Subject: "Choose a new password for " + s.applicationName(ctx), Headline: "New password",
		Lead:       []Paragraph{Plain("Choose a new password for your account. This works on any device.")},
		Action:     &Action{Label: "Choose new password", URL: s.fragmentLink(ctx, "/reset-password", to, code)},
		SecondCode: code, SecondCodeLabel: "Or enter this code where you asked for it",
		Footnote: fmt.Sprintf(
			"Link and code are valid until %s and work once. If you did not ask for this, ignore this e-mail. "+
				"Your password stays the same.", until(LanguageEnglish, expiresAt),
		),
	})
}

// SendPasswordChanged tells the owner of an account that its password was reset.
func (s *Service) SendPasswordChanged(ctx context.Context, to string) error {
	return s.SendMail(ctx, to, Mail{
		Subject: "Your password for " + s.applicationName(ctx) + " was changed", Tone: ToneProblem, Headline: "Password changed",
		Lead:   []Paragraph{Plain("The password of your account was just changed. If that was you, there is nothing to do.")},
		Strong: "That wasn’t you? Contact an administrator right away.",
	})
}

func (s *Service) SendInvitation(ctx context.Context, to, code string, expiresAt time.Time) error {
	return s.SendMail(ctx, to, Mail{
		Subject: "Your invitation to " + s.applicationName(ctx), Headline: "Welcome to\nthe team", Drawing: "electronics_bench",
		Lead:       []Paragraph{Plain("Choose a password and your account is ready.")},
		Action:     &Action{Label: "Choose password", URL: s.fragmentLink(ctx, "/complete-invitation", to, code)},
		SecondCode: code, SecondCodeLabel: "If you are asked for a code",
		Footnote: fmt.Sprintf("The invitation is valid until %s.", until(LanguageEnglish, expiresAt)),
	})
}

// SendAccountActivated tells the owner of an account that the invitation was completed.
func (s *Service) SendAccountActivated(ctx context.Context, to string) error {
	mail := Mail{
		Subject: "Your account at " + s.applicationName(ctx) + " is ready", Headline: "You’re all set", Drawing: "spool",
		Lead:     []Paragraph{Plain("Your password is set and your account is ready.")},
		Footnote: "That wasn’t you? Contact an administrator right away.",
	}
	if base := s.mail.BaseURL(ctx); base != "" {
		mail.Action = &Action{Label: "Open the app", URL: base + "/"}
	}
	return s.SendMail(ctx, to, mail)
}

func (s *Service) SendEmailVerification(ctx context.Context, to, code string, expiresAt time.Time) error {
	return s.SendMail(ctx, to, Mail{
		Subject: "Confirm your e-mail address for " + s.applicationName(ctx), Headline: "Is this\nyour address?",
		Lead:       []Paragraph{Plain("Confirm it and you can sign in with it.")},
		Action:     &Action{Label: "Confirm address", URL: s.fragmentLink(ctx, "/verify-email", to, code)},
		SecondCode: code, SecondCodeLabel: "If you are asked for a code",
		Footnote: fmt.Sprintf("Link and code are valid until %s.", until(LanguageEnglish, expiresAt)),
	})
}

// SendEmailLoginCode mails a link and a one-time code to sign in to the app. The link may be opened on any device and
// signs in the browser that asked (device, nil when an administrator sent the mail); the code can be typed there instead.
func (s *Service) SendEmailLoginCode(
	ctx context.Context,
	to, code string,
	device *string,
	expiresAt time.Time,
) error {
	lead := Plain("Press the button to sign in. You can open this link on any device.")
	if device != nil {
		lead = Emphasized("The button signs you in where you asked for this e-mail: {}.", *device)
	}
	return s.SendMail(ctx, to, Mail{
		Subject: "Sign in to " + s.applicationName(ctx), Headline: "Sign in", Drawing: "filament_printer",
		Lead:       []Paragraph{lead},
		Action:     &Action{Label: "Sign in", URL: s.fragmentLink(ctx, "/sign-in-link", to, code)},
		SecondCode: code, SecondCodeLabel: "Or enter this code where you asked for it",
		Footnote: fmt.Sprintf(
			"Link and code are valid until %s and work once. If you did not ask for this, ignore this e-mail.",
			until(LanguageEnglish, expiresAt),
		),
	})
}

// SendKioskEmailCode mails the one-time code that checks a person in at a kiosk; it does not sign in on the web. The kiosk
// does not say which language the person reads, so the mail has both.
func (s *Service) SendKioskEmailCode(ctx context.Context, to, code string, expiresAt time.Time) error {
	return s.SendMail(ctx, to, Mail{
		Subject: code + " ist dein Code für den Check-in / is your check-in code", Language: LanguageGerman, Tone: ToneGood,
		Code: code, Lead: []Paragraph{Plain("Gib den Code am Tablet im Makerspace ein.")},
		Footnote: fmt.Sprintf(
			"Er gilt bis %s. Du bist gerade nicht am Tablet? Dann ignoriere diese E-Mail.", until(LanguageGerman, expiresAt),
		),
		OtherLanguage: fmt.Sprintf(
			"Enter this code on the tablet at the makerspace. It is valid until %s. If you are not there right now, "+
				"ignore this e-mail.", until(LanguageEnglish, expiresAt),
		),
	})
}

// SendRegistrationEmailCode mails the code with which a person whose address is no account's login email registers as
// a visitor at the kiosk where they typed it.
func (s *Service) SendRegistrationEmailCode(ctx context.Context, to, code string, expiresAt time.Time) error {
	return s.SendMail(ctx, to, Mail{
		Subject:  code + " ist dein Code für die Registrierung / is your registration code",
		Language: LanguageGerman, Tone: ToneGood, Kicker: "Willkommen!", Code: code,
		Lead: []Paragraph{Plain(
			"Gib den Code am Tablet ein, um dein Konto anzulegen. Beim nächsten Besuch checkst du mit derselben E-Mail-Adresse ein.",
		)},
		Footnote: fmt.Sprintf(
			"Er gilt bis %s und nur an diesem Tablet. Du registrierst dich gerade nicht? Dann ignoriere diese E-Mail.",
			until(LanguageGerman, expiresAt),
		),
		OtherLanguage: fmt.Sprintf(
			"Welcome! Enter this code on the tablet to create your account. It is valid until %s and only on that tablet. "+
				"Next time you check in with the same address. If you are not registering right now, ignore this e-mail.",
			until(LanguageEnglish, expiresAt),
		),
	})
}

// SendWebsiteSignInLink mails the link that signs a visitor in on the public website, in the browser (device) that
// asked for it, in the language of the website there.
func (s *Service) SendWebsiteSignInLink(
	ctx context.Context,
	to, link string,
	language Language,
	device *string,
	expiresAt time.Time,
) error {
	mail := Mail{
		Subject: "Your sign-in link", Headline: "Here’s your\nway in", Drawing: "filament_printer_large",
		Lead:   []Paragraph{Plain("Press the button and you are signed in where you asked for the link.")},
		Action: &Action{Label: "Sign in", URL: link},
		Footnote: fmt.Sprintf(
			"The link is valid until %s and works once. If you did not ask for it, ignore this e-mail.",
			until(LanguageEnglish, expiresAt),
		),
	}
	if device != nil {
		mail.Lead = []Paragraph{Emphasized("Press the button and you are signed in where you asked for the link: {}.", *device)}
	}
	if language == LanguageGerman {
		mail.Language, mail.Subject, mail.Headline = language, "Dein Link zum Anmelden", "Hier geht’s\nzum Konto"
		mail.Lead = []Paragraph{Plain("Tipp auf den Knopf, dann bist du dort angemeldet, wo du den Link angefordert hast.")}
		if device != nil {
			mail.Lead = []Paragraph{Emphasized(
				"Tipp auf den Knopf, dann bist du angemeldet, und zwar dort, wo du den Link angefordert hast: {}.", *device,
			)}
		}
		mail.Action.Label = "Anmelden"
		mail.Footnote = fmt.Sprintf(
			"Der Link gilt bis %s und funktioniert einmal. Du hast ihn nicht angefordert? Dann ignoriere diese E-Mail.",
			until(LanguageGerman, expiresAt),
		)
	}
	return s.SendMail(ctx, to, mail)
}

// SendSurveyInvitation mails the personal link to a survey in both languages. An anonymous survey says so.
func (s *Service) SendSurveyInvitation(
	ctx context.Context,
	to, title, token string,
	anonymous bool,
	expiresAt time.Time,
) error {
	german := fmt.Sprintf("Offen bis %s.", day(LanguageGerman, expiresAt))
	english := fmt.Sprintf("We would like to hear how it went. The survey is open until %s", day(LanguageEnglish, expiresAt))
	if anonymous {
		german += " Deine Antwort ist anonym."
		english += " and anonymous"
	}
	return s.SendMail(ctx, to, Mail{
		Subject: title, Language: LanguageGerman, Headline: title, Drawing: "speech_bubble",
		Lead:     []Paragraph{Plain("Wir würden gerne wissen, wie es dir gefallen hat.")},
		Action:   &Action{Label: "Zur Umfrage", URL: s.mail.BaseURL(ctx) + "/survey/" + token},
		Footnote: german, OtherLanguage: english + ".", SettingsLink: true,
	})
}
