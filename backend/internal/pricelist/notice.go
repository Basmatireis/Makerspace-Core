package pricelist

import "fmt"

// The notice, in pixels. Every line has a fixed height, so both languages look the same and the pages are filled before
// anything is drawn.
const (
	noticeHeader  = 200.0
	noticeFooter  = 84.0
	noticeTop     = 20.0
	noticeHeads   = 42.0 // names of the price groups
	noticeSide    = 48.0
	noticeGutter  = 44.0
	noticeTitle   = 46.0
	noticeGap     = 22.0
	noticePlain   = 41.0
	noticeColored = 63.0
	noticeColumn  = 764.0
	noticeWidth   = (pageWidth - 2*noticeSide - noticeGutter) / 2
)

func (l line) height() float64 {
	if len(l.colors) > 0 {
		return noticeColored
	}
	return noticePlain
}

// piece is a section, or the part of one that fits into a column.
type piece struct {
	section
	continued bool
	lines     []line
}

func height(lines []line) float64 {
	sum := noticeTitle
	for _, l := range lines {
		sum += l.height()
	}
	return sum
}

// columns puts every section into the first column with room for it. A section longer than that starts a column and
// continues in the next ones.
func columns(sections []section) [][]piece {
	result := [][]piece{}
	free := []float64{}
	for _, s := range sections {
		rest := s.lines
		for continued := false; len(rest) > 0; continued = true {
			at := -1
			for i := range result {
				if !continued && free[i] >= noticeGap+height(rest) {
					at = i
					break
				}
			}
			if at < 0 {
				at = len(result)
				result, free = append(result, nil), append(free, noticeColumn+noticeGap)
			}
			n := len(rest)
			for n > 1 && noticeGap+height(rest[:n]) > free[at] {
				n--
			}
			result[at] = append(result[at], piece{section: s, continued: continued, lines: rest[:n]})
			free[at] -= noticeGap + height(rest[:n])
			rest = rest[n:]
		}
	}
	return result
}

// Notice draws the price list for the wall: one line per material type with the colours there are.
func Notice(list List) ([]byte, error) {
	name := list.Language.pick("Preisliste", "Price list")
	c := newCanvas(list, name)
	all := columns(list.sections())
	pages := max((len(all)+1)/2, 1)
	for page := range pages {
		c.page()
		c.fill(0, 0, pageWidth, noticeHeader, navy)
		brand := list.Name
		if list.Organization != "" && list.Organization != list.Name {
			brand = list.Organization + " " + list.Name
		}
		c.text(regular, 20, white, noticeSide, 62, 500, left, brand)
		c.text(title, 96, white, noticeSide, 146, 540, left, name)
		c.drawLogo(pageWidth-noticeSide-140, 44, 140, 112, right)

		for side, column := range all[min(page*2, len(all)):min(page*2+2, len(all))] {
			c.column(list, column, noticeSide+float64(side)*(noticeWidth+noticeGutter))
		}

		top := pageHeight - noticeFooter
		c.fill(0, top, pageWidth, noticeFooter, yellow)
		if list.FreeTime {
			c.text(title, 40, navy, noticeSide, top+55, 440, left, list.Language.pick("Maschinenzeit ist kostenlos.", "Machine time is free."))
		}
		stamp := list.Language.pick("Stand ", "As of ") + list.date()
		if pages > 1 {
			stamp += fmt.Sprintf(", %s %d/%d", list.Language.pick("Seite", "page"), page+1, pages)
		}
		c.text(regular, 17, navy, pageWidth-noticeSide-240, top+48, 240, right, stamp)
	}
	return c.bytes()
}

func (c *canvas) column(list List, pieces []piece, x float64) {
	y := noticeHeader + noticeTop
	groups := len(list.Groups)
	nameWidth, groupWidth, nameSize, priceSize := 170.0, noticeWidth-170, 20.0, 23.0
	if groups > 1 {
		groupWidth = map[int]float64{2: 76, 3: 68}[groups]
		nameWidth = noticeWidth - float64(groups)*groupWidth
		nameSize, priceSize = 17, 16
		for i, name := range list.Groups {
			c.label(regular, 13, x+nameWidth+float64(i)*groupWidth+6, y+noticeHeads-8, groupWidth-6, name)
		}
		y += noticeHeads
	}
	for _, p := range pieces {
		used := c.text(title, 36, navy, x, y+32, noticeWidth-90, left, p.title)
		if p.continued {
			c.text(regular, 15, navy, x+used+8, y+32, 80, left, list.Language.pick("weiter", "continued"))
		}
		if p.unit != "" {
			unit := p.unit
			if groups > 1 {
				unit = "€ " + unit
			}
			c.text(regular, 17, navy, x+used+8, y+32, noticeWidth-used-8, right, unit)
		}
		c.fill(x, y+noticeTitle-3, noticeWidth, 3, navy)
		y += noticeTitle
		for _, l := range p.lines {
			// A range needs more room than one price, so the name gets what is left.
			room := nameWidth - 6
			if groups == 1 {
				price := c.width(bold, priceSize, list.span(l, 0))
				room = noticeWidth - min(price, groupWidth) - 10
			}
			// Where a section mixes units, every line says its own: after the name, or below it when there is no room.
			unit, base := 0.0, y+27
			if p.unit == "" {
				unit = c.width(regular, 14, l.unit)
			}
			below := unit > 0 && (groups > 1 || c.width(bold, nameSize, l.name)+6+unit > room)
			if below {
				base = y + 18
			}
			name := c.text(bold, nameSize, navy, x, base, room, left, l.name)
			if below {
				c.text(regular, 13, grey, x, y+33, room, left, l.unit)
			} else if unit > 0 {
				c.text(regular, 14, grey, x+name+6, base, unit+1, left, l.unit)
			}
			for i := range list.Groups {
				c.text(bold, priceSize, navy, x+noticeWidth-float64(groups-i)*groupWidth+6, y+27, groupWidth-6, right, list.span(l, i))
			}
			if n := len(l.colors); n > 0 {
				width := noticeWidth / float64(n)
				for i, color := range l.colors {
					c.fill(x+float64(i)*width, y+36, width, 20, color)
				}
				c.frame(x, y+36, noticeWidth, 20)
			}
			y += l.height()
			c.fill(x, y-1, noticeWidth, 1, rule)
		}
		y += noticeGap
	}
}
