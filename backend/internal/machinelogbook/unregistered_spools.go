package machinelogbook

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

// UnregisteredSpoolStatus says what became of a tagged spool that printed before anybody registered it.
type UnregisteredSpoolStatus string

const (
	// UnregisteredSpoolOpen waits for staff to confirm the material.
	UnregisteredSpoolOpen UnregisteredSpoolStatus = "open"
	// UnregisteredSpoolRegistered is an inventory spool now.
	UnregisteredSpoolRegistered UnregisteredSpoolStatus = "registered"
	// UnregisteredSpoolCustomer belongs to a customer; its prints are booked as customer material.
	UnregisteredSpoolCustomer UnregisteredSpoolStatus = "customer"
	// UnregisteredSpoolFormerCustomer belonged to a customer until it was registered; its earlier prints stay the
	// customer's.
	UnregisteredSpoolFormerCustomer UnregisteredSpoolStatus = "former_customer"
)

// UnregisteredSpool is a tagged spool that fed prints although no inventory spool carries its tag. What the printer
// read describes it; UsedG and Runs are the prints nothing accounts for yet.
type UnregisteredSpool struct {
	ID                                            uuid.UUID
	TrayUUID, TagUID                              *string
	MaterialType, SubBrand, ColorHex, ProductCode *string
	MachineID                                     *uuid.UUID
	MachineName                                   *string
	FirstUsedAt, LastUsedAt                       time.Time
	UsedG                                         string
	Runs                                          []UnregisteredSpoolRun
}

// UnregisteredSpoolRun is one print an unregistered spool fed.
type UnregisteredSpoolRun struct {
	ID           uuid.UUID
	DisplayID    string
	JobID        *uuid.UUID
	JobDisplayID *string
	EndedAt      *time.Time
	QuantityG    string
}

// UnregisteredSpoolReference names the unregistered spool that fed a reported line or segment.
type UnregisteredSpoolReference struct {
	ID       uuid.UUID
	Status   UnregisteredSpoolStatus
	Name     string
	ColorHex *string
}

func (r *UnregisteredSpoolReference) customerOwned() bool {
	return r != nil && r.Status.customerOwned()
}

func (s UnregisteredSpoolStatus) customerOwned() bool {
	return s == UnregisteredSpoolCustomer || s == UnregisteredSpoolFormerCustomer
}

// settled reports whether the record is closed: new prints with the tag no longer belong to it.
func (s UnregisteredSpoolStatus) settled() bool {
	return s == UnregisteredSpoolRegistered || s == UnregisteredSpoolFormerCustomer
}

// unregisteredSpoolName is what the printer calls the filament.
func unregisteredSpoolName(row machinelogbookdb.UnregisteredSpool) string {
	for _, value := range []*string{row.SubBrand, row.MaterialType} {
		if value != nil && strings.TrimSpace(*value) != "" {
			return strings.TrimSpace(*value)
		}
	}
	return "Filament with an RFID tag"
}

// ListUnregisteredSpools lists the spools that wait for staff to confirm their material, the latest used first. A
// spool whose prints staff settled by hand is left out: there is nothing left to confirm. It names machines and runs
// next to inventory data, so it needs the read permission of each.
func (s *Service) ListUnregisteredSpools(ctx context.Context, p authorization.Principal) ([]UnregisteredSpool, error) {
	for _, permission := range []authorization.Permission{
		authorization.InventoryRead, authorization.MachinesRead, authorization.MachineJobsRead,
	} {
		if err := require(p, permission); err != nil {
			return nil, err
		}
	}
	q := machinelogbookdb.New(s.pool)
	rows, err := q.ListOpenUnregisteredSpools(ctx)
	if err != nil {
		return nil, err
	}
	runs, err := q.ListOpenUnregisteredSpoolRuns(ctx, nil)
	if err != nil {
		return nil, err
	}
	bySpool := map[uuid.UUID][]machinelogbookdb.ListOpenUnregisteredSpoolRunsRow{}
	for _, run := range runs {
		bySpool[run.UnregisteredSpoolID] = append(bySpool[run.UnregisteredSpoolID], run)
	}
	items := make([]UnregisteredSpool, 0, len(rows))
	for _, row := range rows {
		if len(bySpool[row.ID]) == 0 {
			continue
		}
		item := UnregisteredSpool{
			ID:           row.ID,
			TrayUUID:     row.TrayUuid,
			TagUID:       row.TagUid,
			MaterialType: row.MaterialType,
			SubBrand:     row.SubBrand,
			ColorHex:     row.ColorHex,
			ProductCode:  row.ProductCode,
			MachineID:    row.MachineID,
			MachineName:  row.MachineName,
			FirstUsedAt:  row.FirstUsedAt.UTC(),
			LastUsedAt:   row.LastUsedAt.UTC(),
			UsedG:        sumRunQuantities(bySpool[row.ID]).String(),
		}
		for _, run := range bySpool[row.ID] {
			item.Runs = append(item.Runs, UnregisteredSpoolRun{
				ID:           run.RunID,
				DisplayID:    run.RunDisplayID,
				JobID:        run.JobID,
				JobDisplayID: run.JobDisplayID,
				EndedAt:      nullableTime(run.EndedAt),
				QuantityG:    decimalString(run.QuantityG),
			})
		}
		items = append(items, item)
	}
	return items, nil
}

