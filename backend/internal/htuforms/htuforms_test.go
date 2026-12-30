package htuforms

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

func samples() map[Kind]Values {
	return map[Kind]Values{
		ProjectRequest: ProjectRequestData{
			Unit: UnitReferat, UnitName: "Makerspace", Project: "Druck-Wochenende für Einsteiger*innen", Advance: true,
			Dates: "16.01.2027 bis 17.01.2027", People: "20", Expenses: "420,00", Income: "0,00", FirstName: "Lena", LastName: "Hofer",
			Description: "Zwei Tage, an denen 20 Studierende lernen, ihr erstes Teil zu konstruieren und zu drucken.\n\nFilament: 120,00\nVerpflegung: 180,00",
			DatePlace:   "26.12.2026, Graz",
		}.Values(),
		IncomingInvoice: IncomingInvoiceData{
			Unit: UnitReferat, UnitName: "Makerspace", Purpose: "Ersatzteile für die 3D-Drucker", Pay: PayRefund, Payee: "Anna Berger",
			IBAN: "AT61 1904 3002 3457 3201", Total: "51,80", FirstName: "Lena", LastName: "Hofer", Date: "26.12.2026", Place: "Graz",
			Lines: []InvoiceLine{{"12.12.2026", "PTFE-Schlauch und Fittings", "18,90"}, {"26.12.2026", "Gehärtete Düsen 0,4 mm", "32,90"}},
		}.Values(),
		Advance: AdvanceData{
			Unit: UnitReferat, UnitName: "Makerspace", Number: "PA 1187", Project: "Druck-Wochenende", PayeeFirstName: "Anna",
			PayeeLastName: "Berger", IBAN: "AT61 1904 3002 3457 3201", TransferOn: "13.01.2027", Amount: "150,00", FirstName: "Lena",
			LastName: "Hofer", Date: "26.12.2026", Place: "Graz",
		}.Values(),
	}
}

func TestFillWritesAndLocksTheFieldsOfTheOriginals(t *testing.T) {
	ctx := context.Background()
	for kind, values := range samples() {
		original, err := Original(kind)
		if err != nil {
			t.Fatal(err)
		}
		if missing, err := MissingFields(ctx, kind, original); err != nil || len(missing) > 0 {
			t.Fatalf("%s: missing %v, %v", kind, missing, err)
		}
		filled, err := Fill(ctx, original, values)
		if err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
		if dir := os.Getenv("HTUFORMS_OUT"); dir != "" {
			if err := os.WriteFile(dir+"/"+string(kind)+".pdf", filled, 0o600); err != nil {
				t.Fatal(err)
			}
		}
		group, err := export(ctx, filled)
		if err != nil {
			t.Fatal(err)
		}
		found := 0
		for _, f := range group.Forms {
			for _, field := range f.TextFields {
				if want := values.Texts[field.Name]; want != "" {
					found++
					if field.Value != want || !field.Locked {
						t.Errorf("%s: %s = %q (locked %v), want %q", kind, field.Name, field.Value, field.Locked, want)
					}
				}
			}
			for _, field := range f.DateFields {
				if want := values.Texts[field.Name]; want != "" && field.Value == want && field.Locked {
					found++
				}
			}
			for _, field := range f.CheckBoxes {
				if field.Value {
					found++
				}
			}
		}
		want := len(values.Checks)
		for _, text := range values.Texts {
			if text != "" {
				want++
			}
		}
		if found != want {
			t.Errorf("%s: %d fields filled, want %d", kind, found, want)
		}
		if signatures, err := Signatures(ctx, filled); err != nil || len(signatures) != 0 {
			t.Errorf("%s: an unsigned form has signatures %v, %v", kind, signatures, err)
		}
	}
}

func TestSignaturesReadsASignedForm(t *testing.T) {
	// testdata/signed.pdf is a filled Vorschussantrag signed with a throwaway certificate; its certificate calls itself a
	// qualified one.
	ctx := context.Background()
	signed, err := os.ReadFile("testdata/signed.pdf")
	if err != nil {
		t.Fatal(err)
	}
	signatures, err := Signatures(ctx, signed)
	if err != nil || len(signatures) != 1 {
		t.Fatalf("signatures: %+v, %v", signatures, err)
	}
	if s := signatures[0]; !s.Intact || s.Signer != "Lena Hofer" || !s.Qualified || s.Issuer != "Test CA" {
		t.Errorf("signature = %+v", s)
	}
	for name, changed := range map[string][]byte{
		"changed":  bytes.Replace(signed, []byte("%PDF-1.7"), []byte("%PDF-1.6"), 1),
		"appended": append(bytes.Clone(signed), []byte("1 0 obj null endobj\n")...),
	} {
		if signatures, err := Signatures(ctx, changed); err == nil && len(signatures) == 1 && signatures[0].Intact {
			t.Errorf("a file that was %s after signing counts as intact", name)
		}
	}
}

