package staffing

import (
	"bytes"
	"context"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	staffingdb "github.com/Basmatireis/Makerspace-Core/backend/internal/staffing/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// RoomAccessRules say what a person needs to earn room access. Supervisors can always earn it.
type RoomAccessRules struct {
	Trainees     bool
	OpenDays     bool
	LabRules     bool
	ProfilePhoto bool
}

// Limits of recorded room access, mirrored by the contract.
const (
	MaxRoomAccessNote   = 200
	MaxRoomAccessPeople = 200
)

// RoomAccessState is the latest entry of a person: whether they have access right now and since when.
type RoomAccessState struct {
	HasAccess  bool
	RecordedAt time.Time
}

// RoomAccessEntry is one change in a person's room access history.
type RoomAccessEntry struct {
	ID         uuid.UUID
	HasAccess  bool
	Note       string
	RecordedAt time.Time
	// RecordedBy is empty when the account is gone.
	RecordedBy string
}

// RoomAccessCondition is one requirement for earning room access.
type RoomAccessCondition string

const (
	ConditionMembership   RoomAccessCondition = "membership"
	ConditionOpenDays     RoomAccessCondition = "open_days"
	ConditionLabRules     RoomAccessCondition = "lab_rules"
	ConditionProfilePhoto RoomAccessCondition = "profile_photo"
)

// ConditionResult says whether a person meets a condition.
type ConditionResult struct {
	Condition RoomAccessCondition
	Met       bool
}

// RoomAccessTodo is what has to be done in the access system.
type RoomAccessTodo string

const (
	RoomAccessNone RoomAccessTodo = "none"
	RoomAccessGive RoomAccessTodo = "give"
	RoomAccessTake RoomAccessTodo = "take"
)

// SemesterStanding is a person's open days in one semester against their minimum in it.
type SemesterStanding struct {
	Semester Semester
	SignedUp int
	Minimum  Minimum
}

func (s SemesterStanding) reached() bool { return s.SignedUp >= s.Minimum.Value }

// RoomAccessFacts are what room access is decided from.
type RoomAccessFacts struct {
	Membership   roles.Membership
	LabRulesMet  bool
	ProfilePhoto bool
	// Current is nil without a semester; open days are then no condition.
	Current *SemesterStanding
	// Previous is the last semester that ended before the current one started.
	Previous *SemesterStanding
	State    *RoomAccessState
}

// RoomAccess compares what a person has earned with what is recorded.
type RoomAccess struct {
	State      *RoomAccessState
	Conditions []ConditionResult
	Earned     bool
	Todo       RoomAccessTodo
	Current    *SemesterStanding
	// Missed is the previous semester when its missed minimum is why access should be taken away.
	Missed *SemesterStanding
}

// EvaluateRoomAccess decides whether a person has earned room access and what follows from it. today is a calendar
// date at UTC midnight, location the makerspace's time zone.
func EvaluateRoomAccess(rules RoomAccessRules, facts RoomAccessFacts, today time.Time, location *time.Location) RoomAccess {
	result := RoomAccess{State: facts.State, Current: facts.Current, Todo: RoomAccessNone}
	member := facts.Membership == roles.MembershipSupervisor ||
		(rules.Trainees && facts.Membership == roles.MembershipTrainee)
	result.Conditions = []ConditionResult{{ConditionMembership, member}}
	if facts.Membership.Staffs() {
		if rules.OpenDays && facts.Current != nil {
			result.Conditions = append(result.Conditions, ConditionResult{ConditionOpenDays, facts.Current.reached()})
		}
		if rules.LabRules {
			result.Conditions = append(result.Conditions, ConditionResult{ConditionLabRules, facts.LabRulesMet})
		}
		if rules.ProfilePhoto {
			result.Conditions = append(result.Conditions, ConditionResult{ConditionProfilePhoto, facts.ProfilePhoto})
		}
	}
	result.Earned = !slices.ContainsFunc(result.Conditions, func(c ConditionResult) bool { return !c.Met })
	if facts.State == nil {
		return result
	}
	if !facts.State.HasAccess {
		if result.Earned {
			result.Todo = RoomAccessGive
		}
		return result
	}
	if result.Earned {
		return result
	}
	otherMissing := slices.ContainsFunc(result.Conditions, func(c ConditionResult) bool {
		return !c.Met && c.Condition != ConditionOpenDays
	})
	switch {
	case otherMissing, today.After(facts.Current.Semester.SignUpBy):
		result.Todo = RoomAccessTake
	case missedBefore(facts, location):
		result.Todo, result.Missed = RoomAccessTake, facts.Previous
	}
	return result
}

// missedBefore reports whether the person missed the last ended semester and access was not given again since. Until
// they sign up for enough open days of the new semester, the old one still counts: the default sign-up deadline is the
// last day of a semester, so its missed minimums only show once the next one has begun.
func missedBefore(facts RoomAccessFacts, location *time.Location) bool {
	previous := facts.Previous
	return previous != nil && !previous.reached() &&
		!DateOf(facts.State.RecordedAt, location).After(previous.Semester.EndsOn)
}

func roomAccessRulesOf(row staffingdb.StaffingRule) RoomAccessRules {
	return RoomAccessRules{
		Trainees: row.RoomAccessTrainees, OpenDays: row.RoomAccessOpenDays,
		LabRules: row.RoomAccessLabRules, ProfilePhoto: row.RoomAccessProfilePhoto,
	}
}

// RecordRoomAccess records for every person that access was given or taken away and returns the new entries. People
// whose recorded state already is hasAccess are left unchanged. The audit events never carry the note.
func (s *Service) RecordRoomAccess(
	ctx context.Context,
	principal authorization.Principal,
	personIDs []uuid.UUID,
	hasAccess bool,
	note string,
	requestID *uuid.UUID,
) ([]uuid.UUID, error) {
	if !principal.Has(authorization.OpenDaysManage) {
		return nil, apperror.PermissionDenied
	}
	note = strings.TrimSpace(note)
	if utf8.RuneCountInString(note) > MaxRoomAccessNote {
		return nil, apperror.InvalidField("note must be at most 200 characters")
	}
	personIDs, err := distinctIDs("personIds", personIDs)
	if err != nil {
		return nil, err
	}
	action := "room_access.taken_away"
	if hasAccess {
		action = "room_access.given"
	}
	created := make([]uuid.UUID, 0, len(personIDs))
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		queries := staffingdb.New(tx)
		locked, err := queries.LockPeopleForRoomAccess(ctx, personIDs)
		if err != nil {
			return err
		}
		if len(locked) != len(personIDs) {
			return apperror.NotFound
		}
		latest, err := latestRoomAccess(ctx, queries, personIDs)
		if err != nil {
			return err
		}
		actor := principal.AccountID
		for _, personID := range personIDs {
			if state, known := latest[personID]; known && state.HasAccess == hasAccess {
				continue
			}
			id := ids.New()
			if err := queries.InsertRoomAccessEntry(ctx, staffingdb.InsertRoomAccessEntryParams{
				ID: id, PersonID: personID, HasAccess: hasAccess, Note: note, RecordedByAccountID: &actor,
			}); err != nil {
				return err
			}
			if err := audit.Write(ctx, tx, audit.Event{
				ActorAccountID: &actor,
				Action:         action,
				ResourceType:   "person",
				ResourceID:     &personID,
				RequestID:      requestID,
			}); err != nil {
				return err
			}
			created = append(created, id)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}

// WithdrawRoomAccess removes entries recorded by mistake. Only a person's latest entry can go, so the history never
// changes behind a later one.
func (s *Service) WithdrawRoomAccess(
	ctx context.Context,
	principal authorization.Principal,
	entryIDs []uuid.UUID,
	requestID *uuid.UUID,
) error {
	if !principal.Has(authorization.OpenDaysManage) {
		return apperror.PermissionDenied
	}
	entryIDs, err := distinctIDs("entryIds", entryIDs)
	if err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		queries := staffingdb.New(tx)
		entries, err := queries.ListRoomAccessEntryPeople(ctx, entryIDs)
		if err != nil {
			return err
		}
		if len(entries) != len(entryIDs) {
			return apperror.NotFound
		}
		personIDs := make([]uuid.UUID, 0, len(entries))
		for _, entry := range entries {
			personIDs = append(personIDs, entry.PersonID)
		}
		if _, err := queries.LockPeopleForRoomAccess(ctx, personIDs); err != nil {
			return err
		}
		rows, err := queries.ListLatestRoomAccess(ctx, personIDs)
		if err != nil {
			return err
		}
		latest := make(map[uuid.UUID]uuid.UUID, len(rows))
		for _, row := range rows {
			latest[row.PersonID] = row.ID
		}
		actor := principal.AccountID
		for _, entry := range entries {
			if latest[entry.PersonID] != entry.ID {
				return apperror.StaleWrite
			}
			if _, err := queries.DeleteRoomAccessEntry(ctx, entry.ID); err != nil {
				return err
			}
			if err := audit.Write(ctx, tx, audit.Event{
				ActorAccountID: &actor,
				Action:         "room_access.withdrawn",
				ResourceType:   "person",
				ResourceID:     &entry.PersonID,
				RequestID:      requestID,
			}); err != nil {
				return err
			}
		}
		return nil
	})
}

