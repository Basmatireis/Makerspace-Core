package statistics

import (
	"context"
	"fmt"
	"math"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	statisticsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/statistics/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxYears   = 10
	recentDays = 28
	dayFormat  = "2006-01-02"
)

// Service answers the Statistics page.
type Service struct {
	pool     *pgxpool.Pool
	location *time.Location
	now      func() time.Time
}

// NewService builds the service; days and hours are those of the location.
func NewService(pool *pgxpool.Pool, location *time.Location) *Service {
	return &Service{pool: pool, location: location, now: func() time.Time { return time.Now().UTC() }}
}

// period is a range of whole days in the makerspace's time zone.
type period struct {
	fromDay, toDay pgtype.Date
	from, to       time.Time
}

func (s *Service) period(from, to time.Time) (period, error) {
	start := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, s.location)
	last := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, s.location)
	if last.Before(start) || last.After(start.AddDate(maxYears, 0, 0)) {
		return period{}, apperror.InvalidField("from and to must define a period of at most ten years")
	}
	return period{fromDay: date(from), toDay: date(to), from: start, to: last.AddDate(0, 0, 1)}, nil
}

func date(day time.Time) pgtype.Date {
	return pgtype.Date{Time: time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, time.UTC), Valid: true}
}

// dayOf is the makerspace's calendar day of a time, as midnight UTC.
func (s *Service) dayOf(at time.Time) time.Time { return date(at.In(s.location)).Time }

func (s *Service) moment(at time.Time) Moment {
	local := at.In(s.location)
	return Moment{Day: s.dayOf(at), Hour: round(float64(local.Hour()) + float64(local.Minute())/60 + float64(local.Second())/3600)}
}

// round keeps the answer small; the page shows at most two decimals.
func round(value float64) float64 { return math.Round(value*1e4) / 1e4 }

func number(value pgtype.Numeric) float64 {
	result, err := value.Float64Value()
	if err != nil || !result.Valid || math.IsNaN(result.Float64) || math.IsInf(result.Float64, 0) {
		return 0
	}
	return round(result.Float64)
}

// read runs a function on one snapshot, so that jobs, runs and orders fit together.
func (s *Service) read(ctx context.Context, run func(q *statisticsdb.Queries) error) error {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	return run(statisticsdb.New(tx))
}

// Activity returns what happened from the first to the last day, without names.
func (s *Service) Activity(ctx context.Context, p authorization.Principal, from, to time.Time) (Activity, error) {
	if !p.Has(authorization.StatisticsRead) {
		return Activity{}, apperror.PermissionDenied
	}
	span, err := s.period(from, to)
	if err != nil {
		return Activity{}, err
	}
	now := s.now()
	var result Activity
	err = s.read(ctx, func(q *statisticsdb.Queries) error {
		first, err := q.FirstDay(ctx, now)
		if err != nil {
			return fmt.Errorf("first day: %w", err)
		}
		result.FirstDay = s.dayOf(first)
		if err := s.things(ctx, q, now, &result); err != nil {
			return err
		}
		if err := s.jobs(ctx, q, span, now, &result); err != nil {
			return err
		}
		if err := s.money(ctx, q, p, span, &result); err != nil {
			return err
		}
		if err := s.openDays(ctx, q, p, span, now, &result); err != nil {
			return err
		}
		return s.calendar(ctx, q, p, span, now, &result)
	})
	return result, err
}

func (s *Service) things(ctx context.Context, q *statisticsdb.Queries, now time.Time, result *Activity) error {
	machines, err := q.ListMachines(ctx)
	if err != nil {
		return fmt.Errorf("machines: %w", err)
	}
	for _, row := range machines {
		since := s.dayOf(row.CreatedAt)
		if row.BoughtOn.Valid {
			since = row.BoughtOn.Time
		}
		result.Machines = append(result.Machines, Machine{
			ID: row.ID, Name: row.Name, ProcessID: row.ProcessID, ProcessName: row.ProcessName,
			Printer: row.Printer, Retired: row.Retired, Since: since,
		})
	}
	types, err := q.ListMaterialTypes(ctx)
	if err != nil {
		return fmt.Errorf("material types: %w", err)
	}
	for _, row := range types {
		result.MaterialTypes = append(result.MaterialTypes, MaterialType{ID: row.ID, Name: row.Name, Unit: row.Unit})
	}
	articles, err := q.ListArticles(ctx, statisticsdb.ListArticlesParams{TimeZone: s.location.String(), Now: now})
	if err != nil {
		return fmt.Errorf("articles: %w", err)
	}
	for _, row := range articles {
		article := Article{
			ID: row.ID, TypeID: row.MaterialTypeID, Variant: row.Variant, Name: row.Name, Active: row.Active,
			Stock: number(row.Stock), UsedPerWeek: number(row.UsedPerWeek), UnitCost: unitCost(row.UnitCost),
		}
		if row.Minimum.Valid {
			article.Minimum = new(number(row.Minimum))
		}
		result.Articles = append(result.Articles, article)
	}
	return nil
}

