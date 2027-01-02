package htuforms

import (
	"strings"
	"sync"
	"unicode"

	"github.com/go-pdf/fpdf"
	"golang.org/x/text/unicode/norm"
)

const (
	fontSize = 12
	// The description box of the Projektantrag.
	descriptionWidth = 295
	descriptionLines = 9
	cut              = "..."
	seeAttachment    = cut + " (weiter in der Beilage)"
)

var (
	measure     sync.Mutex
	measuring   = newMeasuring()
	toCodePage  = measuring.UnicodeTranslatorFromDescriptor("")
	pointsPerMM = 72 / 25.4

	// written says how the characters the font of the forms lacks are written instead.
	written = strings.NewReplacer(
		"…", cut, "€", "EUR", "–", "-", "—", "-", "‑", "-", "−", "-", "•", "-", "→", "->", "×", "x",
		"„", `"`, "“", `"`, "”", `"`, "‚", "'", "‘", "'", "’", "'", "‹", "'", "›", "'",
		"ẞ", "SS", "Œ", "OE", "œ", "oe", "ł", "l", "Ł", "L", "đ", "d", "Đ", "D", "ı", "i",
		"\u2009", " ", "\u202f", " ", "\u2007", " ", "\u2002", " ", "\u2003", " ",
	)
)

// plain writes a text with the characters of Latin-1, the only ones the font of the forms has; the PDF library fails
// on any other. Letters lose an accent Latin-1 does not know (č becomes c); what is left, such as an emoji, is dropped.
func plain(text string) string {
	var b strings.Builder
	for _, r := range written.Replace(norm.NFC.String(text)) {
		if r <= unicode.MaxLatin1 {
			b.WriteRune(r)
			continue
		}
		for _, part := range norm.NFKD.String(string(r)) {
			if part <= unicode.MaxLatin1 {
				b.WriteRune(part)
			}
		}
	}
	return b.String()
}

func newMeasuring() *fpdf.Fpdf {
	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetFont("Helvetica", "", fontSize)
	return pdf
}

// width is the width of a text in the font of the form fields, in points.
func width(text string) float64 {
	measure.Lock()
	defer measure.Unlock()
	return measuring.GetStringWidth(toCodePage(text)) * pointsPerMM
}

// fit shortens a one-line text to a field; the attachment has the full text.
func fit(text string, points float64) string {
	text = plain(text)
	if width(text) <= points {
		return text
	}
	runes := []rune(text)
	for len(runes) > 0 && width(string(runes)+cut) > points {
		runes = runes[:len(runes)-1]
	}
	return strings.TrimSpace(string(runes)) + cut
}

// wrap breaks a text into the lines a multi-line field shows.
func wrap(text string, points float64) []string {
	var lines []string
	for paragraph := range strings.SplitSeq(text, "\n") {
		line := ""
		for word := range strings.FieldsSeq(paragraph) {
			next := strings.TrimSpace(line + " " + word)
			if line != "" && width(next) > points {
				lines = append(lines, line)
				next = word
			}
			line = next
		}
		lines = append(lines, line)
	}
	return lines
}

// fitDescription cuts a description that is longer than its box and points to the attachment.
func fitDescription(text string) string {
	text = plain(text)
	if len(wrap(text, descriptionWidth)) <= descriptionLines {
		return text
	}
	runes := []rune(text)
	for len(runes) > 0 && len(wrap(string(runes)+seeAttachment, descriptionWidth)) > descriptionLines {
		runes = runes[:len(runes)-1]
	}
	return strings.TrimSpace(string(runes)) + seeAttachment
}