// RoomAccessStates returns the latest recorded state per person; people without an entry are absent.
func (s *Service) RoomAccessStates(ctx context.Context) (map[uuid.UUID]RoomAccessState, error) {
	return latestRoomAccess(ctx, staffingdb.New(s.pool), nil)
}

func latestRoomAccess(
	ctx context.Context,
	queries *staffingdb.Queries,
	personIDs []uuid.UUID,
) (map[uuid.UUID]RoomAccessState, error) {
	rows, err := queries.ListLatestRoomAccess(ctx, personIDs)
	if err != nil {
		return nil, err
	}
	result := make(map[uuid.UUID]RoomAccessState, len(rows))
	for _, row := range rows {
		result[row.PersonID] = RoomAccessState{HasAccess: row.HasAccess, RecordedAt: row.RecordedAt}
	}
	return result, nil
}

// RoomAccessHistory returns a person's entries, newest first, without a permission check of its own.
func (s *Service) RoomAccessHistory(ctx context.Context, personID uuid.UUID) ([]RoomAccessEntry, error) {
	rows, err := staffingdb.New(s.pool).ListRoomAccessHistory(ctx, personID)
	if err != nil {
		return nil, err
	}
	result := make([]RoomAccessEntry, 0, len(rows))
	for _, row := range rows {
		result = append(result, RoomAccessEntry{
			ID: row.ID, HasAccess: row.HasAccess, Note: row.Note, RecordedAt: row.RecordedAt, RecordedBy: row.RecordedBy,
		})
	}
	return result, nil
}