// unitCost keeps more decimals: a gram costs cents.
func unitCost(value pgtype.Numeric) float64 {
	result, err := value.Float64Value()
	if err != nil || !result.Valid {
		return 0
	}
	return math.Round(result.Float64*1e8) / 1e8
}

func (s *Service) jobs(ctx context.Context, q *statisticsdb.Queries, span period, now time.Time, result *Activity) error {
	rows, err := q.ListJobs(ctx, statisticsdb.ListJobsParams{FromTime: span.from, ToTime: span.to})
	if err != nil {
		return fmt.Errorf("jobs: %w", err)
	}
	position := make(map[uuid.UUID]int, len(rows))
	customers := map[uuid.UUID]int{}
	for index, row := range rows {
		position[row.ID] = index
		job := Job{
			Reference: row.DisplayID, Start: s.moment(row.StartedAt), MachineID: row.MachineID, Outcome: row.Outcome,
			PricingGroup: row.PricingGroupName, ListPrice: number(row.ListPrice), Charged: number(row.Charged),
			Billing: NotOnOrder, Materials: []Use{},
		}
		if row.CustomerID != nil {
			if _, known := customers[*row.CustomerID]; !known {
				customers[*row.CustomerID] = len(customers) + 1
			}
			job.Customer = new(customers[*row.CustomerID])
		}
		switch {
		case job.Charged <= 0:
			job.Billing = NothingToBill
		case row.Paid:
			job.Billing = Paid
		case row.Ordered:
			job.Billing = Ordered
		}
		result.Jobs = append(result.Jobs, job)
	}
	runs, err := q.ListRuns(ctx, statisticsdb.ListRunsParams{FromTime: span.from, ToTime: span.to, Now: now})
	if err != nil {
		return fmt.Errorf("runs: %w", err)
	}
	for _, row := range runs {
		run := Run{MachineID: row.MachineID, Start: s.moment(row.StartedAt), Hours: round(number(row.Seconds) / 3600), Outcome: row.Outcome}
		if row.JobID != nil {
			index, known := position[*row.JobID]
			if !known {
				continue
			}
			run.Job = &index
			result.Jobs[index].Hours = round(result.Jobs[index].Hours + run.Hours)
		}
		result.Runs = append(result.Runs, run)
	}
	materials, err := q.ListJobMaterials(ctx, statisticsdb.ListJobMaterialsParams{FromTime: span.from, ToTime: span.to})
	if err != nil {
		return fmt.Errorf("job materials: %w", err)
	}
	for _, row := range materials {
		index, known := position[row.JobID]
		if !known || row.MaterialID == nil {
			continue
		}
		result.Jobs[index].Materials = append(result.Jobs[index].Materials, Use{
			ArticleID: *row.MaterialID, Quantity: number(row.Quantity), Cost: number(row.Cost),
			Lost: number(row.Lost), LostCost: number(row.LostCost), Charge: number(row.Charge),
		})
	}
	return nil
}

func (s *Service) money(ctx context.Context, q *statisticsdb.Queries, p authorization.Principal, span period, result *Activity) error {
	sales, err := q.ListSales(ctx, statisticsdb.ListSalesParams{FromTime: span.from, ToTime: span.to})
	if err != nil {
		return fmt.Errorf("sales: %w", err)
	}
	for _, row := range sales {
		result.Sales = append(result.Sales, Sale{
			Day: s.dayOf(row.SoldAt), ArticleID: row.SourceMaterialID,
			Quantity: number(row.Quantity), Charged: number(row.Charged), Cost: number(row.Cost),
		})
	}
	stock, err := q.ListStockPurchases(ctx, statisticsdb.ListStockPurchasesParams{FromTime: span.from, ToTime: span.to})
	if err != nil {
		return fmt.Errorf("stock purchases: %w", err)
	}
	for _, row := range stock {
		result.Purchases = append(result.Purchases, Purchase{
			Day: s.dayOf(row.OccurredAt), Kind: StockPurchase, ArticleID: &row.MaterialID, From: row.Supplier, Amount: number(row.Amount),
		})
	}
	groups, err := q.ListGroupPurchases(ctx, statisticsdb.ListGroupPurchasesParams{
		TimeZone: s.location.String(), FromDay: span.fromDay, ToDay: span.toDay,
	})
	if err != nil {
		return fmt.Errorf("working group purchases: %w", err)
	}
	named := p.Has(authorization.WorkingGroupFinancesManage)
	for _, row := range groups {
		purchase := Purchase{Day: row.SpentOn.Time, Kind: GroupPurchase, From: row.GroupName, Amount: number(row.Amount)}
		if named {
			purchase.What = &row.Item
		}
		result.Purchases = append(result.Purchases, purchase)
	}
	return nil
}

