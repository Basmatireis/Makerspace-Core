package supervisors

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	supervisorsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/supervisors/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/trainings"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Row is one supervisor or trainee and their standing in the semester. A visitor is listed only while they are
// recorded to have room access.
type Row struct {
	PersonID      uuid.UUID
	PersonVersion int64
	Name          string
	Membership    roles.Membership
	ExtraRoles    []string
	// Competencies are the active competency categories the person's training records cover.
	Competencies      []trainings.Competency
	HasProfileImage   bool
	LaborordnungState string
	Counts            staffing.Counts
	Minimum           staffing.Minimum
	// Excusal is the person's excusal for the semester; its reason is shown to supervisor_dashboard.read only.
	Excusal        *staffing.Excusal
	Standing       staffing.Standing
	LastOpenDayAt  *time.Time
	NextAssignment *staffing.NextAssignment
	MemberSince    time.Time
	// WorkingGroups are empty without working_groups.read.
	WorkingGroups []string
	// RoomAccess is evaluated against the current semester, whichever semester the rest of the row shows.
	RoomAccess staffing.RoomAccess
}

// PersonDetails are what the detail panel of a listed person shows beyond their row.
type PersonDetails struct {
	// Email is nil unless the caller may read the person.
	Email             *string
	RoomAccessHistory []staffing.RoomAccessEntry
	EarlierSemesters  []EarlierSemester
}

// EarlierSemester is what a person staffed in an ended semester.
type EarlierSemester struct {
	Semester staffing.Semester
	Staffed  int
	Excused  bool
}

const maxEarlierSemesters = 4

type Totals struct {
	Supervisors           int
	ProfileImagesComplete int
	LaborordnungCurrent   int
	LaborordnungOutdated  int
}

type Dashboard struct {
	Semester    *staffing.Semester
	Rules       staffing.Rules
	Supervisors []Row
	Totals      Totals
}

type Service struct {
	pool     *pgxpool.Pool
	staffing *staffing.Service
}

func NewService(pool *pgxpool.Pool, staffingService *staffing.Service) *Service {
	return &Service{pool: pool, staffing: staffingService}
}

// Get evaluates every supervisor and trainee against the semester of periodID, or the current semester when nil.
// Draft periods are visible to open_days.manage only.
func (s *Service) Get(
	ctx context.Context,
	principal authorization.Principal,
	periodID *uuid.UUID,
) (Dashboard, error) {
	if !principal.Has(authorization.SupervisorDashboardRead) {
		return Dashboard{}, apperror.PermissionDenied
	}
	return s.load(ctx, periodID, principal.Has(authorization.OpenDaysManage), principal.Has(authorization.WorkingGroupsRead))
}

// Standing is the current-semester row of one person: anybody's with supervisor_dashboard.read, otherwise only the
// principal's own and then without the reason of an excusal. Nil for a person the dashboard does not list.
func (s *Service) Standing(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
) (*Row, error) {
	own := principal.PersonID == personID
	mayReadAll := principal.Has(authorization.SupervisorDashboardRead)
	if !own && !mayReadAll {
		return nil, apperror.PermissionDenied
	}
	dashboard, err := s.load(ctx, nil, false, own || principal.Has(authorization.WorkingGroupsRead))
	if err != nil {
		return nil, err
	}
	for _, row := range dashboard.Supervisors {
		if row.PersonID != personID {
			continue
		}
		if row.Excusal != nil && !mayReadAll {
			redacted := *row.Excusal
			redacted.Reason = ""
			row.Excusal = &redacted
		}
		return &row, nil
	}
	return nil, nil
}

