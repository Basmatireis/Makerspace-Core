package printing

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	printerconnectorsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printing/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"
)

type Service struct {
	pool    *pgxpool.Pool
	notices SlotNotifier
}

// SlotNotifier is told, in the transaction of a mount, that a slot holds a spool or customer filament now, which
// sorts out material without a known spool reported for it.
type SlotNotifier interface {
	FilamentSlotSorted(ctx context.Context, tx pgx.Tx, slotID uuid.UUID) error
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

// WithNotifications makes mounts end the notifications about material without a known spool in the slot.
func (s *Service) WithNotifications(notices SlotNotifier) *Service {
	s.notices = notices
	return s
}

func (s *Service) slotSorted(ctx context.Context, tx pgx.Tx, slotID uuid.UUID) error {
	if s.notices == nil {
		return nil
	}
	return s.notices.FilamentSlotSorted(ctx, tx, slotID)
}

type InputUnit struct {
	ID, MachineID      uuid.UUID
	Name               string
	Position           int
	Nozzle             *Nozzle
	NozzleIndex        int
	ExternalIdentifier *string
	Enabled            bool
	Version            int64
}
type Slot struct {
	ID, InputUnitID, MachineID uuid.UUID
	InputUnitName, Name        string
	Position                   int
	NozzleIndex                int
	ExternalIdentifier         *string
	Status                     SlotStatus
	AssignmentID, SpoolID      *uuid.UUID
	SpoolDisplayID             *string
	// MountKind is set while something is mounted: an inventory spool or customer filament, which has no spool.
	MountKind                *MountKind
	CustomerMaterialTypeID   *uuid.UUID
	CustomerMaterialTypeName *string
	CustomerColorName        *string
	MountedAt                *time.Time
	Version                  int64
}
type Profile struct {
	MachineID            uuid.UUID
	MachineName          string
	Enabled              bool
	Model                *PrinterModel
	NozzleCount          int
	InputUnits           []InputUnit
	Slots                []Slot
	Version              int64
	CreatedAt, UpdatedAt time.Time
}
type PrinterEvent struct {
	ID                     uuid.UUID
	SourceID, EventKey     string
	Kind                   EventKind
	ProtocolVersion        int
	OccurredAt, ReceivedAt time.Time
	Payload                json.RawMessage
}

type ConnectorEventInput struct {
	EventID, ConnectorID, AssignmentID, MachineID uuid.UUID
	RunID                                         *uuid.UUID
	ConfigurationVersion, Sequence                int64
	Kind                                          EventKind
	OccurredAt                                    time.Time
	ExternalPrintID                               *string
	Payload                                       json.RawMessage
	ReportRevision                                *int64
	ApplicationState                              ApplicationState
	ApplicationReason                             *string
}

func require(p authorization.Principal, permission authorization.Permission) error {
	if !p.Has(permission) {
		return apperror.PermissionDenied
	}
	return nil
}
func noRows(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	return err
}
func dbError(err error) error {
	var e *pgconn.PgError
	if errors.As(err, &e) {
		if e.Code == "23505" {
			return apperror.Conflicting("already_exists", "A conflicting resource already exists")
		}
		if e.Code == "23503" || e.Code == "23514" {
			return apperror.Conflict
		}
	}
	return err
}
func clean[T ~string](value *T) *T {
	if value == nil {
		return nil
	}
	v := T(strings.TrimSpace(string(*value)))
	if v == "" {
		return nil
	}
	return &v
}
func nullableTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	v := value.Time
	return &v
}
func fingerprint(value any) string {
	raw, _ := json.Marshal(value)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func writeAudit(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	action, resource string,
	id uuid.UUID,
	requestID *uuid.UUID,
	fields []string,
) error {
	return audit.Write(
		ctx,
		tx,
		audit.ByPrincipal(audit.Event{
			Action:        action,
			ResourceType:  resource,
			ResourceID:    &id,
			RequestID:     requestID,
			ChangedFields: fields,
		}, p),
	)
}

// accountPointer is the principal's account, or nil for a principal without one (an unlocked kiosk staff area, which
// acts as its device; the audit event names it).
func accountPointer(p authorization.Principal) *uuid.UUID {
	if p.AccountID == uuid.Nil {
		return nil
	}
	account := p.AccountID
	return &account
}

func inputUnit(row db.PrinterInputUnit) InputUnit {
	return InputUnit{
		ID:                 row.ID,
		MachineID:          row.MachineID,
		Name:               row.Name,
		Position:           int(row.Position),
		Nozzle:             optional.Convert[Nozzle](row.Nozzle),
		NozzleIndex:        int(row.NozzleIndex),
		ExternalIdentifier: row.ExternalIdentifier,
		Enabled:            row.Enabled,
		Version:            row.Version,
	}
}
func mountKind(value *string) *MountKind {
	if value == nil {
		return nil
	}
	kind := MountKind(*value)
	return &kind
}

func slotFromGet(row db.GetPrinterSlotRow) Slot {
	return Slot{
		ID:                       row.ID,
		InputUnitID:              row.InputUnitID,
		MachineID:                row.MachineID,
		InputUnitName:            row.InputUnitName,
		Name:                     row.Name,
		Position:                 int(row.Position),
		NozzleIndex:              int(row.NozzleIndex),
		ExternalIdentifier:       row.ExternalIdentifier,
		Status:                   SlotStatus(row.Status),
		AssignmentID:             row.AssignmentID,
		SpoolID:                  row.SpoolID,
		SpoolDisplayID:           row.SpoolDisplayID,
		MountKind:                mountKind(row.MountKind),
		CustomerMaterialTypeID:   row.CustomerMaterialTypeID,
		CustomerMaterialTypeName: row.CustomerMaterialTypeName,
		CustomerColorName:        row.CustomerColorName,
		MountedAt:                nullableTime(row.MountedAt),
		Version:                  row.Version,
	}
}
func slotFromList(row db.ListPrinterSlotsRow) Slot {
	return Slot{
		ID:                       row.ID,
		InputUnitID:              row.InputUnitID,
		MachineID:                row.MachineID,
		InputUnitName:            row.InputUnitName,
		Name:                     row.Name,
		Position:                 int(row.Position),
		NozzleIndex:              int(row.NozzleIndex),
		ExternalIdentifier:       row.ExternalIdentifier,
		Status:                   SlotStatus(row.Status),
		AssignmentID:             row.AssignmentID,
		SpoolID:                  row.SpoolID,
		SpoolDisplayID:           row.SpoolDisplayID,
		MountKind:                mountKind(row.MountKind),
		CustomerMaterialTypeID:   row.CustomerMaterialTypeID,
		CustomerMaterialTypeName: row.CustomerMaterialTypeName,
		CustomerColorName:        row.CustomerColorName,
		MountedAt:                nullableTime(row.MountedAt),
		Version:                  row.Version,
	}
}

func (s *Service) GetProfile(ctx context.Context, p authorization.Principal, machineID uuid.UUID) (Profile, error) {
	if err := require(p, authorization.MachinesRead); err != nil {
		return Profile{}, err
	}
	return loadProfile(ctx, db.New(s.pool), machineID)
}

func loadProfile(ctx context.Context, q *db.Queries, machineID uuid.UUID) (Profile, error) {
	row, err := q.GetPrinterProfile(ctx, machineID)
	if err != nil {
		return Profile{}, noRows(err)
	}
	units, err := q.ListPrinterInputUnits(ctx, machineID)
	if err != nil {
		return Profile{}, err
	}
	slots, err := q.ListPrinterSlots(ctx, machineID)
	if err != nil {
		return Profile{}, err
	}
	item := Profile{
		MachineID:   row.MachineID,
		MachineName: row.MachineName,
		Enabled:     row.Enabled,
		Model:       optional.Convert[PrinterModel](row.Model),
		NozzleCount: int(row.NozzleCount),
		Version:     row.Version,
		CreatedAt:   row.CreatedAt,
		UpdatedAt:   row.UpdatedAt,
		InputUnits:  make([]InputUnit, 0, len(units)),
		Slots:       make([]Slot, 0, len(slots)),
	}
	for _, u := range units {
		item.InputUnits = append(item.InputUnits, inputUnit(u))
	}
	for _, sl := range slots {
		item.Slots = append(item.Slots, slotFromList(sl))
	}
	return item, nil
}

// requireFDMPrinting answers 404 for an unknown machine and 409
// machine_not_fdm_printing when the machine's process has another integration:
// only machines of a process with the fdm_printer integration have a printer
// setup. The error code predates editable processes and stays for clients.
func requireFDMPrinting(ctx context.Context, tx pgx.Tx, machineID uuid.UUID) error {
	integration, err := db.New(tx).GetMachineProcess(ctx, machineID)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if integration != integrationFDMPrinter {
		return apperror.Conflicting(
			"machine_not_fdm_printing",
			"Only machines with the FDM printing process have a printer setup",
		)
	}
	return nil
}

func (s *Service) ConfigureProfile(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
	enabled bool,
	expected int64,
	requestID *uuid.UUID,
) (Profile, error) {
	if err := require(p, authorization.MachinesManage); err != nil {
		return Profile{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Profile{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err = requireFDMPrinting(ctx, tx, machineID); err != nil {
		return Profile{}, err
	}
	row, err := db.New(tx).
		UpsertPrinterProfile(
			ctx,
			db.UpsertPrinterProfileParams{MachineID: machineID, Enabled: enabled, ExpectedVersion: expected},
		)
	if errors.Is(err, pgx.ErrNoRows) {
		return Profile{}, apperror.StaleWrite
	}
	if err != nil {
		return Profile{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_profile.configured",
		"machine",
		machineID,
		requestID,
		[]string{"printerProfile", "enabled"},
	); err != nil {
		return Profile{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Profile{}, err
	}
	_ = row
	return s.GetProfile(ctx, p, machineID)
}

func (s *Service) CreateInputUnit(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
	name string,
	position int,
	external *string,
	requestID *uuid.UUID,
) (InputUnit, error) {
	if err := require(p, authorization.MachinesManage); err != nil {
		return InputUnit{}, err
	}
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 120 || position < 0 {
		return InputUnit{}, apperror.Invalid("invalid input unit")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InputUnit{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.GetPrinterProfile(ctx, machineID); err != nil {
		return InputUnit{}, noRows(err)
	}
	id := ids.New()
	row, err := q.CreatePrinterInputUnit(
		ctx,
		db.CreatePrinterInputUnitParams{
			ID:                 id,
			MachineID:          machineID,
			Name:               name,
			Position:           int32(position),
			ExternalIdentifier: clean(external),
		},
	)
	if err != nil {
		return InputUnit{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_input_unit.created",
		"printer_input_unit",
		id,
		requestID,
		[]string{"machineId", "name", "position"},
	); err != nil {
		return InputUnit{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InputUnit{}, err
	}
	return inputUnit(row), nil
}

func (s *Service) UpdateInputUnit(
	ctx context.Context,
	p authorization.Principal,
	inputUnitID uuid.UUID,
	name string,
	position int,
	external *string,
	enabled bool,
	expected int64,
	requestID *uuid.UUID,
) (InputUnit, error) {
	if err := require(p, authorization.MachinesManage); err != nil {
		return InputUnit{}, err
	}
	name = strings.TrimSpace(name)
	external = clean(external)
	if name == "" || len(name) > 120 || position < 0 || expected < 1 || (external != nil && len(*external) > 200) {
		return InputUnit{}, apperror.Invalid("invalid input unit")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return InputUnit{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.GetPrinterInputUnitForUpdate(ctx, inputUnitID); err != nil {
		return InputUnit{}, noRows(err)
	}
	row, err := q.UpdatePrinterInputUnit(
		ctx,
		db.UpdatePrinterInputUnitParams{
			ID:                 inputUnitID,
			Name:               name,
			Position:           int32(position),
			ExternalIdentifier: external,
			Enabled:            enabled,
			ExpectedVersion:    expected,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return InputUnit{}, apperror.StaleWrite
	}
	if err != nil {
		return InputUnit{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_input_unit.updated",
		"printer_input_unit",
		inputUnitID,
		requestID,
		[]string{"name", "position", "externalIdentifier", "enabled"},
	); err != nil {
		return InputUnit{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return InputUnit{}, err
	}
	return inputUnit(row), nil
}

func (s *Service) CreateSlot(
	ctx context.Context,
	p authorization.Principal,
	inputUnitID uuid.UUID,
	name string,
	position int,
	status SlotStatus,
	external *string,
	requestID *uuid.UUID,
) (Slot, error) {
	if err := require(p, authorization.MachinesManage); err != nil {
		return Slot{}, err
	}
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 120 || position < 0 ||
		(status != SlotAvailable && status != SlotUnavailable && status != SlotRetired) {
		return Slot{}, apperror.Invalid("invalid printer slot")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slot{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.GetPrinterInputUnitForUpdate(ctx, inputUnitID); err != nil {
		return Slot{}, noRows(err)
	}
	id := ids.New()
	if _, err = q.CreatePrinterSlot(
		ctx,
		db.CreatePrinterSlotParams{
			ID:                 id,
			InputUnitID:        inputUnitID,
			Name:               name,
			Position:           int32(position),
			ExternalIdentifier: clean(external),
			Status:             string(status),
		},
	); err != nil {
		return Slot{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_slot.created",
		"printer_slot",
		id,
		requestID,
		[]string{"inputUnitId", "name", "position", "status"},
	); err != nil {
		return Slot{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Slot{}, err
	}
	row, err := db.New(s.pool).GetPrinterSlot(ctx, id)
	return slotFromGet(row), err
}

func (s *Service) UpdateSlot(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
	name string,
	position int,
	status SlotStatus,
	external *string,
	expected int64,
	requestID *uuid.UUID,
) (Slot, error) {
	if err := require(p, authorization.MachinesManage); err != nil {
		return Slot{}, err
	}
	name = strings.TrimSpace(name)
	external = clean(external)
	if name == "" || len(name) > 120 || position < 0 || expected < 1 || (external != nil && len(*external) > 200) ||
		(status != SlotAvailable && status != SlotUnavailable && status != SlotRetired) {
		return Slot{}, apperror.Invalid("invalid printer slot")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slot{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.GetPrinterSlotForUpdate(ctx, slotID); err != nil {
		return Slot{}, noRows(err)
	}
	if _, err = q.UpdatePrinterSlot(
		ctx,
		db.UpdatePrinterSlotParams{
			ID:                 slotID,
			Name:               name,
			Position:           int32(position),
			ExternalIdentifier: external,
			Status:             string(status),
			ExpectedVersion:    expected,
		},
	); errors.Is(
		err,
		pgx.ErrNoRows,
	) {
		return Slot{}, apperror.StaleWrite
	} else if err != nil {
		return Slot{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_slot.updated",
		"printer_slot",
		slotID,
		requestID,
		[]string{"name", "position", "externalIdentifier", "status"},
	); err != nil {
		return Slot{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Slot{}, err
	}
	row, err := db.New(s.pool).GetPrinterSlot(ctx, slotID)
	return slotFromGet(row), err
}

func (s *Service) Mount(
	ctx context.Context,
	p authorization.Principal,
	slotID, spoolID uuid.UUID,
	requestID *uuid.UUID,
) (Slot, error) {
	if err := requireMount(p); err != nil {
		return Slot{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slot{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err = s.mountSpool(ctx, tx, p, slotID, spoolID, false, requestID); err != nil {
		return Slot{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Slot{}, err
	}
	row, err := db.New(s.pool).GetPrinterSlot(ctx, slotID)
	return slotFromGet(row), err
}

// MountSpoolTx mounts a spool inside the caller's transaction, like Mount (with replace, in place of what the slot
// holds); registering a spool on the kiosk composes it with creating the spool.
func (s *Service) MountSpoolTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	slotID, spoolID uuid.UUID,
	replace bool,
	requestID *uuid.UUID,
) error {
	if err := requireMount(p); err != nil {
		return err
	}
	return s.mountSpool(ctx, tx, p, slotID, spoolID, replace, requestID)
}

func requireMount(p authorization.Principal) error {
	for _, permission := range []authorization.Permission{
		authorization.PrinterSlotsAssign, authorization.MachinesRead, authorization.InventoryRead,
	} {
		if err := require(p, permission); err != nil {
			return err
		}
	}
	return nil
}

// mountSpool opens a manual mount of the spool in the slot. With replace, the slot's open mount and the spool's open
// mount in another slot end first (the printer reports the spool here); without it either is a conflict. Locks: the
// slot, the spool, then the open mounts.
func (s *Service) mountSpool(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	slotID, spoolID uuid.UUID,
	replace bool,
	requestID *uuid.UUID,
) error {
	q := db.New(tx)
	slot, err := q.GetPrinterSlotForUpdate(ctx, slotID)
	if err != nil {
		return noRows(err)
	}
	if SlotStatus(slot.Status) != SlotAvailable {
		return apperror.Conflicting("slot_unavailable", "Printer slot is not available")
	}
	// A spool can be mounted while it is active and still holds stock.
	lifecycle, err := q.LockSpoolLifecycle(ctx, spoolID)
	if err != nil {
		return noRows(err)
	}
	remaining, err := q.GetSpoolRemainingQuantity(ctx, spoolID)
	if err != nil {
		return err
	}
	if SpoolLifecycle(lifecycle) != SpoolActive || !remaining.Valid ||
		!decimal.NewFromBigInt(remaining.Int, remaining.Exp).IsPositive() {
		return apperror.Conflicting(
			"spool_unavailable",
			"Only active spools that still hold filament can be mounted",
		)
	}
	now := time.Now().UTC()
	slotMount, err := q.GetOpenAssignmentForSlot(ctx, slotID)
	switch {
	case err == nil && replace && slotMount.SpoolID != nil && *slotMount.SpoolID == spoolID:
		return nil
	case err == nil && !replace:
		return apperror.Conflicting("slot_occupied", "Unmount the current spool before mounting another")
	case err == nil:
		if err = closeAssignment(ctx, q, p, slotMount, now); err != nil {
			return err
		}
	case !errors.Is(err, pgx.ErrNoRows):
		return err
	}
	spoolMount, err := q.GetOpenAssignmentForSpool(ctx, &spoolID)
	switch {
	case err == nil && !replace:
		return apperror.Conflicting("spool_already_mounted", "Spool is already mounted")
	case err == nil:
		if err = closeAssignment(ctx, q, p, spoolMount, now); err != nil {
			return err
		}
		// The other slot loses its spool; its history records that like an unmount there.
		if err = writeAudit(
			ctx,
			tx,
			p,
			"printer_slot.spool_unmounted",
			"printer_slot",
			spoolMount.SlotID,
			requestID,
			[]string{"assignment", "spoolId"},
		); err != nil {
			return err
		}
	case !errors.Is(err, pgx.ErrNoRows):
		return err
	}
	if _, err = q.CreatePrinterSpoolAssignment(
		ctx,
		db.CreatePrinterSpoolAssignmentParams{
			ID:                 ids.New(),
			SlotID:             slotID,
			SpoolID:            &spoolID,
			MountedAt:          now,
			MountedByAccountID: accountPointer(p),
			Source:             "manual",
		},
	); err != nil {
		return dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_slot.spool_mounted",
		"printer_slot",
		slotID,
		requestID,
		[]string{"assignment", "spoolId"},
	); err != nil {
		return err
	}
	return s.slotSorted(ctx, tx, slotID)
}

// closeAssignment ends an open mount at now (just after it began when it began later, so the history stays ordered).
func closeAssignment(
	ctx context.Context,
	q *db.Queries,
	p authorization.Principal,
	assignment db.PrinterSpoolAssignment,
	now time.Time,
) error {
	unmountedAt := now
	if !unmountedAt.After(assignment.MountedAt) {
		unmountedAt = assignment.MountedAt.Add(time.Microsecond)
	}
	_, err := q.ClosePrinterSpoolAssignment(
		ctx,
		db.ClosePrinterSpoolAssignmentParams{
			UnmountedAt:          pgtype.Timestamptz{Time: unmountedAt, Valid: true},
			UnmountedByAccountID: accountPointer(p),
			ID:                   assignment.ID,
		},
	)
	return err
}

// MaxCustomerColorNameLength is the longest colour name of customer filament.
const MaxCustomerColorNameLength = 80

// MountCustomerFilament records that filament the customer brought is loaded in a slot. It is the same open mount
// as a spool (one per slot, same permission, same history) but has no inventory spool, so nothing is booked from
// stock; runs the connector records on the slot count as customer material. The material type and colour name are
// optional descriptions.
func (s *Service) MountCustomerFilament(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
	materialTypeID *uuid.UUID,
	colorName *string,
	requestID *uuid.UUID,
) (Slot, error) {
	if err := require(p, authorization.PrinterSlotsAssign); err != nil {
		return Slot{}, err
	}
	if err := require(p, authorization.MachinesRead); err != nil {
		return Slot{}, err
	}
	color := optional.Trimmed(colorName)
	if color != nil && utf8.RuneCountInString(*color) > MaxCustomerColorNameLength {
		return Slot{}, apperror.Invalid("colorName must be at most 80 characters")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slot{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	slot, err := q.GetPrinterSlotForUpdate(ctx, slotID)
	if err != nil {
		return Slot{}, noRows(err)
	}
	if SlotStatus(slot.Status) != SlotAvailable {
		return Slot{}, apperror.Conflicting("slot_unavailable", "Printer slot is not available")
	}
	if materialTypeID != nil {
		exists, existsErr := q.MaterialTypeExists(ctx, *materialTypeID)
		if existsErr != nil {
			return Slot{}, existsErr
		}
		if !exists {
			return Slot{}, apperror.Invalid("unknown material type")
		}
	}
	if _, err = q.GetOpenAssignmentForSlot(ctx, slotID); err == nil {
		return Slot{}, apperror.Conflicting("slot_occupied", "Unmount the current filament before mounting another")
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Slot{}, err
	}
	if _, err = q.CreateCustomerFilamentAssignment(
		ctx,
		db.CreateCustomerFilamentAssignmentParams{
			ID:                     ids.New(),
			SlotID:                 slotID,
			CustomerMaterialTypeID: materialTypeID,
			CustomerColorName:      color,
			MountedAt:              time.Now().UTC(),
			MountedByAccountID:     accountPointer(p),
		},
	); err != nil {
		return Slot{}, dbError(err)
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_slot.customer_filament_mounted",
		"printer_slot",
		slotID,
		requestID,
		[]string{"assignment", "materialTypeId", "colorName"},
	); err != nil {
		return Slot{}, err
	}
	if err = s.slotSorted(ctx, tx, slotID); err != nil {
		return Slot{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Slot{}, err
	}
	row, err := db.New(s.pool).GetPrinterSlot(ctx, slotID)
	return slotFromGet(row), err
}

func (s *Service) Unmount(
	ctx context.Context,
	p authorization.Principal,
	slotID uuid.UUID,
	requestID *uuid.UUID,
) (Slot, error) {
	if err := require(p, authorization.PrinterSlotsAssign); err != nil {
		return Slot{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slot{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err = q.GetPrinterSlotForUpdate(ctx, slotID); err != nil {
		return Slot{}, noRows(err)
	}
	assignment, err := q.GetOpenAssignmentForSlot(ctx, slotID)
	if err != nil {
		return Slot{}, noRows(err)
	}
	if err = closeAssignment(ctx, q, p, assignment, time.Now().UTC()); err != nil {
		return Slot{}, err
	}
	if err = writeAudit(
		ctx,
		tx,
		p,
		"printer_slot.spool_unmounted",
		"printer_slot",
		slotID,
		requestID,
		[]string{"assignment", "spoolId"},
	); err != nil {
		return Slot{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Slot{}, err
	}
	row, err := db.New(s.pool).GetPrinterSlot(ctx, slotID)
	return slotFromGet(row), err
}
func connectorEventFromRow(row printerconnectorsdb.PrinterEvent) PrinterEvent {
	return PrinterEvent{
		ID:              row.ID,
		SourceID:        row.SourceID,
		EventKey:        row.EventKey,
		ProtocolVersion: int(row.ProtocolVersion),
		Kind:            EventKind(row.Kind),
		OccurredAt:      row.OccurredAt,
		ReceivedAt:      row.ReceivedAt,
		Payload:         row.Payload,
	}
}

// IngestConnectorEvent is the transaction-aware connector boundary. The caller
// validates and locks connector ownership in the same transaction before using
// this method, so event receipt, authorization, and the connector's activity
// log entry cannot commit apart. Ingested events are not audited.
func (s *Service) IngestConnectorEvent(
	ctx context.Context,
	tx pgx.Tx,
	input ConnectorEventInput,
) (PrinterEvent, bool, error) {
	if input.EventID == uuid.Nil || input.ConnectorID == uuid.Nil || input.AssignmentID == uuid.Nil || input.MachineID == uuid.Nil ||
		input.ConfigurationVersion < 1 || input.Sequence < 1 ||
		input.OccurredAt.IsZero() ||
		len(input.Payload) == 0 ||
		len(input.Payload) > 32768 {
		return PrinterEvent{}, false, apperror.Invalid("invalid printer event")
	}
	switch input.Kind {
	case EventIdentity,
		EventConnectivity,
		EventOperationalState,
		EventProgress,
		EventSlotObservation,
		EventConsumptionReport,
		EventTerminalOutcome,
		EventPrinterError:
	default:
		return PrinterEvent{}, false, apperror.Invalid("invalid printer event kind")
	}
	var payloadObject map[string]any
	if json.Unmarshal(input.Payload, &payloadObject) != nil || payloadObject == nil {
		return PrinterEvent{}, false, apperror.Invalid("printer event payload must be a JSON object")
	}
	if input.ApplicationState != ApplicationApplied && input.ApplicationState != ApplicationReviewRequired &&
		input.ApplicationState != ApplicationRecorded {
		return PrinterEvent{}, false, apperror.Invalid("invalid printer event application state")
	}
	if input.Kind == EventConsumptionReport {
		if input.ReportRevision == nil || *input.ReportRevision < 1 {
			return PrinterEvent{}, false, apperror.Invalid("consumption reports require a positive report revision")
		}
	} else if input.ReportRevision != nil {
		return PrinterEvent{}, false, apperror.Invalid("only consumption reports may have a report revision")
	}
	sourceID := "printer-connector:" + input.AssignmentID.String()
	eventKey := input.EventID.String()
	fp := fingerprint(struct {
		EventID, AssignmentID, MachineID uuid.UUID
		RunID                            *uuid.UUID
		ConfigurationVersion, Sequence   int64
		Kind                             EventKind
		OccurredAt                       time.Time
		ExternalPrintID                  *string
		Payload                          json.RawMessage
		ReportRevision                   *int64
	}{
		input.EventID,
		input.AssignmentID,
		input.MachineID,
		input.RunID,
		input.ConfigurationVersion,
		input.Sequence,
		input.Kind,
		input.OccurredAt.UTC(),
		clean(input.ExternalPrintID),
		input.Payload,
		input.ReportRevision,
	})
	q := printerconnectorsdb.New(tx)
	if err := q.LockEventSource(ctx, sourceID+"\n"+eventKey); err != nil {
		return PrinterEvent{}, false, err
	}
	existing, err := q.GetConnectorEventByKey(
		ctx,
		printerconnectorsdb.GetConnectorEventByKeyParams{SourceID: sourceID, EventKey: eventKey},
	)
	if err == nil {
		if existing.Fingerprint != fp {
			return PrinterEvent{}, false, apperror.Conflicting(
				"printer_event_mismatch",
				"Event ID was reused with different facts",
			)
		}
		return connectorEventFromRow(existing), false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return PrinterEvent{}, false, err
	}
	bySequence, err := q.GetConnectorEventBySequence(
		ctx,
		printerconnectorsdb.GetConnectorEventBySequenceParams{
			AssignmentID:   &input.AssignmentID,
			SourceSequence: &input.Sequence,
		},
	)
	if err == nil {
		if bySequence.EventKey == eventKey && bySequence.Fingerprint == fp {
			return connectorEventFromRow(bySequence), false, nil
		}
		return PrinterEvent{}, false, apperror.Conflicting(
			"printer_event_sequence_conflict",
			"Event sequence was reused with different facts",
		)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return PrinterEvent{}, false, err
	}
	row, err := q.InsertConnectorEvent(
		ctx,
		printerconnectorsdb.InsertConnectorEventParams{
			ID:                   input.EventID,
			SourceID:             sourceID,
			EventKey:             eventKey,
			Fingerprint:          fp,
			ProtocolVersion:      1,
			MachineID:            &input.MachineID,
			Kind:                 string(input.Kind),
			OccurredAt:           input.OccurredAt.UTC(),
			SourceSequence:       &input.Sequence,
			ExternalPrintID:      clean(input.ExternalPrintID),
			Payload:              input.Payload,
			ConnectorID:          &input.ConnectorID,
			AssignmentID:         &input.AssignmentID,
			RunID:                input.RunID,
			ConfigurationVersion: &input.ConfigurationVersion,
			ApplicationState:     string(input.ApplicationState),
			ApplicationReason:    input.ApplicationReason,
			ReportRevision:       input.ReportRevision,
		},
	)
	if err != nil {
		return PrinterEvent{}, false, dbError(err)
	}
	return connectorEventFromRow(row), true, nil
}
