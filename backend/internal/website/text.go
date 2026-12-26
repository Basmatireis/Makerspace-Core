package website

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Text is a text in German and optionally English.
type Text struct {
	De string  `json:"de"`
	En *string `json:"en,omitempty"`
}

// Length limits of texts, in characters.
const (
	maxTitle       = 150
	maxShort       = 100
	maxSummary     = 500
	maxDescription = 1000
	maxBody        = 20000
	maxSlug        = 100
	maxURL         = 500
)

// cleanText trims a text and checks it; multiline allows line breaks and tabs.
func cleanText(text Text, label string, max int, multiline bool) (Text, error) {
	de, err := cleanLine(text.De, label+" (German)", max, multiline)
	if err != nil {
		return Text{}, err
	}
	if de == "" {
		return Text{}, validation("%s (German) is required", label)
	}
	result := Text{De: de}
	if text.En != nil {
		en, err := cleanLine(*text.En, label+" (English)", max, multiline)
		if err != nil {
			return Text{}, err
		}
		if en != "" {
			result.En = &en
		}
	}
	return result, nil
}

// CleanText and CleanOptionalText check a text for other modules that write for the website.
func CleanText(text Text, label string, max int, multiline bool) (Text, error) {
	return cleanText(text, label, max, multiline)
}

// CleanOptionalText returns nil for an empty text; see CleanText.
func CleanOptionalText(text *Text, label string, max int, multiline bool) (*Text, error) {
	return cleanOptionalText(text, label, max, multiline)
}

// CleanOptionalLine and CleanWebURL are the rules for credits of an image, for the media library.
func CleanOptionalLine(value *string, label string, max int) (*string, error) {
	return cleanOptionalLine(value, label, max)
}

// CleanWebURL accepts absolute https addresses only; empty is nil.
func CleanWebURL(value *string, label string) (*string, error) { return cleanWebURL(value, label) }

// EncodeOptionalText and DecodeOptionalText are how a text is stored.
func EncodeOptionalText(text *Text) []byte { return encodeOptional(text) }

// DecodeOptionalText reads a stored text; nil stays nil.
func DecodeOptionalText(raw []byte) (*Text, error) { return decodeOptional(raw) }

func cleanOptionalText(text *Text, label string, max int, multiline bool) (*Text, error) {
	if text == nil || (strings.TrimSpace(text.De) == "" && (text.En == nil || strings.TrimSpace(*text.En) == "")) {
		return nil, nil
	}
	clean, err := cleanText(*text, label, max, multiline)
	if err != nil {
		return nil, err
	}
	return &clean, nil
}

func cleanLine(value, label string, max int, multiline bool) (string, error) {
	clean := strings.TrimSpace(strings.ReplaceAll(value, "\r\n", "\n"))
	if !utf8.ValidString(clean) || utf8.RuneCountInString(clean) > max {
		return "", validation("%s is limited to %d characters", label, max)
	}
	for _, r := range clean {
		if unicode.IsControl(r) && (!multiline || (r != '\n' && r != '\t')) {
			return "", validation("%s must not contain control characters", label)
		}
	}
	return clean, nil
}

func cleanOptionalLine(value *string, label string, max int) (*string, error) {
	if value == nil {
		return nil, nil
	}
	clean, err := cleanLine(*value, label, max, false)
	if err != nil || clean == "" {
		return nil, err
	}
	return &clean, nil
}

// cleanWebURL accepts absolute https addresses only.
func cleanWebURL(value *string, label string) (*string, error) {
	clean, err := cleanOptionalLine(value, label, maxURL)
	if err != nil || clean == nil {
		return nil, err
	}
	if !isWebURL(*clean) {
		return nil, validation("%s must be an https:// address", label)
	}
	return clean, nil
}

func isWebURL(value string) bool {
	parsed, err := url.Parse(value)
	return err == nil && parsed.Scheme == "https" && parsed.Host != "" && parsed.User == nil
}

// cleanLink checks a button: label and target together. The target is an https address, a mailto address or a path of the
// website. A path never starts with two slashes (or a backslash), which browsers read as another host.
func cleanLink(label *Text, target *string) (*Text, *string, error) {
	cleanLabel, err := cleanOptionalText(label, "button text", maxShort, false)
	if err != nil {
		return nil, nil, err
	}
	link, err := cleanOptionalLine(target, "button link", maxURL)
	if err != nil {
		return nil, nil, err
	}
	if (cleanLabel == nil) != (link == nil) {
		return nil, nil, validation("a button needs both a text and a link")
	}
	if link == nil {
		return nil, nil, nil
	}
	local := strings.HasPrefix(*link, "/") && !strings.HasPrefix(*link, "//") && !strings.Contains(*link, `\`)
	mail := strings.HasPrefix(*link, "mailto:") && strings.Contains(*link, "@")
	if !local && !mail && !isWebURL(*link) {
		return nil, nil, validation("the button link must start with https://, mailto: or a single /")
	}
	return cleanLabel, link, nil
}

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func checkSlug(slug string) error {
	if len(slug) > maxSlug || !slugPattern.MatchString(slug) {
		return validation("the address must be lowercase letters, digits and single hyphens")
	}
	return nil
}

var slugLetters = strings.NewReplacer("ä", "ae", "ö", "oe", "ü", "ue", "ß", "ss", "é", "e", "è", "e", "à", "a", "á", "a")

// slugify makes an address from a title; a title without usable letters becomes the fallback.
func slugify(title, fallback string) string {
	var b strings.Builder
	hyphen := false
	for _, r := range slugLetters.Replace(strings.ToLower(title)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			if hyphen && b.Len() > 0 {
				b.WriteByte('-')
			}
			hyphen = false
			b.WriteRune(r)
			continue
		}
		hyphen = true
	}
	slug := b.String()
	// Room for the number that keeps it unique.
	if len(slug) > maxSlug-10 {
		slug = strings.TrimRight(slug[:maxSlug-10], "-")
	}
	if slug == "" {
		return fallback
	}
	return slug
}

func encode(value any) []byte {
	encoded, err := json.Marshal(value)
	if err != nil {
		panic(err) // plain strings and slices of them always encode
	}
	return encoded
}

func encodeOptional(text *Text) []byte {
	if text == nil {
		return nil
	}
	return encode(text)
}

func decode[T any](raw []byte) (T, error) {
	var value T
	err := json.Unmarshal(raw, &value)
	return value, err
}

func decodeOptional(raw []byte) (*Text, error) {
	if raw == nil {
		return nil, nil
	}
	text, err := decode[Text](raw)
	if err != nil {
		return nil, err
	}
	return &text, nil
}
