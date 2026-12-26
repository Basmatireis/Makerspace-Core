package imagemeta

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
)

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

func TestStripJPEGKeepsOnlyOrientation(t *testing.T) {
	withTrailer := append(jpegWithExif(t, 6), []byte("TRAILING-SECRET")...)
	stripped, orientation, err := Strip("image/jpeg", withTrailer)
	if err != nil || orientation != 6 {
		t.Fatalf("orientation = %d, %v", orientation, err)
	}
	if bytes.Contains(stripped, []byte("SECRET")) {
		t.Error("metadata survived")
	}
	if _, err := jpeg.Decode(bytes.NewReader(stripped)); err != nil {
		t.Errorf("the image no longer decodes: %v", err)
	}
	if _, again, err := Strip("image/jpeg", stripped); err != nil || again != 6 {
		t.Errorf("the orientation is lost: %d, %v", again, err)
	}
}

func TestStripPNG(t *testing.T) {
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
	stripped, _, err := Strip("image/png", data)
	if err != nil || bytes.Contains(stripped, []byte("SECRET")) {
		t.Fatalf("metadata survived or error: %v", err)
	}
	if _, err := png.Decode(bytes.NewReader(stripped)); err != nil {
		t.Errorf("the image no longer decodes: %v", err)
	}
}

func TestStripWebP(t *testing.T) {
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
	stripped, _, err := Strip("image/webp", data)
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

func TestStripSurvivesBrokenFiles(t *testing.T) {
	whole := jpegWithExif(t, 3)
	for _, contentType := range []string{"image/jpeg", "image/png", "image/webp"} {
		for length := 0; length < 120; length++ {
			_, _, _ = Strip(contentType, whole[:length]) // must not panic
		}
	}
}