func TestLongTextsStayInsideTheirFields(t *testing.T) {
	long := strings.Repeat("Sehr viele wichtige Einzelheiten zum Projekt. ", 60)
	pa := ProjectRequestData{Project: long, Description: long}.Values()
	if got := pa.Texts[paProject]; !strings.HasSuffix(got, "...") || width(got) > 425 {
		t.Errorf("project = %q", got)
	}
	if got := pa.Texts[paDescription]; !strings.HasSuffix(got, seeAttachment) || len(wrap(got, descriptionWidth)) > descriptionLines {
		t.Errorf("description = %q", got)
	}
	short := ProjectRequestData{Description: "Kurz.\n\nFilament"}.Values()
	if got := short.Texts[paDescription]; got != "Kurz.\n\nFilament" {
		t.Errorf("a short description was changed: %q", got)
	}
}

func TestFillRefusesFieldsTheFormDoesNotHave(t *testing.T) {
	ctx := context.Background()
	advance, _ := Original(Advance)
	if _, err := Fill(ctx, advance, samples()[IncomingInvoice]); err == nil {
		t.Fatal("a form without the fields was filled")
	}
	if missing, err := MissingFields(ctx, IncomingInvoice, advance); err != nil || len(missing) == 0 {
		t.Fatalf("missing fields are not reported: %v, %v", missing, err)
	}
	for _, broken := range [][]byte{nil, []byte("hello"), []byte("%PDF-1.7\nbroken")} {
		if _, err := Fill(ctx, broken, Values{}); err == nil {
			t.Fatal("a broken file was filled")
		}
		if _, err := Signatures(ctx, broken); err == nil {
			t.Fatal("a broken file was read")
		}
	}
}

// The font of the forms knows Latin-1 only, and the PDF library fails on anything else.
func TestFillWritesTextsWithAnyCharacters(t *testing.T) {
	long := "Bambu Lab H3C Combo – „3D-Drucker“ mit AMS 3H, neun Werkzeugen und Zubehör für 2.499 €"
	for _, text := range []string{long, "Zoë Čović 😀", "u\u0308ber", "It’s 5 × 3 → 15…"} {
		values := map[Kind]Values{
			ProjectRequest: ProjectRequestData{
				Unit: UnitReferat, UnitName: text, Project: text, Description: strings.Repeat(text+" ", 20), LastName: text,
			}.Values(),
			IncomingInvoice: IncomingInvoiceData{
				Unit: UnitReferat, UnitName: text, Purpose: text, Payee: text, LastName: text,
				Lines: []InvoiceLine{{Date: "22.01.2027", Text: text, Amount: "2.499,00"}},
			}.Values(),
			Advance: AdvanceData{Unit: UnitReferat, UnitName: text, Project: text, PayeeLastName: text, LastName: text}.Values(),
		}
		for kind, want := range values {
			original, err := Original(kind)
			if err != nil {
				t.Fatal(err)
			}
			filled, err := Fill(t.Context(), original, want)
			if err != nil {
				t.Fatalf("%s with %q: %v", kind, text, err)
			}
			if matches, known := Matches(t.Context(), filled, want); !matches || !known {
				t.Errorf("%s with %q does not match what was filled in", kind, text)
			}
		}
	}
	for text, want := range map[string]string{
		"Čović 😀": "Covic ", "u\u0308ber": "über", "2 € – „ja“…": `2 EUR - "ja"...`, "Größe ½": "Größe ½", "Łódź": "Lódz",
	} {
		if got := plain(text); got != want {
			t.Errorf("plain(%q) = %q, want %q", text, got, want)
		}
	}
}

// pdfcpu loses every letter outside ASCII when it draws a multi-line field; the value alone does not show that.
func TestFillDrawsTheUmlautsOfADescription(t *testing.T) {
	ctx := t.Context()
	original, err := Original(ProjectRequest)
	if err != nil {
		t.Fatal(err)
	}
	filled, err := Fill(ctx, original, ProjectRequestData{Project: "Übung", Description: "Größere Gehäuse können\n(ohne Düse) \\ Öl"}.Values())
	if err != nil {
		t.Fatal(err)
	}
	doc, err := api.ReadAndValidate(ctx, bytes.NewReader(filled), config())
	if err != nil {
		t.Fatal(err)
	}
	var drawn bytes.Buffer
	for _, entry := range doc.Table {
		if stream, ok := entry.Object.(types.StreamDict); ok && stream.Subtype() != nil && *stream.Subtype() == "Form" {
			if err := stream.DecodeWithLimit(1 << 20); err != nil {
				t.Fatal(err)
			}
			drawn.Write(stream.Content)
		}
	}
	for _, want := range []string{"\xdcbung", "Gr\xf6\xdfere Geh\xe4use k\xf6nnen", `\(ohne D` + "\xfc" + `se\) \\ ` + "\xd6l"} {
		if !bytes.Contains(drawn.Bytes(), []byte(want)) {
			t.Errorf("the form does not show %q", want)
		}
	}
}
