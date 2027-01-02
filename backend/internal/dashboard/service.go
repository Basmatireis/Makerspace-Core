package dashboard

import (
	"context"
	"errors"
	"math"
	"sort"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	dashboarddb "github.com/Basmatireis/Makerspace-Core/backend/internal/dashboard/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/opendays"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"
)

// ItemKind tells open-day duties and event shifts apart in the coming-up list.
type ItemKind string

const (
	ItemOpenDay    ItemKind = "open_day"
	ItemEventShift ItemKind = "event_shift"
	// ItemEventRegistration is an event the person attends.
	ItemEventRegistration ItemKind = "event_registration"
)

type Person struct {
	FirstName   string
	MemberSince time.Time
}

// NextOpenDay is the person's next booked open day with its supervisor staffing.
type NextOpenDay struct {
	OpenDayID            uuid.UUID
	StartsAt, EndsAt     time.Time
	OpenSupervisorPlaces int
	ShortStaffed         bool
}

type Staffing struct {
	Kind             roles.Membership
	Semester         *staffing.Semester
	Minimum          staffing.Minimum
	TraineeThreshold int
	// WarningWindowDays is how far ahead NextOpenPlace looks.
	WarningWindowDays int
	Counts            staffing.Counts
	// Days are the open days or timeslots behind Counts, in the order they start.
	Days          []staffing.CountedDay
	Standing      staffing.Standing
	NextOpenPlace *opendays.OpenPlace
	NextOpenDay   *NextOpenDay
}

// ComingUpItem is one upcoming commitment. OpenDayID, PeriodID PlaceKind and ShortStaffed are set for open days, EventID,
// EventTitle, ShiftName, PositionName, PublicID and AssignmentVersion for event shifts; the version only while the shift can be left.
// Registrations as an attendee set EventID, EventTitle, RegistrationName, PublicID and CanCancel.
type ComingUpItem struct {
	Kind             ItemKind
	ID               uuid.UUID
	Title            string
	StartsAt, EndsAt time.Time
	OpenDayID        *uuid.UUID
	TimeslotID       *uuid.UUID
	PeriodID         *uuid.UUID
	ShortStaffed     *bool
	EventID          *uuid.UUID
	EventTitle       *string
	ShiftName        *string
	PositionName     *string
	// PlaceKind is the place the person holds on an open day.
	PlaceKind *opendays.RequirementKind
	PublicID  *string
	// AssignmentVersion is what leaving the event shift expects.
	AssignmentVersion *int64
	// RegistrationName is the programme item or shift the person attends; nil for the whole event.
	RegistrationName *string
	CanCancel        *bool
	// openSupervisorPlaces feeds NextOpenDay; it is not part of the item itself.
	openSupervisorPlaces int
}

// Membership is the person's membership role with the time it was assigned.
type Membership struct {
	Membership roles.Membership
	Since      time.Time
}

type Statistics struct {
	OpenDaysStaffed int
	OpenDayHours    float64
	EventShifts     int
	EventShiftHours float64
	// LastStaffedAt is the start of the latest ended open-day timeslot or event shift; nil before the first.
	LastStaffedAt *time.Time
	MemberSince   time.Time
	// Membership is nil when the person holds no membership role.
	Membership *Membership
	// Jobs is nil when the principal may not read machine jobs.
	Jobs *machinelogbook.OwnJobStatistics
}

// Balance is what the person owes: unpaid own orders and own priced jobs that are on no order yet. Totals are
// decimal strings in EUR with two places.
type Balance struct {
	UnpaidOrders      []orders.OwnOrder
	UnbilledJobs      []machinelogbook.OwnUnbilledJob
	UnpaidOrdersTotal string
	UnbilledJobsTotal string
	Total             string
}

// Dashboard sections are nil when the principal may not see them.
type Dashboard struct {
	Person       Person
	Staffing     *Staffing
	ComingUp     []ComingUpItem
	Statistics   *Statistics
	Balance      *Balance
	RecentJobs   []machinelogbook.OwnRecentJob
	RecentOrders []orders.OwnOrder
}

type Service struct {
	pool     *pgxpool.Pool
	staffing *staffing.Service
	opendays *opendays.Service
	events   *events.Service
	orders   *orders.Service
	jobs     *machinelogbook.Service
}