func sumRunQuantities(runs []machinelogbookdb.ListOpenUnregisteredSpoolRunsRow) decimal.Decimal {
	total := decimal.Zero
	for _, run := range runs {
		total = total.Add(decimalFromNumeric(run.QuantityG))
	}
	return total
}

// earlierPrints are the locked prints of an unregistered spool; the zero value has none.
type earlierPrints struct {
	spools   []machinelogbookdb.UnregisteredSpool
	runs     []uuid.UUID
	quantity decimal.Decimal
}

// lockEarlierPrints finds the unregistered spools the identifiers belong to and locks their open runs (jobs before
// runs, like every job operation), then the tags and the spools themselves. Callers call it before they lock inventory
// rows. The lock on the tags makes a print that ends meanwhile wait until the registration is through.
func (s *Service) lockEarlierPrints(
	ctx context.Context,
	tx pgx.Tx,
	identifiers []NewSpoolIdentifier,
) (earlierPrints, error) {
	q := machinelogbookdb.New(tx)
	found, err := findUnregisteredSpools(ctx, q, identifiers)
	if err != nil {
		return earlierPrints{}, err
	}
	runs, _, err := openRunsOf(ctx, q, found)
	if err != nil {
		return earlierPrints{}, err
	}
	if err = lockRunsInOrder(ctx, tx, runs); err != nil {
		return earlierPrints{}, err
	}
	values := make([]string, 0, len(identifiers))
	for _, identifier := range identifiers {
		values = append(values, strings.ToLower(identifier.Value))
	}
	slices.Sort(values)
	for _, value := range values {
		if err = q.LockSpoolTag(ctx, value); err != nil {
			return earlierPrints{}, err
		}
	}
	after, err := findUnregisteredSpools(ctx, q, identifiers)
	if err != nil {
		return earlierPrints{}, err
	}
	if !slices.Equal(found, after) {
		return earlierPrints{}, apperror.StaleWrite
	}
	return s.lockUnregisteredSpools(ctx, tx, found, runs)
}

func findUnregisteredSpools(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	identifiers []NewSpoolIdentifier,
) ([]uuid.UUID, error) {
	var found []uuid.UUID
	for _, identifier := range identifiers {
		id, err := q.FindUnregisteredSpoolByIdentifier(
			ctx,
			machinelogbookdb.FindUnregisteredSpoolByIdentifierParams{Kind: string(identifier.Kind), Value: identifier.Value},
		)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !slices.Contains(found, id) {
			found = append(found, id)
		}
	}
	sortIDs(found)
	return found, nil
}

func lockRunsInOrder(ctx context.Context, tx pgx.Tx, runs []uuid.UUID) error {
	for _, runID := range runs {
		if _, _, err := LockRunChain(ctx, tx, runID); err != nil {
			return err
		}
	}
	return nil
}

// lockUnregisteredSpools locks the spools once their open runs are locked.
func (s *Service) lockUnregisteredSpools(
	ctx context.Context,
	tx pgx.Tx,
	found, lockedRuns []uuid.UUID,
) (earlierPrints, error) {
	q := machinelogbookdb.New(tx)
	var result earlierPrints
	for _, id := range found {
		row, err := q.GetUnregisteredSpoolForUpdate(ctx, id)
		if err != nil {
			return earlierPrints{}, noRows(err)
		}
		if UnregisteredSpoolStatus(row.Status).settled() {
			return earlierPrints{}, apperror.StaleWrite
		}
		result.spools = append(result.spools, row)
	}
	runs, quantity, err := openRunsOf(ctx, q, found)
	if err != nil {
		return earlierPrints{}, err
	}
	// A print that ended while the locks were taken is not locked; the caller tries again.
	for _, id := range runs {
		if !slices.Contains(lockedRuns, id) {
			return earlierPrints{}, apperror.StaleWrite
		}
	}
	result.runs, result.quantity = runs, quantity
	return result, nil
}

