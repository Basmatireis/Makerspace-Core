package events

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
)

func cleanRequired(value, field string, max int) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" || utf8.RuneCountInString(value) > max {
		return "", apperror.Invalid(fmt.Sprintf("%s is required and limited to %d characters", field, max))
	}
	return value, nil
}

func cleanOptional(value *string, max int) (*string, error) {
	if value == nil {
		return nil, nil
	}
	clean := strings.TrimSpace(*value)
	if clean == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(clean) > max {
		return nil, apperror.Invalid(fmt.Sprintf("value is limited to %d characters", max))
	}
	return &clean, nil
}

// cleanEnglish is cleanOptional for the English version of a public text, which needs the German one.
func cleanEnglish(value, german *string, field string, max int) (*string, error) {
	clean, err := cleanOptional(value, max)
	if err == nil && clean != nil && german == nil {
		err = apperror.Invalid(field + "En needs the German text")
	}
	return clean, err
}

// normalizeEmailContact cleans an optional e-mail address of a helper; nil when none is given.
func normalizeEmailContact(email *string) (display, normalized *string, err error) {
	if email == nil || strings.TrimSpace(*email) == "" {
		return nil, nil, nil
	}
	cleanDisplay, cleanNormalized, emailErr := security.NormalizeEmail(*email)
	if emailErr != nil {
		return nil, nil, apperror.Invalid("email is invalid")
	}
	return &cleanDisplay, &cleanNormalized, nil
}

// requiredEmailContact is normalizeEmailContact for helpers without an account, who must give an address.
func requiredEmailContact(email *string) (display, normalized *string, err error) {
	display, normalized, err = normalizeEmailContact(email)
	if err == nil && normalized == nil {
		err = apperror.Invalid("email is required")
	}
	return display, normalized, err
}

func validateInterval(startsAt, endsAt time.Time) error {
	if startsAt.IsZero() || endsAt.IsZero() || !endsAt.After(startsAt) {
		return apperror.Invalid("endsAt must be after startsAt")
	}
	return nil
}

func validateVersion(version int64) error {
	if version < 1 {
		return apperror.Invalid("expectedVersion must be positive")
	}
	return nil
}

func signupUnavailable() error {
	return apperror.New(http.StatusConflict, "signup_unavailable", "Signup is unavailable")
}

// eventReadOnly reports a change to a completed or cancelled event outside its tasks and files.
func eventReadOnly() error {
	return apperror.New(http.StatusConflict, "event_read_only", "Event is read-only")
}

func lockKeys(values ...*string) []int64 {
	keys := make([]int64, 0, len(values))
	seen := map[int64]struct{}{}
	for _, value := range values {
		if value == nil {
			continue
		}
		digest := sha256.Sum256([]byte(*value))
		key := int64(binary.BigEndian.Uint64(digest[:8]))
		if _, ok := seen[key]; !ok {
			seen[key] = struct{}{}
			keys = append(keys, key)
		}
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i] < keys[j] })
	return keys
}

var eventColorPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// validateEventColor accepts #rrggbb in any case and stores it lower-case (see the events_color_check constraint).
func validateEventColor(color *string) (*string, error) {
	if color == nil {
		return nil, nil
	}
	value := strings.ToLower(strings.TrimSpace(*color))
	if !eventColorPattern.MatchString(value) {
		return nil, apperror.Invalid("color must be #rrggbb")
	}
	return &value, nil
}

// eventColors are the colours of events without a chosen one. The app derives them the same way (accentOf in
// frontend/src/features/events/home/model.ts), so an event looks the same everywhere.
var eventColors = [...]string{
	"#6929c4", "#1192e8", "#005d5d", "#9f1853", "#198038", "#002d9c", "#ee538b", "#b28600", "#fa4d56",
}

// displayColor is the event's chosen colour, else one derived from its ID.
func displayColor(id uuid.UUID, color *string) string {
	if color != nil {
		return *color
	}
	var hash uint32
	for _, char := range []byte(id.String()) {
		hash = hash*31 + uint32(char)
	}
	return eventColors[hash%uint32(len(eventColors))]
}
