package website

import (
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
)

func pointer[T any](value T) *T { return &value }

func TestCleanLinkAcceptsOnlySafeTargets(t *testing.T) {
	label := &Text{De: "Mehr"}
	for _, target := range []string{"https://example.org/a", "mailto:hallo@example.org", "/material", "/geraete#p1s"} {
		if _, _, err := cleanLink(label, &target); err != nil {
			t.Errorf("%q refused: %v", target, err)
		}
	}
	for _, target := range []string{
		"http://example.org", "javascript:alert(1)", "//evil.example", `/\evil.example`, "https://user@evil.example", "https://", "material",
	} {
		if _, _, err := cleanLink(label, &target); err == nil {
			t.Errorf("%q accepted", target)
		}
	}
	if _, _, err := cleanLink(nil, pointer("/material")); err == nil {
		t.Error("a link without a text was accepted")
	}
	if text, link, err := cleanLink(&Text{De: " "}, pointer("")); err != nil || text != nil || link != nil {
		t.Errorf("empty button = %v %v %v", text, link, err)
	}
}

func TestCleanText(t *testing.T) {
	clean, err := cleanText(Text{De: "  Hallo ", En: pointer(" ")}, "title", 10, false)
	if err != nil || clean.De != "Hallo" || clean.En != nil {
		t.Fatalf("clean = %+v, %v", clean, err)
	}
	for name, text := range map[string]Text{
		"no German":  {En: pointer("Hello")},
		"too long":   {De: strings.Repeat("ä", 11)},
		"line break": {De: "a\nb"},
	} {
		if _, err := cleanText(text, "title", 10, false); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	if _, err := cleanText(Text{De: strings.Repeat("ä", 10)}, "title", 10, false); err != nil {
		t.Errorf("the limit counts bytes: %v", err)
	}
}

func TestSlugify(t *testing.T) {
	for title, want := range map[string]string{
		"Neue Öffnungszeiten: ab März!": "neue-oeffnungszeiten-ab-maerz",
		"  3D-Druck  ":                  "3d-druck",
		"???":                           "post",
	} {
		if got := slugify(title, "post"); got != want {
			t.Errorf("slugify(%q) = %q, want %q", title, got, want)
		}
	}
	if slug := slugify(strings.Repeat("wort ", 60), "post"); checkSlug(slug) != nil || len(slug) > maxSlug-10 {
		t.Errorf("long title gives %q", slug)
	}
}

func TestPublicItemsMergeWhatLooksTheSame(t *testing.T) {
	article := func(group, color, maker string, available bool) publicArticle {
		return publicArticle{
			Group: group, TypeName: "PLA", Name: "PLA " + maker, ColorName: &color, ColorHex: pointer("#000000"),
			Manufacturer: &maker, Available: available,
		}
	}
	items := publicItems("filament", []publicArticle{
		article("filament", "Schwarz", "A", false), article("filament", "schwarz", "B", true),
		article("filament", "Rot", "A", false), article("folie", "Grün", "A", true),
	})
	if len(items) != 2 || items[0].Name.De != "Schwarz" || !items[0].Available || items[1].Name.De != "Rot" || items[1].Available {
		t.Fatalf("items = %+v", items)
	}
}

func TestPublicItemsRunLowOnlyTogether(t *testing.T) {
	const out, low, plenty = "out", "low", "plenty"
	for name, test := range map[string]struct {
		stocks []string
		want   bool
	}{
		"one low":            {[]string{low}, true},
		"one out":            {[]string{out}, false},
		"out and low":        {[]string{out, low}, true},
		"low and out":        {[]string{low, out}, true},
		"all low":            {[]string{low, low}, true},
		"another has plenty": {[]string{low, plenty, low}, false},
	} {
		t.Run(name, func(t *testing.T) {
			var articles []publicArticle
			for _, stock := range test.stocks {
				articles = append(articles, publicArticle{TypeName: "PLA", Name: "PLA", Available: stock != out, Low: stock == low})
			}
			if items := publicItems("", articles); len(items) != 1 || items[0].Low != test.want {
				t.Errorf("items = %+v, want low %t", items, test.want)
			}
		})
	}
}

func TestPublicName(t *testing.T) {
	for name, test := range map[string]struct {
		article  publicArticle
		want, en string
	}{
		"without the manufacturer":   {publicArticle{TypeName: "PETG", Name: "PETG · Prusa", Manufacturer: pointer("Prusa")}, "PETG", ""},
		"inventory":                  {publicArticle{TypeName: "Bike parts", Name: "Brake cable"}, "Brake cable", ""},
		"own name without a colour":  {publicArticle{Name: "Brake cable", PublicName: &Text{De: "Bremszug"}}, "Bremszug", "Brake cable"},
		"colour of the inventory":    {publicArticle{Name: "PLA", ColorName: pointer("Red"), PublicName: &Text{De: "x"}}, "Red", ""},
		"the website's colour first": {publicArticle{Name: "PLA", ColorName: pointer("Red"), ColorPublicName: &Text{De: "Rot"}}, "Rot", "Red"},
	} {
		if got := publicName(test.article); got.De != test.want || optional.Value(got.En) != test.en {
			t.Errorf("%s: name = %+v, want %q", name, got, test.want)
		}
	}
}

func TestCleanAddress(t *testing.T) {
	for raw, want := range map[string]string{
		"https://Makerspace.Example.org/": "https://makerspace.example.org", " https://a.example:8443 ": "https://a.example:8443",
		"http://localhost:4321": "http://localhost:4321", "http://127.0.0.1": "http://127.0.0.1",
	} {
		if got, err := cleanAddress(raw); err != nil || got != want {
			t.Errorf("cleanAddress(%q) = %q, %v", raw, got, err)
		}
	}
	for _, raw := range []string{
		"http://makerspace.example.org", "makerspace.example.org", "https://", "https://a.example/path", "https://a.example?x=1",
		"https://a.example#x", "https://user@a.example", "javascript:alert(1)", "http://localhost.example.org",
	} {
		if got, err := cleanAddress(raw); err == nil {
			t.Errorf("cleanAddress(%q) accepted %q", raw, got)
		}
	}
}
