package inbox

import (
	"net/url"
	"strings"
	"unicode"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
)

// CleanLink accepts an application-relative path or an https URL of another site. A path must start
// with a single "/" and may not contain a backslash, whitespace or control characters (browsers treat
// "/\" like "//"). An external link must be https with a host and without credentials; a bare host
// such as "www.example.org/page" is completed to https, because people paste links that way. http
// and every other scheme are refused, so a notification never points at an insecure or non-web target.
func CleanLink(value *string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	link := strings.TrimSpace(*value)
	if link == "" {
		return nil, nil
	}
	invalid := apperror.Invalid(
		"The link must be a path inside the application that starts with a single \"/\" or an https:// address.",
	)
	for _, r := range link {
		if r == '\\' || unicode.IsSpace(r) || unicode.IsControl(r) {
			return nil, invalid
		}
	}
	if strings.HasPrefix(link, "/") {
		if len(link) > MaxLinkLength || strings.HasPrefix(link, "//") {
			return nil, invalid
		}
		parsed, err := url.Parse(link)
		if err != nil || parsed.Scheme != "" || parsed.Host != "" || parsed.User != nil {
			return nil, invalid
		}
		return &link, nil
	}
	if !strings.Contains(link, "://") && looksLikeHost(link) {
		link = "https://" + link
	}
	parsed, err := url.Parse(link)
	if err != nil || len(link) > MaxLinkLength || parsed.Scheme != "https" || parsed.User != nil ||
		parsed.Hostname() == "" || !strings.Contains(parsed.Hostname(), ".") || strings.Contains(link, "@") {
		return nil, invalid
	}
	return &link, nil
}

// looksLikeHost says whether a scheme-less link starts with a dotted host name, like "www.example.org/x".
func looksLikeHost(link string) bool {
	host, _, _ := strings.Cut(link, "/")
	host, _, _ = strings.Cut(host, "?")
	host, _, _ = strings.Cut(host, "#")
	if port := strings.LastIndex(host, ":"); port >= 0 {
		host = host[:port]
	}
	if host == "" || !strings.Contains(host, ".") || strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") {
		return false
	}
	for _, r := range host {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '-' && r != '.' {
			return false
		}
	}
	return true
}

// uuidTexts converts identifiers for the text-array parameters of the queries (pgx cannot encode a
// slice of uuid.UUID directly).
func uuidTexts(values []uuid.UUID) []string {
	texts := make([]string, 0, len(values))
	for _, value := range values {
		texts = append(texts, value.String())
	}
	return texts
}
