package notifications

import (
	"bytes"
	_ "embed"
	"encoding/base64"
	"fmt"
	"html/template"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"

	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
)

// Language is the language of the fixed words around a mail's own text.
type Language string

const (
	LanguageEnglish Language = "en"
	LanguageGerman  Language = "de"
)

// Tone picks the colour of the field behind the headline from the branding.
type Tone string

const (
	// ToneBrand is the primary colour: accounts and everything without a colour of its own.
	ToneBrand Tone = "brand"
	// ToneGood is the secondary colour: codes and good news.
	ToneGood Tone = "good"
	// ToneProblem is a light accent colour: something changed, is missing or went wrong.
	ToneProblem Tone = "problem"
	// ToneTeam is a light primary colour: calm mails to the people who run the makerspace.
	ToneTeam Tone = "team"
)

// Span is a piece of a paragraph.
type Span struct {
	Text string `json:"text"`
	Bold bool   `json:"bold,omitempty"`
}

// Paragraph is running text. Line breaks in a span are kept.
type Paragraph []Span

// Plain is a paragraph without emphasis.
func Plain(text string) Paragraph { return Paragraph{{Text: text}} }

// Emphasized is a paragraph in which each {} of the text stands for the next value, shown bold.
func Emphasized(text string, values ...string) Paragraph {
	var paragraph Paragraph
	for index, part := range strings.Split(text, "{}") {
		if index > 0 && len(values) > 0 {
			paragraph = append(paragraph, Span{Text: values[0], Bold: true})
			values = values[1:]
		}
		if part != "" {
			paragraph = append(paragraph, Span{Text: part})
		}
	}
	return paragraph
}

func (p Paragraph) String() string {
	var b strings.Builder
	for _, span := range p {
		b.WriteString(span.Text)
	}
	return b.String()
}

// FactLine is one line of a fact.
type FactLine struct {
	Text string `json:"text"`
	Bold bool   `json:"bold,omitempty"`
	// Struck marks something that no longer holds; the plain-text part writes it in brackets.
	Struck bool `json:"struck,omitempty"`
}

// Fact is one row of the table below the text: a short label and what it stands for.
type Fact struct {
	Label string     `json:"label"`
	Lines []FactLine `json:"lines"`
}

// NewFact is a fact of plain lines; empty lines are left out.
func NewFact(label string, lines ...string) Fact {
	fact := Fact{Label: label}
	for _, line := range lines {
		if line != "" {
			fact.Lines = append(fact.Lines, FactLine{Text: line})
		}
	}
	return fact
}

// BoldFact is a fact whose first line is bold.
func BoldFact(label string, lines ...string) Fact {
	fact := NewFact(label, lines...)
	if len(fact.Lines) > 0 {
		fact.Lines[0].Bold = true
	}
	return fact
}

// StruckFact is a fact that no longer holds.
func StruckFact(label, line string) Fact {
	return Fact{Label: label, Lines: []FactLine{{Text: line, Struck: true}}}
}

// Mail is one mail in the makerspace's design: a field of colour with a headline (or a code) and a drawing, then the text,
// the facts and one button. Everything is plain text and is escaped; every part is optional except the headline or code.
// The struct is stored as JSON while a notification's mail waits to be sent.
type Mail struct {
	Subject  string   `json:"-"`
	Language Language `json:"language,omitempty"`
	Tone     Tone     `json:"tone,omitempty"`
	// Color, a #rrggbb colour, replaces that of the tone: an event's own colour.
	Color string `json:"color,omitempty"`
	// Headline may hold line breaks and soft hyphens. Code, a one-time code, takes its place; Kicker is the line above it.
	Headline string `json:"headline,omitempty"`
	Kicker   string `json:"-"`
	Code     string `json:"-"`
	// Drawing names one of the embedded line drawings; an unknown name shows none.
	Drawing string      `json:"drawing,omitempty"`
	Lead    []Paragraph `json:"lead,omitempty"`
	// Quote is what somebody wrote, set apart from the mail's own words.
	Quote  string  `json:"quote,omitempty"`
	Strong string  `json:"strong,omitempty"`
	Facts  []Fact  `json:"facts,omitempty"`
	Action *Action `json:"action,omitempty"`
	// SecondCode is a code beside the button, for people who type it instead; SecondCodeLabel says so.
	SecondCode      string `json:"-"`
	SecondCodeLabel string `json:"-"`
	// SecondText and SecondAction are a second thing to do, below the button.
	SecondText   string  `json:"-"`
	SecondAction *Action `json:"-"`
	Footnote     string  `json:"footnote,omitempty"`
	// OtherLanguage repeats the message in short in the other language.
	OtherLanguage string `json:"otherLanguage,omitempty"`
	// Compact makes the headline smaller, for the frequent mails to the team.
	Compact bool `json:"compact,omitempty"`
	// SettingsLink adds the link to the notification settings, for notifications to people with an account.
	SettingsLink bool `json:"-"`
}

