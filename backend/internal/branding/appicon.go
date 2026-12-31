package branding

import (
	"bytes"
	"context"
	"crypto/sha256"
	"image"
	"image/color"
	_ "image/jpeg" // registers the JPEG decoder for uploaded logos
	"image/png"

	"golang.org/x/image/draw"
)

const (
	// AppIconSize is the edge length of the home screen icon in pixels.
	AppIconSize = 512
	// appIconLogoSize keeps the logo inside the circle Android may cut the icon to.
	appIconLogoSize = 360
	// maxAppIconPixels refuses to decode a logo that would need far more memory than an icon is worth.
	maxAppIconPixels = 16_000_000
)

type appIcon struct {
	logo [sha256.Size]byte
	png  []byte
}

// AppIcon returns the home screen icon as PNG: the compact logo centred on a white square, or the default symbol when
// the logo cannot be drawn. It is kept until the logo changes, because the address is public.
func (s *Service) AppIcon(ctx context.Context) ([]byte, error) {
	logo := s.DocumentMark(ctx).Logo
	if logo == nil {
		logo = defaultCompactLogo
	}
	digest := sha256.Sum256(logo)
	if cached := s.appIcon.Load(); cached != nil && cached.logo == digest {
		return cached.png, nil
	}
	icon, err := drawAppIcon(logo)
	if err != nil {
		if icon, err = drawAppIcon(defaultCompactLogo); err != nil {
			return nil, err
		}
	}
	s.appIcon.Store(&appIcon{logo: digest, png: icon})
	return icon, nil
}

func drawAppIcon(logo []byte) ([]byte, error) {
	configuration, _, err := image.DecodeConfig(bytes.NewReader(logo))
	if err != nil {
		return nil, err
	}
	if configuration.Width*configuration.Height > maxAppIconPixels {
		return nil, image.ErrFormat
	}
	source, _, err := image.Decode(bytes.NewReader(logo))
	if err != nil {
		return nil, err
	}
	icon := image.NewRGBA(image.Rect(0, 0, AppIconSize, AppIconSize))
	draw.Draw(icon, icon.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	width, height := source.Bounds().Dx(), source.Bounds().Dy()
	longest := max(width, height, 1)
	width, height = max(1, width*appIconLogoSize/longest), max(1, height*appIconLogoSize/longest)
	corner := image.Pt((AppIconSize-width)/2, (AppIconSize-height)/2)
	draw.CatmullRom.Scale(icon, image.Rectangle{Min: corner, Max: corner.Add(image.Pt(width, height))},
		source, source.Bounds(), draw.Over, nil)
	var encoded bytes.Buffer
	if err = png.Encode(&encoded, icon); err != nil {
		return nil, err
	}
	return encoded.Bytes(), nil
}
