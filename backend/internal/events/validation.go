package events

import (
	"slices"

	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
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

// EventColors is the palette an event colour is chosen from (see the events_color_check constraint).
var EventColors = []string{"purple", "cyan", "teal", "magenta", "green", "blue", "pink", "yellow", "red"}

func validateEventColor(color *string) (*string, error) {
	if color == nil {
		return nil, nil
	}
	if !slices.Contains(EventColors, *color) {
		return nil, apperror.Invalid("color is not one of the event colours")
	}
	value := *color
	return &value, nil
}