//go:embed assets/sofia-sans-extra-condensed-latin-900-normal.woff2
var headlineFont []byte

const (
	designPaper = "#f7f7fb"
	designInk   = defaultInkColor
	// contrastForText is the contrast WCAG asks for between text and its ground.
	contrastForText = 4.5
	// A headline longer than this is set smaller, one longer than the second limit smaller still.
	headlineLarge  = 34
	headlineMedium = 60
)

// designFontCSS carries the headline font and everything that depends on it. Mail programs that do not know @supports
// or embedded fonts keep the sizes of the inline styles, which fit Arial.
var designFontCSS = template.CSS( //nolint:gosec // built from the embedded font only
	`@supports(display:grid){@font-face{font-family:'Sofia Sans Extra Condensed';font-weight:900;src:url(data:font/woff2;base64,` +
		base64.StdEncoding.EncodeToString(headlineFont) + `) format('woff2')}` +
		`.h{font-size:52px!important;line-height:.9!important;letter-spacing:-.01em}.h2{font-size:46px!important}.h3{font-size:36px!important}` +
		`.code{font-size:96px!important;line-height:80px!important;letter-spacing:.04em!important}.name{font-size:25px!important}` +
		`.btn{clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%)}` +
		`@media(max-width:480px){.h{font-size:46px!important}.h2{font-size:42px!important}.h3{font-size:32px!important}` +
		`.code{font-size:84px!important;line-height:72px!important}}}`,
)

const (
	designSans     = `-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`
	designMono     = `ui-monospace,Menlo,Consolas,'Courier New',monospace`
	designHeadline = `'Sofia Sans Extra Condensed','Arial Narrow',Arial,Helvetica,sans-serif`
)

type designWords struct {
	Code, Imprint, Privacy, Settings, OtherLanguage string
	otherLang                                       Language
}

func (l Language) words() designWords {
	if l == LanguageGerman {
		return designWords{
			Code: "Dein Code", Imprint: "Impressum", Privacy: "Datenschutz", Settings: "Benachrichtigungen einstellen",
			OtherLanguage: "English", otherLang: LanguageEnglish,
		}
	}
	return designWords{
		Code: "Your code", Imprint: "Imprint", Privacy: "Privacy", Settings: "Notification settings",
		OtherLanguage: "Deutsch", otherLang: LanguageGerman,
	}
}

type designLink struct{ Label, URL string }

type designData struct {
	Mail
	Branding
	FontCSS                                template.CSS
	Sans, Mono, HeadlineFont               template.CSS
	Lang, OtherLang                        Language
	Words                                  designWords
	Color, OnColor, Ink, OnInk, Spark      string
	LinkColor                              string
	HeadlineClass                          string
	HeadlineSize                           int
	HeadlineLines                          []string
	LogoSource, DrawingSource              template.URL
	FooterLinks                            []designLink
	CodeKicker, SecondActionURL, ActionURL string
}

//go:embed assets/design.html
var designHTML string

