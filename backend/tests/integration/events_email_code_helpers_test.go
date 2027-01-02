package integration_test

import (
	"context"
	"regexp"
	"sync"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
)

// eventMail is a mail with its plain-text part.
type eventMail struct{ To, Subject, Text string }

// codeMailer keeps the last e-mail code mailed to each address.
type codeMailer struct {
	mu    sync.Mutex
	codes map[string]string
	sent  []eventMail
	// fail refuses every message.
	fail error
}

var mailedCode = regexp.MustCompile(`\b[0-9]{6}\b`)

func (m *codeMailer) SendMail(_ context.Context, to string, mail notifications.Mail) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail != nil {
		return m.fail
	}
	if m.codes == nil {
		m.codes = map[string]string{}
	}
	text, _, _ := notifications.RenderMail(notifications.Branding{}, mail)
	m.codes[to] = mailedCode.FindString(text)
	m.sent = append(m.sent, eventMail{To: to, Subject: mail.Subject, Text: text})
	return nil
}

func (m *codeMailer) code(email string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.codes[email]
}

var eventMailers sync.Map

// emailCode mails a code that confirms email for a signup on the event's public page and returns it. It reports
// failures with t.Error so it can run in goroutines.
func emailCode(t *testing.T, service *events.Service, publicID string, email *string) *string {
	t.Helper()
	if email == nil {
		return nil
	}
	value, _ := eventMailers.LoadOrStore(service, &codeMailer{})
	mailer := value.(*codeMailer)
	service.WithMailer(mailer)
	if err := service.RequestEmailCode(context.Background(), publicID, events.Caller{IP: "198.51.100.250"}, *email); err != nil {
		t.Errorf("request e-mail code: %v", err)
		return nil
	}
	code := mailer.code(*email)
	return &code
}
