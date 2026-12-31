package notifications

import (
	"context"
	"image"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/branding"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
)

type recordingMail struct{ message mailservice.Message }

func (mail *recordingMail) Send(_ context.Context, message mailservice.Message) error {
	mail.message = message
	return nil
}
func (mail *recordingMail) BaseURL(context.Context) string { return "https://portal.example.test" }

type fixedName string

func (name fixedName) ApplicationName(context.Context) string { return string(name) }

type recordingSMS struct {
	recipient string
	text      string
}

func (sms *recordingSMS) SendSMS(_ context.Context, recipient, text string) error {
	sms.recipient = recipient
	sms.text = text
	return nil
}

func TestTransactionalMessagesUseConfiguredApplicationName(t *testing.T) {
	mail := &recordingMail{}
	service := NewService(mail, fixedName("Open Workshop Portal"))
	if err := service.SendPasswordReset(
		context.Background(),
		"member@example.test",
		"ABC23456",
		time.Date(2026, 10, 3, 12, 0, 0, 0, time.UTC),
	); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(mail.message.Subject, "Open Workshop Portal") ||
		!strings.Contains(mail.message.Text, "Open Workshop Portal") {
		t.Fatalf("configured name missing from message: %#v", mail.message)
	}
	if strings.Contains(mail.message.Subject, "Makerspace") || strings.Contains(mail.message.Text, "Makerspace") {
		t.Fatalf("legacy organization name leaked into message: %#v", mail.message)
	}
	for _, body := range []string{mail.message.Text, mail.message.HTML} {
		link := "https://portal.example.test/reset-password#email=member%40example.test&amp;code=ABC23456"
		if body == mail.message.Text {
			link = "https://portal.example.test/reset-password#email=member%40example.test&code=ABC23456"
		}
		if !strings.Contains(body, link) || !strings.Contains(body, "ABC23456") {
			t.Fatalf("reset link with fragment or code missing: %s", body)
		}
		if strings.Contains(body, "reset-password?") {
			t.Fatalf("code must never be in the query string: %s", body)
		}
	}
	if mail.message.HTML == "" {
		t.Fatal("HTML part missing")
	}
	if !strings.Contains(mail.message.Text, "3 October 2026, 14:00") {
		t.Fatalf("Vienna date and time format missing from message: %#v", mail.message)
	}
}

func TestGenericSMSProviderAbstraction(t *testing.T) {
	mail := &recordingMail{}
	sms := &recordingSMS{}
	service := NewService(mail, nil).WithSMSProvider(sms)
	if err := service.Send(
		context.Background(),
		Notification{Channel: ChannelSMS, Recipient: "+4312345", Text: "Workshop update"},
	); err != nil {
		t.Fatal(err)
	}
	if sms.recipient != "+4312345" || sms.text != "Workshop update" {
		t.Fatalf("unexpected SMS delivery: %#v", sms)
	}
	if mail.message.To != "" {
		t.Fatalf("SMS was incorrectly sent through mail: %#v", mail.message)
	}
}

func TestSurveyInvitationUsesPublicLinkAndPrivacyCopy(t *testing.T) {
	mail := &recordingMail{}
	service := NewService(mail, fixedName("Open Workshop Portal"))
	expiresAt := time.Date(2026, 10, 20, 18, 0, 0, 0, time.UTC)
	if err := service.SendSurveyInvitation(
		context.Background(),
		"visitor@example.test",
		"Visit feedback",
		"opaque-token",
		true,
		expiresAt,
	); err != nil {
		t.Fatal(err)
	}
	if mail.message.To != "visitor@example.test" || mail.message.Subject != "Visit feedback" {
		t.Fatalf("unexpected survey message metadata: %#v", mail.message)
	}
	for _, expected := range []string{
		"https://portal.example.test/survey/opaque-token",
		"Offen bis 20. Oktober 2026. Deine Antwort ist anonym.", "20 October 2026 and anonymous",
	} {
		if !strings.Contains(mail.message.Text, expected) {
			t.Fatalf("survey message missing %q: %#v", expected, mail.message)
		}
	}
	if err := service.SendSurveyInvitation(
		context.Background(), "visitor@example.test", "Visit feedback", "opaque-token", false, expiresAt,
	); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(mail.message.Text, "anonym") {
		t.Fatalf("a survey with names promises anonymity: %s", mail.message.Text)
	}
}

