package httpapi

import (
	"context"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/supervisors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func (s *Server) GetSupervisorDashboard(
	ctx context.Context,
	request openapi.GetSupervisorDashboardRequestObject,
) (openapi.GetSupervisorDashboardResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	dashboard, err := s.supervisors.Get(ctx, principal, request.Params.PeriodId)
	if err != nil {
		return nil, err
	}
	rows := make([]openapi.SupervisorRow, 0, len(dashboard.Supervisors))
	for _, supervisor := range dashboard.Supervisors {
		rows = append(rows, supervisorRowDTO(supervisor))
	}
	return openapi.GetSupervisorDashboard200JSONResponse{
		Semester:    semesterDTO(dashboard.Semester),
		Rules:       staffingRulesDTO(dashboard.Rules),
		Supervisors: rows,
		Totals: openapi.SupervisorTotals{
			Supervisors:           dashboard.Totals.Supervisors,
			ProfileImagesComplete: dashboard.Totals.ProfileImagesComplete,
			LaborordnungCurrent:   dashboard.Totals.LaborordnungCurrent,
			LaborordnungOutdated:  dashboard.Totals.LaborordnungOutdated,
		},
	}, nil
}

func supervisorRowDTO(supervisor supervisors.Row) openapi.SupervisorRow {
	row := openapi.SupervisorRow{
		PersonId:             supervisor.PersonID,
		PersonVersion:        supervisor.PersonVersion,
		Name:                 supervisor.Name,
		Membership:           openapi.Membership(supervisor.Membership),
		ExtraRoles:           supervisor.ExtraRoles,
		Competencies:         competencyDTOs(supervisor.Competencies),
		HasProfileImage:      supervisor.HasProfileImage,
		LaborordnungState:    openapi.SupervisorRowLaborordnungState(supervisor.LaborordnungState),
		Staffed:              supervisor.Counts.Staffed,
		Booked:               supervisor.Counts.Booked,
		StaffedAsTrainee:     supervisor.Counts.StaffedAsTrainee,
		Minimum:              supervisor.Minimum.Value,
		MinimumSource:        openapi.StaffingMinimumSource(supervisor.Minimum.Source),
		MinimumExceptionRole: nullable.NewNullNullable[string](),
		Excused:              supervisor.Excusal != nil,
		ExcusalReason:        nullable.NewNullNullable[string](),
		Status:               openapi.StaffingStatus(supervisor.Standing.Status),
		Missing:              supervisor.Standing.Missing,
		MemberSince:          openapi_types.Date{Time: supervisor.MemberSince},
		LastOpenDayAt:        nullable.NewNullNullable[time.Time](),
		NextAssignment:       nullable.NewNullNullable[openapi.StaffingNextAssignment](),
		WorkingGroups:        supervisor.WorkingGroups,
		RoomAccess:           roomAccessDTO(supervisor.RoomAccess),
	}
	if row.WorkingGroups == nil {
		row.WorkingGroups = []string{}
	}
	if row.ExtraRoles == nil {
		row.ExtraRoles = []string{}
	}
	if supervisor.Minimum.ExceptionRole != nil {
		row.MinimumExceptionRole = nullable.NewNullableWithValue(*supervisor.Minimum.ExceptionRole)
	}
	if supervisor.Excusal != nil && supervisor.Excusal.Reason != "" {
		row.ExcusalReason = nullable.NewNullableWithValue(supervisor.Excusal.Reason)
	}
	if supervisor.LastOpenDayAt != nil {
		row.LastOpenDayAt = nullable.NewNullableWithValue(*supervisor.LastOpenDayAt)
	}
	if next := supervisor.NextAssignment; next != nil {
		row.NextAssignment = nullable.NewNullableWithValue(openapi.StaffingNextAssignment{
			OpenDayId: next.OpenDayID, StartsAt: next.StartsAt, EndsAt: next.EndsAt,
		})
	}
	return row
}

func (s *Server) GetStaffingPerson(
	ctx context.Context,
	request openapi.GetStaffingPersonRequestObject,
) (openapi.GetStaffingPersonResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	person, err := s.supervisors.Person(ctx, principal, request.PersonId)
	if err != nil {
		return nil, err
	}
	response := openapi.GetStaffingPerson200JSONResponse{
		Email:             nullable.NewNullNullable[string](),
		RoomAccessHistory: make([]openapi.RoomAccessEntry, 0, len(person.RoomAccessHistory)),
		EarlierSemesters:  make([]openapi.StaffingEarlierSemester, 0, len(person.EarlierSemesters)),
	}
	if person.Email != nil {
		response.Email = nullable.NewNullableWithValue(*person.Email)
	}
	for _, entry := range person.RoomAccessHistory {
		item := openapi.RoomAccessEntry{
			Id: entry.ID, HasAccess: entry.HasAccess, Note: entry.Note, RecordedAt: entry.RecordedAt,
			RecordedBy: nullable.NewNullNullable[string](),
		}
		if entry.RecordedBy != "" {
			item.RecordedBy = nullable.NewNullableWithValue(entry.RecordedBy)
		}
		response.RoomAccessHistory = append(response.RoomAccessHistory, item)
	}
	for _, earlier := range person.EarlierSemesters {
		response.EarlierSemesters = append(response.EarlierSemesters, openapi.StaffingEarlierSemester{
			PeriodId: earlier.Semester.ID, Name: earlier.Semester.Name, Staffed: earlier.Staffed, Excused: earlier.Excused,
		})
	}
	return response, nil
}

func roomAccessDTO(access staffing.RoomAccess) openapi.StaffingRoomAccess {
	response := openapi.StaffingRoomAccess{
		HasAccess:      nullable.NewNullNullable[bool](),
		Since:          nullable.NewNullNullable[time.Time](),
		Earned:         access.Earned,
		Todo:           openapi.RoomAccessTodo(access.Todo),
		Conditions:     make([]openapi.RoomAccessCondition, 0, len(access.Conditions)),
		OpenDays:       roomAccessOpenDaysDTO(access.Current),
		MissedSemester: roomAccessOpenDaysDTO(access.Missed),
	}
	if access.State != nil {
		response.HasAccess = nullable.NewNullableWithValue(access.State.HasAccess)
		response.Since = nullable.NewNullableWithValue(access.State.RecordedAt)
	}
	for _, result := range access.Conditions {
		response.Conditions = append(response.Conditions, openapi.RoomAccessCondition{
			Id: openapi.RoomAccessConditionId(result.Condition), Met: result.Met,
		})
	}
	return response
}

func roomAccessOpenDaysDTO(standing *staffing.SemesterStanding) nullable.Nullable[openapi.RoomAccessOpenDays] {
	if standing == nil {
		return nullable.NewNullNullable[openapi.RoomAccessOpenDays]()
	}
	return nullable.NewNullableWithValue(openapi.RoomAccessOpenDays{
		Semester: standing.Semester.Name, SignedUp: standing.SignedUp, Minimum: standing.Minimum.Value,
		Excused: standing.Minimum.Source == staffing.SourceExcused,
	})
}

func semesterDTO(semester *staffing.Semester) nullable.Nullable[openapi.Semester] {
	if semester == nil {
		return nullable.NewNullNullable[openapi.Semester]()
	}
	return nullable.NewNullableWithValue(openapi.Semester{
		PeriodId: semester.ID,
		Name:     semester.Name,
		StartsOn: openapi_types.Date{Time: semester.StartsOn},
		EndsOn:   openapi_types.Date{Time: semester.EndsOn},
		SignUpBy: openapi_types.Date{Time: semester.SignUpBy},
	})
}
