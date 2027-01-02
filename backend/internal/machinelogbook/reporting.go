package machinelogbook

import (
	"context"

	"github.com/google/uuid"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
)

func (s *Service) Overview(ctx context.Context, p authorization.Principal) (Overview, error) {
	if !p.Has(authorization.MachineJobsRead) && !p.Has(authorization.StatisticsRead) {
		return Overview{}, apperror.PermissionDenied
	}
	q := machinelogbookdb.New(s.pool)
	counts, err := q.CountOverviewJobs(ctx)
	if err != nil {
		return Overview{}, err
	}
	lowCount, err := q.CountLowStockMaterials(ctx)
	if err != nil {
		return Overview{}, err
	}
	result := Overview{
		JobsToday:                 counts.JobsToday,
		JobsThisWeek:              counts.JobsThisWeek,
		UnassignedJobs:            counts.UnassignedJobs,
		UnassignedEstimatedAmount: decimalString(counts.UnassignedEstimatedAmount),
		FailedOrPartialThisWeek:   counts.FailedOrPartialThisWeek,
		LowStockItems:             lowCount,
		RecentJobs:                []MachineJob{},
		LowStockMaterials:         []Material{},
		Activity:                  []DailyActivity{},
	}
	recent, err := q.ListRecentJobIDs(ctx, 5)
	if err != nil {
		return Overview{}, err
	}
	for _, id := range recent {
		row, err := q.GetMachineJobBase(ctx, id)
		if err != nil {
			return Overview{}, err
		}
		job, err := s.jobFromRow(ctx, q, row)
		if err != nil {
			return Overview{}, err
		}
		result.RecentJobs = append(result.RecentJobs, job)
	}
	lowIDs, err := q.ListLowStockMaterialIDs(ctx, 5)
	if err != nil {
		return Overview{}, err
	}
	for _, id := range lowIDs {
		row, err := q.GetMaterial(ctx, id)
		if err != nil {
			return Overview{}, err
		}
		result.LowStockMaterials = append(result.LowStockMaterials, materialFromGet(row))
	}
	if p.Has(authorization.MachineJobsRead) {
		if err = s.fillOverviewWorkItems(ctx, q, p, &result); err != nil {
			return Overview{}, err
		}
	}
	activity, err := q.OverviewDailyActivity(ctx)
	if err != nil {
		return Overview{}, err
	}
	for _, row := range activity {
		if row.ActivityDate.Valid {
			result.Activity = append(result.Activity, DailyActivity{Date: row.ActivityDate.Time, Jobs: row.JobCount})
		}
	}
	return result, nil
}

func (s *Service) fillOverviewWorkItems(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	result *Overview,
) error {
	now := s.now().UTC()
	var err error
	count := func(statuses []WorkItemStatus, billing []BillingState) *int64 {
		if err != nil {
			return nil
		}
		var total int64
		total, err = s.countWorkItems(ctx, q, statuses, billing)
		return &total
	}
	result.RunningNow = count([]WorkItemStatus{WorkItemRunning, WorkItemRunningUnassigned}, nil)
	result.NeedsOutcome = count([]WorkItemStatus{WorkItemNeedsOutcome}, nil)
	result.UnassignedRuns = count([]WorkItemStatus{WorkItemUnassigned}, nil)
	result.BillingIssues = count(nil, []BillingState{BillingPriceIncomplete, BillingOrderOutdated})
	if err != nil {
		return err
	}
	result.RunningMachineNames, err = q.ListRunningMachineNames(ctx, now)
	if err != nil {
		return err
	}
	rows, err := q.ListWorkItems(
		ctx,
		machinelogbookdb.ListWorkItemsParams{
			Statuses: optional.ConvertSlice[string]([]WorkItemStatus{
				WorkItemRunning, WorkItemRunningUnassigned, WorkItemUnassigned, WorkItemNeedsOutcome,
			}),
			MachineIds:      []uuid.UUID{},
			Sources:         []string{},
			MaterialIds:     []uuid.UUID{},
			MaterialTypeIds: []uuid.UUID{},
			PricingGroups:   []string{},
			BillingStates:   []string{},
			ActiveOrder:     true,
			SortKey:         "startedAt",
			SortDirection:   string(SortDesc),
			PageLimit:       6,
		},
	)
	if err != nil {
		return err
	}
	result.ActiveItems = workItemsFromRows(rows, p.Has(authorization.OrdersRead))
	total := int64(0)
	if len(rows) > 0 {
		total = rows[0].Total
	}
	result.ActiveTotal = &total
	return nil
}