func (s *Service) openDays(
	ctx context.Context, q *statisticsdb.Queries, p authorization.Principal, span period, now time.Time, result *Activity,
) error {
	rows, err := q.ListOpenDays(ctx, statisticsdb.ListOpenDaysParams{FromTime: span.from, ToTime: span.to, Now: now})
	if err != nil {
		return fmt.Errorf("open days: %w", err)
	}
	starts := make([]time.Time, 0, len(rows))
	for _, row := range rows {
		from := s.moment(row.StartsAt)
		to := round(from.Hour + row.EndsAt.Sub(row.StartsAt).Hours())
		// Two open days on one date are one day with a pause.
		if last := len(result.OpenDays) - 1; last >= 0 && result.OpenDays[last].Day.Equal(from.Day) {
			result.OpenDays[last].To = max(result.OpenDays[last].To, to)
			result.OpenDays[last].Staff = max(result.OpenDays[last].Staff, number(row.Staff))
			continue
		}
		result.OpenDays = append(result.OpenDays, OpenDay{Day: from.Day, From: from.Hour, To: to, Staff: number(row.Staff)})
		starts = append(starts, row.StartsAt)
	}
	if !p.Has(authorization.AttendanceStatisticsRead) {
		return nil
	}
	visitRows, err := q.ListVisitDays(ctx, statisticsdb.ListVisitDaysParams{FromDay: span.fromDay, ToDay: span.toDay})
	if err != nil {
		return fmt.Errorf("visits: %w", err)
	}
	visits := make(map[string]int, len(visitRows))
	for _, row := range visitRows {
		visits[row.Day.Time.Format(dayFormat)] = int(row.Visits)
	}
	first, err := q.FirstVisitHour(ctx, now)
	if err != nil {
		return fmt.Errorf("first counted hour: %w", err)
	}
	hourRows, err := q.ListVisitHours(ctx, statisticsdb.ListVisitHoursParams{FromTime: span.from, ToTime: span.to.Add(24 * time.Hour)})
	if err != nil {
		return fmt.Errorf("visitors by the hour: %w", err)
	}
	seconds := make(map[int64]int64, len(hourRows))
	for _, row := range hourRows {
		seconds[row.Hour.Unix()] = row.VisitorSeconds
	}
	for index := range result.OpenDays {
		day := &result.OpenDays[index]
		day.Visits = new(visits[day.Day.Format(dayFormat)])
		if s.dayOf(first).After(day.Day) {
			continue
		}
		day.People = []float64{}
		opens := starts[index].Truncate(time.Hour)
		for hour := 0; hour < int(math.Ceil(day.To)-math.Floor(day.From)); hour++ {
			at := opens.Add(time.Duration(hour) * time.Hour)
			day.People = append(day.People, round(float64(seconds[at.Unix()])/3600))
		}
	}
	return nil
}

func (s *Service) calendar(
	ctx context.Context, q *statisticsdb.Queries, p authorization.Principal, span period, now time.Time, result *Activity,
) error {
	outages, err := q.ListOutages(ctx, statisticsdb.ListOutagesParams{FromTime: span.from, ToTime: span.to, Now: now})
	if err != nil {
		return fmt.Errorf("outages: %w", err)
	}
	for _, row := range outages {
		result.Outages = append(result.Outages, Outage{
			MachineID: row.MachineID, From: s.dayOf(row.FromTime), To: s.dayOf(row.ToTime), Maintenance: row.Status == "maintenance", Note: row.Note,
		})
	}
	breaks, err := q.ListBreaks(ctx, statisticsdb.ListBreaksParams{FromDay: span.fromDay, ToDay: span.toDay})
	if err != nil {
		return fmt.Errorf("breaks: %w", err)
	}
	for _, row := range breaks {
		result.Breaks = append(result.Breaks, Break{From: row.StartsOn.Time, To: row.EndsOn.Time, Name: row.Name})
	}
	events, err := q.ListEvents(ctx, statisticsdb.ListEventsParams{
		Internal: p.Has(authorization.EventsRead), FromTime: span.from, ToTime: span.to,
	})
	if err != nil {
		return fmt.Errorf("events: %w", err)
	}
	for _, row := range events {
		result.Events = append(result.Events, Event{Day: s.dayOf(row.StartsAt), Name: row.Name})
	}
	return nil
}

// Trainings counts who has a training and who of them used its machines from the first to the last day.
func (s *Service) Trainings(ctx context.Context, p authorization.Principal, from, to time.Time) ([]Training, error) {
	if !p.Has(authorization.StatisticsRead) {
		return nil, apperror.PermissionDenied
	}
	span, err := s.period(from, to)
	if err != nil {
		return nil, err
	}
	rows, err := statisticsdb.New(s.pool).ListTrainings(ctx, statisticsdb.ListTrainingsParams{
		FromTime: span.from, ToTime: span.to, RecentTime: span.to.AddDate(0, 0, -recentDays), FromDay: span.fromDay, ToDay: span.toDay,
	})
	if err != nil {
		return nil, fmt.Errorf("trainings: %w", err)
	}
	items := make([]Training, 0, len(rows))
	for _, row := range rows {
		items = append(items, Training{
			ID: row.ID, Name: row.Name, Trained: int(row.Trained), Added: int(row.Added), Used: int(row.Used), Recent: int(row.Recent),
		})
	}
	return items, nil
}
