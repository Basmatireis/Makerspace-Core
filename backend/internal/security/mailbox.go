package security

import (
	"errors"
	"strings"

	"golang.org/x/net/idna"
)

// NormalizeMailboxEmail is NormalizeEmail for an address that must be able to receive mail on the internet: besides
// being well-formed it needs a dotted domain whose top-level label has at least two letters, so "name@host" or
// "name@example.1" are refused. Internationalized domains are accepted when they convert to their ASCII (punycode)
// form. The kiosk uses it before mailing codes, especially to addresses without an account.
func NormalizeMailboxEmail(raw string) (display, normalized string, err error) {
	display, normalized, err = NormalizeEmail(raw)
	if err != nil {
		return "", "", err
	}
	if _, err := MailDomainASCII(normalized); err != nil {
		return "", "", err
	}
	return display, normalized, nil
}

// MailDomain returns the part after the last "@" of a normalized address.
func MailDomain(normalized string) string {
	at := strings.LastIndexByte(normalized, '@')
	if at < 0 {
		return ""
	}
	return normalized[at+1:]
}

// MailDomainASCII returns the domain of a normalized address in the ASCII form DNS looks up (punycode for an
// internationalized domain), refusing a domain that does not convert or is not a dotted name with a top-level label
// of at least two letters.
func MailDomainASCII(normalized string) (string, error) {
	domain, err := idna.Lookup.ToASCII(MailDomain(normalized))
	if err != nil || !mailboxDomainValid(domain) {
		return "", errors.New("email domain is invalid")
	}
	return domain, nil
}

func mailboxDomainValid(domain string) bool {
	labels := strings.Split(domain, ".")
	if len(labels) < 2 {
		return false
	}
	for _, label := range labels {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, r := range label {
			if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-' {
				return false
			}
		}
	}
	// The top-level label is letters only, or the xn-- form of an internationalized one.
	tld := labels[len(labels)-1]
	if strings.HasPrefix(tld, "xn--") {
		return true
	}
	if len(tld) < 2 {
		return false
	}
	for _, r := range tld {
		if r < 'a' || r > 'z' {
			return false
		}
	}
	return true
}
