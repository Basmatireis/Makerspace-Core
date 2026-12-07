package printerconnectors

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// The printers of a kiosk's unlocked staff area ("Machines & spools"): every printer with filament slots, what Core
// has mounted in each slot, what the printer reports for the tray, and whether the two disagree.

// KioskLiveStatusFresh is how old a printer status may be before the kiosk treats the printer as offline and ignores
// what it last reported for its trays.
const KioskLiveStatusFresh = 5 * time.Minute

// kioskColorMismatchDistance is the RGB distance (0 to 441) above which a reported colour clearly differs from an
// article's; the app's slot views use the same threshold (COLOR_MISMATCH_THRESHOLD).
const kioskColorMismatchDistance = 80

type KioskPrinterState string

const (
	KioskPrinterPrinting KioskPrinterState = "printing"
	KioskPrinterPaused   KioskPrinterState = "paused"
	KioskPrinterIdle     KioskPrinterState = "idle"
	KioskPrinterError    KioskPrinterState = "error"
	KioskPrinterOffline  KioskPrinterState = "offline"
)

// KioskSlotCondition says whether a slot needs a hand.
type KioskSlotCondition string

const (
	// KioskSlotFine: a mounted spool the printer confirms or does not contradict (or a kept report).
	KioskSlotFine KioskSlotCondition = "fine"
	// KioskSlotOwn: the recipient's own filament.
	KioskSlotOwn KioskSlotCondition = "own"
	// KioskSlotEmpty: nothing mounted, nothing reported.
	KioskSlotEmpty KioskSlotCondition = "empty"
	// KioskSlotMismatch: the printer reports another spool's tag, an unknown tag or, without a tag, another material
	// or colour than the mounted spool.
	KioskSlotMismatch KioskSlotCondition = "mismatch"
	// KioskSlotUntagged: filament without a tag in a slot that holds nothing in Core.
	KioskSlotUntagged KioskSlotCondition = "untagged"
	// KioskSlotNewTag: an unknown tag in a slot that holds nothing in Core.
	KioskSlotNewTag KioskSlotCondition = "new_tag"
	// KioskSlotDetectedSpool: the tag of a known spool in a slot that holds nothing in Core.
	KioskSlotDetectedSpool KioskSlotCondition = "detected_spool"
)

// KioskSlotSpool is a spool as the kiosk shows it: its article without prices and what it still holds.
type KioskSlotSpool struct {
	ID                                         uuid.UUID
	DisplayID, MaterialName, MaterialTypeName  string
	Variant, Manufacturer, ColorName, ColorHex *string
	RemainingG, InitialG                       string
	materialTypeCode                           string
	active, mounted                            bool
	remaining                                  decimal.Decimal
}

// KioskOwnFilament is the recipient's own filament mounted in a slot.
type KioskOwnFilament struct {
	Label, MaterialTypeName *string
}

// KioskTrayReport is what the printer reports for the tray of a slot.
type KioskTrayReport struct {
	// Key names exactly this report: the tag, or for filament without a tag its material and colour.
	Key                              string
	Tagged                           bool
	MaterialType, SubBrand, ColorHex *string
	RemainPercent                    *int
	// Spool is the active spool that carries the tag.
	Spool      *KioskSlotSpool
	identifier *machinelogbook.NewSpoolIdentifier
}

type KioskPrinterSlot struct {
	ID                  uuid.UUID
	InputUnitName, Name string
	Condition           KioskSlotCondition
	Spool               *KioskSlotSpool
	OwnFilament         *KioskOwnFilament
	Report              *KioskTrayReport
	assignmentID        *uuid.UUID
}

type KioskPrinter struct {
	ID                                uuid.UUID
	Name                              string
	State                             KioskPrinterState
	ProgressPercent, RemainingMinutes *int
	ErrorText                         *string
	Slots                             []KioskPrinterSlot
}

// KioskFreeSpool is a spool that can be mounted in a slot.
type KioskFreeSpool struct {
	KioskSlotSpool
	// MatchesReport: material and colour match the filament without a tag the printer reports in the slot.
	MatchesReport bool
}

// KioskNewSpool registers a spool on the kiosk and mounts it in an empty slot.
type KioskNewSpool struct {
	MaterialID uuid.UUID
	// SlotID is the slot to mount the new spool in; nil registers the spool without mounting it.
	SlotID          *uuid.UUID
	NetWeightG      int
	WithDetectedTag bool
	// Replace ends what the slot holds first: the printer reports the new spool there instead.
	Replace bool
}

