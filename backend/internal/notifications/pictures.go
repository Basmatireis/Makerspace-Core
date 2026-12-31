package notifications

import (
	"bytes"
	"embed"
	"image"
	"image/color"
	_ "image/jpeg" // registers the JPEG decoder for uploaded logos
	"image/png"
	"regexp"

	"golang.org/x/image/draw"
)

// The line drawings of the website (and a few small things) as grey masks: white is the line. They are coloured when a
// mail is rendered, so one file serves light and dark grounds.
//
//go:embed assets/drawings/*.png
var drawingMasks embed.FS

var drawingName = regexp.MustCompile(`^[a-z_]+$`)

// drawingImage is the named drawing in the #rrggbb colour on a transparent ground, or nil when there is none.
func drawingImage(name, ink string) []byte {
	if !drawingName.MatchString(name) {
		return nil
	}
	file, err := drawingMasks.ReadFile("assets/drawings/" + name + ".png")
	if err != nil {
		return nil
	}
	mask, err := png.Decode(bytes.NewReader(file))
	if err != nil {
		return nil
	}
	parts := rgb(ink)
	bounds := mask.Bounds()
	// Sixteen steps of transparency look smooth and keep the file small.
	palette := make(color.Palette, 16)
	for step := range palette {
		palette[step] = color.NRGBA{R: parts[0], G: parts[1], B: parts[2], A: uint8(step * 17)} //nolint:gosec // at most 255
	}
	picture := image.NewPaletted(image.Rect(0, 0, bounds.Dx(), bounds.Dy()), palette)
	for y := range bounds.Dy() {
		for x := range bounds.Dx() {
			grey := color.GrayModel.Convert(mask.At(bounds.Min.X+x, bounds.Min.Y+y)).(color.Gray)
			picture.SetColorIndex(x, y, grey.Y/16)
		}
	}
	return encodePNG(picture)
}

// logoHeight is three times the height a mail shows the logo at, for sharp screens.
const logoHeight = 108

// maxLogoPixels bounds the logo a mail decodes.
const maxLogoPixels = 40_000_000

// logoImage is a PNG of the logo in the size mails need, or nil when it cannot be read.
func logoImage(data []byte) []byte {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > maxLogoPixels/config.Height {
		return nil
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	height := min(config.Height, logoHeight)
	width := max(1, config.Width*height/config.Height)
	scaled := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.CatmullRom.Scale(scaled, scaled.Bounds(), source, source.Bounds(), draw.Src, nil)
	return encodePNG(scaled)
}

func encodePNG(picture image.Image) []byte {
	var out bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(&out, picture); err != nil {
		return nil
	}
	return out.Bytes()
}