func NewService(
	pool *pgxpool.Pool,
	staffingService *staffing.Service,
	openDaysService *opendays.Service,
	eventsService *events.Service,
	ordersService *orders.Service,
	jobsService *machinelogbook.Service,
) *Service {
	return &Service{
		pool:     pool,
		staffing: staffingService,
		opendays: openDaysService,
		events:   eventsService,
		orders:   ordersService,
		jobs:     jobsService,
	}
}

// Get builds the dashboard of the principal's own person.
func (s *Service) Get(ctx context.Context, principal authorization.Principal) (Dashboard, error) {
	now := time.Now().UTC()
	person, err := dashboarddb.New(s.pool).GetOwnDashboardPerson(ctx, principal.PersonID)
	if err != nil {
		return Dashboard{}, err
	}
	result := Dashboard{Person: Person{FirstName: person.FirstName, MemberSince: person.MemberSince.Time}}
	membership, err := s.staffing.PersonMembership(ctx, principal.PersonID)
	if err != nil {
		return Dashboard{}, err
	}
	kind := staffing.KindOf(membership)
	canReadOpenDays := principal.Has(authorization.OpenDaysRead)

	result.ComingUp = []ComingUpItem{}
	if canReadOpenDays {
		days, err := s.opendays.OwnComingUp(ctx, principal, now)
		if err != nil {
			return Dashboard{}, err
		}
		for _, day := range days {
			shortStaffed := day.OpenSupervisorPlaces > 0
			result.ComingUp = append(result.ComingUp, ComingUpItem{
				Kind: ItemOpenDay, ID: day.AssignmentID, Title: day.PeriodName,
				StartsAt: day.StartsAt, EndsAt: day.EndsAt, OpenDayID: &day.OpenDayID, TimeslotID: &day.TimeslotID,
				PeriodID:             &day.PeriodID,
				PlaceKind:            &day.Kind,
				ShortStaffed:         &shortStaffed,
				openSupervisorPlaces: day.OpenSupervisorPlaces,
			})
		}
	}
	shifts, err := s.events.OwnComingUpShifts(ctx, principal, now)
	if err != nil {
		return Dashboard{}, err
	}
	for _, shift := range shifts {
		item := ComingUpItem{
			Kind: ItemEventShift, ID: shift.AssignmentID, Title: shift.EventTitle + " – " + shift.ShiftName,
			StartsAt: shift.StartsAt, EndsAt: shift.EndsAt, EventID: &shift.EventID,
			EventTitle: &shift.EventTitle, ShiftName: &shift.ShiftName, PositionName: &shift.PositionName,
			AssignmentVersion: shift.Version,
		}
		if shift.PublicID != "" {
			item.PublicID = &shift.PublicID
		}
		result.ComingUp = append(result.ComingUp, item)
	}
	registrations, err := s.events.OwnComingUpRegistrations(ctx, principal, now)
	if err != nil {
		return Dashboard{}, err
	}
	for _, registration := range registrations {
		item := ComingUpItem{
			Kind: ItemEventRegistration, ID: registration.AttendeeID, Title: registration.EventTitle,
			StartsAt: registration.StartsAt, EndsAt: registration.EndsAt, EventID: &registration.EventID,
			EventTitle: &registration.EventTitle, CanCancel: &registration.CanCancel,
		}
		if registration.ItemName != "" {
			item.Title += " – " + registration.ItemName
			item.RegistrationName = &registration.ItemName
		}
		if registration.PublicID != "" {
			item.PublicID = &registration.PublicID
		}
		result.ComingUp = append(result.ComingUp, item)
	}
	sort.SliceStable(result.ComingUp, func(i, j int) bool {
		return result.ComingUp[i].StartsAt.Before(result.ComingUp[j].StartsAt)
	})

	if kind != nil && canReadOpenDays {
		section, err := s.staffingSection(ctx, principal, *kind, now, result.ComingUp)
		if err != nil {
			return Dashboard{}, err
		}
		result.Staffing = section
	}
	if kind != nil || principal.Has(authorization.OpenDaysSignup) {
		statistics, err := s.statistics(ctx, principal, now, person.MemberSince.Time)
		if err != nil {
			return Dashboard{}, err
		}
		result.Statistics = statistics
	}
	if err = s.finance(ctx, principal, &result); err != nil {
		return Dashboard{}, err
	}
	return result, nil
}

