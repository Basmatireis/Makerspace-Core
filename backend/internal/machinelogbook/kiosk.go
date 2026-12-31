package machinelogbook

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// The unlocked staff area of a kiosk works on the jobs it created itself: it lists and reaches them for
// KioskJobWindow after their creation, and offers the unassigned recorded runs of the last KioskClaimWindow.
const (
	KioskJobWindow   = 12 * time.Hour
	KioskClaimWindow = 24 * time.Hour
	// KioskPeopleSearchMinLength is the shortest search that lists people who are not checked in.
	KioskPeopleSearchMinLength = 3
	// KioskPeopleSearchMaxLength bounds the search text.
	KioskPeopleSearchMaxLength = 100
	// KioskRunMaxMinutes is the longest manual run the kiosk enters (one week).
	KioskRunMaxMinutes = 7 * 24 * 60

	kioskPeopleSearchLimit  = 20
	kioskPeoplePresentLimit = 100
	kioskJobListLimit       = 100
	kioskClaimableRunLimit  = 50
	kioskCatalogPageSize    = 100
)

// KioskJobs is what the Jobs page of a kiosk's staff area lists.
type KioskJobs struct {
	Jobs          []MachineJob
	ClaimableRuns []KioskClaimableRun
}

// KioskClaimableRun is a recorded run without a job that the kiosk may claim.
type KioskClaimableRun struct {
	ID          uuid.UUID
	DisplayID   string
	FileName    *string
	MachineName string
	State       RunState
	StartedAt   time.Time
	EndedAt     *time.Time
	Version     int64
}

// KioskPersonPurpose is what a person is picked for on the kiosk; an operator needs an enabled account.
type KioskPersonPurpose string

const (
	KioskPersonRecipient KioskPersonPurpose = "recipient"
	KioskPersonOperator  KioskPersonPurpose = "operator"
)

// KioskPerson is a person to pick on the kiosk: the name and what tells two equal names apart there. Contact data
// never reaches the kiosk.
type KioskPerson struct {
	PersonID        uuid.UUID
	DisplayName     string
	CheckedInAt     *time.Time
	HasProfileImage bool
	// LastVisitOn is set only for somebody who shares their name, is not here and has no picture.
	LastVisitOn *time.Time
}

// KioskMachine is a machine that can receive jobs, with what it is doing now.
type KioskMachine struct {
	ID, ProcessID     uuid.UUID
	Name, ProcessName string
	Availability      MachineAvailability
}

// KioskMaterialCatalog is the material a run on one machine can use: the active articles of its process, their active
// spools and the material types for material the recipient brought.
type KioskMaterialCatalog struct {
	Materials     []Material
	Spools        []KioskSpool
	MaterialTypes []KioskMaterialType
}

type KioskSpool struct {
	ID, MaterialID               uuid.UUID
	DisplayID, RemainingQuantity string
}

type KioskMaterialType struct {
	ID         uuid.UUID
	Name, Unit string
}

// KioskUsageInput is the one material of a run entered on the kiosk: an article from stock (filament with its
// spool) or material the recipient brought.
type KioskUsageInput struct {
	Own                                 bool
	MaterialID, SpoolID, MaterialTypeID *uuid.UUID
	Label                               *string
	Quantity                            string
}

// KioskRunInput is a manual run entered on the kiosk. A nil StartsAt starts it now.
type KioskRunInput struct {
	StartsAt        *time.Time
	DurationMinutes int
	Outcome         *RunOutcome
	Usage           KioskUsageInput
}

type KioskJobInput struct {
	MachineID                           uuid.UUID
	Title                               string
	Notes                               *string
	RecipientPersonID, OperatorPersonID uuid.UUID
	Run                                 KioskRunInput
}

// KioskJobUpdate is what the kiosk may change on its job; everything else stays.
type KioskJobUpdate struct {
	Title                               string
	Notes                               *string
	RecipientPersonID, OperatorPersonID uuid.UUID
}

// kioskDeviceID is the kiosk of an unlocked kiosk staff area, or nil for every other principal.
func kioskDeviceID(p authorization.Principal) *uuid.UUID {
	if !p.KioskStaff || p.Device == nil {
		return nil
	}
	id := p.Device.ID
	return &id
}

