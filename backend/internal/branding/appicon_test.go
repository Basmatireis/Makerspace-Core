package branding

import (
	"bytes"
	"image"
	"testing"
)

func TestDrawAppIcon(t *testing.T) {
	icon, err := drawAppIcon(defaultCompactLogo)
	if err != nil {
		t.Fatal(err)
	}
	decoded, format, err := image.Decode(bytes.NewReader(icon))
	if err != nil || format != "png" || decoded.Bounds() != image.Rect(0, 0, AppIconSize, AppIconSize) {
		t.Fatalf("icon = %s %v, %v", format, decoded.Bounds(), err)
	}
	if r, g, b, a := decoded.At(2, 2).RGBA(); r != 0xffff || g != 0xffff || b != 0xffff || a != 0xffff {
		t.Error("the corner is not white: phones show transparent parts black")
	}
	if _, err = drawAppIcon([]byte("<svg/>")); err == nil {
		t.Error("an SVG was accepted")
	}
}
