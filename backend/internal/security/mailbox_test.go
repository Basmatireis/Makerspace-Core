package security

import "testing"

func TestNormalizeMailboxEmailNeedsADottedDomainWithALetterTopLevelLabel(t *testing.T) {
	for _, valid := range []string{
		"visitor@example.at", "Visitor.Name+tag@Mail.Example.COM", "a@b.co", "x@sub-domain.example.xn--p1ai",
		"anna@müller.at",
	} {
		if _, _, err := NormalizeMailboxEmail(valid); err != nil {
			t.Errorf("%q refused: %v", valid, err)
		}
	}
	for _, invalid := range []string{
		"", "not an address", "name@host", "name@example.c", "name@example.1", "name@example.123", "name@-example.at",
		"name@example-.at", "name@example..at", "name@.example.at", "name@example.at.", "name@[192.0.2.1]",
		"name@exa_mple.at", "two@@example.at", "name@xn--a.de", "name@bü_cher.de",
	} {
		if _, _, err := NormalizeMailboxEmail(invalid); err == nil {
			t.Errorf("%q accepted", invalid)
		}
	}
	for raw, want := range map[string]string{
		"anna@bücher.de": "xn--bcher-kva.de", "anna@Example.AT": "example.at", "x@b.xn--p1ai": "b.xn--p1ai",
	} {
		_, normalized, err := NormalizeMailboxEmail(raw)
		if err != nil {
			t.Fatalf("%q refused: %v", raw, err)
		}
		if domain, err := MailDomainASCII(normalized); err != nil || domain != want {
			t.Errorf("MailDomainASCII(%q)=%q err=%v, want %q", normalized, domain, err, want)
		}
	}
	_, normalized, err := NormalizeMailboxEmail(" Visitor@Example.AT ")
	if err != nil || normalized != "visitor@example.at" || MailDomain(normalized) != "example.at" {
		t.Fatalf("normalized=%q domain=%q err=%v", normalized, MailDomain(normalized), err)
	}
}