// EndedSemesters returns up to limit semesters that ended before the given one started, or before today without one,
// newest first.
func (s *Service) EndedSemesters(
	ctx context.Context,
	rules Rules,
	current *Semester,
	now time.Time,
	limit int32,
) ([]Semester, error) {
	before := s.Today(now)
	if current != nil && current.StartsOn.Before(before) {
		before = current.StartsOn
	}
	rows, err := staffingdb.New(s.pool).ListEndedPeriods(ctx, staffingdb.ListEndedPeriodsParams{
		Before: pgtype.Date{Time: before, Valid: true}, MaxRows: limit,
	})
	if err != nil {
		return nil, err
	}
	result := make([]Semester, 0, len(rows))
	for _, row := range rows {
		result = append(result, semesterOf(rules, row.ID, row.Name, row.Status, row.StartsOn, row.EndsOn, row.SignUpDeadline))
	}
	return result, nil
}

// Today is the calendar date in the makerspace's time zone.
func (s *Service) Today(now time.Time) time.Time { return DateOf(now, s.location) }

// Location is the makerspace's time zone.
func (s *Service) Location() *time.Location { return s.location }

// distinctIDs sorts and deduplicates IDs, so locks are always taken in the same order.
func distinctIDs(field string, values []uuid.UUID) ([]uuid.UUID, error) {
	if len(values) == 0 || len(values) > MaxRoomAccessPeople {
		return nil, apperror.InvalidField(field + " must name 1 to 200 entries")
	}
	result := slices.Clone(values)
	slices.SortFunc(result, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	return slices.Compact(result), nil
}
