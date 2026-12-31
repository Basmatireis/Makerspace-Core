package notifications

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// Notice is a notification that is sent as a mail.
type Notice struct {
	Subject, Body string
	// Link is the application path the button opens, unless Details names another address.
	Link string
	// Details is a Mail as JSON with what the notification's own texts do not say: colour, drawing, facts, the label
	// of the button. Without it the mail is a plain one to the team.
	Details []byte
	// SettingsLink is false for recipients who cannot sign in (an organization's contact address, a person without an
	// account), whose mail then carries no notification settings link.
	SettingsLink bool
}

// englishMark starts the paragraph of a notification's text that repeats a German message in English.
const englishMark = "English:"

// SplitEnglish takes the paragraphs that start with "English:" out of a notification's text. A text with one is German;
// in a mail the English part gets its own place below.
func SplitEnglish(body string) (paragraphs []string, english string) {
	for _, paragraph := range textParagraphs(body) {
		if rest, found := strings.CutPrefix(paragraph, englishMark); found {
			english = strings.TrimSpace(english + "\n" + strings.TrimSpace(rest))
			continue
		}
		paragraphs = append(paragraphs, paragraph)
	}
	return paragraphs, english
}

// SendNotice mails a notification: its title as subject and headline, its text, the details of the event behind it and
// one button to the application path of its link, when the mail base URL is set.
func (s *Service) SendNotice(ctx context.Context, to string, notice Notice) error {
	mail, err := s.noticeMail(ctx, notice)
	if err != nil {
		return err
	}
	return s.SendMail(ctx, to, mail)
}

func (s *Service) noticeMail(ctx context.Context, notice Notice) (Mail, error) {
	mail := Mail{Tone: ToneTeam, Compact: true}
	if len(notice.Details) > 0 {
		mail = Mail{}
		if err := json.Unmarshal(notice.Details, &mail); err != nil {
			return Mail{}, fmt.Errorf("read mail details: %w", err)
		}
	}
	mail.Subject, mail.SettingsLink = notice.Subject, notice.SettingsLink
	if mail.Headline == "" {
		mail.Headline = notice.Subject
	}
	paragraphs, english := SplitEnglish(notice.Body)
	if english != "" {
		mail.Language, mail.OtherLanguage = LanguageGerman, english
	}
	lead := make([]Paragraph, 0, len(paragraphs)+len(mail.Lead))
	for _, paragraph := range paragraphs {
		if paragraph != mail.Headline {
			lead = append(lead, Plain(paragraph))
		}
	}
	mail.Lead = append(lead, mail.Lead...)
	action := Action{}
	if mail.Action != nil {
		action = *mail.Action
	}
	if action.Label == "" {
		action.Label = "Open in " + s.applicationName(ctx)
		if mail.Language == LanguageGerman {
			action.Label = "In " + s.applicationName(ctx) + " öffnen"
		}
	}
	if action.URL == "" {
		action.URL = notice.Link
	}
	if strings.HasPrefix(action.URL, "/") {
		base := s.mail.BaseURL(ctx)
		if base == "" || strings.HasPrefix(action.URL, "//") {
			action.URL = ""
		} else {
			action.URL = base + action.URL
		}
	}
	mail.Action = &action
	return mail, nil
}
