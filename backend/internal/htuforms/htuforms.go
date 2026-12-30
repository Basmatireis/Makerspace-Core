// Package htuforms fills the original PDF forms of HTU Graz and reads the digital signatures of a form that comes
// back. HTU only accepts its own forms, so nothing is redrawn: the fields of the published PDF are filled in.
package htuforms

import (
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/form"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

// Kind is one of the forms.
type Kind string

const (
	// ProjectRequest is the "Projektantrag" (PA).
	ProjectRequest Kind = "project_request"
	// IncomingInvoice is the "Eingangsrechnung" (ER).
	IncomingInvoice Kind = "incoming_invoice"
	// Advance is the "Vorschussantrag" (VA).
	Advance Kind = "advance"
)

const (
	// MaxInvoiceLines is how many invoices fit on one IncomingInvoice form.
	MaxInvoiceLines = 8
	timeout         = 20 * time.Second
)

// ErrNotAPDF says that a file is no PDF the package can read.
var ErrNotAPDF = errors.New("the file is not a readable PDF")

//go:embed originals/*.pdf
var originals embed.FS

var files = map[Kind]string{
	ProjectRequest:  "originals/projektantrag.pdf",
	IncomingInvoice: "originals/eingangsrechnung.pdf",
	Advance:         "originals/vorschussantrag.pdf",
}

// Original is the form as HTU published it when this version was built.
func Original(kind Kind) ([]byte, error) {
	name, ok := files[kind]
	if !ok {
		return nil, fmt.Errorf("unknown form %q", kind)
	}
	return originals.ReadFile(name)
}

// Values are the filled fields: texts by field name, and the names of the ticked boxes.
type Values struct {
	Texts  map[string]string
	Checks []string
}

func config() *model.Configuration {
	// Stateless: without it pdfcpu writes a configuration directory into the home directory of the process.
	conf := model.NewStatelessConfiguration()
	conf.Offline = true // a form never makes the server open a connection
	conf.ValidationMode = model.ValidationRelaxed
	return conf
}

// guarded runs f with a time limit and turns a panic of the PDF library on a broken file into ErrNotAPDF.
func guarded(ctx context.Context, f func(ctx context.Context) error) (err error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	defer func() {
		if recover() != nil {
			err = ErrNotAPDF
		}
	}()
	return f(ctx)
}

func export(ctx context.Context, pdf []byte) (*form.FormGroup, error) {
	var group *form.FormGroup
	err := guarded(ctx, func(ctx context.Context) error {
		var err error
		group, err = api.ExportForm(ctx, bytes.NewReader(pdf), "form.pdf", config())
		return err
	})
	if err != nil || group == nil || len(group.Forms) == 0 {
		return nil, ErrNotAPDF
	}
	return group, nil
}

// Fill writes the values into the fields of the form and locks every filled field. A value for a field the form does
// not have is an error, so a changed form is noticed instead of being sent half empty.
func Fill(ctx context.Context, pdf []byte, values Values) ([]byte, error) {
	group, err := export(ctx, pdf)
	if err != nil {
		return nil, err
	}
	texts, checks, multiline := map[string]string{}, map[string]bool{}, map[string]string{}
	for name, value := range values.Texts {
		if value = plain(value); value != "" {
			texts[name] = value
		}
	}
	for _, name := range values.Checks {
		checks[name] = true
	}
	for i := range group.Forms {
		f := &group.Forms[i]
		for _, field := range f.TextFields {
			if value, ok := texts[field.Name]; ok {
				if field.Multiline {
					multiline[field.Name] = value
					value = encodedTwice(strings.Join(wrap(value, descriptionWidth), "\n"))
				}
				field.Value, field.Locked = value, true
				delete(texts, field.Name)
			}
		}
		for _, field := range f.DateFields {
			if value, ok := texts[field.Name]; ok {
				field.Value, field.Locked = value, true
				delete(texts, field.Name)
			}
		}
		for _, field := range f.CheckBoxes {
			if checks[field.Name] {
				field.Value, field.Locked = true, true
				delete(checks, field.Name)
			}
		}
	}
	for name := range texts {
		return nil, fmt.Errorf("the form has no text field %q", name)
	}
	for name := range checks {
		return nil, fmt.Errorf("the form has no checkbox %q", name)
	}
	data, err := json.Marshal(group)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	if err := guarded(ctx, func(ctx context.Context) error {
		if err := api.FillForm(ctx, bytes.NewReader(pdf), bytes.NewReader(data), &out, config()); err != nil {
			return err
		}
		return setValues(ctx, &out, multiline)
	}); err != nil {
		return nil, fmt.Errorf("fill the form: %w", err)
	}
	return out.Bytes(), nil
}

// encodedTwice is a detour around a bug of pdfcpu (still in v0.16.4): it decodes the text of a multi-line field twice
// before drawing it, and every umlaut becomes a space. Encoded once more, the text comes out right. It also breaks
// lines wider than the box, so the lines are broken before. The value of the field then has to be put right with
// setValues.
func encodedTwice(text string) string {
	runes := make([]rune, 0, len(text))
	for _, b := range []byte(text) {
		runes = append(runes, rune(b))
	}
	return string(runes)
}

// setValues writes the values of text fields without drawing the fields again.
func setValues(ctx context.Context, pdf *bytes.Buffer, values map[string]string) error {
	if len(values) == 0 {
		return nil
	}
	doc, err := api.ReadAndValidate(ctx, bytes.NewReader(pdf.Bytes()), config())
	if err != nil {
		return err
	}
	for _, entry := range doc.Table {
		field, ok := entry.Object.(types.Dict)
		if !ok || field["T"] == nil || field["V"] == nil {
			continue
		}
		name, err := doc.DereferenceText(field["T"])
		if err != nil {
			return err
		}
		if value, ok := values[name]; ok {
			text, err := types.EscapedUTF16String(value)
			if err != nil {
				return err
			}
			field["V"] = types.StringLiteral(*text)
		}
	}
	pdf.Reset()
	return api.WriteContext(ctx, doc, pdf)
}

// MissingFields lists the fields the app fills in that a newer version of a form does not have any more.
func MissingFields(ctx context.Context, kind Kind, pdf []byte) ([]string, error) {
	group, err := export(ctx, pdf)
	if err != nil {
		return nil, err
	}
	have := map[string]bool{}
	for _, f := range group.Forms {
		for _, field := range f.TextFields {
			have[field.Name] = true
		}
		for _, field := range f.DateFields {
			have[field.Name] = true
		}
		for _, field := range f.CheckBoxes {
			have[field.Name] = true
		}
	}
	missing := []string{}
	for _, name := range fieldsOf(kind) {
		if !have[name] {
			missing = append(missing, name)
		}
	}
	return missing, nil
}

// Matches says whether a form that comes back still says what the app filled in. Dates and places next to a signature
// are not compared: they are those of the day somebody downloaded the form. Known is false when the file has no
// readable fields any more, because a signing service flattened it.
func Matches(ctx context.Context, pdf []byte, want Values) (matches, known bool) {
	group, err := export(ctx, pdf)
	if err != nil {
		return false, false
	}
	texts, checks := map[string]string{}, map[string]bool{}
	for _, f := range group.Forms {
		for _, field := range f.TextFields {
			texts[field.Name] = field.Value
		}
		for _, field := range f.DateFields {
			texts[field.Name] = field.Value
		}
		for _, field := range f.CheckBoxes {
			checks[field.Name] = field.Value
		}
	}
	for name, value := range want.Texts {
		value = plain(value)
		if value == "" || signedWith[name] {
			continue
		}
		if strings.Join(strings.Fields(texts[name]), " ") != strings.Join(strings.Fields(value), " ") {
			return false, true
		}
	}
	for _, name := range want.Checks {
		if !checks[name] {
			return false, true
		}
	}
	return true, true
}
