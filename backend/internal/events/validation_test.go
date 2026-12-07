package events

import (
	"testing"
)

func TestNormalizeEmailContact(t *testing.T) {
	t.Parallel()
	blank, valid, invalid := "  ", " Helper@Example.org ", "not-an-address"
	if display, normalized, err := normalizeEmailContact(&blank); err != nil || display != nil || normalized != nil {
		t.Fatalf("blank = %v %v %v", display, normalized, err)
	}
	if _, normalized, err := normalizeEmailContact(&valid); err != nil || normalized == nil || *normalized != "helper@example.org" {
		t.Fatalf("valid = %v %v", normalized, err)
	}
	if _, _, err := normalizeEmailContact(&invalid); err == nil {
		t.Fatal("invalid address accepted")
	}
}

func TestLockKeysAreStableSortedAndDeduplicated(t *testing.T) {
	t.Parallel()
	a, b := "a@example.test", "+436601234567"
	got := lockKeys(&b, &a, &a, nil)
	if len(got) != 2 || got[0] >= got[1] {
		t.Fatalf("lockKeys returned %#v", got)
	}
}