type kioskTray struct {
	ExternalID    string  `json:"externalId"`
	MaterialType  *string `json:"materialType"`
	SubBrand      *string `json:"subBrand"`
	ColorHex      *string `json:"colorHex"`
	RemainPercent *int    `json:"remainPercent"`
	TagUID        *string `json:"tagUid"`
	TrayUUID      *string `json:"trayUuid"`
	Empty         bool    `json:"empty"`
}

type kioskSnapshot struct {
	State string `json:"state"`
	Job   *struct {
		ProgressPercent  *int `json:"progressPercent"`
		RemainingMinutes *int `json:"remainingMinutes"`
	} `json:"job"`
	Units []struct {
		ExternalID string      `json:"externalId"`
		Trays      []kioskTray `json:"trays"`
	} `json:"units"`
	Errors []struct {
		SourceFamily string `json:"sourceFamily"`
		Code         string `json:"code"`
	} `json:"errors"`
}

// requireKioskStaff admits only the principal of an unlocked kiosk staff area holding every permission.
func requireKioskStaff(p authorization.Principal, permissions ...authorization.Permission) error {
	if !p.KioskStaff || p.Device == nil {
		return apperror.PermissionDenied
	}
	for _, permission := range permissions {
		if !p.Has(permission) {
			return apperror.PermissionDenied
		}
	}
	return nil
}