func (s *Service) load(
	ctx context.Context,
	periodID *uuid.UUID,
	includeDrafts, includeWorkingGroups bool,
) (Dashboard, error) {
	now := time.Now().UTC()
	rules, err := s.staffing.Settings(ctx)
	if err != nil {
		return Dashboard{}, err
	}
	var semester *staffing.Semester
	if periodID != nil {
		semester, err = s.staffing.SemesterForPeriod(ctx, rules, *periodID, includeDrafts)
	} else {
		semester, err = s.staffing.CurrentSemester(ctx, rules, now)
	}
	if err != nil {
		return Dashboard{}, err
	}
	minimums, err := s.staffing.Minimums(ctx, rules, semester, nil)
	if err != nil {
		return Dashboard{}, err
	}
	people, err := supervisorsdb.New(s.pool).ListStaffingPeople(ctx)
	if err != nil {
		return Dashboard{}, err
	}
	personIDs := make([]uuid.UUID, 0, len(people))
	for _, person := range people {
		personIDs = append(personIDs, person.PersonID)
	}
	competencies, err := trainings.PersonCompetencies(ctx, s.pool, personIDs)
	if err != nil {
		return Dashboard{}, err
	}
	counts, err := s.staffing.Counts(ctx, rules, semester, now, nil)
	if err != nil {
		return Dashboard{}, err
	}
	lastStaffed, err := s.staffing.LastStaffed(ctx, now, nil)
	if err != nil {
		return Dashboard{}, err
	}
	next, err := s.staffing.NextAssignments(ctx, now, nil)
	if err != nil {
		return Dashboard{}, err
	}
	access, err := s.loadRoomAccess(ctx, rules, now)
	if err != nil {
		return Dashboard{}, err
	}
	dashboard := Dashboard{Semester: semester, Rules: rules, Supervisors: make([]Row, 0, len(people))}
	for _, person := range people {
		membership := roles.Membership(person.Membership)
		personCounts := counts[person.PersonID]
		minimum := minimums.For(person.PersonID, membership)
		row := Row{
			PersonID:          person.PersonID,
			PersonVersion:     person.PersonVersion,
			Name:              strings.TrimSpace(person.FirstName + " " + person.LastName),
			Membership:        membership,
			ExtraRoles:        person.ExtraRoles,
			Competencies:      competencies[person.PersonID],
			HasProfileImage:   person.HasProfileImage,
			LaborordnungState: person.LaborordnungState,
			Counts:            personCounts,
			Minimum:           minimum,
			Excusal:           minimums.Excusal(person.PersonID),
			Standing:          staffing.StatusFor(membership, personCounts, rules, minimum),
			MemberSince:       person.MemberSince.Time,
		}
		row.RoomAccess = access.evaluate(row)
		if includeWorkingGroups {
			row.WorkingGroups = person.WorkingGroups
		}
		if last, ok := lastStaffed[person.PersonID]; ok {
			row.LastOpenDayAt = &last
		}
		if assignment, ok := next[person.PersonID]; ok {
			row.NextAssignment = &assignment
		}
		dashboard.Supervisors = append(dashboard.Supervisors, row)
		if !membership.Staffs() {
			continue
		}
		dashboard.Totals.Supervisors++
		if row.HasProfileImage {
			dashboard.Totals.ProfileImagesComplete++
		}
		if row.LaborordnungState == "current" || row.LaborordnungState == "not_required" {
			dashboard.Totals.LaborordnungCurrent++
		} else {
			dashboard.Totals.LaborordnungOutdated++
		}
	}
	return dashboard, nil
}

