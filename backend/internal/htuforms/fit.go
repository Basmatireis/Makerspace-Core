package htuforms

import (
	"strings"
	"sync"

	"github.com/go-pdf/fpdf"
)

const (
	fontSize = 12
	// The description box of the Projektantrag.
	descriptionWidth = 295
	descriptionLines = 9
	seeAttachment    = "… (weiter in der Beilage)"
)

var (
	measure     sync.Mutex
	measuring   = newMeasuring()
	toCodePage  = measuring.UnicodeTranslatorFromDescriptor("")
	pointsPerMM = 72 / 25.4
)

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
	if width(text) <= points {
		return text
	}
	runes := []rune(text)
	for len(runes) > 0 && width(string(runes)+"…") > points {
		runes = runes[:len(runes)-1]
	}
	return strings.TrimSpace(string(runes)) + "…"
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
	if len(wrap(text, descriptionWidth)) <= descriptionLines {
		return text
	}
	runes := []rune(text)
	for len(runes) > 0 && len(wrap(string(runes)+seeAttachment, descriptionWidth)) > descriptionLines {
		runes = runes[:len(runes)-1]
	}
	return strings.TrimSpace(string(runes)) + seeAttachment
}