// openRunsOf returns the open runs in the order they are locked in: by job, so that two registrations that touch the
// same jobs never wait for each other.
func openRunsOf(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	unregisteredIDs []uuid.UUID,
) ([]uuid.UUID, decimal.Decimal, error) {
	var open []machinelogbookdb.ListOpenUnregisteredSpoolRunsRow
	total := decimal.Zero
	for _, id := range unregisteredIDs {
		rows, err := q.ListOpenUnregisteredSpoolRuns(ctx, &id)
		if err != nil {
			return nil, total, err
		}
		total = total.Add(sumRunQuantities(rows))
		open = append(open, rows...)
	}
	slices.SortFunc(open, func(a, b machinelogbookdb.ListOpenUnregisteredSpoolRunsRow) int {
		jobA, jobB := uuidOrNil(a.JobID), uuidOrNil(b.JobID)
		return cmp.Or(bytes.Compare(jobA[:], jobB[:]), bytes.Compare(a.RunID[:], b.RunID[:]))
	})
	runs := make([]uuid.UUID, 0, len(open))
	for _, row := range open {
		if !slices.Contains(runs, row.RunID) {
			runs = append(runs, row.RunID)
		}
	}
	return runs, total, nil
}

func uuidOrNil(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

func sortIDs(ids []uuid.UUID) {
	sort.Slice(ids, func(i, j int) bool { return bytes.Compare(ids[i][:], ids[j][:]) < 0 })
}

// bookEarlierPrints books the locked prints on the spool that is registered now and reprices their jobs. A print that
// inventory refuses (the spool holds less than it used) stays with staff, like the machine's own booking.
func (s *Service) bookEarlierPrints(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	earlier earlierPrints,
	spoolID uuid.UUID,
	requestID *uuid.UUID,
) error {
	if len(earlier.spools) == 0 {
		return nil
	}
	q := machinelogbookdb.New(tx)
	for _, row := range earlier.spools {
		id := row.ID
		if UnregisteredSpoolStatus(row.Status) == UnregisteredSpoolCustomer {
			// The prints until now stay the customer's; only later ones are the spool's.
			if err := q.SettleUnregisteredSpool(ctx, machinelogbookdb.SettleUnregisteredSpoolParams{
				ID: id, Status: string(UnregisteredSpoolFormerCustomer),
			}); err != nil {
				return err
			}
			continue
		}
		if err := q.SettleUnregisteredSpool(ctx, machinelogbookdb.SettleUnregisteredSpoolParams{
			ID: id, Status: string(UnregisteredSpoolRegistered), SpoolID: &spoolID,
		}); err != nil {
			return err
		}
		if err := q.AssignUnregisteredItemsToSpool(ctx, machinelogbookdb.AssignUnregisteredItemsToSpoolParams{
			SpoolID: &spoolID, ID: &id, RunIds: earlier.runs,
		}); err != nil {
			return err
		}
		if err := q.AssignUnregisteredSegmentsToSpool(ctx, machinelogbookdb.AssignUnregisteredSegmentsToSpoolParams{
			SpoolID: &spoolID, ID: &id, RunIds: earlier.runs,
		}); err != nil {
			return err
		}
	}
	if err := q.SetReportedSpoolOfRuns(ctx, machinelogbookdb.SetReportedSpoolOfRunsParams{
		SpoolID: &spoolID, RunIds: earlier.runs,
	}); err != nil {
		return err
	}
	return s.bookRunsOfSource(ctx, tx, p, earlier.runs, reportedUsageTarget{spoolID: &spoolID}, requestID)
}

// bookRunsOfSource books what one source fed in the locked runs, audits each run and reprices its job.
func (s *Service) bookRunsOfSource(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	runIDs []uuid.UUID,
	target reportedUsageTarget,
	requestID *uuid.UUID,
) error {
	q := machinelogbookdb.New(tx)
	for _, runID := range runIDs {
		run, err := q.GetRunForUpdate(ctx, runID)
		if err != nil {
			return noRows(err)
		}
		if run.State == nil || RunState(*run.State) == RunStateRunning {
			continue // booked with the rest of the report when the run ends
		}
		items, err := q.ListLatestReportedUsageItemsForRuns(ctx, []uuid.UUID{runID})
		if err != nil {
			return err
		}
		if len(items) == 0 {
			continue
		}
		booked, err := s.consumeItemizedReportedUsage(ctx, tx, q, p, run, items, &target, requestID)
		if err != nil {
			return err
		}
		if !booked {
			continue
		}
		if err = s.finishRunChange(
			ctx, tx, q, p, run, "machine_run.unregistered_spool_settled", []string{"usages", "inventory"}, requestID,
		); err != nil {
			return err
		}
	}
	return nil
}

// MarkUnregisteredSpoolAsCustomer says that an unregistered spool belongs to a customer: its prints, the later ones
// too, are booked as customer material, which is never charged and never touches the stock. Registering the spool
// afterwards still works and applies to later prints. It decides what jobs charge, so it also needs the right to edit
// them.
func (s *Service) MarkUnregisteredSpoolAsCustomer(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.FilamentSpoolsManage); err != nil {
		return err
	}
	if err := require(p, authorization.MachineJobsEdit); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	runs, _, err := openRunsOf(ctx, q, []uuid.UUID{id})
	if err != nil {
		return err
	}
	if err = lockRunsInOrder(ctx, tx, runs); err != nil {
		return err
	}
	prints, err := s.lockUnregisteredSpools(ctx, tx, []uuid.UUID{id}, runs)
	if err != nil {
		return err
	}
	if err = q.SettleUnregisteredSpool(ctx, machinelogbookdb.SettleUnregisteredSpoolParams{
		ID: id, Status: string(UnregisteredSpoolCustomer),
	}); err != nil {
		return err
	}
	if err = writeAudit(
		ctx, tx, p, "unregistered_spool.marked_customer", "unregistered_spool", id, requestID, []string{"status"},
	); err != nil {
		return err
	}
	if err = s.bookRunsOfSource(ctx, tx, p, prints.runs, reportedUsageTarget{customerSpoolID: &id}, requestID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// usagesOfSpool keeps the usages of one spool; nil keeps none.
func usagesOfSpool(usages []machinelogbookdb.MachineRunUsage, spoolID *uuid.UUID) []machinelogbookdb.MachineRunUsage {
	var kept []machinelogbookdb.MachineRunUsage
	for _, usage := range usages {
		if spoolID != nil && usage.SpoolID != nil && *usage.SpoolID == *spoolID {
			kept = append(kept, usage)
		}
	}
	return kept
}

// customerOwnedSpools returns the unregistered spools behind the lines and segments that belong to customers.
func customerOwnedSpools(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	items []machinelogbookdb.MachineRunReportedUsageItem,
	segments []machinelogbookdb.ListLatestReportedUsageSegmentsForRunsRow,
) (map[uuid.UUID]machinelogbookdb.UnregisteredSpool, error) {
	var found []uuid.UUID
	for _, item := range items {
		if item.UnregisteredSpoolID != nil {
			found = append(found, *item.UnregisteredSpoolID)
		}
	}
	for _, segment := range segments {
		if segment.UnregisteredSpoolID != nil {
			found = append(found, *segment.UnregisteredSpoolID)
		}
	}
	owned := map[uuid.UUID]machinelogbookdb.UnregisteredSpool{}
	if len(found) == 0 {
		return owned, nil
	}
	rows, err := q.ListUnregisteredSpoolsByIDs(ctx, found)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		if UnregisteredSpoolStatus(row.Status).customerOwned() {
			owned[row.ID] = row
		}
	}
	return owned, nil
}

// attachUnregisteredSpools describes the unregistered spools behind reported lines and segments that no spool
// accounts for.
func attachUnregisteredSpools(ctx context.Context, q *machinelogbookdb.Queries, runs []MachineRun) error {
	var found []uuid.UUID
	visit := func(apply func(spoolID, unregisteredID *uuid.UUID, reference **UnregisteredSpoolReference)) {
		for i := range runs {
			for j := range runs[i].ReportedUsageItems {
				item := &runs[i].ReportedUsageItems[j]
				apply(item.SpoolID, item.UnregisteredSpoolID, &item.Unregistered)
				for k := range item.Segments {
					segment := &item.Segments[k]
					apply(segment.SpoolID, segment.UnregisteredSpoolID, &segment.Unregistered)
				}
			}
		}
	}
	visit(func(spoolID, id *uuid.UUID, _ **UnregisteredSpoolReference) {
		if spoolID == nil && id != nil {
			found = append(found, *id)
		}
	})
	if len(found) == 0 {
		return nil
	}
	rows, err := q.ListUnregisteredSpoolsByIDs(ctx, found)
	if err != nil {
		return err
	}
	references := map[uuid.UUID]*UnregisteredSpoolReference{}
	for _, row := range rows {
		if status := UnregisteredSpoolStatus(row.Status); status != UnregisteredSpoolRegistered {
			references[row.ID] = &UnregisteredSpoolReference{
				ID: row.ID, Status: status, Name: unregisteredSpoolName(row), ColorHex: row.ColorHex,
			}
		}
	}
	visit(func(spoolID, id *uuid.UUID, reference **UnregisteredSpoolReference) {
		if spoolID == nil && id != nil {
			*reference = references[*id]
		}
	})
	return nil
}
