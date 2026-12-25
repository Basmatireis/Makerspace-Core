package website

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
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

// jpegWithExif puts an EXIF block with an orientation and a recognizable secret behind the start marker.
func jpegWithExif(t *testing.T, orientation uint16) []byte {
	t.Helper()
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, image.NewRGBA(image.Rect(0, 0, 40, 20)), nil); err != nil {
		t.Fatal(err)
	}
	tiff := []byte{'M', 'M', 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, byte(orientation), 0, 0, 0, 0, 0, 0}
	payload := append([]byte("Exif\x00\x00"), tiff...)
	payload = append(payload, []byte("GPS-SECRET")...)
	segment := binary.BigEndian.AppendUint16([]byte{0xff, 0xe1}, uint16(len(payload)+2))
	segment = append(segment, payload...)
	data := append([]byte{0xff, 0xd8}, segment...)
	return append(data, encoded.Bytes()[2:]...)
}

func TestStripMetadataJPEGKeepsOnlyOrientation(t *testing.T) {
	withTrailer := append(jpegWithExif(t, 6), []byte("TRAILING-SECRET")...)
	stripped, orientation, err := stripMetadata("image/jpeg", withTrailer)
	if err != nil || orientation != 6 {
		t.Fatalf("orientation = %d, %v", orientation, err)
	}
	if bytes.Contains(stripped, []byte("SECRET")) {
		t.Error("metadata survived")
	}
	if _, err := jpeg.Decode(bytes.NewReader(stripped)); err != nil {
		t.Errorf("the image no longer decodes: %v", err)
	}
	if _, again, err := stripMetadata("image/jpeg", stripped); err != nil || again != 6 {
		t.Errorf("the orientation is lost: %d, %v", again, err)
	}
}

func TestStripMetadataPNG(t *testing.T) {
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	body := append([]byte("tEXt"), []byte("Author\x00SECRET")...)
	chunk := binary.BigEndian.AppendUint32(nil, uint32(len(body)-4))
	chunk = append(chunk, body...)
	chunk = binary.BigEndian.AppendUint32(chunk, crc32.ChecksumIEEE(body))
	const headerEnd = 8 + 25 // signature and IHDR
	data := append(append(append([]byte{}, encoded.Bytes()[:headerEnd]...), chunk...), encoded.Bytes()[headerEnd:]...)
	stripped, _, err := stripMetadata("image/png", data)
	if err != nil || bytes.Contains(stripped, []byte("SECRET")) {
		t.Fatalf("metadata survived or error: %v", err)
	}
	if _, err := png.Decode(bytes.NewReader(stripped)); err != nil {
		t.Errorf("the image no longer decodes: %v", err)
	}
}

func TestStripMetadataWebP(t *testing.T) {
	riffChunk := func(name, body string) []byte {
		chunk := binary.LittleEndian.AppendUint32([]byte(name), uint32(len(body)))
		chunk = append(chunk, body...)
		if len(body)%2 == 1 {
			chunk = append(chunk, 0)
		}
		return chunk
	}
	content := append([]byte("WEBP"), riffChunk("VP8X", "\x0c\x00\x00\x00\x03\x00\x00\x03\x00\x00")...)
	content = append(content, riffChunk("VP8 ", "pixels")...)
	content = append(content, riffChunk("EXIF", "SECRET1")...)
	content = append(content, riffChunk("XMP ", "SECRET2")...)
	data := append(binary.LittleEndian.AppendUint32([]byte("RIFF"), uint32(len(content))), content...)
	stripped, _, err := stripMetadata("image/webp", data)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(stripped, []byte("SECRET")) || !bytes.Contains(stripped, []byte("pixels")) {
		t.Errorf("stripped = %q", stripped)
	}
	if size := binary.LittleEndian.Uint32(stripped[4:8]); int(size) != len(stripped)-8 {
		t.Errorf("RIFF size %d for %d bytes", size, len(stripped))
	}
}

func TestStripMetadataSurvivesBrokenFiles(t *testing.T) {
	whole := jpegWithExif(t, 3)
	for _, contentType := range []string{"image/jpeg", "image/png", "image/webp"} {
		for length := 0; length < 120; length++ {
			_, _, _ = stripMetadata(contentType, whole[:length]) // must not panic
		}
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