// KioskPrinters lists every machine with a printer profile and an available filament slot, by name.
func (s *Service) KioskPrinters(ctx context.Context, p authorization.Principal) ([]KioskPrinter, error) {
	if err := requireKioskStaff(p, authorization.MachinesRead, authorization.InventoryRead); err != nil {
		return nil, err
	}
	view, err := s.kioskView(ctx, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	if err = s.describeKioskErrors(ctx, view.printers, view.errors); err != nil {
		return nil, err
	}
	return view.printers, nil
}

// KioskSlotSpools lists the spools that can be mounted in a slot: active, holding filament and mounted nowhere.
// Spools of the material and colour the printer reports without a tag come first, then those of that material.
func (s *Service) KioskSlotSpools(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
) ([]KioskFreeSpool, error) {
	if err := requireKioskStaff(p, authorization.MachinesRead, authorization.InventoryRead); err != nil {
		return nil, err
	}
	view, err := s.kioskView(ctx, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	slot := view.slot(slotID)
	if slot == nil {
		return nil, apperror.NotFound
	}
	var untagged *KioskTrayReport
	if slot.Report != nil && !slot.Report.Tagged {
		untagged = slot.Report
	}
	type candidate struct {
		spool    KioskFreeSpool
		sameType bool
	}
	items := make([]candidate, 0)
	for _, spool := range view.spools {
		if !spool.active || spool.mounted || !spool.remaining.IsPositive() {
			continue
		}
		item := candidate{spool: KioskFreeSpool{KioskSlotSpool: *spool}}
		if untagged != nil {
			item.sameType = reportTypeMatches(untagged.MaterialType, spool.MaterialTypeName, spool.materialTypeCode)
			item.spool.MatchesReport = item.sameType && !colorsClearlyDiffer(spool.ColorHex, untagged.ColorHex)
		}
		items = append(items, item)
	}
	result := make([]KioskFreeSpool, 0, len(items))
	// The spools arrive ordered by display id; a stable pass per rank keeps that order inside each rank.
	for _, rank := range []func(candidate) bool{
		func(c candidate) bool { return c.spool.MatchesReport },
		func(c candidate) bool { return !c.spool.MatchesReport && c.sameType },
		func(c candidate) bool { return !c.spool.MatchesReport && !c.sameType },
	} {
		for _, item := range items {
			if rank(item) {
				result = append(result, item.spool)
			}
		}
	}
	return result, nil
}

// kioskView is everything the printer list shows, read without locks.
type kioskViewData struct {
	printers []KioskPrinter
	spools   []*KioskSlotSpool
	// errors are the first reported error of each printer in error, for describeKioskErrors.
	errors map[uuid.UUID][2]string
}

func (v kioskViewData) slot(id uuid.UUID) *KioskPrinterSlot {
	for i := range v.printers {
		for j := range v.printers[i].Slots {
			if v.printers[i].Slots[j].ID == id {
				return &v.printers[i].Slots[j]
			}
		}
	}
	return nil
}

func (s *Service) kioskView(ctx context.Context, now time.Time) (kioskViewData, error) {
	q := db.New(s.pool)
	rows, err := q.ListKioskPrinterSlots(ctx)
	if err != nil {
		return kioskViewData{}, fmt.Errorf("list kiosk printer slots: %w", err)
	}
	statuses, err := q.ListCollectingPrinterLiveStatuses(ctx)
	if err != nil {
		return kioskViewData{}, fmt.Errorf("list live statuses: %w", err)
	}
	spoolRows, err := q.ListKioskSpools(ctx)
	if err != nil {
		return kioskViewData{}, fmt.Errorf("list kiosk spools: %w", err)
	}
	view := kioskViewData{spools: make([]*KioskSlotSpool, 0, len(spoolRows)), errors: map[uuid.UUID][2]string{}}
	spools := make(map[uuid.UUID]*KioskSlotSpool, len(spoolRows))
	for _, row := range spoolRows {
		remaining, initial := numericDecimal(row.Remaining), numericDecimal(row.InitialNetWeightG)
		spool := &KioskSlotSpool{
			ID:               row.ID,
			DisplayID:        row.DisplayID,
			MaterialName:     row.MaterialName,
			MaterialTypeName: row.MaterialTypeName,
			Variant:          row.Variant,
			Manufacturer:     row.Manufacturer,
			ColorName:        row.ColorName,
			ColorHex:         row.ColorHex,
			RemainingG:       remaining.Round(6).String(),
			InitialG:         initial.Round(6).String(),
			materialTypeCode: row.MaterialTypeCode,
			active:           row.Lifecycle == "active",
			mounted:          row.Mounted,
			remaining:        remaining,
		}
		spools[row.ID] = spool
		view.spools = append(view.spools, spool)
	}

	// Only a recent status counts; an older one says nothing about what is loaded now.
	snapshots := make(map[uuid.UUID]kioskSnapshot, len(statuses))
	for _, status := range statuses {
		var snapshot kioskSnapshot
		if now.Sub(status.ReceivedAt) > KioskLiveStatusFresh || json.Unmarshal(status.Snapshot, &snapshot) != nil {
			continue
		}
		snapshots[status.MachineID] = snapshot
	}
	trays := map[slotKey]kioskTray{}
	tags, trayUUIDs := []string{}, []string{}
	for machineID, snapshot := range snapshots {
		for _, unit := range snapshot.Units {
			for _, tray := range unit.Trays {
				if tray.Empty {
					continue
				}
				tray.TagUID, tray.TrayUUID = detectedIdentity(tray.TagUID), detectedIdentity(tray.TrayUUID)
				if tray.TagUID == nil && tray.TrayUUID == nil && trimmed(tray.MaterialType) == nil {
					continue
				}
				trays[slotKey{machineID, unit.ExternalID, tray.ExternalID}] = tray
				if tray.TagUID != nil {
					tags = append(tags, strings.ToLower(*tray.TagUID))
				}
				if tray.TrayUUID != nil {
					trayUUIDs = append(trayUUIDs, strings.ToLower(*tray.TrayUUID))
				}
			}
		}
	}
	tagSpools, err := q.ListActiveSpoolsByNFCTags(ctx, tags)
	if err != nil {
		return kioskViewData{}, fmt.Errorf("list spools by nfc tag: %w", err)
	}
	byTag := make(map[string]uuid.UUID, len(tagSpools))
	for _, row := range tagSpools {
		byTag[row.TagUid] = row.SpoolID
	}
	traySpools, err := q.ListActiveSpoolsByTrayUUIDs(ctx, trayUUIDs)
	if err != nil {
		return kioskViewData{}, fmt.Errorf("list spools by tray uuid: %w", err)
	}
	byTray := make(map[string]uuid.UUID, len(traySpools))
	for _, row := range traySpools {
		byTray[row.TrayUuid] = row.SpoolID
	}

	for _, row := range rows {
		if n := len(view.printers); n == 0 || view.printers[n-1].ID != row.MachineID {
			snapshot, fresh := snapshots[row.MachineID]
			printer := kioskPrinter(row.MachineID, row.MachineName, snapshot, fresh)
			if printer.State == KioskPrinterError && len(snapshot.Errors) > 0 {
				view.errors[row.MachineID] = [2]string{snapshot.Errors[0].SourceFamily, snapshot.Errors[0].Code}
			}
			view.printers = append(view.printers, printer)
		}
		slot := KioskPrinterSlot{ID: row.SlotID, InputUnitName: row.InputUnitName, Name: row.SlotName}
		if row.AssignmentID != nil {
			slot.assignmentID = row.AssignmentID
			switch {
			case row.MountKind != nil && *row.MountKind == "customer":
				slot.OwnFilament = &KioskOwnFilament{Label: row.CustomerColorName, MaterialTypeName: row.CustomerMaterialTypeName}
			case row.SpoolID != nil:
				slot.Spool = spools[*row.SpoolID]
			}
		}
		if row.InputUnitExternalID != nil && row.SlotExternalID != nil {
			if tray, ok := trays[slotKey{row.MachineID, *row.InputUnitExternalID, *row.SlotExternalID}]; ok {
				slot.Report = trayReport(tray, spools, byTag, byTray)
			}
		}
		slot.Condition = slotCondition(slot, row.KeptReportKey)
		printer := &view.printers[len(view.printers)-1]
		printer.Slots = append(printer.Slots, slot)
	}
	return view, nil
}

// kioskPrinter reduces a printer's status to the kiosk's state line.
func kioskPrinter(id uuid.UUID, name string, snapshot kioskSnapshot, fresh bool) KioskPrinter {
	printer := KioskPrinter{ID: id, Name: name, State: KioskPrinterOffline, Slots: []KioskPrinterSlot{}}
	if !fresh {
		return printer
	}
	switch snapshot.State {
	case "printing", "preparing":
		printer.State = KioskPrinterPrinting
	case "paused":
		printer.State = KioskPrinterPaused
	case "failed":
		printer.State = KioskPrinterError
	default:
		printer.State = KioskPrinterIdle
	}
	// A printer that reports an error while it is not printing is stuck; during a print the progress matters more.
	if len(snapshot.Errors) > 0 && printer.State != KioskPrinterPrinting {
		printer.State = KioskPrinterError
	}
	if snapshot.Job != nil && (printer.State == KioskPrinterPrinting || printer.State == KioskPrinterPaused) {
		printer.ProgressPercent = boundedPointer(snapshot.Job.ProgressPercent, 0, 100)
		printer.RemainingMinutes = boundedPointer(snapshot.Job.RemainingMinutes, 0, math.MaxInt32)
	}
	if printer.State == KioskPrinterError && len(snapshot.Errors) == 0 {
		text := "The last print failed."
		printer.ErrorText = &text
	}
	return printer
}

// describeKioskErrors names the first error of each printer in error by its catalog meaning.
func (s *Service) describeKioskErrors(
	ctx context.Context,
	printers []KioskPrinter,
	errors map[uuid.UUID][2]string,
) error {
	if len(errors) == 0 {
		return nil
	}
	items := make([][2]string, 0, len(errors))
	for _, item := range errors {
		items = append(items, item)
	}
	facts, err := s.ErrorFacts(ctx, items)
	if err != nil {
		return err
	}
	for i := range printers {
		item, ok := errors[printers[i].ID]
		if !ok {
			continue
		}
		text := "Printer error " + item[1]
		if fact := facts[item[0]+":"+item[1]]; fact.Title != nil {
			text = *fact.Title + " (" + item[1] + ")"
		}
		printers[i].ErrorText = &text
	}
	return nil
}

// trayReport is what a tray reports, with the spool its tag names. The tray UUID decides first, the chip UID only when
// it names no spool, as when mounts are reconciled.
func trayReport(
	tray kioskTray,
	spools map[uuid.UUID]*KioskSlotSpool,
	byTag, byTray map[string]uuid.UUID,
) *KioskTrayReport {
	report := &KioskTrayReport{
		MaterialType:  trimmed(tray.MaterialType),
		SubBrand:      trimmed(tray.SubBrand),
		ColorHex:      reportedHex(tray.ColorHex),
		RemainPercent: boundedPointer(tray.RemainPercent, 0, 100),
	}
	switch {
	case tray.TrayUUID != nil:
		report.Tagged, report.Key = true, "tray_uuid:"+strings.ToLower(*tray.TrayUUID)
		report.identifier = &machinelogbook.NewSpoolIdentifier{
			Kind: machinelogbook.IdentifierBambuTrayUUID, Value: *tray.TrayUUID,
		}
	case tray.TagUID != nil:
		report.Tagged, report.Key = true, "tag:"+strings.ToLower(*tray.TagUID)
		report.identifier = &machinelogbook.NewSpoolIdentifier{Kind: machinelogbook.IdentifierNFC, Value: *tray.TagUID}
	default:
		color := ""
		if report.ColorHex != nil {
			color = *report.ColorHex
		}
		report.Key = "material:" + strings.ToLower(*report.MaterialType) + ":" + color
	}
	if tray.TrayUUID != nil {
		if id, ok := byTray[strings.ToLower(*tray.TrayUUID)]; ok {
			report.Spool = activeSpool(spools[id])
		}
	}
	if report.Spool == nil && tray.TagUID != nil {
		if id, ok := byTag[strings.ToLower(*tray.TagUID)]; ok {
			report.Spool = activeSpool(spools[id])
		}
	}
	return report
}

func activeSpool(spool *KioskSlotSpool) *KioskSlotSpool {
	if spool == nil || !spool.active {
		return nil
	}
	return spool
}

// slotCondition compares what Core has mounted with what the printer reports. keptKey is the report staff kept for the
// open mount.
func slotCondition(slot KioskPrinterSlot, keptKey *string) KioskSlotCondition {
	report := slot.Report
	switch {
	case slot.OwnFilament != nil:
		return KioskSlotOwn
	case slot.Spool != nil:
		if report == nil || !reportContradicts(*slot.Spool, *report) {
			return KioskSlotFine
		}
		if keptKey != nil && *keptKey == report.Key {
			return KioskSlotFine
		}
		return KioskSlotMismatch
	case slot.assignmentID != nil:
		// A mount whose spool is no longer listed (its article went to the recycle bin): nothing to compare.
		return KioskSlotFine
	case report == nil:
		return KioskSlotEmpty
	case report.Tagged && report.Spool != nil:
		return KioskSlotDetectedSpool
	case report.Tagged:
		return KioskSlotNewTag
	default:
		return KioskSlotUntagged
	}
}

// reportContradicts reports whether the printer names another spool than the mounted one: another spool's tag, an
// unknown tag, or without a tag another material or a clearly different colour.
func reportContradicts(spool KioskSlotSpool, report KioskTrayReport) bool {
	if report.Tagged {
		return report.Spool == nil || report.Spool.ID != spool.ID
	}
	return !reportTypeMatches(report.MaterialType, spool.MaterialTypeName, spool.materialTypeCode) ||
		colorsClearlyDiffer(spool.ColorHex, report.ColorHex)
}

// reportTypeMatches compares the material a printer reports ("PLA", "PETG-CF", "PLA Basic") with a material type by
// its first word: the type's name starts with it or its code is it. Nothing reported matches anything.
func reportTypeMatches(reported *string, typeName, typeCode string) bool {
	if reported == nil {
		return true
	}
	words := strings.FieldsFunc(strings.ToLower(*reported), func(r rune) bool { return r == ' ' || r == '-' })
	if len(words) == 0 {
		return true
	}
	return strings.HasPrefix(strings.ToLower(typeName), words[0]) || strings.ToLower(typeCode) == words[0]
}

// colorsClearlyDiffer reports whether two colour codes (#RRGGBB or RRGGBB) are further apart than
// kioskColorMismatchDistance. A missing or malformed code differs from nothing.
func colorsClearlyDiffer(a, b *string) bool {
	first, okA := colorChannels(a)
	second, okB := colorChannels(b)
	if !okA || !okB {
		return false
	}
	sum := 0.0
	for i := range first {
		d := float64(first[i] - second[i])
		sum += d * d
	}
	return math.Sqrt(sum) > kioskColorMismatchDistance
}

func colorChannels(value *string) ([3]int, bool) {
	if value == nil {
		return [3]int{}, false
	}
	hex := strings.TrimPrefix(strings.TrimSpace(*value), "#")
	if len(hex) != 6 {
		return [3]int{}, false
	}
	parsed, err := strconv.ParseUint(hex, 16, 32)
	if err != nil {
		return [3]int{}, false
	}
	return [3]int{int(parsed >> 16 & 0xFF), int(parsed >> 8 & 0xFF), int(parsed & 0xFF)}, true
}

// reportedHex turns the printer's RRGGBB into the #RRGGBB of articles.
func reportedHex(value *string) *string {
	if _, ok := colorChannels(value); !ok {
		return nil
	}
	hex := "#" + strings.ToUpper(strings.TrimPrefix(strings.TrimSpace(*value), "#"))
	return &hex
}

func trimmed(value *string) *string {
	if value == nil {
		return nil
	}
	text := strings.TrimSpace(*value)
	if text == "" {
		return nil
	}
	return &text
}

func boundedPointer(value *int, low, high int) *int {
	if value == nil || *value < low || *value > high {
		return nil
	}
	v := *value
	return &v
}

func numericDecimal(value pgtype.Numeric) decimal.Decimal {
	if !value.Valid {
		return decimal.Zero
	}
	return decimal.NewFromBigInt(value.Int, value.Exp)
}
