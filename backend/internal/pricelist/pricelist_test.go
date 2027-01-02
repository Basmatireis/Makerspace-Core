package pricelist

import (
	"bytes"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ledongthuc/pdf"
	"github.com/shopspring/decimal"
)

func rates(values ...string) Rates {
	result := make(Rates, len(values))
	for i, value := range values {
		if value != "" {
			rate := decimal.RequireFromString(value)
			result[i] = &rate
		}
	}
	return result
}

func sample(language Language, groups int, articles int) List {
	all := func(price string) Rates { return rates(slices.Repeat([]string{price}, groups)...) }
	pla := Type{Section: "Filament", Name: "PLA"}
	for i := range articles {
		pla.Articles = append(pla.Articles, Article{
			Number: fmt.Sprintf("A-%04d", i), Name: fmt.Sprintf("PLA %d", i), Hex: "#d32f2f", Unit: "je 100 g", Rates: all("3"),
		})
	}
	tubes := Type{Section: "Fahrrad", Name: "Schläuche", Articles: []Article{
		{Number: "B-1", Name: "Schlauch 28", Unit: "je Stück", Rates: all("5")},
		{Number: "B-2", Name: "Schlauch 29", Unit: "je Stück", Rates: all("7")},
	}}
	return List{
		Organization: "HTU Graz", Name: "Makerspace", Language: language, Date: time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC),
		Groups: []string{"External", "Internal", "Institute / Company"}[:groups],
		Types:  []Type{pla, tubes}, FreeTime: true,
		Machines: []Machine{{Name: "Stickmaschine", Unit: "je 1000 Stiche", Rates: all("0.4")}},
	}
}

func TestLinesSumUpATypeByItsPrices(t *testing.T) {
	typ := Type{Name: "PLA", Articles: []Article{
		{Variant: "Basic", Hex: "#d32f2f", Unit: "u", Rates: rates("3", "2")},
		{Variant: "Basic", Hex: "#ffffff", Unit: "u", Rates: rates("3", "2")},
		{Variant: "Matt", Hex: "#ffffff", Unit: "u", Rates: rates("3", "2")},
		{Variant: "CF", Hex: "#000000", Unit: "u", Rates: rates("5", "")},
		{Variant: "Silk", Unit: "u", Rates: rates("4", "2")},
		{Variant: "Silk", Unit: "u", Rates: rates("6", "2")},
	}}
	lines := typ.lines()
	if len(lines) != 2 || lines[0].name != "PLA" || lines[1].name != "PLA CF" {
		t.Fatalf("a variant gets a line only when all of it costs something else: %+v", lines)
	}
	if got := fmt.Sprint(lines[0].low[0], lines[0].high[0], lines[0].high[1]); got != "3 6 2" {
		t.Fatalf("range: %s", got)
	}
	if got := strings.Join(lines[0].colors, " "); got != "#ffffff #d32f2f" {
		t.Fatalf("each colour once, greys first: %s", got)
	}
	if lines[1].low[1] != nil {
		t.Fatal("a missing price stays missing")
	}

	mixed := Type{Name: "Wood", Articles: []Article{{Unit: "je Platte", Rates: rates("3")}, {Unit: "je m²", Rates: rates("3")}}}
	if lines := mixed.lines(); len(lines) != 2 || lines[0].unit != "je Platte" || lines[1].unit != "je m²" {
		t.Fatalf("prices of different units never share a line: %+v", lines)
	}
}

func TestPricesAreWritten(t *testing.T) {
	de, en := List{Language: German, Groups: []string{"A"}}, List{Language: English, Groups: []string{"A", "B"}}
	for _, test := range []struct{ got, want string }{
		{de.price(rates("3")[0]), "3,00"},
		{en.price(rates("0.125")[0]), "0.125"},
		{de.price(rates("0")[0]), "gratis"},
		{de.price(nil), "–"},
		{de.span(line{low: rates("4.5"), high: rates("7")}, 0), "4,50 – 7,00 €"},
		{en.span(line{low: rates("4.5", "1"), high: rates("7", "1")}, 0), "4.50+"},
		{en.span(line{low: rates("4.5", "1"), high: rates("7", "1")}, 1), "1.00"},
	} {
		if test.got != test.want {
			t.Errorf("got %q, want %q", test.got, test.want)
		}
	}
}

