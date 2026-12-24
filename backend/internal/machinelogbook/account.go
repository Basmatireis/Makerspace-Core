package machinelogbook

import (
	"context"
	"math"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// AccountJob is a job as its recipient sees it in their account on the website. It carries no notes, operator or stock.
type AccountJob struct {
	ID                            uuid.UUID
	DisplayID, Title, MachineName string
	ProcessName                   string
	StartedAt, EndedAt            *time.Time
	// Status is planned, running, ended (nobody noted the outcome yet) or the outcome.
	Status string
	// Price is nil until it is known.
	Price *string
}

// AccountMaterial is the amount of one material a job used.
type AccountMaterial struct{ Name, Quantity, Unit string }

// AccountJobDetail is an AccountJob with what one page about it shows.
type AccountJobDetail struct {
	AccountJob
	ExpectedEndAt   *time.Time
	DurationSeconds int64
	Materials       []AccountMaterial
	// RecordedRuns are the runs a print page exists for.
	RecordedRuns []uuid.UUID
}

// AccountJobs lists the jobs made for the principal, newest first, and how many there are. Everybody may see their own,
// so it needs no permission; jobs for an organization or run for somebody else are never among them.
func (s *Service) AccountJobs(
	ctx context.Context,
	p authorization.Principal,
	limit, offset int,
) ([]AccountJob, int, error) {
	jobs, err := s.accountJobs(ctx, p, nil, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	total, err := machinelogbookdb.New(s.pool).CountAccountJobs(ctx, p.PersonID)
	return jobs, int(total), err
}

// AccountJobsByID lists those of the given jobs that were made for the principal.
func (s *Service) AccountJobsByID(ctx context.Context, p authorization.Principal, ids []uuid.UUID) ([]AccountJob, error) {
	if len(ids) == 0 {
		return []AccountJob{}, nil
	}
	return s.accountJobs(ctx, p, ids, len(ids), 0)
}

func (s *Service) accountJobs(
	ctx context.Context,
	p authorization.Principal,
	ids []uuid.UUID,
	limit, offset int,
) ([]AccountJob, error) {
	if p.PersonID == uuid.Nil {
		return nil, apperror.PermissionDenied
	}
	rows, err := machinelogbookdb.New(s.pool).ListAccountJobs(ctx, machinelogbookdb.ListAccountJobsParams{
		PersonID: p.PersonID, JobIds: ids,
		PageLimit: int32(min(limit, math.MaxInt32)), PageOffset: int32(min(offset, math.MaxInt32)),
	})
	if err != nil {
		return nil, err
	}
	jobs := make([]AccountJob, 0, len(rows))
	for _, row := range rows {
		job := AccountJob{
			ID: row.ID, DisplayID: row.DisplayID, Title: row.Title, MachineName: row.MachineName,
			ProcessName: row.ProcessName, StartedAt: anyTime(row.StartedAt), EndedAt: anyTime(row.EndedAt), Status: row.Status,
		}
		if row.EffectivePrice.Valid {
			price := decimalFromNumeric(row.EffectivePrice).StringFixed(2)
			job.Price = &price
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}

// AccountJob returns one job made for the principal; any other job answers like one that does not exist.
func (s *Service) AccountJob(ctx context.Context, p authorization.Principal, id uuid.UUID) (AccountJobDetail, error) {
	own, err := s.AccountJobsByID(ctx, p, []uuid.UUID{id})
	if err != nil {
		return AccountJobDetail{}, err
	}
	if len(own) != 1 {
		return AccountJobDetail{}, apperror.NotFound
	}
	job, err := s.loadJob(ctx, id)
	if err != nil {
		return AccountJobDetail{}, err
	}
	detail := AccountJobDetail{
		AccountJob: own[0], ExpectedEndAt: job.ExpectedEndAt, DurationSeconds: job.DurationSeconds,
		Materials: accountMaterials(job.Usages),
	}
	for _, run := range job.Runs {
		if run.Source == RunSourceRecorded {
			detail.RecordedRuns = append(detail.RecordedRuns, run.ID)
		}
	}
	return detail, nil
}

// accountMaterials adds up the usages per material and unit. Material the recipient brought has its own label.
func accountMaterials(usages []MachineJobUsage) []AccountMaterial {
	type key struct{ name, unit string }
	totals := map[key]decimal.Decimal{}
	var order []key
	for _, usage := range usages {
		quantity, err := decimal.NewFromString(usage.Quantity)
		if err != nil || quantity.IsZero() {
			continue
		}
		name := usage.MaterialTypeName
		if usage.Label != nil {
			name = *usage.Label
		} else if name == "" {
			name = usage.MaterialName
		}
		entry := key{name, usage.Unit}
		if _, known := totals[entry]; !known {
			order = append(order, entry)
		}
		totals[entry] = totals[entry].Add(quantity)
	}
	materials := make([]AccountMaterial, 0, len(order))
	for _, entry := range order {
		materials = append(materials, AccountMaterial{Name: entry.name, Quantity: totals[entry].String(), Unit: entry.unit})
	}
	return materials
}

// AccountOpenJobs lists the principal's jobs that have a price and are on no order yet.
func (s *Service) AccountOpenJobs(ctx context.Context, p authorization.Principal) ([]AccountJob, error) {
	if p.PersonID == uuid.Nil {
		return nil, apperror.PermissionDenied
	}
	rows, err := machinelogbookdb.New(s.pool).ListOwnUnbilledJobs(ctx, &p.PersonID)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	return s.AccountJobsByID(ctx, p, ids)
}

// AccountFigures returns how many jobs were made for the principal and how long the machines ran for them.
func (s *Service) AccountFigures(ctx context.Context, p authorization.Principal) (jobs int, machineSeconds int64, err error) {
	if p.PersonID == uuid.Nil {
		return 0, 0, apperror.PermissionDenied
	}
	queries := machinelogbookdb.New(s.pool)
	// The number is that of the job list, which also holds planned jobs.
	count, err := queries.CountAccountJobs(ctx, p.PersonID)
	if err != nil {
		return 0, 0, err
	}
	totals, err := queries.GetOwnJobStatistics(ctx, &p.PersonID)
	return int(count), totals.MachineSeconds, err
}