var designTemplate = template.Must(template.New("design").Funcs(layoutFunctions).Parse(designHTML))

// RenderMail renders a mail into its plain-text part, its HTML part and the pictures the HTML part shows. The HTML is
// table based with inline styles; it runs no scripts and loads nothing from a server.
func RenderMail(branding Branding, mail Mail) (text, htmlBody string, images []mailservice.InlineImage) {
	branding = sanitizeBranding(branding)
	if !mail.SettingsLink {
		branding.NotificationSettingsURL = ""
	}
	if mail.Language != LanguageGerman {
		mail.Language = LanguageEnglish
	}
	if mail.Action != nil && (!safeURL(mail.Action.URL) || mail.Action.Label == "") {
		mail.Action = nil
	}
	if mail.SecondAction != nil && !safeURL(mail.SecondAction.URL) {
		mail.SecondAction = nil
	}
	words := mail.Language.words()
	ink := branding.BackgroundColor
	if contrast(ink, "#ffffff") < 7 {
		ink = designInk
	}
	color := toneColor(branding, mail.Tone)
	if hexColor.MatchString(mail.Color) {
		color = mail.Color
	}
	data := designData{
		Mail: mail, Branding: branding, FontCSS: designFontCSS, Sans: designSans, Mono: designMono, HeadlineFont: designHeadline,
		Lang: mail.Language, OtherLang: words.otherLang, Words: words, Color: color, Ink: ink, OnInk: "#ffffff",
		OnColor: "#ffffff", Spark: branding.SecondaryColor, LinkColor: branding.PrimaryColor, CodeKicker: mail.Kicker,
		HeadlineLines: strings.Split(mail.Headline, "\n"),
	}
	if contrast(ink, color) > contrast("#ffffff", color) {
		data.OnColor = ink
	}
	if contrast(data.LinkColor, designPaper) < contrastForText {
		data.LinkColor = ink
	}
	if contrast(data.Spark, ink) < 3 {
		data.Spark = data.OnInk
	}
	if data.CodeKicker == "" {
		data.CodeKicker = words.Code
	}
	if mail.Action != nil {
		data.ActionURL = mail.Action.URL
	}
	if mail.SecondAction != nil {
		data.SecondActionURL = mail.SecondAction.URL
	}
	switch length := utf8.RuneCountInString(mail.Headline); {
	case length > headlineMedium:
		data.HeadlineClass, data.HeadlineSize = "h h3", 26
	case length > headlineLarge || mail.Compact:
		data.HeadlineClass, data.HeadlineSize = "h h2", 32
	default:
		data.HeadlineClass, data.HeadlineSize = "h", 36
	}
	for _, link := range []designLink{
		{words.Imprint, branding.ImprintURL},
		{words.Privacy, branding.PrivacyURL},
		{words.Settings, branding.NotificationSettingsURL},
	} {
		if link.URL != "" {
			data.FooterLinks = append(data.FooterLinks, link)
		}
	}
	if len(branding.Logo) > 0 {
		images = append(images, inlineImage("logo", branding.Logo))
		data.LogoSource = imageSource(images[len(images)-1])
	}
	if drawing := drawingImage(mail.Drawing, data.OnColor); mail.Code == "" && drawing != nil {
		images = append(images, inlineImage("drawing", drawing))
		data.DrawingSource = imageSource(images[len(images)-1])
	}
	text = renderMailText(branding, mail, words, data.FooterLinks)
	var out bytes.Buffer
	if err := designTemplate.Execute(&out, data); err != nil {
		// The template is static; failing here is a programming error and the text part still works.
		return text, "", nil
	}
	return text, out.String(), images
}

func inlineImage(name string, data []byte) mailservice.InlineImage {
	return mailservice.InlineImage{ID: name + "@makerspace.mail", ContentType: "image/png", Data: data}
}

func imageSource(image mailservice.InlineImage) template.URL {
	return template.URL("cid:" + image.ID) //nolint:gosec // the ID is a constant of this package
}

