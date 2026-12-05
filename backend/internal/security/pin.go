package security

import (
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"io"
)

// IsPIN reports whether pin has the shape of a PIN: 6 to 12 digits.
func IsPIN(pin string) bool { return ValidatePIN(pin) == nil }

func ValidatePIN(pin string) error {
	if len(pin) < 6 || len(pin) > 12 {
		return errors.New("PIN must contain 6 to 12 digits")
	}
	for _, value := range []byte(pin) {
		if value < '0' || value > '9' {
			return errors.New("PIN must contain only digits")
		}
	}
	return nil
}

// KioskStaffPINDigest is the stored form of a staff PIN: an HMAC with the server's PIN pepper, which never reaches
// the database. A kiosk asks for the PIN alone, so the digest must be deterministic to serve as the lookup key; the
// secret pepper is what keeps a copy of the database from revealing the PINs.
func KioskStaffPINDigest(pepper []byte, pin string) ([]byte, error) {
	if err := ValidatePIN(pin); err != nil {
		return nil, err
	}
	mac := hmac.New(sha256.New, pepper)
	_, _ = io.WriteString(mac, "kiosk_staff_pin")
	_, _ = mac.Write([]byte{0})
	_, _ = io.WriteString(mac, pin)
	return mac.Sum(nil), nil
}
