package opendays

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	opendaysdb "github.com/Basmatireis/Makerspace-Core/backend/internal/opendays/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ComingUpOpenDay is an upcoming open day the current person is on.
// StartsAt and EndsAt are the times of the timeslot the person holds; a day with several of their timeslots yields
// one entry per timeslot.
type ComingUpOpenDay struct {
	AssignmentID uuid.UUID
	OpenDayID    uuid.UUID
	TimeslotID   uuid.UUID
	PeriodID     uuid.UUID
	PeriodName   string
	// Kind is the place the person holds.
	Kind                 RequirementKind
	StartsAt, EndsAt     time.Time
	OpenSupervisorPlaces int
}

// OpenPlace is an open day with a free place the current person could take.
type OpenPlace struct {
	OpenDayID, PeriodID, TimeslotID, RequirementID uuid.UUID
	StartsAt, EndsAt                               time.Time
	FreePlaces                                     int
}

// OwnComingUp lists the current person's upcoming open days, never another person's.
func (s *Service) OwnComingUp(
	ctx context.Context,
	principal authorization.Principal,
	now time.Time,
) ([]ComingUpOpenDay, error) {
	if !principal.Has(authorization.OpenDaysRead) {
		return nil, apperror.PermissionDenied
	}
	rows, err := opendaysdb.New(s.pool).ListOwnComingUpOpenDays(
		ctx,
		opendaysdb.ListOwnComingUpOpenDaysParams{PersonID: principal.PersonID, Now: now},
	)
	if err != nil {
		return nil, err
	}
	items := make([]ComingUpOpenDay, 0, len(rows))
	for _, row := range rows {
		items = append(items, ComingUpOpenDay{
			AssignmentID: row.AssignmentID, OpenDayID: row.OpenDayID, TimeslotID: row.TimeslotID, PeriodID: row.PeriodID,
			PeriodName: row.PeriodName, Kind: RequirementKind(row.Kind),
			StartsAt: row.StartsAt, EndsAt: row.EndsAt, OpenSupervisorPlaces: int(row.OpenSupervisorPlaces),
		})
	}
	return items, nil
}

// NextOpenPlace finds the next open day starting within window where the current person is not on yet and a place
// of the given kind is free and open to them; nil when there is none.
func (s *Service) NextOpenPlace(
	ctx context.Context,
	principal authorization.Principal,
	kind RequirementKind,
	now time.Time,
	window time.Duration,
) (*OpenPlace, error) {
	if !principal.Has(authorization.OpenDaysRead) {
		return nil, apperror.PermissionDenied
	}
	row, err := opendaysdb.New(s.pool).GetNextOpenPlace(ctx, opendaysdb.GetNextOpenPlaceParams{
		Kind: string(kind), Now: now, Until: now.Add(window), PersonID: principal.PersonID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &OpenPlace{
		OpenDayID: row.OpenDayID, PeriodID: row.PeriodID, TimeslotID: row.TimeslotID, RequirementID: row.RequirementID,
		StartsAt: row.StartsAt, EndsAt: row.EndsAt, FreePlaces: int(row.FreePlaces),
	}, nil
}

// OwnStatistics are the ended open days the current person staffed, all time.
type OwnStatistics struct {
	Staffed  int
	Duration time.Duration
	// LastStartedAt is the start of the latest ended timeslot they held; nil without any.
	LastStartedAt *time.Time
}

// OwnStatistics counts the ended open days the current person staffed, all time, with the scheduled duration of
// their ended timeslots.
func (s *Service) OwnStatistics(
	ctx context.Context,
	principal authorization.Principal,
	now time.Time,
) (OwnStatistics, error) {
	return s.StatisticsOf(ctx, principal, principal.PersonID, now)
}

// StatisticsOf are the same figures for any person. Those of somebody else need `supervisor_dashboard.read`.
func (s *Service) StatisticsOf(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
	now time.Time,
) (OwnStatistics, error) {
	if personID != principal.PersonID && !principal.Has(authorization.SupervisorDashboardRead) {
		return OwnStatistics{}, apperror.PermissionDenied
	}
	row, err := opendaysdb.New(s.pool).GetOwnOpenDayStatistics(
		ctx,
		opendaysdb.GetOwnOpenDayStatisticsParams{PersonID: personID, Now: now},
	)
	if err != nil {
		return OwnStatistics{}, err
	}
	result := OwnStatistics{
		Staffed:  int(row.Staffed),
		Duration: time.Duration(row.ScheduledSeconds * float64(time.Second)),
	}
	if last, ok := row.LastStartedAt.(time.Time); ok {
		last = last.UTC()
		result.LastStartedAt = &last
	}
	return result, nil
}