// kioskPrincipal admits only the principal of an unlocked kiosk staff area holding the permission and returns its
// kiosk. A staff session never reaches these operations, whatever it holds.
func kioskPrincipal(p authorization.Principal, permission authorization.Permission) (uuid.UUID, error) {
	device := kioskDeviceID(p)
	if device == nil {
		return uuid.Nil, apperror.PermissionDenied
	}
	if err := require(p, permission); err != nil {
		return uuid.Nil, err
	}
	return *device, nil
}

// kioskOwns reports whether the job is one the kiosk created within the job window.
func kioskOwns(createdBy *uuid.UUID, createdAt time.Time, device uuid.UUID, now time.Time) bool {
	return createdBy != nil && *createdBy == device && !createdAt.Before(now.Add(-KioskJobWindow))
}

// requireKioskJob answers 404 for every job the kiosk may not reach, so it cannot learn of other jobs. Creator and
// creation time never change, so the check holds for the rest of the request.
func (s *Service) requireKioskJob(ctx context.Context, device, jobID uuid.UUID) error {
	scope, err := machinelogbookdb.New(s.pool).GetKioskJobScope(ctx, jobID)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	if err != nil {
		return err
	}
	if !kioskOwns(scope.CreatedByDeviceID, scope.CreatedAt, device, s.now()) {
		return apperror.NotFound
	}
	return nil
}

// kioskManualRunGuard admits only a manual run of the given job of the kiosk, checked under the locks.
func (s *Service) kioskManualRunGuard(device, jobID uuid.UUID) runGuard {
	return func(run machinelogbookdb.MachineRun, job *machinelogbookdb.MachineJob) error {
		if job == nil || job.ID != jobID || !kioskOwns(job.CreatedByDeviceID, job.CreatedAt, device, s.now()) {
			return apperror.NotFound
		}
		if RunSource(run.Source) != RunSourceManual {
			return apperror.Conflicting("kiosk_run_recorded", "Runs recorded by the machine are changed in the app")
		}
		return nil
	}
}

// KioskJobs lists the jobs the kiosk created within the job window, newest first, and the recorded runs of the
// claim window that belong to no job.
func (s *Service) KioskJobs(ctx context.Context, p authorization.Principal) (KioskJobs, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsRead)
	if err != nil {
		return KioskJobs{}, err
	}
	q := machinelogbookdb.New(s.pool)
	now := s.now().UTC()
	ids, err := q.ListKioskDeviceJobIDs(ctx, machinelogbookdb.ListKioskDeviceJobIDsParams{
		DeviceID: &device, Since: now.Add(-KioskJobWindow), PageLimit: kioskJobListLimit,
	})
	if err != nil {
		return KioskJobs{}, err
	}
	result := KioskJobs{Jobs: make([]MachineJob, 0, len(ids)), ClaimableRuns: []KioskClaimableRun{}}
	for _, id := range ids {
		job, err := s.loadJob(ctx, id)
		if err != nil {
			return KioskJobs{}, err
		}
		result.Jobs = append(result.Jobs, job)
	}
	runs, err := q.ListKioskClaimableRuns(ctx, machinelogbookdb.ListKioskClaimableRunsParams{
		Since: now.Add(-KioskClaimWindow), PageLimit: kioskClaimableRunLimit,
	})
	if err != nil {
		return KioskJobs{}, err
	}
	for _, row := range runs {
		state := RunStateUnknown
		if row.State != nil {
			state = RunState(*row.State)
		}
		item := KioskClaimableRun{
			ID:          row.ID,
			DisplayID:   row.DisplayID,
			FileName:    row.FileName,
			MachineName: row.MachineName,
			State:       state,
			StartedAt:   row.StartedAt.UTC(),
			Version:     row.Version,
		}
		if row.EndedAt.Valid {
			item.EndedAt = timePtr(row.EndedAt.Time)
		}
		result.ClaimableRuns = append(result.ClaimableRuns, item)
	}
	return result, nil
}

// KioskJob reads a job of the kiosk.
func (s *Service) KioskJob(ctx context.Context, p authorization.Principal, id uuid.UUID) (MachineJob, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsRead)
	if err != nil {
		return MachineJob{}, err
	}
	if err = s.requireKioskJob(ctx, device, id); err != nil {
		return MachineJob{}, err
	}
	return s.loadJob(ctx, id)
}