// Whatever the number of articles: nothing gets lost, nothing runs over the end of a page or column, and a heading
// keeps rows below it.
func TestPagesBreakBetweenRows(t *testing.T) {
	for articles := 1; articles < 130; articles++ {
		list := sample(German, 1, articles)
		rows := 0
		for number, page := range paginate(list.blocks()) {
			y := fullTop + fullCap
			if number == 0 {
				y += fullHeader
			}
			for _, part := range page {
				if len(part.rows) == 0 {
					t.Fatalf("%d articles: heading %q without rows", articles, part.title)
				}
				y += fullHead + float64(len(part.rows))*fullRow
				rows += len(part.rows)
			}
			if y > fullBottom {
				t.Fatalf("%d articles: page %d ends at %f", articles, number+1, y)
			}
		}
		if want := articles + 4; rows != want {
			t.Fatalf("%d articles: %d rows, want %d", articles, rows, want)
		}
	}
	for types := 1; types < 60; types++ {
		lines := make([]line, types)
		for i := range lines {
			lines[i].colors = []string{"#000000"}
		}
		drawn := 0
		for _, column := range columns([]section{{title: "A", lines: lines}, {title: "B", lines: make([]line, 3)}}) {
			used := -noticeGap
			for _, p := range column {
				used += noticeGap + height(p.lines)
				drawn += len(p.lines)
			}
			if used > noticeColumn {
				t.Fatalf("%d lines: a column of %f", types, used)
			}
		}
		if drawn != types+3 {
			t.Fatalf("%d lines: %d drawn", types, drawn)
		}
	}
}

func read(t *testing.T, data []byte) (pages int, text string) {
	t.Helper()
	reader, err := pdf.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	box := reader.Page(1).V.Key("MediaBox")
	if reader.Page(1).V.Key("MediaBox").IsNull() {
		box = reader.Trailer().Key("Root").Key("Pages").Key("MediaBox")
	}
	if w, h := box.Index(2).Float64(), box.Index(3).Float64(); w < 595 || w > 595.5 || h < 841.5 || h > 842 {
		t.Fatalf("not A4: %f x %f", w, h)
	}
	plain, err := reader.GetPlainText()
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if _, err := out.ReadFrom(plain); err != nil {
		t.Fatal(err)
	}
	return reader.NumPage(), out.String()
}

func TestBothLayoutsAreA4PDFsInBothLanguages(t *testing.T) {
	for _, language := range []Language{German, English} {
		for groups := 1; groups <= 3; groups++ {
			list := sample(language, groups, 60)
			notice, err := Notice(list)
			if err != nil {
				t.Fatal(err)
			}
			if pages, text := read(t, notice); pages != 1 || !strings.Contains(text, language.pick("Preisliste", "Price list")) ||
				!strings.Contains(text, "Stickmaschine") || strings.Contains(text, "A-0001") {
				t.Fatalf("notice %s: %d pages, %q", language, pages, text)
			}
			full, err := Full(list)
			if err != nil {
				t.Fatal(err)
			}
			if pages, text := read(t, full); pages != 2 || !strings.Contains(text, "A-0059") || !strings.Contains(text, "Schlauch 29") {
				t.Fatalf("full list %s: %d pages, %q", language, pages, text)
			}
		}
	}
}

func TestEmptyListAndUnreadableLogoStillDraw(t *testing.T) {
	list := List{Name: "Lab 🛠", Logo: []byte("<svg/>"), Language: German, Groups: []string{"Normal"}, Date: time.Now()}
	for _, draw := range []func(List) ([]byte, error){Notice, Full} {
		data, err := draw(list)
		if err != nil {
			t.Fatal(err)
		}
		if pages, _ := read(t, data); pages != 1 {
			t.Fatalf("%d pages", pages)
		}
	}
}
