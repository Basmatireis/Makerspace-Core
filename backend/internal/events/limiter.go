package events

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"sort"
	"strings"
	"sync"
	"time"
)

const signupRateWindow = 15 * time.Minute
const maxSignupRateKeys = 10000

// maxWebsiteSignups is the limit for the website's server, which signs up all its visitors from one address.
const maxWebsiteSignups = 500

// Caller is where a signup without an account comes from.
type Caller struct {
	IP string
	// WebsiteAddress is the address of the connected website when its server calls with the key, else "". Management
	// links then lead to the website instead of the app.
	WebsiteAddress string
	// Language is that of the e-mails to the person signing up; English unless it is MailLanguageGerman.
	Language MailLanguage
}

type signupLimiter struct {
	mu       sync.Mutex
	key      []byte
	attempts map[string][]time.Time
}

func newSignupLimiter(key []byte) *signupLimiter {
	copyKey := append([]byte(nil), key...)
	return &signupLimiter{key: copyKey, attempts: map[string][]time.Time{}}
}

func (l *signupLimiter) allow(caller Caller, publicID string, contacts ...*string) bool {
	now := time.Now().UTC()
	source, sourceLimit := "ip:"+strings.TrimSpace(caller.IP), 20
	if caller.WebsiteAddress != "" {
		source, sourceLimit = "website", maxWebsiteSignups
	}
	keys := []struct {
		value string
		limit int
	}{{value: source, limit: sourceLimit}}
	values := make([]string, 0, len(contacts))
	for _, contact := range contacts {
		if contact != nil {
			values = append(values, *contact)
		}
	}
	sort.Strings(values)
	if len(values) != 0 {
		mac := hmac.New(sha256.New, l.key)
		_, _ = mac.Write([]byte(publicID + "\x00" + strings.Join(values, "\x00")))
		keys = append(keys, struct {
			value string
			limit int
		}{value: "contact:" + hex.EncodeToString(mac.Sum(nil)), limit: 5})
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	for key, list := range l.attempts {
		kept := list[:0]
		for _, at := range list {
			if now.Sub(at) < signupRateWindow {
				kept = append(kept, at)
			}
		}
		if len(kept) == 0 {
			delete(l.attempts, key)
		} else {
			l.attempts[key] = kept
		}
	}
	allowed := true
	for _, key := range keys {
		if len(l.attempts[key.value]) >= key.limit {
			allowed = false
		}
		if _, exists := l.attempts[key.value]; !exists && len(l.attempts) >= maxSignupRateKeys {
			allowed = false
		}
	}
	if allowed {
		for _, key := range keys {
			l.attempts[key.value] = append(l.attempts[key.value], now)
		}
	}
	return allowed
}