func renderMailText(branding Branding, mail Mail, words designWords, links []designLink) string {
	var b strings.Builder
	block := func(text string) {
		if text != "" {
			b.WriteString(text + "\n\n")
		}
	}
	if mail.Code != "" {
		kicker := mail.Kicker
		if kicker == "" {
			kicker = words.Code
		}
		block(strings.TrimSuffix(kicker, ":") + ": " + mail.Code)
	} else {
		block(plainHeadline(mail.Headline))
	}
	for _, paragraph := range mail.Lead {
		block(paragraph.String())
	}
	if mail.Quote != "" {
		block("> " + strings.ReplaceAll(mail.Quote, "\n", "\n> "))
	}
	block(mail.Strong)
	for _, fact := range mail.Facts {
		lines := make([]string, 0, len(fact.Lines))
		for _, line := range fact.Lines {
			if line.Struck {
				line.Text = "[" + line.Text + "]"
			}
			lines = append(lines, line.Text)
		}
		b.WriteString(fact.Label + ": " + strings.Join(lines, ", ") + "\n")
	}
	if len(mail.Facts) > 0 {
		b.WriteString("\n")
	}
	if mail.Action != nil {
		block(mail.Action.Label + ": " + mail.Action.URL)
	}
	if mail.SecondCode != "" {
		block(mail.SecondCodeLabel + ": " + mail.SecondCode)
	}
	if mail.SecondAction != nil {
		block(mail.SecondText + "\n" + mail.SecondAction.Label + ": " + mail.SecondAction.URL)
	}
	block(mail.Footnote)
	if mail.OtherLanguage != "" {
		block(words.OtherLanguage + ": " + mail.OtherLanguage)
	}
	b.WriteString("-- \n" + branding.ApplicationName)
	if branding.OrganizationName != "" {
		b.WriteString(" / " + branding.OrganizationName)
	}
	b.WriteString("\n")
	for _, link := range links {
		b.WriteString(link.Label + ": " + link.URL + "\n")
	}
	return b.String()
}

// plainHeadline is a headline on one line, without the soft hyphens that let the HTML part break long words.
func plainHeadline(headline string) string {
	return strings.ReplaceAll(strings.ReplaceAll(headline, "\n", " "), "\u00ad", "")
}

func toneColor(branding Branding, tone Tone) string {
	switch tone {
	case ToneGood:
		return branding.SecondaryColor
	case ToneProblem:
		return lighten(branding.AccentColor, 0.45)
	case ToneTeam:
		return lighten(branding.PrimaryColor, 0.75)
	default:
		return branding.PrimaryColor
	}
}

// lighten mixes a #rrggbb colour with white; share is how much white.
func lighten(color string, share float64) string {
	mixed := make([]int, 3)
	for index, value := range rgb(color) {
		mixed[index] = int(math.Round(float64(value) + (255-float64(value))*share))
	}
	return fmt.Sprintf("#%02x%02x%02x", mixed[0], mixed[1], mixed[2])
}

// rgb reads a #rrggbb colour; the caller has checked the form.
func rgb(color string) [3]uint8 {
	value, err := strconv.ParseUint(strings.TrimPrefix(color, "#"), 16, 32)
	if err != nil {
		return [3]uint8{}
	}
	return [3]uint8{uint8(value >> 16), uint8(value >> 8), uint8(value)} //nolint:gosec // the bytes of the number
}

// contrast is the WCAG contrast ratio of two #rrggbb colours.
func contrast(a, b string) float64 {
	first, second := luminance(a), luminance(b)
	return (math.Max(first, second) + 0.05) / (math.Min(first, second) + 0.05)
}

func luminance(color string) float64 {
	parts := rgb(color)
	linear := func(value uint8) float64 {
		c := float64(value) / 255
		if c <= 0.03928 {
			return c / 12.92
		}
		return math.Pow((c+0.055)/1.055, 2.4)
	}
	return 0.2126*linear(parts[0]) + 0.7152*linear(parts[1]) + 0.0722*linear(parts[2])
}
