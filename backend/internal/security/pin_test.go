package security

import (
	"bytes"
	"testing"
)

func TestKioskStaffPINDigestBindsPINAndPepper(t *testing.T) {
	pepper := []byte("test-pin-pepper-that-is-long-enough")
	digest, err := KioskStaffPINDigest(pepper, "123456")
	if err != nil {
		t.Fatal(err)
	}
	same, _ := KioskStaffPINDigest(pepper, "123456")
	other, _ := KioskStaffPINDigest(pepper, "654321")
	otherPepper, _ := KioskStaffPINDigest([]byte("another-pepper-that-is-long-enough"), "123456")
	if len(digest) != 32 || !bytes.Equal(digest, same) || bytes.Equal(digest, other) || bytes.Equal(digest, otherPepper) {
		t.Fatal("staff PIN digest did not bind both PIN and pepper deterministically")
	}
	for _, invalid := range []string{"12345", "1234567890123", "12345a", "１２３４５６"} {
		if ValidatePIN(invalid) == nil {
			t.Fatalf("invalid PIN %q was accepted", invalid)
		}
		if _, err := KioskStaffPINDigest(pepper, invalid); err == nil {
			t.Fatalf("invalid PIN %q got a digest", invalid)
		}
	}
}