// kioskTitle requires the title the kiosk always asks for.
func kioskTitle(value string) (*string, error) {
	title, err := cleanTitle(&value)
	if err != nil {
		return nil, err
	}
	if title == nil {
		return nil, apperror.Invalid("title is required")
	}
	return title, nil
}

// kioskRunTimes turns a kiosk run into its start and end: without a start it starts now, and a start may not lie in
// the future.
func (s *Service) kioskRunTimes(input KioskRunInput) (time.Time, time.Time, error) {
	if input.DurationMinutes < 1 || input.DurationMinutes > KioskRunMaxMinutes {
		return time.Time{}, time.Time{}, apperror.Invalid("durationMinutes must be between 1 and 10080")
	}
	now := s.now().UTC()
	startsAt := now.Truncate(time.Second)
	if input.StartsAt != nil {
		startsAt = input.StartsAt.UTC()
	}
	if startsAt.After(now.Add(manualStartSkew)) {
		return time.Time{}, time.Time{}, apperror.Invalid("startsAt must not be in the future")
	}
	return startsAt, startsAt.Add(time.Duration(input.DurationMinutes) * time.Minute), nil
}

func kioskSpoolRequired() error {
	return apperror.New(
		http.StatusUnprocessableEntity,
		"kiosk_spool_required",
		"Filament from stock needs the spool it came from",
	)
}

// kioskUsage turns the kiosk's material into the usage of a manual run. Filament from stock is always booked from a
// spool on the kiosk, so the spool is required.
func (s *Service) kioskUsage(ctx context.Context, input KioskUsageInput) (UsageInput, error) {
	if input.Own {
		if input.MaterialID != nil || input.SpoolID != nil {
			return UsageInput{}, apperror.Invalid("material the recipient brought takes no article or spool")
		}
		label := input.Label
		if label != nil && strings.TrimSpace(*label) == "" {
			label = nil
		}
		if label == nil && input.MaterialTypeID == nil {
			return UsageInput{}, apperror.Invalid("material the recipient brought needs a label or a material type")
		}
		return UsageInput{
			Ownership:      OwnershipExternal,
			Label:          label,
			MaterialTypeID: input.MaterialTypeID,
			Quantity:       input.Quantity,
		}, nil
	}
	if input.MaterialID == nil || input.Label != nil || input.MaterialTypeID != nil {
		return UsageInput{}, apperror.Invalid("material from stock needs an article and takes no label or material type")
	}
	material, err := s.loadMaterial(ctx, machinelogbookdb.New(s.pool), *input.MaterialID)
	if err != nil {
		return UsageInput{}, err
	}
	if material.Kind == KindFilament && input.SpoolID == nil {
		return UsageInput{}, kioskSpoolRequired()
	}
	return UsageInput{
		MaterialID: *input.MaterialID,
		SpoolID:    input.SpoolID,
		Ownership:  OwnershipMakerspace,
		Quantity:   input.Quantity,
	}, nil
}

// kioskRun validates a kiosk run into a manual run.
func (s *Service) kioskRun(ctx context.Context, input KioskRunInput) (ManualRunInput, error) {
	startsAt, endsAt, err := s.kioskRunTimes(input)
	if err != nil {
		return ManualRunInput{}, err
	}
	usage, err := s.kioskUsage(ctx, input.Usage)
	if err != nil {
		return ManualRunInput{}, err
	}
	return ManualRunInput{
		StartsAt: startsAt,
		EndsAt:   endsAt,
		Outcome:  input.Outcome,
		Usages:   []UsageInput{usage},
	}, nil
}

// KioskCreateJob creates a job with one manual run like a manual job in the app: the material is booked at once and
// the price computed. The job remembers the kiosk; the kiosk is the audit actor.
func (s *Service) KioskCreateJob(
	ctx context.Context,
	p authorization.Principal,
	input KioskJobInput,
	requestID *uuid.UUID,
) (MachineJob, error) {
	if _, err := kioskPrincipal(p, authorization.MachineJobsCreate); err != nil {
		return MachineJob{}, err
	}
	title, err := kioskTitle(input.Title)
	if err != nil {
		return MachineJob{}, err
	}
	run, err := s.kioskRun(ctx, input.Run)
	if err != nil {
		return MachineJob{}, err
	}
	outcome := JobOutcome("")
	if run.Outcome != nil {
		outcome = JobOutcome(*run.Outcome)
	}
	return s.CreateManualJob(ctx, p, JobInput{
		MachineID:        input.MachineID,
		Title:            title,
		StartsAt:         run.StartsAt,
		EndsAt:           run.EndsAt,
		Customer:         PartyReference{Kind: PartyPerson, ID: input.RecipientPersonID},
		OperatorPersonID: input.OperatorPersonID,
		Outcome:          outcome,
		Notes:            input.Notes,
		Usages:           run.Usages,
	}, requestID)
}

