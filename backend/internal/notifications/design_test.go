package notifications

import (
	"bytes"
	"context"
	"encoding/json"
	"image/png"
	"strings"
	"testing"
)

func TestRenderMailEscapesEveryValueAndLoadsNothing(t *testing.T) {
	evil := `<script>alert(1)</script>"'&`
	text, html, _ := RenderMail(Branding{ApplicationName: evil, OrganizationName: evil}, Mail{
		Subject: evil, Headline: evil, Lead: []Paragraph{Emphasized(evil+" {}", evil)}, Quote: evil, Strong: evil,
		Facts: []Fact{BoldFact(evil, evil), StruckFact(evil, evil)}, Footnote: evil, OtherLanguage: evil,
		SecondCode: evil, SecondCodeLabel: evil, SecondText: evil,
		Action:       &Action{Label: evil, URL: `https://example.test/a?x="><script>`},
		SecondAction: &Action{Label: evil, URL: "https://example.test/b"},
		Color:        `red;background:url(x)`, Drawing: "../layout",
	})
	for _, unexpected := range []string{"<script", "url(x)", `src="http`, "<link", "<img"} {
		if strings.Contains(html, unexpected) {
			t.Fatalf("HTML contains %q", unexpected)
		}
	}
	if !strings.Contains(text, evil) {
		t.Fatal("the plain-text part must carry values verbatim")
	}
	_, html, _ = RenderMail(Branding{}, Mail{Headline: "H", Action: &Action{Label: "Go", URL: "javascript:alert(1)"}})
	if strings.Contains(html, "javascript:") || strings.Contains(html, "Go&nbsp;") {
		t.Fatal("an unsafe address became a button")
	}
}

func TestRenderMailColoursAndDrawing(t *testing.T) {
	for name, test := range map[string]struct {
		mail   Mail
		color  string
		images int
	}{
		"tone":          {Mail{Headline: "H", Tone: ToneGood, Drawing: "spool"}, "#ffbf00", 1},
		"own colour":    {Mail{Headline: "H", Color: "#1a8038", Drawing: "calendar"}, "#1a8038", 1},
		"unknown":       {Mail{Headline: "H", Drawing: "nothing"}, "#112233", 0},
		"code no image": {Mail{Code: "123456", Drawing: "spool"}, "#112233", 0},
	} {
		t.Run(name, func(t *testing.T) {
			_, html, images := RenderMail(Branding{PrimaryColor: "#112233", SecondaryColor: "#ffbf00"}, test.mail)
			if !strings.Contains(html, `bgcolor="`+test.color+`"`) || len(images) != test.images {
				t.Fatalf("colour %s missing or images = %d", test.color, len(images))
			}
			for _, picture := range images {
				if _, err := png.Decode(bytes.NewReader(picture.Data)); err != nil || !strings.Contains(html, "cid:"+picture.ID) {
					t.Fatalf("image %s: %v", picture.ID, err)
				}
			}
		})
	}
	if contrast(toneColor(Branding{PrimaryColor: "#534ea6"}, ToneTeam), designInk) < contrastForText {
		t.Fatal("the team colour is too dark for dark text")
	}
}

func TestSendNoticeUsesDetailsAndLanguages(t *testing.T) {
	recorder := &recordingMail{}
	service := NewService(recorder, fixedName("Portal"))
	details, err := json.Marshal(Mail{
		Headline: "Dein Druck ist fertig", Facts: []Fact{BoldFact("Druck", "Lampe")}, Action: &Action{Label: "Druck ansehen"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err = service.SendNotice(context.Background(), "a@example.test", Notice{
		Subject: "Dein Druck ist fertig: Lampe", Body: "Hol ihn ab.\n\nEnglish: Your print is ready.", Link: "/prints/1",
		Details: details,
	}); err != nil {
		t.Fatal(err)
	}
	want := "Dein Druck ist fertig\n\nHol ihn ab.\n\nDruck: Lampe\n\nDruck ansehen: https://portal.example.test/prints/1\n\n" +
		"English: Your print is ready.\n\n"
	if recorder.message.Subject != "Dein Druck ist fertig: Lampe" || !strings.HasPrefix(recorder.message.Text, want) {
		t.Fatalf("mail = %q\n%s", recorder.message.Subject, recorder.message.Text)
	}
	if !strings.Contains(recorder.message.HTML, `<html lang="de">`) {
		t.Fatal("the mail is not marked as German")
	}
	if err = service.SendNotice(context.Background(), "a@example.test", Notice{
		Subject: "Printer error", Body: "Printer error", Link: "//evil.example",
	}); err != nil {
		t.Fatal(err)
	}
	if strings.Count(recorder.message.Text, "Printer error") != 1 || strings.Contains(recorder.message.Text, "evil") {
		t.Fatalf("mail = %s", recorder.message.Text)
	}
}
