package notifications

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/branding"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
)

type MailService interface {
	Send(context.Context, mailservice.Message) error
	BaseURL(context.Context) string
}

type ApplicationNameProvider interface {
	ApplicationName(context.Context) string
}

// LogoProvider is optionally implemented by the ApplicationNameProvider. When present, mails carry the logo with them.
type LogoProvider interface {
	DocumentMark(context.Context) branding.DocumentMark
}

// EmailIdentityProvider is optionally implemented by the ApplicationNameProvider. When present, the
// branded layout shows the logo, brand colour, organization and legal links.
type EmailIdentityProvider interface {
	EmailIdentity(context.Context) branding.EmailIdentity
}

type Channel string

const (
	ChannelEmail Channel = "email"
	ChannelSMS   Channel = "sms"
)

type Notification struct {
	Channel   Channel
	Recipient string
	Subject   string
	Text      string
}

// SMSProvider is intentionally transport-only. A future tablet relay implements
// this interface and never receives browser credentials or domain permissions.
type SMSProvider interface {
	SendSMS(context.Context, string, string) error
}

type Service struct {
	mail  MailService
	names ApplicationNameProvider
	sms   SMSProvider
}

func (s *Service) WithSMSProvider(provider SMSProvider) *Service { s.sms = provider; return s }

func (s *Service) Send(ctx context.Context, notification Notification) error {
	switch notification.Channel {
	case ChannelEmail:
		return s.SendBranded(
			ctx,
			notification.Recipient,
			notification.Subject,
			Content{Heading: notification.Subject, Paragraphs: textParagraphs(notification.Text)},
		)
	case ChannelSMS:
		if s.sms == nil {
			return fmt.Errorf("sms provider is not configured")
		}
		return s.sms.SendSMS(ctx, notification.Recipient, notification.Text)
	default:
		return fmt.Errorf("unsupported notification channel")
	}
}

// viennaLocation is the time zone mails write times in.
var viennaLocation = func() *time.Location {
	location, err := time.LoadLocation("Europe/Vienna")
	if err != nil {
		return time.FixedZone("Europe/Vienna", 60*60)
	}
	return location
}()

// NewService returns the notification service. names may be nil; messages then use the
// default application name.
func NewService(mail MailService, names ApplicationNameProvider) *Service {
	return &Service{mail: mail, names: names}
}

func (s *Service) applicationName(ctx context.Context) string {
	if s.names == nil {
		return "Makerspace"
	}
	name := s.names.ApplicationName(ctx)
	if name == "" {
		return "Makerspace"
	}
	return name
}

// NotificationSettingsPath is the frontend page every branded mail links to in its footer, where the recipient signs
// in (visitors with an emailed code) and chooses which notifications they get.
const NotificationSettingsPath = "/notification-settings"

// branding resolves the layout branding. Public asset and legal paths are made absolute with the
// mail base URL; without a base URL, links that need one are dropped.
func (s *Service) branding(ctx context.Context) Branding {
	result := Branding{ApplicationName: s.applicationName(ctx)}
	base := s.mail.BaseURL(ctx)
	if base != "" {
		result.NotificationSettingsURL = base + NotificationSettingsPath
	}
	provider, ok := s.names.(EmailIdentityProvider)
	if !ok {
		return result
	}
	identity := provider.EmailIdentity(ctx)
	absolute := func(link string, internal bool) string {
		if link == "" {
			return ""
		}
		if internal {
			if base == "" {
				return ""
			}
			return base + link
		}
		return link
	}
	result.OrganizationName = identity.OrganizationName
	result.PrimaryColor, result.SecondaryColor = identity.Colors.Primary, identity.Colors.Secondary
	result.AccentColor, result.BackgroundColor = identity.Colors.Accent, identity.Colors.Background
	if identity.LogoPath != "" {
		result.LogoURL = absolute(identity.LogoPath, strings.HasPrefix(identity.LogoPath, "/"))
	}
	result.ImprintURL = absolute(identity.ImprintURL, identity.ImprintInternal)
	result.PrivacyURL = absolute(identity.PrivacyURL, identity.PrivacyInternal)
	return result
}

// RenderBranded renders content with the configured branding into plain-text and HTML parts.
func (s *Service) RenderBranded(ctx context.Context, content Content) (text, htmlBody string) {
	return RenderBranded(s.branding(ctx), content)
}

// Branding returns the layout branding that SendBranded applies, for documents rendered alongside a mail.
func (s *Service) Branding(ctx context.Context) Branding {
	return sanitizeBranding(s.branding(ctx))
}

// SendBranded sends a branded multipart email, optionally with attachments.
func (s *Service) SendBranded(
	ctx context.Context,
	to, subject string,
	content Content,
	attachments ...mailservice.Attachment,
) error {
	return s.SendBrandedCC(ctx, to, nil, "", subject, content, attachments...)
}

// SendBrandedCC is SendBranded with carbon-copy recipients and an optional Reply-To address.
func (s *Service) SendBrandedCC(
	ctx context.Context,
	to string,
	cc []string,
	replyTo string,
	subject string,
	content Content,
	attachments ...mailservice.Attachment,
) error {
	text, htmlBody := s.RenderBranded(ctx, content)
	return s.mail.Send(
		ctx,
		mailservice.Message{
			To: to, Cc: cc, ReplyTo: replyTo, Subject: subject, Text: text, HTML: htmlBody, Attachments: attachments,
		},
	)
}

func textParagraphs(text string) []string {
	var paragraphs []string
	for _, paragraph := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n\n") {
		if paragraph = strings.TrimSpace(paragraph); paragraph != "" {
			paragraphs = append(paragraphs, paragraph)
		}
	}
	return paragraphs
}

// SendMail sends a mail in the makerspace's design.
func (s *Service) SendMail(ctx context.Context, to string, mail Mail) error {
	message := s.RenderMail(ctx, mail)
	message.To = to
	return s.mail.Send(ctx, message)
}

// RenderMail renders a mail with the configured branding; the message has no recipient yet.
func (s *Service) RenderMail(ctx context.Context, mail Mail) mailservice.Message {
	brand := s.branding(ctx)
	if provider, ok := s.names.(LogoProvider); ok {
		brand.Logo = logoImage(provider.DocumentMark(ctx).Logo)
	}
	text, htmlBody, images := RenderMail(brand, mail)
	return mailservice.Message{Subject: mail.Subject, Text: text, HTML: htmlBody, Inline: images}
}