type brandedNames struct{ fixedName }

func (brandedNames) EmailIdentity(context.Context) branding.EmailIdentity {
	return branding.EmailIdentity{
		ApplicationName: "Open Workshop Portal", OrganizationName: "Workshop Club", Colors: branding.Colors{Primary: "#8a3ffc"},
		LogoPath: "/api/v1/public/branding/assets/logo/abc", ImprintURL: "/legal/imprint", ImprintInternal: true,
		PrivacyURL: "https://example.test/privacy",
	}
}

func (brandedNames) DocumentMark(context.Context) branding.DocumentMark {
	return branding.DocumentMark{Logo: encodePNG(image.NewGray(image.Rect(0, 0, 400, 200)))}
}

func TestBrandedMessagesUseBrandingConfiguration(t *testing.T) {
	mail := &recordingMail{}
	service := NewService(mail, brandedNames{fixedName("Open Workshop Portal")})
	if err := service.SendEmailVerification(context.Background(), "m@example.test", "ABC23456", time.Now()); err != nil {
		t.Fatal(err)
	}
	for _, expected := range []string{
		`src="cid:logo@makerspace.mail"`,
		"#8a3ffc", "Workshop Club", `href="https://portal.example.test/legal/imprint"`, `href="https://example.test/privacy"`,
		"https://portal.example.test/verify-email#email=m%40example.test&amp;code=ABC23456",
	} {
		if !strings.Contains(mail.message.HTML, expected) {
			t.Fatalf("HTML missing %q: %s", expected, mail.message.HTML)
		}
	}
	if len(mail.message.Inline) != 1 || mail.message.Inline[0].ID != "logo@makerspace.mail" {
		t.Fatalf("inline images = %+v", mail.message.Inline)
	}
	if !strings.Contains(mail.message.Text, "Imprint: https://portal.example.test/legal/imprint") {
		t.Fatalf("text footer missing legal link: %s", mail.message.Text)
	}
}

type mailWithoutBase struct{ recordingMail }

func (mail *mailWithoutBase) BaseURL(context.Context) string { return "" }

func TestBrandedMailsLinkTheNotificationSettingsWithoutPersonalData(t *testing.T) {
	mail := &recordingMail{}
	service := NewService(mail, fixedName("Portal"))
	if err := service.SendNotice(
		context.Background(), "member@example.test",
		Notice{Subject: "Printer error", Body: "Nozzle clog", Link: "/workshop", SettingsLink: true},
	); err != nil {
		t.Fatal(err)
	}
	const link = "https://portal.example.test/notification-settings"
	if !strings.Contains(mail.message.Text, "Notification settings: "+link+"\n") ||
		!strings.Contains(mail.message.HTML, `href="`+link+`"`) {
		t.Fatalf("notification settings link missing: %#v", mail.message)
	}
	for _, part := range []string{mail.message.Text, mail.message.HTML} {
		for _, line := range strings.Split(part, "\n") {
			if strings.Contains(line, "notification-settings") && strings.Contains(line, "member") {
				t.Fatalf("the link must not carry the address: %s", line)
			}
		}
	}

	withoutBase := &mailWithoutBase{}
	if err := NewService(withoutBase, fixedName("Portal")).SendNotice(
		context.Background(), "member@example.test", Notice{Subject: "Subject", Body: "Text", SettingsLink: true},
	); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(withoutBase.message.Text+withoutBase.message.HTML, "Notification settings") {
		t.Fatalf("a mail without a base URL must not link the settings: %#v", withoutBase.message)
	}
}

func TestNoticesToRecipientsWhoCannotSignInCarryNoSettingsLink(t *testing.T) {
	mail := &recordingMail{}
	if err := NewService(mail, fixedName("Portal")).SendNotice(
		context.Background(), "office@example.test", Notice{Subject: "Print finished", Body: "Ready", Link: "/workshop"},
	); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(mail.message.Text+mail.message.HTML, "notification-settings") {
		t.Fatalf("a recipient without an account got the settings link: %#v", mail.message)
	}
}
