// Package imagemeta removes what cameras and editors write into image files.
package imagemeta

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
)

var errImageStructure = errors.New("the image is damaged")

// Strip removes what a camera or an editor writes into a photo (place, device, author, preview), because the
// website may show the file to everybody. The pixels stay untouched. A JPEG keeps only its orientation, which is returned
// (1 when absent) since browsers turn the photo by it; colour profiles stay.
func Strip(contentType string, data []byte) ([]byte, int, error) {
	switch contentType {
	case "image/jpeg":
		return stripJPEG(data)
	case "image/png":
		clean, err := stripPNG(data)
		return clean, 1, err
	case "image/webp":
		clean, err := stripWebP(data)
		return clean, 1, err
	}
	return nil, 1, errImageStructure
}

type cleanReader struct{ *bytes.Reader }

func (cleanReader) Close() error { return nil }

// StripReader reads a stored file, closes it and returns it without metadata, with its new size.
func StripReader(contentType string, file io.ReadCloser) (io.ReadCloser, int64, error) {
	defer func() { _ = file.Close() }()
	data, err := io.ReadAll(file)
	if err != nil {
		return nil, 0, err
	}
	clean, _, err := Strip(contentType, data)
	if err != nil {
		return nil, 0, err
	}
	return cleanReader{bytes.NewReader(clean)}, int64(len(clean)), nil
}

func stripJPEG(data []byte) ([]byte, int, error) {
	if len(data) < 4 || data[0] != 0xff || data[1] != 0xd8 {
		return nil, 1, errImageStructure
	}
	orientation := 1
	var kept bytes.Buffer
	position := 2
	for {
		if position+4 > len(data) || data[position] != 0xff {
			return nil, 1, errImageStructure
		}
		marker := data[position+1]
		if marker == 0xff { // fill byte
			position++
			continue
		}
		length := int(binary.BigEndian.Uint16(data[position+2:]))
		end := position + 2 + length
		if length < 2 || end > len(data) {
			return nil, 1, errImageStructure
		}
		payload := data[position+4 : end]
		switch {
		case marker == 0xda: // start of scan: the rest is picture data
			var out bytes.Buffer
			out.Write(data[:2])
			if orientation != 1 {
				out.Write(orientationSegment(orientation))
			}
			out.Write(kept.Bytes())
			// Anything behind the end marker (a motion photo's video, for example) goes too.
			scan := data[position:]
			stop := bytes.LastIndex(scan, []byte{0xff, 0xd9})
			if first := endOfImage(scan); first >= 0 {
				stop = first
			}
			if stop < 0 {
				return nil, 1, errImageStructure
			}
			out.Write(scan[:stop+2])
			return out.Bytes(), orientation, nil
		case marker == 0xe1:
			if value := exifOrientation(payload); value != 0 {
				orientation = value
			}
		case marker == 0xe0, marker == 0xee, marker == 0xe2 && bytes.HasPrefix(payload, []byte("ICC_PROFILE\x00")),
			marker < 0xe0 || marker > 0xef && marker != 0xfe:
			kept.Write(data[position:end])
		}
		position = end
	}
}

// endOfImage finds the end marker after the scans. Inside picture data 0xff is always followed by 0x00 or a restart
// marker; between the scans of a progressive JPEG stand segments with a length, which are skipped.
func endOfImage(scan []byte) int {
	position := 0
	for position+1 < len(scan) {
		if scan[position] != 0xff {
			position++
			continue
		}
		marker := scan[position+1]
		switch {
		case marker == 0xd9:
			return position
		case marker == 0x00 || (marker >= 0xd0 && marker <= 0xd7):
			position += 2
		case marker == 0xff:
			position++
		default:
			if position+4 > len(scan) {
				return -1
			}
			position += 2 + int(binary.BigEndian.Uint16(scan[position+2:]))
		}
	}
	return -1
}

// exifOrientation reads tag 0x0112 of the first directory; 0 means there is none.
func exifOrientation(payload []byte) int {
	tiff, found := bytes.CutPrefix(payload, []byte("Exif\x00\x00"))
	if !found || len(tiff) < 8 {
		return 0
	}
	var order binary.ByteOrder = binary.LittleEndian
	if tiff[0] == 'M' {
		order = binary.BigEndian
	}
	offset := int64(order.Uint32(tiff[4:]))
	if offset+2 > int64(len(tiff)) {
		return 0
	}
	count := int64(order.Uint16(tiff[offset:]))
	for index := range count {
		entry := offset + 2 + index*12
		if entry+12 > int64(len(tiff)) {
			return 0
		}
		if order.Uint16(tiff[entry:]) == 0x0112 {
			if value := int(order.Uint16(tiff[entry+8:])); value >= 1 && value <= 8 {
				return value
			}
			return 0
		}
	}
	return 0
}

// orientationSegment is an Exif segment with the orientation and nothing else.
func orientationSegment(orientation int) []byte {
	tiff := []byte{
		'M', 'M', 0, 42, 0, 0, 0, 8, // header, directory at 8
		0, 1, // one entry
		0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, byte(orientation), 0, 0,
		0, 0, 0, 0, // no further directory
	}
	payload := append([]byte("Exif\x00\x00"), tiff...)
	segment := []byte{0xff, 0xe1, 0, 0}
	binary.BigEndian.PutUint16(segment[2:], uint16(len(payload)+2))
	return append(segment, payload...)
}

func stripPNG(data []byte) ([]byte, error) {
	const header = 8
	if len(data) < header {
		return nil, errImageStructure
	}
	var out bytes.Buffer
	out.Write(data[:header])
	for position := header; ; {
		if position+12 > len(data) {
			return nil, errImageStructure
		}
		end := int64(position) + 12 + int64(binary.BigEndian.Uint32(data[position:]))
		if end > int64(len(data)) {
			return nil, errImageStructure
		}
		kind := string(data[position+4 : position+8])
		switch kind {
		case "eXIf", "tEXt", "zTXt", "iTXt", "tIME", "caBX":
		default:
			out.Write(data[position:end])
		}
		if kind == "IEND" {
			return out.Bytes(), nil
		}
		position = int(end)
	}
}

func stripWebP(data []byte) ([]byte, error) {
	const header = 12
	if len(data) < header || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		return nil, errImageStructure
	}
	stop := min(int64(len(data)), 8+int64(binary.LittleEndian.Uint32(data[4:])))
	var out bytes.Buffer
	out.Write(data[:header])
	for position := int64(header); position+8 <= stop; {
		size := int64(binary.LittleEndian.Uint32(data[position+4:]))
		end := position + 8 + size + size%2
		if position+8+size > stop {
			return nil, errImageStructure
		}
		end = min(end, stop)
		switch string(data[position : position+4]) {
		case "EXIF", "XMP ", "C2PA":
		case "VP8X":
			chunk := bytes.Clone(data[position:end])
			if len(chunk) > 8 {
				chunk[8] &^= 0x08 | 0x04 // no Exif, no XMP
			}
			out.Write(chunk)
		default:
			out.Write(data[position:end])
		}
		position = end
	}
	clean := out.Bytes()
	binary.LittleEndian.PutUint32(clean[4:], uint32(len(clean)-8))
	return clean, nil
}
