package printerconnectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// maxReportedGrams keeps reported usage inside numeric(20, 6).
var maxReportedGrams = decimal.NewFromInt(1_000_000_000_000)

func bambuAutoDetectSpools(settings json.RawMessage) bool {
	var value struct {
		AutoDetectSpools bool `json:"autoDetectSpools"`
	}
	return json.Unmarshal(settings, &value) == nil && value.AutoDetectSpools
}

// reconcileBambuSlotObservation applies only positive, exact RFID evidence or
// a connector-confirmed empty tray. Positive evidence never displaces a manual
// assignment: a connector assignment may be moved because that history was
// established by the same class of machine evidence. A confirmed-empty tray,
// however, closes the slot's open mount whatever its source, because the
// printer has twice reported that nothing is in the tray; the unmount carries
// no account and is recorded in the connector's activity log.
func reconcileBambuSlotObservation(
	ctx context.Context,
	tx pgx.Tx,
	connectorID, assignmentID, machineID, eventID uuid.UUID,
	payload json.RawMessage,
	observedAt time.Time,
) error {
	var value struct {
		InputUnitExternalID string `json:"inputUnitExternalId"`
		SlotExternalID      string `json:"slotExternalId"`
		TagUID              string `json:"tagUid"`
		TrayUUID            string `json:"trayUuid"`
		Empty               bool   `json:"empty"`
	}
	if json.Unmarshal(payload, &value) != nil {
		return nil //nolint:nilerr // a malformed connector payload is ignored
	}
	value.InputUnitExternalID = strings.TrimSpace(value.InputUnitExternalID)
	value.SlotExternalID = strings.TrimSpace(value.SlotExternalID)
	value.TagUID = strings.TrimSpace(value.TagUID)
	value.TrayUUID = strings.TrimSpace(value.TrayUUID)
	if value.InputUnitExternalID == "" || value.SlotExternalID == "" ||
		utf8.RuneCountInString(value.TagUID) > 255 || utf8.RuneCountInString(value.TrayUUID) > 255 ||
		(value.Empty && (value.TagUID != "" || value.TrayUUID != "")) {
		return nil
	}

	q := db.New(tx)
	slotID, err := q.LockAvailableSlotByExternalIDs(ctx, db.LockAvailableSlotByExternalIDsParams{
		MachineID:           machineID,
		InputUnitExternalID: value.InputUnitExternalID,
		SlotExternalID:      value.SlotExternalID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if value.Empty {
		mount, err := q.LockOpenMountForSlot(ctx, slotID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		unmountedAt := observedAt.UTC()
		if unmountedAt.IsZero() {
			unmountedAt = time.Now().UTC()
		}
		if !unmountedAt.After(mount.MountedAt) {
			unmountedAt = mount.MountedAt.Add(time.Microsecond)
		}
		if err = q.CloseOpenMount(ctx, db.CloseOpenMountParams{UnmountedAt: unmountedAt, ID: mount.ID}); err != nil {
			return err
		}
		eventKind := string(printing.EventSlotObservation)
		return recordActivity(ctx, q, activityEntry{
			connectorID: connectorID,
			machineID:   &machineID,
			kind:        ActivitySpoolAutoUnmounted,
			resourceID:  &slotID,
			eventKind:   &eventKind,
		})
	}
	if value.TagUID == "" && value.TrayUUID == "" {
		return nil
	}

	spoolID, err := lockActiveSpoolByTag(ctx, q, value.TrayUUID, value.TagUID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	remaining, err := q.GetSpoolRemainingQuantity(ctx, spoolID)
	if err != nil {
		return err
	}
	if !remaining.Valid || !decimal.NewFromBigInt(remaining.Int, remaining.Exp).IsPositive() {
		return nil
	}

	readMount := func(mount db.LockOpenMountForSlotRow, err error) (*db.LockOpenMountForSlotRow, error) {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return &mount, err
	}
	slotMount, err := readMount(q.LockOpenMountForSlot(ctx, slotID))
	if err != nil {
		return err
	}
	if slotMount != nil && slotMount.SpoolID != nil && *slotMount.SpoolID == spoolID {
		return nil
	}
	spoolRow, err := q.LockOpenMountForSpool(ctx, &spoolID)
	spoolMount, err := readMount(db.LockOpenMountForSlotRow(spoolRow), err)
	if err != nil {
		return err
	}
	if (slotMount != nil && slotMount.Source != "connector_reconciled") ||
		(spoolMount != nil && spoolMount.Source != "connector_reconciled") {
		return nil
	}

	mountedAt := observedAt.UTC()
	if mountedAt.IsZero() {
		mountedAt = time.Now().UTC()
	}
	// Delayed telemetry must not create an assignment that overlaps the
	// histories it replaces. Advance the new mount just past any newer open
	// connector-derived mount before closing those histories.
	for _, mount := range []*db.LockOpenMountForSlotRow{slotMount, spoolMount} {
		if mount != nil && !mountedAt.After(mount.MountedAt) {
			mountedAt = mount.MountedAt.Add(time.Microsecond)
		}
	}
	closeMount := func(mount *db.LockOpenMountForSlotRow) error {
		if mount == nil {
			return nil
		}
		return q.CloseOpenMount(ctx, db.CloseOpenMountParams{UnmountedAt: mountedAt, ID: mount.ID})
	}
	if err = closeMount(slotMount); err != nil {
		return err
	}
	if spoolMount != nil && (slotMount == nil || spoolMount.ID != slotMount.ID) {
		if err = closeMount(spoolMount); err != nil {
			return err
		}
	}
	if err = q.CreateReconciledMount(ctx, db.CreateReconciledMountParams{
		ID:            ids.New(),
		SlotID:        slotID,
		SpoolID:       &spoolID,
		MountedAt:     mountedAt,
		SourceEventID: eventID,
	}); err != nil {
		return err
	}
	return recordActivity(ctx, q, activityEntry{
		connectorID: connectorID,
		machineID:   &machineID,
		kind:        ActivitySpoolAutoMounted,
		resourceID:  &slotID,
	})
}

// lockActiveSpoolByTag finds the active spool a printer tray carries and locks it. The tray UUID, which both RFID
// chips of a Bambu spool report, is looked up as a bambu_tray_uuid identifier first. Only without a tray UUID, or when
// no spool carries it, does the chip UID decide, as an nfc identifier: that keeps manually registered chips and tags
// of other printers working. It returns pgx.ErrNoRows when no active spool matches.
func lockActiveSpoolByTag(ctx context.Context, q *db.Queries, trayUUID, tagUID string) (uuid.UUID, error) {
	if trayUUID != "" {
		id, err := q.LockActiveSpoolByTrayUUID(ctx, trayUUID)
		if !errors.Is(err, pgx.ErrNoRows) {
			return id, err
		}
	}
	if tagUID == "" {
		return uuid.Nil, pgx.ErrNoRows
	}
	return q.LockActiveSpoolByNFCTag(ctx, tagUID)
}

func formatRunDisplayID(sequence int64, observedAt time.Time) string {
	return fmt.Sprintf("R-%04d-%06d", observedAt.UTC().Year(), sequence)
}

// errRunDeleted reports an observation of a run that staff deleted.
var errRunDeleted = errors.New("run deleted")

// recordObservedRun creates the recorded run on its first observation, which
// is the only moment a run display ID is allocated, or applies the next
// observation to the existing run. A run that belongs to another assignment or
// machine is reported as pgx.ErrNoRows.
func recordObservedRun(
	ctx context.Context,
	q *db.Queries,
	id, assignmentID, machineID uuid.UUID,
	vendorJobID *string,
	state RunState,
	historyComplete bool,
	observedAt time.Time,
) (db.MachineRun, error) {
	observedAt = observedAt.UTC()
	existing, err := q.GetObservedRunForUpdate(ctx, id)
	if err == nil && existing.DeletedAt.Valid {
		return existing, errRunDeleted
	}
	if errors.Is(err, pgx.ErrNoRows) {
		sequence, seqErr := q.NextPrintSequence(ctx)
		if seqErr != nil {
			return db.MachineRun{}, seqErr
		}
		row, insertErr := q.InsertObservedRun(
			ctx,
			db.InsertObservedRunParams{
				ID:              id,
				DisplayID:       formatRunDisplayID(sequence, observedAt),
				AssignmentID:    &assignmentID,
				MachineID:       machineID,
				VendorJobID:     vendorJobID,
				State:           optional.Of(string(state)),
				HistoryComplete: historyComplete,
				ObservedAt:      pgTimestamp(&observedAt),
			},
		)
		if !errors.Is(insertErr, pgx.ErrNoRows) {
			return row, insertErr
		}
		// A concurrent transaction created the run first; update it instead.
	} else if err != nil {
		return db.MachineRun{}, err
	}
	return q.UpdateObservedRun(
		ctx,
		db.UpdateObservedRunParams{
			ID:              id,
			AssignmentID:    &assignmentID,
			MachineID:       machineID,
			VendorJobID:     vendorJobID,
			State:           string(state),
			HistoryComplete: historyComplete,
			ObservedAt:      observedAt,
		},
	)
}

func timePointer(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	v := value.Time.UTC()
	return &v
}

func pgTimestamp(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: value.UTC(), Valid: true}
}

func payloadString(payload map[string]any, key string) (string, bool) {
	value, ok := payload[key].(string)
	return value, ok
}

func payloadFileName(payload map[string]any) *string {
	value, ok := payloadString(payload, "fileName")
	if !ok {
		return nil
	}
	value = strings.TrimSpace(value)
	if value == "" || utf8.RuneCountInString(value) > 255 {
		return nil
	}
	return &value
}

// payloadPlateNumber is the plate of a multi-plate 3MF the printer reported for the run.
func payloadPlateNumber(payload map[string]any) *int32 {
	value, ok := payload["plateNumber"].(float64)
	if !ok || value < 1 || value > 1000 || value != math.Trunc(value) {
		return nil
	}
	plate := int32(value)
	return &plate
}

func payloadPercent(payload map[string]any) *int16 {
	value, ok := payload["percent"].(float64)
	if !ok || math.IsNaN(value) || value < 0 || value > 100 {
		return nil
	}
	percent := int16(math.Round(value))
	return &percent
}

func payloadRemainingSeconds(payload map[string]any) *time.Duration {
	value, ok := payload["remainingSeconds"].(float64)
	if !ok || math.IsNaN(value) || value < 0 || value != math.Trunc(value) || value > 10*365*24*3600 {
		return nil
	}
	duration := time.Duration(value) * time.Second
	return &duration
}

// applyPrintFacts copies what a newly inserted event tells about the run
// onto its recorded run. Duplicate events never reach it, so replays cannot
// change the print. run is the state after the observation was recorded.
func applyPrintFacts(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	eventID uuid.UUID,
	kind printing.EventKind,
	payload json.RawMessage,
	occurredAt time.Time,
	reportRevision *int64,
) error {
	var values map[string]any
	if json.Unmarshal(payload, &values) != nil || values == nil {
		return nil //nolint:nilerr // a malformed connector payload is ignored
	}
	at := occurredAt.UTC()
	if kind == printing.EventConsumptionReport {
		return applyReportedUsage(ctx, q, run, eventID, values, at, reportRevision)
	}
	started, ended := timePointer(run.StartedAt), timePointer(run.EndedAt)
	newest := !run.LastObservedAt.Valid || !at.Before(run.LastObservedAt.Time)
	var fileName *string
	var plate *int32
	var percent *int16
	var estimatedEnd *time.Time
	switch kind {
	case printing.EventOperationalState:
		if state, _ := payloadString(values, "state"); state == "printing" && started == nil {
			started = &at
		}
		fileName = payloadFileName(values)
		plate = payloadPlateNumber(values)
	case printing.EventProgress:
		if started == nil {
			started = &at
		}
		fileName = payloadFileName(values)
		plate = payloadPlateNumber(values)
		if newest {
			percent = payloadPercent(values)
			if remaining := payloadRemainingSeconds(values); remaining != nil {
				end := at.Add(*remaining)
				estimatedEnd = &end
			}
		}
	case printing.EventTerminalOutcome:
		if ended == nil {
			ended = &at
		}
		if outcome, _ := payloadString(values, "outcome"); outcome == "completed" {
			hundred := int16(100)
			percent = &hundred
		}
	default:
		return nil
	}
	if started != nil && ended != nil && ended.Before(*started) {
		clamped := *started
		ended = &clamped
	}
	return q.UpdateObservedRunFacts(
		ctx,
		db.UpdateObservedRunFactsParams{
			ID:              run.ID,
			StartedAt:       pgTimestamp(started),
			EndedAt:         pgTimestamp(ended),
			FileName:        fileName,
			ProgressPercent: percent,
			EstimatedEndAt:  pgTimestamp(estimatedEnd),
			PlateNumber:     plate,
		},
	)
}

func applyReportedUsage(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	eventID uuid.UUID,
	values map[string]any,
	at time.Time,
	reportRevision *int64,
) error {
	if reportRevision == nil {
		return nil
	}
	if rawItems, ok := values["items"].([]any); ok {
		return applyReportedUsageItems(ctx, q, run, eventID, rawItems, at, *reportRevision)
	}
	grams, _ := payloadString(values, "quantityGrams")
	quantity, err := decimal.NewFromString(strings.TrimSpace(grams))
	if err != nil {
		return nil //nolint:nilerr // an unparseable reported quantity is ignored
	}
	quantity = quantity.Round(6)
	basis, _ := payloadString(values, "quantityBasis")
	if !quantity.IsPositive() || !quantity.LessThan(maxReportedGrams) || (basis != "estimated" && basis != "actual") {
		return nil
	}
	source, err := resolveReportedSpool(ctx, q, run, values, at)
	if err != nil {
		return err
	}
	spoolID := source.spoolID
	if _, err = q.InsertReportedUsageItem(
		ctx,
		db.InsertReportedUsageItemParams{
			ID:                   ids.New(),
			RunID:                run.ID,
			SourcePrinterEventID: eventID,
			ReportRevision:       *reportRevision,
			LineNumber:           0,
			EstimatedQuantityG:   pgNumeric(quantity),
			SpoolID:              spoolID,
			Method:               "legacy_report",
			CalculationVersion:   "legacy-v1",
			Quality:              "low",
			CustomerAssignmentID: source.customerAssignmentID,
			UnregisteredSpoolID:  source.unregisteredSpoolID,
		},
	); err != nil {
		return err
	}
	_, err = q.SetObservedRunReport(
		ctx,
		db.SetObservedRunReportParams{
			ID:             run.ID,
			QuantityG:      pgtype.Numeric{Int: quantity.Coefficient(), Exp: quantity.Exponent(), Valid: true},
			QuantityBasis:  &basis,
			SpoolID:        spoolID,
			EventID:        &eventID,
			ReportRevision: *reportRevision,
		},
	)
	return err
}

func applyReportedUsageItems(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	eventID uuid.UUID,
	rawItems []any,
	at time.Time,
	revision int64,
) error {
	if len(rawItems) == 0 || len(rawItems) > 100 {
		return nil
	}
	valid := 0
	var onlyQuantity decimal.Decimal
	var onlySpool *uuid.UUID
	for index, raw := range rawItems {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		method, _ := payloadString(item, "method")
		calculationVersion, _ := payloadString(item, "calculationVersion")
		quality, _ := payloadString(item, "quality")
		if strings.TrimSpace(method) == "" || utf8.RuneCountInString(method) > 80 ||
			strings.TrimSpace(calculationVersion) == "" ||
			utf8.RuneCountInString(calculationVersion) > 80 ||
			(quality != "high" && quality != "medium" && quality != "low" && quality != "unresolved") {
			continue
		}
		estimated, estimatedOK := optionalReportedDecimal(item, "estimatedQuantityGrams")
		planned, plannedOK := optionalReportedDecimal(item, "plannedQuantityGrams")
		length, lengthOK := optionalReportedDecimal(item, "plannedLengthMillimeters")
		if !estimatedOK || !plannedOK || !lengthOK {
			continue
		}
		segments, segmented, err := reportedSegments(ctx, q, run, item)
		if err != nil {
			return err
		}
		// A line fed by several spools is booked per segment; its own spool stays empty even if the payload
		// also names a slot, so the whole line is never booked on one spool.
		var source reportedSource
		if !segmented {
			if source, err = resolveReportedSpool(ctx, q, run, item, at); err != nil {
				return err
			}
		}
		spoolID := source.spoolID
		materialID := optionalUUID(item, "materialId")
		var extruder *int32
		if value, ok := item["extruder"].(float64); ok && value >= 0 && value == math.Trunc(value) &&
			value <= math.MaxInt32 {
			converted := int32(value)
			extruder = &converted
		}
		slicerID := boundedPayloadString(item, "slicerFilamentId", 120)
		inputUnit := boundedPayloadString(item, "inputUnitExternalId", 200)
		slot := boundedPayloadString(item, "slotExternalId", 200)
		itemID := ids.New()
		inserted, err := q.InsertReportedUsageItem(
			ctx,
			db.InsertReportedUsageItemParams{
				ID:                   itemID,
				RunID:                run.ID,
				SourcePrinterEventID: eventID,
				ReportRevision:       revision,
				LineNumber:           int32(index),
				SlicerFilamentID:     slicerID,
				Extruder:             extruder,
				InputUnitExternalID:  inputUnit,
				SlotExternalID:       slot,
				PlannedQuantityG:     pgNumericOptional(planned),
				PlannedLengthMm:      pgNumericOptional(length),
				EstimatedQuantityG:   pgNumericOptional(estimated),
				MaterialID:           materialID,
				SpoolID:              spoolID,
				Method:               method,
				CalculationVersion:   calculationVersion,
				Quality:              quality,
				CustomerAssignmentID: source.customerAssignmentID,
				UnregisteredSpoolID:  source.unregisteredSpoolID,
			},
		)
		if err != nil {
			return err
		}
		if inserted == 1 {
			if err = insertReportedSegments(ctx, q, itemID, segments); err != nil {
				return err
			}
		}
		valid++
		if estimated != nil {
			onlyQuantity = *estimated
		}
		onlySpool = spoolID
	}
	if valid == 1 && onlyQuantity.IsPositive() {
		basis := "estimated"
		_, err := q.SetObservedRunReport(
			ctx,
			db.SetObservedRunReportParams{
				ID:             run.ID,
				QuantityG:      pgNumeric(onlyQuantity),
				QuantityBasis:  &basis,
				SpoolID:        onlySpool,
				EventID:        &eventID,
				ReportRevision: revision,
			},
		)
		return err
	}
	return nil
}

func optionalReportedDecimal(values map[string]any, key string) (*decimal.Decimal, bool) {
	value, exists := values[key]
	if !exists || value == nil {
		return nil, true
	}
	text, ok := value.(string)
	if !ok {
		return nil, false
	}
	parsed, err := decimal.NewFromString(strings.TrimSpace(text))
	if err != nil || parsed.IsNegative() || !parsed.LessThan(maxReportedGrams) {
		return nil, false
	}
	parsed = parsed.Round(6)
	return &parsed, true
}

func optionalUUID(values map[string]any, key string) *uuid.UUID {
	text, ok := payloadString(values, key)
	if !ok {
		return nil
	}
	value, err := uuid.Parse(text)
	if err != nil || value.Version() != 7 {
		return nil
	}
	return &value
}

func boundedPayloadString(values map[string]any, key string, max int) *string {
	value, ok := payloadString(values, key)
	value = strings.TrimSpace(value)
	if !ok || value == "" || utf8.RuneCountInString(value) > max {
		return nil
	}
	return &value
}

func pgNumeric(value decimal.Decimal) pgtype.Numeric {
	return pgtype.Numeric{Int: value.Coefficient(), Exp: value.Exponent(), Valid: true}
}

func pgNumericOptional(value *decimal.Decimal) pgtype.Numeric {
	if value == nil {
		return pgtype.Numeric{}
	}
	return pgNumeric(*value)
}

// reportedSource is what a reported line or segment was fed from: an inventory spool, customer filament (the
// mount it came from) or, when both are nil, nothing Core can name. unregisteredSpoolID is the remembered spool of a
// tag that no spool carries.
type reportedSource struct {
	spoolID, customerAssignmentID, unregisteredSpoolID *uuid.UUID
}

// resolveReportedSpool uses only authoritative historical slot assignments and exact historical tray UUID and NFC
// identifiers. The tag of a spool outranks the mount: the printer read the spool that is really in the slot, and
// somebody only forgot to mount it. A slot that held customer filament resolves to that mount, unless the tag names a
// spool: then the evidence disagrees and stays unresolved. A tag that no spool carries is remembered as an
// unregistered spool, unless the mounted spool can be the one with the tag.
func resolveReportedSpool(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	values map[string]any,
	at time.Time,
) (reportedSource, error) {
	var slotSpool, tagSpool, slotCustomer *uuid.UUID
	matched, ambiguousSlot := false, false
	unit, unitOK := payloadString(values, "inputUnitExternalId")
	slot, slotOK := payloadString(values, "slotExternalId")
	if unitOK && slotOK && unit != "" && slot != "" && utf8.RuneCountInString(unit) <= 200 &&
		utf8.RuneCountInString(slot) <= 200 {
		mounts, err := q.ListSlotMountsAt(
			ctx,
			db.ListSlotMountsAtParams{MachineID: run.MachineID, SlotExternalID: &slot, InputUnitExternalID: &unit, At: at},
		)
		if err != nil {
			return reportedSource{}, err
		}
		ambiguousSlot = len(mounts) > 1
		if len(mounts) == 1 {
			if mounts[0].SpoolID != nil {
				slotSpool = mounts[0].SpoolID
			} else {
				slotCustomer = &mounts[0].ID
			}
		}
	}
	// The tray UUID is looked up first; the chip UID only decides when there is no tray UUID or no spool carries it.
	trayUUID, tagUID := reportedTag(values, "trayUuid"), reportedTag(values, "tagUid")
	if trayUUID != "" {
		ids, err := q.ListTrayUUIDSpoolsAt(ctx, db.ListTrayUUIDSpoolsAtParams{TrayUuid: trayUUID, At: at})
		if err != nil {
			return reportedSource{}, err
		}
		if len(ids) == 1 {
			tagSpool = &ids[0]
		}
		matched = len(ids) > 0
	}
	if !matched && tagUID != "" {
		ids, err := q.ListNFCSpoolsAt(ctx, db.ListNFCSpoolsAtParams{TagUid: tagUID, At: at})
		if err != nil {
			return reportedSource{}, err
		}
		if len(ids) == 1 {
			tagSpool = &ids[0]
		}
		matched = len(ids) > 0
	}
	if slotCustomer != nil {
		if tagSpool != nil {
			return reportedSource{}, nil
		}
		return reportedSource{customerAssignmentID: slotCustomer}, nil
	}
	if slotSpool != nil {
		if tagSpool != nil {
			return reportedSource{spoolID: tagSpool}, nil
		}
		another := false
		if !matched && (trayUUID != "" || tagUID != "") {
			var err error
			if another, err = mountedSpoolIsAnother(ctx, q, run, *slotSpool, trayUUID, tagUID, at); err != nil {
				return reportedSource{}, err
			}
		}
		if !another {
			return reportedSource{spoolID: slotSpool}, nil
		}
	}
	if matched || ambiguousSlot || (trayUUID == "" && tagUID == "") {
		return reportedSource{spoolID: tagSpool}, nil
	}
	settled, err := q.FindSettledSpoolOfRun(
		ctx,
		db.FindSettledSpoolOfRunParams{TrayUuid: trayUUID, TagUid: tagUID, RunID: run.ID},
	)
	if err == nil {
		return reportedSource{spoolID: settled.SpoolID, unregisteredSpoolID: &settled.ID}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return reportedSource{}, err
	}
	unregistered, err := trackUnregisteredSpool(ctx, q, run, trayUUID, tagUID, at)
	return reportedSource{unregisteredSpoolID: unregistered}, err
}

// reportedTag reads a reported tag identity; an oversized one counts as none.
func reportedTag(values map[string]any, key string) string {
	value, _ := payloadString(values, key)
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > maximumDetectedTagLength {
		return ""
	}
	return value
}