// finance fills the balance, recent orders and recent jobs the principal may see.
func (s *Service) finance(ctx context.Context, principal authorization.Principal, result *Dashboard) error {
	if principal.Has(authorization.OrdersRead) {
		balance, err := s.balance(ctx, principal, principal.PersonID)
		if err != nil {
			return err
		}
		result.Balance = &balance
		if result.RecentOrders, err = s.orders.OwnRecentOrders(ctx, principal); err != nil {
			return err
		}
	}
	if principal.Has(authorization.MachineJobsRead) {
		jobs, err := s.jobs.OwnRecentJobs(ctx, principal)
		if err != nil {
			return err
		}
		result.RecentJobs = jobs
	}
	return nil
}

// Balance is what a person the principal may read still has to pay.
func (s *Service) Balance(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
) (Balance, error) {
	if !principal.Has(authorization.OrdersRead) || !principal.CanReadPerson(personID) {
		return Balance{}, apperror.PermissionDenied
	}
	return s.balance(ctx, principal, personID)
}

func (s *Service) balance(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
) (Balance, error) {
	unpaid, err := s.orders.UnpaidOrdersOf(ctx, principal, personID)
	if err != nil {
		return Balance{}, err
	}
	unbilled, err := s.jobs.UnbilledJobsOf(ctx, principal, personID)
	if err != nil {
		return Balance{}, err
	}
	ordersTotal, jobsTotal := decimal.Zero, decimal.Zero
	for _, order := range unpaid {
		outstanding, err := decimal.NewFromString(order.OutstandingAmount)
		if err != nil {
			return Balance{}, err
		}
		ordersTotal = ordersTotal.Add(outstanding)
	}
	for _, job := range unbilled {
		jobsTotal = jobsTotal.Add(job.Price)
	}
	if personID != principal.PersonID && !principal.Has(authorization.MachineJobsRead) {
		// What somebody else made stays with machine_jobs.read; the amount is enough to settle it.
		unbilled = []machinelogbook.OwnUnbilledJob{}
	}
	return Balance{
		UnpaidOrders:      unpaid,
		UnbilledJobs:      unbilled,
		UnpaidOrdersTotal: ordersTotal.StringFixed(2),
		UnbilledJobsTotal: jobsTotal.StringFixed(2),
		Total:             ordersTotal.Add(jobsTotal).StringFixed(2),
	}, nil
}

// PersonStatistics are the statistics of a person's page. Parts the principal may not read are nil.
type PersonStatistics struct {
	MemberSince time.Time
	Membership  *Membership
	OpenDays    *opendays.OwnStatistics
	Shifts      *events.OwnShiftStatistics
	// LastStaffedAt is the latest start among the visible parts.
	LastStaffedAt *time.Time
	Jobs          *machinelogbook.OwnJobStatistics
	RecentJobs    []machinelogbook.OwnRecentJob
	RecentOrders  []orders.OwnOrder
}

// PersonStatistics sums up what a person the principal may read did so far, each part only with the permission that
// shows it elsewhere.
func (s *Service) PersonStatistics(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
) (PersonStatistics, error) {
	if !principal.CanReadPerson(personID) {
		return PersonStatistics{}, apperror.PermissionDenied
	}
	now, own := time.Now().UTC(), personID == principal.PersonID
	person, err := dashboarddb.New(s.pool).GetOwnDashboardPerson(ctx, personID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PersonStatistics{}, apperror.NotFound
	}
	if err != nil {
		return PersonStatistics{}, err
	}
	result := PersonStatistics{MemberSince: person.MemberSince.Time}
	if result.Membership, err = s.membership(ctx, personID); err != nil {
		return PersonStatistics{}, err
	}
	if own || principal.Has(authorization.SupervisorDashboardRead) {
		days, err := s.opendays.StatisticsOf(ctx, principal, personID, now)
		if err != nil {
			return PersonStatistics{}, err
		}
		result.OpenDays, result.LastStaffedAt = &days, days.LastStartedAt
	}
	if own || events.CanReadShiftStatistics(principal) {
		shifts, err := s.events.ShiftStatisticsOf(ctx, principal, personID, now)
		if err != nil {
			return PersonStatistics{}, err
		}
		result.Shifts, result.LastStaffedAt = &shifts, later(result.LastStaffedAt, shifts.LastStartedAt)
	}
	if principal.Has(authorization.MachineJobsRead) {
		jobs, err := s.jobs.StatisticsOf(ctx, principal, personID)
		if err != nil {
			return PersonStatistics{}, err
		}
		result.Jobs = &jobs
		if result.RecentJobs, err = s.jobs.RecentJobsOf(ctx, principal, personID); err != nil {
			return PersonStatistics{}, err
		}
	}
	if principal.Has(authorization.OrdersRead) {
		if result.RecentOrders, err = s.orders.RecentOrdersOf(ctx, principal, personID); err != nil {
			return PersonStatistics{}, err
		}
	}
	return result, nil
}

