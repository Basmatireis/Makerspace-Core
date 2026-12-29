package printerconnectors

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// tagEvidence is what the printer read from the tray that held a tag. It describes the filament for the person who
// registers the spool and never decides anything by itself.
type tagEvidence struct {
	materialType, subBrand, colorHex, productCode *string
}

var reportedColorPattern = regexp.MustCompile(`^[0-9A-F]{6}`)

// newTagEvidence bounds the reported values; the colour may carry an alpha channel (RRGGBBAA).
func newTagEvidence(materialType, subBrand, color, productCode string) tagEvidence {
	return tagEvidence{
		materialType: boundedEvidence(materialType, 40),
		subBrand:     boundedEvidence(subBrand, 80),
		colorHex:     boundedEvidence(reportedColorPattern.FindString(strings.ToUpper(strings.TrimSpace(color))), 6),
		productCode:  boundedEvidence(productCode, 40),
	}
}

func boundedEvidence(value string, limit int) *string {
	value = strings.TrimSpace(value)
	if value == "" || utf8.RuneCountInString(value) > limit {
		return nil
	}
	return &value
}

// trackUnregisteredSpool remembers the spool behind a tag that no spool carries, so that registering it later books
// what this run used. It returns nil when an active spool carries the tag by now: then the tag was registered after
// the print and the run stays with staff, like any other report that arrives late.
func trackUnregisteredSpool(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	trayUUID, tagUID string,
	at time.Time,
) (*uuid.UUID, error) {
	// Registering the tag takes the same locks, so either it sees this print or this print sees the spool.
	for _, value := range sortedTagValues(trayUUID, tagUID) {
		if err := q.LockSpoolTag(ctx, value); err != nil {
			return nil, err
		}
	}
	_, err := findActiveSpoolByTag(ctx, q, trayUUID, tagUID)
	if err == nil {
		return nil, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	evidence, err := findTagEvidence(ctx, q, run.MachineID, trayUUID, tagUID, at)
	if err != nil {
		return nil, err
	}
	id, err := q.LockUnregisteredSpoolByTag(ctx, db.LockUnregisteredSpoolByTagParams{TrayUuid: trayUUID, TagUid: tagUID})
	if errors.Is(err, pgx.ErrNoRows) {
		id = ids.New()
		err = q.InsertUnregisteredSpool(ctx, db.InsertUnregisteredSpoolParams{
			ID:           id,
			TrayUuid:     nonEmpty(trayUUID),
			TagUid:       nonEmpty(tagUID),
			MachineID:    &run.MachineID,
			MaterialType: evidence.materialType,
			SubBrand:     evidence.subBrand,
			ColorHex:     evidence.colorHex,
			ProductCode:  evidence.productCode,
			UsedAt:       at,
		})
		return &id, err
	}
	if err != nil {
		return nil, err
	}
	return &id, q.TouchUnregisteredSpool(ctx, db.TouchUnregisteredSpoolParams{
		ID:           id,
		TagUid:       nonEmpty(tagUID),
		MachineID:    run.MachineID,
		MaterialType: evidence.materialType,
		SubBrand:     evidence.subBrand,
		ColorHex:     evidence.colorHex,
		ProductCode:  evidence.productCode,
		UsedAt:       at,
	})
}

func sortedTagValues(trayUUID, tagUID string) []string {
	var values []string
	for _, value := range []string{strings.ToLower(trayUUID), strings.ToLower(tagUID)} {
		if value != "" {
			values = append(values, value)
		}
	}
	slices.Sort(values)
	return values
}

// findTagEvidence reads the tray that holds the tag now from the live snapshots, which know the most about it, and
// otherwise the last slot observation of the tag on the run's printer.
func findTagEvidence(
	ctx context.Context,
	q *db.Queries,
	machineID uuid.UUID,
	trayUUID, tagUID string,
	at time.Time,
) (tagEvidence, error) {
	statuses, err := q.ListEnabledPrinterLiveStatuses(ctx)
	if err != nil {
		return tagEvidence{}, err
	}
	for _, status := range statuses {
		var snapshot detectedSnapshot
		if json.Unmarshal(status.Snapshot, &snapshot) != nil {
			continue
		}
		for _, unit := range snapshot.Units {
			for _, tray := range unit.Trays {
				if tray.Empty || !sameTag(trayUUID, tagUID, text(tray.TrayUUID), text(tray.TagUID)) {
					continue
				}
				return newTagEvidence(text(tray.MaterialType), text(tray.SubBrand), text(tray.ColorHex), text(tray.ProductCode)), nil
			}
		}
	}
	payload, err := q.GetLatestTagObservation(ctx, db.GetLatestTagObservationParams{
		MachineID: machineID, At: at, TrayUuid: trayUUID, TagUid: tagUID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return tagEvidence{}, nil
	}
	if err != nil {
		return tagEvidence{}, err
	}
	var observed struct {
		TrayType    string `json:"trayType"`
		ProductName string `json:"productName"`
		Color       string `json:"color"`
	}
	if json.Unmarshal(payload, &observed) != nil {
		return tagEvidence{}, nil //nolint:nilerr // a malformed connector payload brings no evidence
	}
	return newTagEvidence(observed.TrayType, observed.ProductName, observed.Color, ""), nil
}

// sameTag compares two reported tags like spools are matched: by tray UUID, and by chip UID only without one.
func sameTag(trayUUID, tagUID, otherTrayUUID, otherTagUID string) bool {
	if trayUUID != "" {
		return strings.EqualFold(trayUUID, otherTrayUUID)
	}
	return otherTrayUUID == "" && strings.EqualFold(tagUID, otherTagUID)
}

func text(value *string) string {
	if value == nil {
		return ""
	}
	return strings.TrimSpace(*value)
}

func nonEmpty(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}