// KioskUpdateJob changes title, notes, recipient and operator of a job of the kiosk; machine, outcome override,
// pricing group and signage flag stay.
func (s *Service) KioskUpdateJob(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	input KioskJobUpdate,
	requestID *uuid.UUID,
) (MachineJob, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsEdit)
	if err != nil {
		return MachineJob{}, err
	}
	if err = s.requireKioskJob(ctx, device, id); err != nil {
		return MachineJob{}, err
	}
	title, err := kioskTitle(input.Title)
	if err != nil {
		return MachineJob{}, err
	}
	current, err := machinelogbookdb.New(s.pool).GetMachineJobBase(ctx, id)
	if err != nil {
		return MachineJob{}, noRows(err)
	}
	// The kept facts are read here; UpdateJobFacts refuses the change if the job moved on since this version.
	if current.Version != expected {
		return MachineJob{}, apperror.StaleWrite
	}
	var override *RunOutcome
	if current.OutcomeOverride != nil {
		value := RunOutcome(*current.OutcomeOverride)
		override = &value
	}
	return s.UpdateJobFacts(ctx, p, id, expected, JobUpdate{
		MachineID:        current.MachineID,
		Title:            title,
		Customer:         PartyReference{Kind: PartyPerson, ID: input.RecipientPersonID},
		OperatorPersonID: input.OperatorPersonID,
		Notes:            input.Notes,
		OutcomeOverride:  override,
	}, requestID)
}

// KioskAddRun adds a manual run to a job of the kiosk.
func (s *Service) KioskAddRun(
	ctx context.Context,
	p authorization.Principal,
	jobID uuid.UUID,
	expectedJobVersion int64,
	input KioskRunInput,
	requestID *uuid.UUID,
) (MachineJob, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsEdit)
	if err != nil {
		return MachineJob{}, err
	}
	if err = s.requireKioskJob(ctx, device, jobID); err != nil {
		return MachineJob{}, err
	}
	run, err := s.kioskRun(ctx, input)
	if err != nil {
		return MachineJob{}, err
	}
	return s.AddManualRun(ctx, p, jobID, expectedJobVersion, run, requestID)
}

