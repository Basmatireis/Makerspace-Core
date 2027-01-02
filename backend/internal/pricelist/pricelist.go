// Package pricelist draws the price list as PDF: a notice for the wall with one line per material type, and the full
// list of every article. It only arranges and draws; which prices apply is decided by its caller.
package pricelist

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/shopspring/decimal"
)

// The number of price groups (columns) a layout has room for.
const (
	MaxNoticeGroups = 3
	MaxFullGroups   = 5
)

// Language is the language of the fixed texts.
type Language string

// The languages of a price list.
const (
	German  Language = "de"
	English Language = "en"
)

func (l Language) pick(de, en string) string {
	if l == English {
		return en
	}
	return de
}

// Rates are the prices of one thing per price group, in the order of List.Groups; nil is no price.
type Rates []*decimal.Decimal

func (r Rates) key() string {
	parts := make([]string, len(r))
	for i, rate := range r {
		if rate != nil {
			parts[i] = rate.String()
		}
	}
	return strings.Join(parts, "|")
}

// Article is one article with its prices per Unit.
type Article struct {
	Number, Name string
	// Variant names the finer kind within the type; empty is none.
	Variant string
	// Hex is the colour as #rrggbb; empty is none.
	Hex   string
	Unit  string
	Rates Rates
}

// Type is a material type with its articles. Types of the same Section share a heading on the notice.
type Type struct {
	Section, Name string
	Articles      []Article
}

// Machine is a price for using a process: its time or something it counts.
type Machine struct {
	Name, Unit string
	Rates      Rates
}

// List is everything a price list shows.
type List struct {
	Organization, Name string
	// Logo is a PNG or JPEG image; anything else is left out.
	Logo     []byte
	Language Language
	Date     time.Time
	// Groups are the names of the price groups, one column each.
	Groups   []string
	Types    []Type
	Machines []Machine
	// FreeTime says that using the machines costs nothing in any of the groups.
	FreeTime bool
}

func (l List) date() string {
	if l.Language == English {
		return l.Date.Format("2 January 2006")
	}
	months := [...]string{
		"Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember",
	}
	return fmt.Sprintf("%d. %s %d", l.Date.Day(), months[l.Date.Month()-1], l.Date.Year())
}

// amount writes a price with two decimals, or up to four where two would change it.
func (l List) amount(value decimal.Decimal) string {
	places := int32(2)
	for places < 4 && !value.Equal(value.Round(places)) {
		places++
	}
	text := value.StringFixed(places)
	if l.Language == English {
		return text
	}
	return strings.Replace(text, ".", ",", 1)
}

func (l List) price(rate *decimal.Decimal) string {
	switch {
	case rate == nil:
		return "–"
	case rate.IsZero():
		return l.Language.pick("gratis", "free")
	}
	return l.amount(*rate)
}

// line is a row of the notice. Single articles may cost more or less than the rest, so it has a price range per group.
type line struct {
	name, unit string
	low, high  Rates
	colors     []string
}

func newLine(name string, articles []Article) line {
	first := articles[0]
	l := line{name: name, unit: first.Unit, low: slices.Clone(first.Rates), high: slices.Clone(first.Rates)}
	for _, article := range articles {
		for i, rate := range article.Rates {
			if rate == nil {
				continue
			}
			if l.low[i] == nil || rate.LessThan(*l.low[i]) {
				l.low[i] = rate
			}
			if l.high[i] == nil || rate.GreaterThan(*l.high[i]) {
				l.high[i] = rate
			}
		}
		if article.Hex != "" && !slices.Contains(l.colors, article.Hex) {
			l.colors = append(l.colors, article.Hex)
		}
	}
	slices.SortStableFunc(l.colors, func(a, b string) int { return cmp.Compare(shade(a), shade(b)) })
	return l
}

// lines sums a type up: one line for what most of its articles cost, and one of its own for every variant whose
// articles all share another price. Articles sold by another unit get a line of their own too.
func (t Type) lines() []line {
	type part struct {
		name     string
		articles []Article
	}
	counts := map[string]int{}
	usual := ""
	for _, article := range t.Articles {
		key := article.Rates.key()
		counts[key]++
		if counts[key] > counts[usual] {
			usual = key
		}
	}
	variants := map[string][]Article{}
	for _, article := range t.Articles {
		variants[article.Variant] = append(variants[article.Variant], article)
	}
	ownPrice := func(variant string) bool {
		articles := variants[variant]
		key := articles[0].Rates.key()
		return variant != "" && key != usual &&
			!slices.ContainsFunc(articles, func(a Article) bool { return a.Rates.key() != key })
	}
	parts := []part{}
	for _, own := range []bool{false, true} {
		for _, article := range t.Articles {
			if ownPrice(article.Variant) != own {
				continue
			}
			name := t.Name
			if own {
				name += " " + article.Variant
			}
			at := slices.IndexFunc(parts, func(p part) bool { return p.name == name && p.articles[0].Unit == article.Unit })
			if at < 0 {
				at = len(parts)
				parts = append(parts, part{name: name})
			}
			parts[at].articles = append(parts[at].articles, article)
		}
	}
	lines := make([]line, 0, len(parts))
	for _, p := range parts {
		lines = append(lines, newLine(p.name, p.articles))
	}
	return lines
}

// section is a heading of the notice with its lines. unit is empty when the lines differ in it.
type section struct {
	title, unit string
	lines       []line
}

func (l List) sections() []section {
	sections := []section{}
	for _, t := range l.Types {
		if len(t.Articles) == 0 {
			continue
		}
		at := slices.IndexFunc(sections, func(s section) bool { return s.title == t.Section })
		if at < 0 {
			at = len(sections)
			sections = append(sections, section{title: t.Section})
		}
		sections[at].lines = append(sections[at].lines, t.lines()...)
	}
	machines := section{title: l.Language.pick("Maschinen", "Machines")}
	for _, m := range l.Machines {
		machines.lines = append(machines.lines, line{name: m.Name, unit: m.Unit, low: m.Rates, high: m.Rates})
	}
	if len(machines.lines) > 0 {
		sections = append(sections, machines)
	}
	for i := range sections {
		s := &sections[i]
		if !slices.ContainsFunc(s.lines, func(other line) bool { return other.unit != s.lines[0].unit }) {
			s.unit = s.lines[0].unit
		}
	}
	return sections
}

// span is the price of a line for one group. Several columns have no room for a range, so they name where it starts.
func (l List) span(row line, group int) string {
	low, high := row.low[group], row.high[group]
	if low == nil || low.Equal(*high) {
		text := l.price(low)
		if len(l.Groups) == 1 && low != nil && !low.IsZero() {
			text += " €"
		}
		return text
	}
	if len(l.Groups) > 1 {
		// Short in both languages, so neither needs a smaller font.
		return l.Language.pick("ab "+l.amount(*low), l.amount(*low)+"+")
	}
	return l.amount(*low) + " – " + l.amount(*high) + " €"
}
