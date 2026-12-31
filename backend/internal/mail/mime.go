package mail

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"mime"
	"mime/quotedprintable"
	netmail "net/mail"
	"regexp"
	"strings"
)

// contentID is what an inline image may be called; the HTML part refers to it as cid:<id>.
var contentID = regexp.MustCompile(`^[a-z0-9_.-]+@[a-z0-9.-]+$`)

var inlineImageTypes = map[string]bool{"image/png": true, "image/jpeg": true}

// renderMIME builds the RFC 5322 message. The plain-text part is always present. An HTML body makes
// it multipart/alternative; attachments wrap everything in multipart/mixed.
func renderMIME(fromName, fromAddress string, message Message) (string, error) {
	if parsed, err := netmail.ParseAddress(message.To); err != nil || parsed.Address != message.To ||
		hasHeaderBreak(message.Subject) {
		return "", fmt.Errorf("invalid mail message")
	}
	for _, cc := range message.Cc {
		if parsed, err := netmail.ParseAddress(cc); err != nil || parsed.Address != cc {
			return "", fmt.Errorf("invalid mail message")
		}
	}
	if message.ReplyTo != "" {
		if parsed, err := netmail.ParseAddress(message.ReplyTo); err != nil || parsed.Address != message.ReplyTo {
			return "", fmt.Errorf("invalid mail message")
		}
	}
	for _, attachment := range message.Attachments {
		if attachment.Name == "" || strings.ContainsAny(attachment.Name, "\r\n\"\\") ||
			hasHeaderBreak(attachment.ContentType) {
			return "", fmt.Errorf("invalid mail attachment")
		}
		if _, _, err := mime.ParseMediaType(attachment.ContentType); err != nil {
			return "", fmt.Errorf("invalid mail attachment")
		}
	}
	for _, image := range message.Inline {
		if !contentID.MatchString(image.ID) || !inlineImageTypes[image.ContentType] {
			return "", fmt.Errorf("invalid inline mail image")
		}
	}
	from := (&netmail.Address{Name: fromName, Address: fromAddress}).String()
	to := (&netmail.Address{Address: message.To}).String()
	var out bytes.Buffer
	header := func(name, value string) { out.WriteString(name + ": " + value + "\r\n") }
	header("From", from)
	header("To", to)
	if len(message.Cc) > 0 {
		copies := make([]string, len(message.Cc))
		for i, cc := range message.Cc {
			copies[i] = (&netmail.Address{Address: cc}).String()
		}
		header("Cc", strings.Join(copies, ", "))
	}
	if message.ReplyTo != "" {
		header("Reply-To", (&netmail.Address{Address: message.ReplyTo}).String())
	}
	header("Subject", mime.QEncoding.Encode("utf-8", message.Subject))
	header("MIME-Version", "1.0")

	hasHTML := message.HTML != ""
	switch {
	case len(message.Attachments) > 0:
		mixed, err := boundary()
		if err != nil {
			return "", err
		}
		header("Content-Type", `multipart/mixed; boundary="`+mixed+`"`)
		out.WriteString("\r\n--" + mixed + "\r\n")
		if err := writeBody(&out, message, hasHTML); err != nil {
			return "", err
		}
		for _, attachment := range message.Attachments {
			out.WriteString("--" + mixed + "\r\n")
			out.WriteString("Content-Type: " + attachment.ContentType + "; name=\"" + encodeFilename(attachment.Name) + "\"\r\n")
			out.WriteString("Content-Transfer-Encoding: base64\r\n")
			out.WriteString("Content-Disposition: attachment; filename=\"" + encodeFilename(attachment.Name) + "\"\r\n\r\n")
			writeBase64(&out, attachment.Data)
		}
		out.WriteString("--" + mixed + "--\r\n")
	default:
		if err := writeBody(&out, message, hasHTML); err != nil {
			return "", err
		}
	}
	return out.String(), nil
}

// writeBody writes the content headers and body: a single text/plain part, or a multipart/alternative.
// When it is nested in multipart/mixed, the caller has already written the boundary line.
func writeBody(out *bytes.Buffer, message Message, hasHTML bool) error {
	if !hasHTML {
		out.WriteString("Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n")
		return writeQP(out, message.Text)
	}
	alt, err := boundary()
	if err != nil {
		return err
	}
	out.WriteString(`Content-Type: multipart/alternative; boundary="` + alt + "\"\r\n\r\n")
	out.WriteString("--" + alt + "\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n")
	if err := writeQP(out, message.Text); err != nil {
		return err
	}
	out.WriteString("\r\n--" + alt + "\r\n")
	if err := writeHTML(out, message); err != nil {
		return err
	}
	out.WriteString("\r\n--" + alt + "--\r\n")
	return nil
}

// writeHTML writes the HTML part. Pictures it shows make it a multipart/related with the pictures behind it, so mail
// programs show them in the text, not as attachments, and load nothing from a server.
func writeHTML(out *bytes.Buffer, message Message) error {
	const html = "Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n"
	if len(message.Inline) == 0 {
		out.WriteString(html)
		return writeQP(out, message.HTML)
	}
	related, err := boundary()
	if err != nil {
		return err
	}
	out.WriteString(`Content-Type: multipart/related; type="text/html"; boundary="` + related + "\"\r\n\r\n")
	out.WriteString("--" + related + "\r\n" + html)
	if err := writeQP(out, message.HTML); err != nil {
		return err
	}
	out.WriteString("\r\n")
	for _, image := range message.Inline {
		out.WriteString("--" + related + "\r\n")
		out.WriteString("Content-Type: " + image.ContentType + "\r\n")
		out.WriteString("Content-Transfer-Encoding: base64\r\n")
		out.WriteString("Content-ID: <" + image.ID + ">\r\n")
		out.WriteString("Content-Disposition: inline\r\n\r\n")
		writeBase64(out, image.Data)
	}
	out.WriteString("--" + related + "--\r\n")
	return nil
}

func writeQP(out *bytes.Buffer, text string) error {
	normalized := strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\n", "\r\n")
	writer := quotedprintable.NewWriter(out)
	writer.Binary = false
	if _, err := writer.Write([]byte(normalized)); err != nil {
		return err
	}
	return writer.Close()
}

func writeBase64(out *bytes.Buffer, data []byte) {
	encoded := base64.StdEncoding.EncodeToString(data)
	for len(encoded) > 76 {
		out.WriteString(encoded[:76] + "\r\n")
		encoded = encoded[76:]
	}
	out.WriteString(encoded + "\r\n")
}

func encodeFilename(name string) string { return mime.QEncoding.Encode("utf-8", name) }

func boundary() (string, error) {
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		return "", err
	}
	return "=_makerspace_" + hex.EncodeToString(random), nil
}