// KioskUpdateRun replaces times, outcome and material of a manual run of a job of the kiosk in one transaction.
func (s *Service) KioskUpdateRun(
	ctx context.Context,
	p authorization.Principal,
	jobID, runID uuid.UUID,
	expected int64,
	input KioskRunInput,
	requestID *uuid.UUID,
) (MachineJob, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsEdit)
	if err != nil {
		return MachineJob{}, err
	}
	if expected < 1 {
		return MachineJob{}, apperror.Invalid("expectedVersion must be positive")
	}
	if err = s.requireKioskJob(ctx, device, jobID); err != nil {
		return MachineJob{}, err
	}
	run, err := s.kioskRun(ctx, input)
	if err != nil {
		return MachineJob{}, err
	}
	parsed, err := parseUsages(run.Usages)
	if err != nil {
		return MachineJob{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return MachineJob{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := machinelogbookdb.New(tx)
	locked, job, err := s.lockedRun(ctx, tx, runID)
	if err != nil {
		return MachineJob{}, err
	}
	if err = s.kioskManualRunGuard(device, jobID)(locked, job); err != nil {
		return MachineJob{}, err
	}
	updated, fields, err := s.updateLockedRun(ctx, q, locked, expected, RunUpdate{
		StartsAt: &run.StartsAt, EndsAt: &run.EndsAt, Outcome: run.Outcome,
	})
	if err != nil {
		return MachineJob{}, err
	}
	updated, err = s.replaceLockedRunUsages(ctx, tx, q, p, updated, updated.Version, parsed, requestID)
	if err != nil {
		return MachineJob{}, err
	}
	fields = append(fields, "usages", "inventory")
	if err = s.finishRunChange(ctx, tx, q, p, updated, "machine_run.updated", fields, requestID); err != nil {
		return MachineJob{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return MachineJob{}, err
	}
	return s.loadJob(ctx, jobID)
}

// KioskDeleteRun removes a manual run of a job of the kiosk and returns its material to stock. The job's only run
// stays: jobs are not deleted on the kiosk.
func (s *Service) KioskDeleteRun(
	ctx context.Context,
	p authorization.Principal,
	jobID, runID uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) (MachineJob, error) {
	device, err := kioskPrincipal(p, authorization.MachineJobsEdit)
	if err != nil {
		return MachineJob{}, err
	}
	if err = s.requireKioskJob(ctx, device, jobID); err != nil {
		return MachineJob{}, err
	}
	if err = s.deleteRun(ctx, p, runID, expected, true, s.kioskManualRunGuard(device, jobID), requestID); err != nil {
		return MachineJob{}, err
	}
	return s.loadJob(ctx, jobID)
}

// KioskClaimRun creates a job of the kiosk from a recorded run of the claim window that belongs to no job. The run's
// file name becomes the title.
func (s *Service) KioskClaimRun(
	ctx context.Context,
	p authorization.Principal,
	runID, recipientPersonID, operatorPersonID uuid.UUID,
	requestID *uuid.UUID,
) (MachineJob, error) {
	if _, err := kioskPrincipal(p, authorization.MachineJobsCreate); err != nil {
		return MachineJob{}, err
	}
	run, err := machinelogbookdb.New(s.pool).GetRunBase(ctx, runID)
	if err != nil {
		return MachineJob{}, noRows(err)
	}
	started := run.StartedAt
	if !started.Valid {
		started = run.FirstObservedAt
	}
	if RunSource(run.Source) != RunSourceRecorded || !started.Valid ||
		started.Time.Before(s.now().Add(-KioskClaimWindow)) {
		return MachineJob{}, apperror.NotFound
	}
	if run.JobID != nil {
		return MachineJob{}, apperror.Conflicting("run_already_assigned", "The run already belongs to a job")
	}
	return s.CreateJobFromRun(ctx, p, runID, RunJobInput{
		Title:            kioskRunTitle(run.FileName),
		Customer:         PartyReference{Kind: PartyPerson, ID: recipientPersonID},
		OperatorPersonID: operatorPersonID,
	}, requestID)
}

// kioskRunTitle is the job title for a claimed run: its file name, cut to the title length.
func kioskRunTitle(fileName *string) *string {
	if fileName == nil {
		return nil
	}
	title := strings.TrimSpace(*fileName)
	if title == "" {
		return nil
	}
	if utf8.RuneCountInString(title) > 200 {
		title = string([]rune(title)[:200])
	}
	return &title
}

// KioskPeople lists people to pick as recipient or operator: everyone checked in, and with a search of at least
// KioskPeopleSearchMinLength characters everyone whose name matches. Operators need an enabled account.
func (s *Service) KioskPeople(
	ctx context.Context,
	p authorization.Principal,
	search string,
	purpose KioskPersonPurpose,
) ([]KioskPerson, error) {
	if !p.PicksPeopleOnKiosk() {
		return nil, apperror.PermissionDenied
	}
	if purpose != KioskPersonRecipient && purpose != KioskPersonOperator {
		return nil, apperror.Invalid("purpose must be recipient or operator")
	}
	search = strings.TrimSpace(search)
	length := utf8.RuneCountInString(search)
	if length > KioskPeopleSearchMaxLength {
		return nil, apperror.Invalid("search is limited to 100 characters")
	}
	searchAll := length >= KioskPeopleSearchMinLength
	limit := int32(kioskPeoplePresentLimit)
	if searchAll {
		limit = kioskPeopleSearchLimit
	}
	rows, err := machinelogbookdb.New(s.pool).ListKioskPeople(ctx, machinelogbookdb.ListKioskPeopleParams{
		SearchAll:     searchAll,
		Search:        escapeLike(search),
		OperatorsOnly: purpose == KioskPersonOperator,
		PageLimit:     limit,
	})
	if err != nil {
		return nil, err
	}
	items := make([]KioskPerson, 0, len(rows))
	for _, row := range rows {
		item := KioskPerson{PersonID: row.PersonID, DisplayName: row.DisplayName, HasProfileImage: row.HasProfileImage}
		if row.CheckedInAt.Valid {
			item.CheckedInAt = &row.CheckedInAt.Time
		} else if row.SharesName && !row.HasProfileImage && row.LastVisitOn.Valid {
			item.LastVisitOn = &row.LastVisitOn.Time
		}
		items = append(items, item)
	}
	return items, nil
}

// KioskMachines lists the machines that can receive jobs with their availability.
func (s *Service) KioskMachines(ctx context.Context, p authorization.Principal) ([]KioskMachine, error) {
	if _, err := kioskPrincipal(p, authorization.MachinesRead); err != nil {
		return nil, err
	}
	q := machinelogbookdb.New(s.pool)
	rows, err := q.ListKioskMachines(ctx)
	if err != nil {
		return nil, err
	}
	running, err := q.ListMachineRunningRuns(ctx, s.now().UTC())
	if err != nil {
		return nil, err
	}
	busy := make(map[uuid.UUID]bool, len(running))
	for _, row := range running {
		busy[row.MachineID] = true
	}
	items := make([]KioskMachine, 0, len(rows))
	for _, row := range rows {
		availability := AvailabilityAvailable
		switch {
		case conditionBlocks(row.Condition):
			availability = AvailabilityMaintenance
		case busy[row.ID]:
			availability = AvailabilityInUse
		}
		items = append(items, KioskMachine{
			ID:           row.ID,
			ProcessID:    row.ProcessID,
			Name:         row.Name,
			ProcessName:  row.ProcessName,
			Availability: availability,
		})
	}
	return items, nil
}

// KioskMaterials lists the material a run on the machine can use.
func (s *Service) KioskMaterials(
	ctx context.Context,
	p authorization.Principal,
	machineID uuid.UUID,
) (KioskMaterialCatalog, error) {
	if _, err := kioskPrincipal(p, authorization.InventoryRead); err != nil {
		return KioskMaterialCatalog{}, err
	}
	machine, err := machinelogbookdb.New(s.pool).GetMachine(ctx, machineID)
	if err != nil {
		return KioskMaterialCatalog{}, noRows(err)
	}
	if MachineStatus(machine.Status) == MachineStatusRetired {
		return KioskMaterialCatalog{}, apperror.NotFound
	}
	types, err := s.ListMaterialTypes(ctx, p)
	if err != nil {
		return KioskMaterialCatalog{}, err
	}
	catalog := KioskMaterialCatalog{Materials: []Material{}, Spools: []KioskSpool{}, MaterialTypes: []KioskMaterialType{}}
	usable := map[uuid.UUID]bool{}
	for _, item := range types {
		if !item.Active || !item.MachineUse || !containsUUID(item.ProcessIDs, machine.ProcessID) {
			continue
		}
		usable[item.ID] = true
		catalog.MaterialTypes = append(catalog.MaterialTypes, KioskMaterialType{ID: item.ID, Name: item.Name, Unit: item.Unit})
	}
	materialIDs := map[uuid.UUID]bool{}
	for page := 1; ; page++ {
		items, total, _, err := s.ListMaterials(ctx, p, "", nil, "", "", page, kioskCatalogPageSize)
		if err != nil {
			return KioskMaterialCatalog{}, err
		}
		for _, item := range items {
			if item.Active && !item.deleted && usable[item.MaterialTypeID] {
				catalog.Materials = append(catalog.Materials, item)
				materialIDs[item.ID] = true
			}
		}
		if len(items) < kioskCatalogPageSize || int64(page*kioskCatalogPageSize) >= total {
			break
		}
	}
	for page := 1; ; page++ {
		spools, total, err := s.ListFilamentSpools(ctx, p, SpoolFilters{
			Lifecycle: SpoolActive, Page: page, PageSize: kioskCatalogPageSize,
		})
		if err != nil {
			return KioskMaterialCatalog{}, err
		}
		for _, spool := range spools {
			if materialIDs[spool.MaterialID] {
				catalog.Spools = append(catalog.Spools, KioskSpool{
					ID: spool.ID, MaterialID: spool.MaterialID, DisplayID: spool.DisplayID,
					RemainingQuantity: spool.RemainingQuantity,
				})
			}
		}
		if len(spools) < kioskCatalogPageSize || int64(page*kioskCatalogPageSize) >= total {
			break
		}
	}
	return catalog, nil
}

func containsUUID(values []uuid.UUID, wanted uuid.UUID) bool {
	for _, value := range values {
		if value == wanted {
			return true
		}
	}
	return false
}
