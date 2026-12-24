package notifyrules

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

// PrintPageLinkPrefix starts the application path of a run's print page, a page outside the staff shell that the
// recipient of the run's job opens after signing in.
const PrintPageLinkPrefix = "/prints/"

// PrintPageLink is the application path of a run's print page.
func PrintPageLink(runID uuid.UUID) string {
	return PrintPageLinkPrefix + runID.String()
}

// isPrintPageLink reports whether a notification's link opens a print page.
func isPrintPageLink(link string) bool {
	return strings.HasPrefix(link, PrintPageLinkPrefix)
}

// printPageAddress is the absolute address of a run's print page, as the {printPage} placeholder writes it. Without a
// configured public address it is the application path.
func (d *Dispatcher) printPageAddress(runID uuid.UUID) string {
	return d.publicBaseURL + PrintPageLink(runID)
}

// printPagePattern matches the print page addresses the dispatcher writes into texts.
func (d *Dispatcher) printPagePattern() *regexp.Regexp {
	return regexp.MustCompile(regexp.QuoteMeta(d.publicBaseURL+PrintPageLinkPrefix) +
		`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)
}

// forWebsite is the mail for somebody who signs in on the public website instead of the app: addresses of print pages
// lead there. A mail whose link opens a print page gets the address in its text, because the button of a mail always
// opens the app.
func (m mailTexts) forWebsite(d *Dispatcher, website string, action Action) (string, string, *string) {
	prefix := website + d.websitePrintPath
	appPrefix := d.publicBaseURL + PrintPageLinkPrefix
	body := d.printPagePattern().ReplaceAllStringFunc(action.Body, func(address string) string {
		return prefix + strings.TrimPrefix(address, appPrefix)
	})
	if m.link != nil && isPrintPageLink(*m.link) {
		if address := prefix + strings.TrimPrefix(*m.link, PrintPageLinkPrefix); !strings.Contains(body, address) {
			body = strings.TrimSpace(body + "\n\n" + address)
		}
	}
	if utf8.RuneCountInString(body) > MaxBodyLength {
		// Cutting the text could cut an address.
		return m.plainSubject, m.plainBody, m.plainLink
	}
	return m.plainSubject, body, m.plainLink
}

// mailWithoutPrintPage is the subject, body and link of a mail for somebody who cannot sign in with a password: a
// print page would only show them a sign-in, so its address is left out of the texts and a print page link is
// dropped. Other links stay.
func (d *Dispatcher) mailWithoutPrintPage(subject, body string, link *string) (string, string, *string) {
	pattern := d.printPagePattern()
	subject = singleLine(pattern.ReplaceAllString(subject, ""))
	body = strings.TrimSpace(pattern.ReplaceAllString(body, ""))
	if link != nil && isPrintPageLink(*link) {
		link = nil
	}
	return subject, body, link
}