// membership is the person's membership role with the time it was assigned; nil without one.
func (s *Service) membership(ctx context.Context, personID uuid.UUID) (*Membership, error) {
	row, err := dashboarddb.New(s.pool).GetOwnMembership(ctx, personID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &Membership{Membership: roles.Membership(row.Membership), Since: row.AssignedAt.UTC()}, nil
}

func (s *Service) staffingSection(
	ctx context.Context,
	principal authorization.Principal,
	kind roles.Membership,
	now time.Time,
	comingUp []ComingUpItem,
) (*Staffing, error) {
	rules, err := s.staffing.Settings(ctx)
	if err != nil {
		return nil, err
	}
	semester, err := s.staffing.CurrentSemester(ctx, rules, now)
	if err != nil {
		return nil, err
	}
	counts, err := s.staffing.Counts(ctx, rules, semester, now, &principal.PersonID)
	if err != nil {
		return nil, err
	}
	days, err := s.staffing.CountedDays(ctx, rules, semester, now, principal.PersonID)
	if err != nil {
		return nil, err
	}
	minimums, err := s.staffing.Minimums(ctx, rules, semester, &principal.PersonID)
	if err != nil {
		return nil, err
	}
	minimum := minimums.For(principal.PersonID, kind)
	personCounts := counts[principal.PersonID]
	place, err := s.opendays.NextOpenPlace(ctx, principal, opendays.RequirementKind(kind), now, rules.WarningWindow())
	if err != nil {
		return nil, err
	}
	section := &Staffing{
		Kind:              kind,
		Semester:          semester,
		Minimum:           minimum,
		TraineeThreshold:  rules.TraineeReadyAfter,
		WarningWindowDays: rules.WarningWindowDays,
		Counts:            personCounts,
		Days:              days,
		Standing:          staffing.StatusFor(kind, personCounts, rules, minimum),
		NextOpenPlace:     place,
	}
	for _, item := range comingUp {
		if item.Kind == ItemOpenDay {
			section.NextOpenDay = &NextOpenDay{
				OpenDayID: *item.OpenDayID, StartsAt: item.StartsAt, EndsAt: item.EndsAt,
				OpenSupervisorPlaces: item.openSupervisorPlaces, ShortStaffed: item.openSupervisorPlaces > 0,
			}
			break
		}
	}
	return section, nil
}

func (s *Service) statistics(
	ctx context.Context,
	principal authorization.Principal,
	now, memberSince time.Time,
) (*Statistics, error) {
	days, err := s.opendays.OwnStatistics(ctx, principal, now)
	if err != nil {
		return nil, err
	}
	shifts, err := s.events.OwnShiftStatistics(ctx, principal, now)
	if err != nil {
		return nil, err
	}
	result := &Statistics{
		OpenDaysStaffed: days.Staffed, OpenDayHours: Hours(days.Duration),
		EventShifts: shifts.Shifts, EventShiftHours: Hours(shifts.Duration), MemberSince: memberSince,
		LastStaffedAt: later(days.LastStartedAt, shifts.LastStartedAt),
	}
	if result.Membership, err = s.membership(ctx, principal.PersonID); err != nil {
		return nil, err
	}
	if principal.Has(authorization.MachineJobsRead) {
		jobs, err := s.jobs.OwnStatistics(ctx, principal)
		if err != nil {
			return nil, err
		}
		result.Jobs = &jobs
	}
	return result, nil
}

// later returns the later of two optional times.
func later(a, b *time.Time) *time.Time {
	if a == nil || (b != nil && b.After(*a)) {
		return b
	}
	return a
}

// Hours rounds a duration to tenths of an hour.
func Hours(duration time.Duration) float64 { return math.Round(duration.Hours()*10) / 10 }
