package events

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	eventsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/events/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
)

// ComingUpShift is an upcoming shift the current person is actively assigned to.
type ComingUpShift struct {
	AssignmentID, EventID uuid.UUID
	// PublicID is empty for events that are not public.
	PublicID         string
	EventTitle       string
	ShiftName        string
	PositionName     string
	StartsAt, EndsAt time.Time
	// Version is the version Leave expects; nil when the shift can no longer be left.
	Version *int64
}

// OwnComingUpShifts lists the current person's active assignments on shifts that have not ended, across all events.
// It is scoped to the principal's own person and needs no permission beyond authentication.
func (s *Service) OwnComingUpShifts(
	ctx context.Context,
	principal authorization.Principal,
	now time.Time,
) ([]ComingUpShift, error) {
	rows, err := eventsdb.New(s.pool).ListOwnComingUpShifts(
		ctx,
		eventsdb.ListOwnComingUpShiftsParams{PersonID: &principal.PersonID, Now: now},
	)
	if err != nil {
		return nil, err
	}
	items := make([]ComingUpShift, 0, len(rows))
	for _, row := range rows {
		item := ComingUpShift{
			AssignmentID: row.AssignmentID, EventID: row.EventID, PublicID: row.PublicID,
			EventTitle: row.EventTitle, ShiftName: row.ShiftName, PositionName: row.PositionName,
			StartsAt: row.StartsAt, EndsAt: row.EndsAt,
		}
		if leaveBlock(EventStatus(row.EventStatus), row.EndsAt, now) == "" {
			version := int64(row.Version)
			item.Version = &version
		}
		items = append(items, item)
	}
	return items, nil
}

// ComingUpRegistration is an event the current person is registered for as an attendee.
type ComingUpRegistration struct {
	AttendeeID, EventID uuid.UUID
	// PublicID is empty for events that are not public.
	PublicID   string
	EventTitle string
	// ItemName is the programme item or shift the registration is for; empty for the whole event.
	ItemName         string
	StartsAt, EndsAt time.Time
	// CanCancel is false once the event is completed.
	CanCancel bool
}

// OwnComingUpRegistrations lists the current person's active registrations as an attendee that have not ended, each once
// with its next date. It is scoped to the principal's own person and needs no permission beyond authentication.
func (s *Service) OwnComingUpRegistrations(
	ctx context.Context,
	principal authorization.Principal,
	now time.Time,
) ([]ComingUpRegistration, error) {
	rows, err := eventsdb.New(s.pool).ListOwnComingUpRegistrations(
		ctx,
		eventsdb.ListOwnComingUpRegistrationsParams{PersonID: principal.PersonID, Now: now},
	)
	if err != nil {
		return nil, err
	}
	items := make([]ComingUpRegistration, 0, len(rows))
	for _, row := range rows {
		items = append(items, ComingUpRegistration{
			AttendeeID: row.AttendeeID, EventID: row.EventID, PublicID: row.PublicID,
			EventTitle: row.EventTitle, ItemName: row.ItemName, StartsAt: row.StartsAt, EndsAt: row.EndsAt,
			CanCancel: !EventStatus(row.EventStatus).Closed(),
		})
	}
	return items, nil
}

// OwnShiftStatistics are the ended shifts the current person worked, all time.
type OwnShiftStatistics struct {
	Shifts   int
	Duration time.Duration
	// LastStartedAt is the start of the latest of them; nil without any.
	LastStartedAt *time.Time
}

// OwnShiftStatistics counts the ended shifts the current person worked, all time, with their scheduled duration.
func (s *Service) OwnShiftStatistics(
	ctx context.Context,
	principal authorization.Principal,
	now time.Time,
) (OwnShiftStatistics, error) {
	return s.ShiftStatisticsOf(ctx, principal, principal.PersonID, now)
}

// CanReadShiftStatistics reports whether the principal may see what somebody else did in event shifts: whoever reads
// events and sees who fills a place.
func CanReadShiftStatistics(principal authorization.Principal) bool {
	return canRead(principal) && canSeeHelperNames(principal)
}

// ShiftStatisticsOf are the same figures for any person. Those of somebody else need CanReadShiftStatistics.
func (s *Service) ShiftStatisticsOf(
	ctx context.Context,
	principal authorization.Principal,
	personID uuid.UUID,
	now time.Time,
) (OwnShiftStatistics, error) {
	if personID != principal.PersonID && !CanReadShiftStatistics(principal) {
		return OwnShiftStatistics{}, apperror.PermissionDenied
	}
	row, err := eventsdb.New(s.pool).GetOwnShiftStatistics(
		ctx,
		eventsdb.GetOwnShiftStatisticsParams{PersonID: &personID, Now: now},
	)
	if err != nil {
		return OwnShiftStatistics{}, err
	}
	result := OwnShiftStatistics{
		Shifts:   int(row.Shifts),
		Duration: time.Duration(row.ScheduledSeconds * float64(time.Second)),
	}
	if last, ok := row.LastStartedAt.(time.Time); ok {
		last = last.UTC()
		result.LastStartedAt = &last
	}
	return result, nil
}
