package pricelist

import (
	"bytes"
	_ "embed"
	"fmt"
	"image"
	_ "image/jpeg" // logos may be JPEG
	"image/png"
	"math"
	"strconv"
	"strings"

	"github.com/go-pdf/fpdf"
)

// The fonts of the website's look (Sofia Sans, SIL Open Font License 1.1, see fonts/SofiaSans-OFL.txt), as static
// Latin subsets of the variable fonts.
var (
	//go:embed fonts/SofiaSans-Regular.ttf
	sofiaRegular []byte
	//go:embed fonts/SofiaSans-Bold.ttf
	sofiaBold []byte
	//go:embed fonts/SofiaSansExtraCondensed-Black.ttf
	sofiaTitle []byte
)

type font struct {
	family string
	data   []byte
}

var (
	regular = font{"sofia", sofiaRegular}
	bold    = font{"sofiabold", sofiaBold}
	title   = font{"sofiatitle", sofiaTitle}
)

// Measures are in CSS pixels (96 per inch), so an A4 page is 793.7 by 1122.5.
const (
	pageWidth  = 210 / 25.4 * 96
	pageHeight = 297 / 25.4 * 96
	point      = 0.75
	// minShrink is how far a text may shrink to fit before it is cut.
	minShrink = 0.75
	// maxLogoPixels bounds the logo that is decoded.
	maxLogoPixels = 16 << 20
)

const (
	navy   = "#171131"
	yellow = "#ffbf00"
	white  = "#ffffff"
	rule   = "#cfcddd"
	grey   = "#5b5770"
)

type align int

const (
	left align = iota
	right
)

type canvas struct {
	pdf   *fpdf.Fpdf
	fonts map[string]bool
	logo  float64 // width of the logo per height; 0 is no logo
}

func newCanvas(list List, name string) *canvas {
	pdf := fpdf.New("P", "pt", "A4", "")
	pdf.SetAutoPageBreak(false, 0)
	pdf.SetMargins(0, 0, 0)
	pdf.SetCellMargin(0)
	pdf.SetTitle(name, true)
	pdf.SetCreationDate(list.Date)
	pdf.SetModificationDate(list.Date)
	c := &canvas{pdf: pdf, fonts: map[string]bool{}}
	c.loadLogo(list.Logo)
	return c
}

// loadLogo writes the logo again as plain PNG, because the PDF library reads neither interlaced nor 16 bit images.
func (c *canvas) loadLogo(data []byte) {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Height == 0 || config.Width*config.Height > maxLogoPixels {
		return
	}
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return
	}
	plain := image.NewNRGBA(image.Rect(0, 0, config.Width, config.Height))
	for y := range config.Height {
		for x := range config.Width {
			plain.Set(x, y, decoded.At(decoded.Bounds().Min.X+x, decoded.Bounds().Min.Y+y))
		}
	}
	var out bytes.Buffer
	if png.Encode(&out, plain) != nil {
		return
	}
	c.pdf.RegisterImageOptionsReader("logo", fpdf.ImageOptions{ImageType: "PNG"}, &out)
	c.logo = float64(config.Width) / float64(config.Height)
}

// drawLogo fits the logo into a box, against its left or right edge.
func (c *canvas) drawLogo(x, y, width, height float64, side align) (used float64) {
	if c.logo == 0 {
		return 0
	}
	h := math.Min(height, width/c.logo)
	w := h * c.logo
	if side == right {
		x += width - w
	}
	c.pdf.ImageOptions("logo", x*point, (y+(height-h)/2)*point, w*point, h*point, false, fpdf.ImageOptions{}, 0, "")
	return w
}

func (c *canvas) page() { c.pdf.AddPage() }

func (c *canvas) fill(x, y, w, h float64, hex string) {
	r, g, b := rgb(hex)
	c.pdf.SetFillColor(r, g, b)
	c.pdf.Rect(x*point, y*point, w*point, h*point, "F")
}

func (c *canvas) frame(x, y, w, h float64) {
	r, g, b := rgb(rule)
	c.pdf.SetDrawColor(r, g, b)
	c.pdf.SetLineWidth(point)
	c.pdf.Rect(x*point, y*point, w*point, h*point, "D")
}

func (c *canvas) use(f font, size float64) {
	if !c.fonts[f.family] {
		c.fonts[f.family] = true
		c.pdf.AddUTF8FontFromBytes(f.family, "", f.data)
	}
	c.pdf.SetFont(f.family, "", size*point)
}

func (c *canvas) width(f font, size float64, value string) float64 {
	c.use(f, size)
	return c.pdf.GetStringWidth(value) / point
}

// text writes one line on the baseline y and returns its width. What is wider than max shrinks, then is cut.
func (c *canvas) text(f font, size float64, color string, x, y, max float64, side align, value string) float64 {
	value = printable(value)
	w := c.width(f, size, value)
	if w > max {
		size = math.Max(size*max/w, size*minShrink)
		letters := []rune(value)
		for w = c.width(f, size, value); w > max+0.5 && len(letters) > 1; w = c.width(f, size, value) {
			letters = letters[:len(letters)-1]
			value = strings.TrimRight(string(letters), " ") + "…"
		}
	}
	if side == right {
		x += max - w
	}
	r, g, b := rgb(color)
	c.pdf.SetTextColor(r, g, b)
	c.pdf.Text(x*point, y*point, value)
	return w
}

// label writes the name of a price group in up to two lines that end above y.
func (c *canvas) label(f font, size, x, y, max float64, value string) {
	value = printable(value)
	words := strings.Fields(value)
	if c.width(f, size, value) > max && len(words) > 1 {
		cut := 1
		for cut < len(words)-1 && c.width(f, size, strings.Join(words[:cut+1], " ")) <= max {
			cut++
		}
		c.text(f, size, navy, x, y-size*1.1, max, right, strings.Join(words[:cut], " "))
		value = strings.Join(words[cut:], " ")
	}
	c.text(f, size, navy, x, y, max, right, value)
}

func (c *canvas) bytes() ([]byte, error) {
	var out bytes.Buffer
	if err := c.pdf.Output(&out); err != nil {
		return nil, fmt.Errorf("draw price list: %w", err)
	}
	return out.Bytes(), nil
}

// printable drops what the PDF library cannot write: characters beyond the basic plane and control characters.
func printable(value string) string {
	return strings.Map(func(r rune) rune {
		if r < ' ' || r > 0xffff {
			return -1
		}
		return r
	}, value)
}

func rgb(hex string) (r, g, b int) {
	value, err := strconv.ParseUint(strings.TrimPrefix(hex, "#"), 16, 32)
	if err != nil || len(hex) != 7 {
		return 255, 255, 255
	}
	return int(value >> 16 & 255), int(value >> 8 & 255), int(value & 255)
}

// shade orders colours for a strip: greys from light to dark, then the colours around the wheel.
func shade(hex string) float64 {
	ri, gi, bi := rgb(hex)
	r, g, b := float64(ri), float64(gi), float64(bi)
	high, low := max(r, g, b), min(r, g, b)
	if high-low < 25 {
		return -high - 1
	}
	var hue float64
	switch high {
	case r:
		hue = math.Mod((g-b)/(high-low)+6, 6)
	case g:
		hue = (b-r)/(high-low) + 2
	default:
		hue = (r-g)/(high-low) + 4
	}
	return hue
}
