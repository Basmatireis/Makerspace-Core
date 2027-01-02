package pricelist

import (
	"fmt"

	"github.com/shopspring/decimal"
)

// The full list, in pixels.
const (
	fullSide   = 60.0
	fullTop    = 44.0
	fullHeader = 92.0
	fullCap    = 34.0
	fullHead   = 42.0
	fullRow    = 22.0
	// fullBottom is where the rows of a page end; the footer is below.
	fullBottom = 1058.0
	fullWidth  = pageWidth - 2*fullSide
	// fullKeep is how many rows stay with their heading.
	fullKeep = 3
)

var zero = decimal.Zero

type block struct {
	title, unit string
	rows        []Article
}

func (l List) blocks() []block {
	blocks := []block{}
	add := func(name string, rows []Article) {
		b := block{title: name, unit: rows[0].Unit, rows: rows}
		for _, row := range rows {
			if row.Unit != b.unit {
				b.unit = ""
			}
		}
		blocks = append(blocks, b)
	}
	for _, t := range l.Types {
		if len(t.Articles) > 0 {
			add(t.Name, t.Articles)
		}
	}
	machines := []Article{}
	if l.FreeTime {
		free := make(Rates, len(l.Groups))
		for i := range free {
			free[i] = &zero
		}
		machines = append(machines, Article{Name: l.Language.pick("Maschinenzeit, alle Geräte", "Machine time, all machines"), Rates: free})
	}
	for _, m := range l.Machines {
		machines = append(machines, Article{Name: m.Name, Unit: m.Unit, Rates: m.Rates})
	}
	if len(machines) > 0 {
		add(l.Language.pick("Maschinen", "Machines"), machines)
	}
	return blocks
}

// chunk is a heading with the rows below it on one page.
type chunk struct {
	block
	continued bool
	rows      []Article
}

// paginate breaks the blocks into pages between two rows, and repeats the heading where a block continues.
func paginate(blocks []block) [][]chunk {
	first := fullBottom - fullTop - fullHeader - fullCap
	next := fullBottom - fullTop - fullCap
	pages := [][]chunk{{}}
	free := first
	for _, b := range blocks {
		if free < fullHead+fullRow*float64(min(fullKeep, len(b.rows))) {
			pages, free = append(pages, nil), next
		}
		rest := b.rows
		for continued := false; len(rest) > 0; continued = true {
			if continued {
				pages, free = append(pages, nil), next
			}
			n := min(len(rest), int((free-fullHead)/fullRow))
			last := len(pages) - 1
			pages[last] = append(pages[last], chunk{block: b, continued: continued, rows: rest[:n]})
			free -= fullHead + float64(n)*fullRow
			rest = rest[n:]
		}
	}
	return pages
}

// Full draws the complete list: every article with its number under its material type.
func Full(list List) ([]byte, error) {
	name := list.Language.pick("Preisliste", "Price list")
	c := newCanvas(list, name)
	pages := paginate(list.blocks())
	groups := float64(len(list.Groups))
	groupWidth := min(104, (fullWidth-92-260)/groups)
	priceAt := func(i int) float64 { return fullSide + fullWidth - (groups-float64(i))*groupWidth }
	for number, page := range pages {
		c.page()
		y := fullTop
		if number == 0 {
			used := c.drawLogo(fullSide, y+5, 120, 46, left)
			if used > 0 {
				used += 12
			}
			if list.Organization != "" && list.Organization != list.Name {
				c.text(regular, 13, grey, fullSide+used, y+22, 330, left, list.Organization)
			}
			c.text(bold, 20, navy, fullSide+used, y+43, 330, left, list.Name)
			c.text(title, 44, navy, fullSide+fullWidth-200, y+34, 200, right, name)
			c.text(regular, 13, grey, fullSide+fullWidth-200, y+53, 200, right, list.Language.pick("Stand ", "As of ")+list.date())
			y += fullHeader
		}
		c.text(bold, 14, navy, fullSide, y+fullCap-7, 200, left, list.Language.pick("Artikel", "Article"))
		for i, group := range list.Groups {
			c.label(bold, 13, priceAt(i)+6, y+fullCap-7, groupWidth-6, group)
		}
		y += fullCap
		c.fill(fullSide, y-1.5, fullWidth, 1.5, navy)
		for _, part := range page {
			used := c.text(bold, 17, navy, fullSide, y+fullHead-7, 400, left, part.title)
			if part.continued {
				c.text(regular, 13, grey, fullSide+used+8, y+fullHead-7, 100, left, list.Language.pick("weiter", "continued"))
			}
			c.text(regular, 13, grey, fullSide+fullWidth-150, y+fullHead-7, 150, right, trimUnit(part.unit))
			y += fullHead
			c.fill(fullSide, y-1, fullWidth, 1, navy)
			for _, row := range part.rows {
				if row.Hex != "" {
					c.fill(fullSide, y, 18, fullRow-1, row.Hex)
					c.frame(fullSide+0.5, y+0.5, 17, fullRow-2)
				}
				if row.Number != "" {
					c.text(regular, 12, grey, fullSide+28, y+15, 60, left, row.Number)
				}
				room := priceAt(0) - fullSide - 92 - 8
				width := c.text(regular, 14, navy, fullSide+92, y+15, room, left, row.Name)
				if part.unit == "" && row.Unit != "" && room-width > 30 {
					c.text(regular, 12, grey, fullSide+92+width+6, y+15, room-width-6, left, row.Unit)
				}
				for i, rate := range row.Rates {
					c.text(regular, 14, navy, priceAt(i)+6, y+15, groupWidth-6, right, list.price(rate))
				}
				y += fullRow
				c.fill(fullSide, y-1, fullWidth, 1, rule)
			}
		}
		footer := list.Name
		if list.Organization != "" && list.Organization != list.Name {
			footer = list.Organization + " " + list.Name
		}
		c.text(regular, 12, grey, fullSide, pageHeight-36, 450, left, name+" "+footer)
		c.text(regular, 12, grey, fullSide+fullWidth-150, pageHeight-36, 150, right,
			fmt.Sprintf(list.Language.pick("Seite %d von %d", "Page %d of %d"), number+1, len(pages)))
	}
	return c.bytes()
}

func trimUnit(unit string) string {
	if unit == "" {
		return "€"
	}
	return "€ " + unit
}