// Person returns the room access history and earlier semesters of a person the dashboard lists; everyone else answers
// not found, so the permission reveals nothing about other people.
func (s *Service) Person(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
) (PersonDetails, error) {
	if !principal.Has(authorization.SupervisorDashboardRead) {
		return PersonDetails{}, apperror.PermissionDenied
	}
	person, err := supervisorsdb.New(s.pool).GetStaffingPerson(ctx, personID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PersonDetails{}, apperror.NotFound
	}
	if err != nil {
		return PersonDetails{}, err
	}
	now := time.Now().UTC()
	rules, err := s.staffing.Settings(ctx)
	if err != nil {
		return PersonDetails{}, err
	}
	current, err := s.staffing.CurrentSemester(ctx, rules, now)
	if err != nil {
		return PersonDetails{}, err
	}
	history, err := s.staffing.RoomAccessHistory(ctx, personID)
	if err != nil {
		return PersonDetails{}, err
	}
	semesters, err := s.staffing.EndedSemesters(ctx, rules, current, now, maxEarlierSemesters)
	if err != nil {
		return PersonDetails{}, err
	}
	details := PersonDetails{RoomAccessHistory: history, EarlierSemesters: make([]EarlierSemester, 0, len(semesters))}
	if principal.CanReadPerson(personID) {
		details.Email = person.Email
	}
	for _, semester := range semesters {
		counts, err := s.staffing.Counts(ctx, rules, &semester, now, &personID)
		if err != nil {
			return PersonDetails{}, err
		}
		minimums, err := s.staffing.Minimums(ctx, rules, &semester, &personID)
		if err != nil {
			return PersonDetails{}, err
		}
		details.EarlierSemesters = append(details.EarlierSemesters, EarlierSemester{
			Semester: semester, Staffed: counts[personID].Staffed, Excused: minimums.Excusal(personID) != nil,
		})
	}
	return details, nil
}

// semesterData evaluates people's open days in one semester; the zero value has no semester.
type semesterData struct {
	semester *staffing.Semester
	counts   map[uuid.UUID]staffing.Counts
	minimums staffing.Minimums
}

func (d semesterData) standing(personID uuid.UUID, membership roles.Membership) *staffing.SemesterStanding {
	if d.semester == nil {
		return nil
	}
	counts := d.counts[personID]
	return &staffing.SemesterStanding{
		Semester: *d.semester, SignedUp: counts.Staffed + counts.Booked, Minimum: d.minimums.For(personID, membership),
	}
}

func (s *Service) loadSemester(
	ctx context.Context,
	rules staffing.Rules,
	semester *staffing.Semester,
	now time.Time,
) (semesterData, error) {
	if semester == nil {
		return semesterData{}, nil
	}
	counts, err := s.staffing.Counts(ctx, rules, semester, now, nil)
	if err != nil {
		return semesterData{}, err
	}
	minimums, err := s.staffing.Minimums(ctx, rules, semester, nil)
	if err != nil {
		return semesterData{}, err
	}
	return semesterData{semester: semester, counts: counts, minimums: minimums}, nil
}

// roomAccessData is what the room access of everyone on the dashboard is evaluated from.
type roomAccessData struct {
	rules             staffing.RoomAccessRules
	current, previous semesterData
	states            map[uuid.UUID]staffing.RoomAccessState
	today             time.Time
	location          *time.Location
}

func (s *Service) loadRoomAccess(ctx context.Context, rules staffing.Rules, now time.Time) (roomAccessData, error) {
	data := roomAccessData{rules: rules.RoomAccess, today: s.staffing.Today(now), location: s.staffing.Location()}
	current, err := s.staffing.CurrentSemester(ctx, rules, now)
	if err != nil {
		return roomAccessData{}, err
	}
	if data.current, err = s.loadSemester(ctx, rules, current, now); err != nil {
		return roomAccessData{}, err
	}
	ended, err := s.staffing.EndedSemesters(ctx, rules, current, now, 1)
	if err != nil {
		return roomAccessData{}, err
	}
	if len(ended) > 0 {
		if data.previous, err = s.loadSemester(ctx, rules, &ended[0], now); err != nil {
			return roomAccessData{}, err
		}
	}
	data.states, err = s.staffing.RoomAccessStates(ctx)
	return data, err
}

func (d roomAccessData) evaluate(row Row) staffing.RoomAccess {
	facts := staffing.RoomAccessFacts{
		Membership: row.Membership,
		// Without the duty to confirm, or without a published version, there is nothing to confirm.
		LabRulesMet:  row.LaborordnungState != "outdated",
		ProfilePhoto: row.HasProfileImage,
		Current:      d.current.standing(row.PersonID, row.Membership),
		Previous:     d.previous.standing(row.PersonID, row.Membership),
	}
	if state, known := d.states[row.PersonID]; known {
		facts.State = &state
	}
	return staffing.EvaluateRoomAccess(d.rules, facts, d.today, d.location)
}
