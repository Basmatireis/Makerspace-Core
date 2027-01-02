package httpapi

import (
	"context"

	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/dashboard"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/oapi-codegen/nullable"
)

func (s *Server) GetPersonalDashboard(
	ctx context.Context,
	_ openapi.GetPersonalDashboardRequestObject,
) (openapi.GetPersonalDashboardResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.dashboard.Get(ctx, principal)
	if err != nil {
		return nil, err
	}
	response := openapi.PersonalDashboard{
		Person: openapi.PersonalDashboardPerson{FirstName: result.Person.FirstName, MemberSince: openapi_types.Date{Time: result.Person.MemberSince}},
	}
	comingUp := make([]openapi.ComingUpItem, 0, len(result.ComingUp))
	for _, item := range result.ComingUp {
		comingUp = append(comingUp, openapi.ComingUpItem{
			Kind:              openapi.ComingUpItemKind(item.Kind),
			Id:                item.ID,
			Title:             item.Title,
			StartsAt:          item.StartsAt,
			EndsAt:            item.EndsAt,
			OpenDayId:         item.OpenDayID,
			TimeslotId:        item.TimeslotID,
			PeriodId:          item.PeriodID,
			ShortStaffed:      item.ShortStaffed,
			EventId:           item.EventID,
			PublicId:          item.PublicID,
			EventTitle:        item.EventTitle,
			ShiftName:         item.ShiftName,
			PositionName:      item.PositionName,
			PlaceKind:         (*openapi.StaffingKind)(item.PlaceKind),
			AssignmentVersion: item.AssignmentVersion,
			RegistrationName:  item.RegistrationName,
			CanCancel:         item.CanCancel,
		})
	}
	response.ComingUp = &comingUp
	if result.Staffing != nil {
		response.Staffing = staffingDTO(result.Staffing)
	}
	if result.Statistics != nil {
		response.Statistics = &openapi.PersonalStatistics{
			OpenDaysStaffed: result.Statistics.OpenDaysStaffed,
			OpenDayHours:    result.Statistics.OpenDayHours,
			EventShifts:     result.Statistics.EventShifts,
			EventShiftHours: result.Statistics.EventShiftHours,
			LastStaffedAt:   nullable.NewNullNullable[time.Time](),
			MemberSince:     openapi_types.Date{Time: result.Statistics.MemberSince},
			Membership:      membershipDTO(result.Statistics.Membership),
		}
		if last := result.Statistics.LastStaffedAt; last != nil {
			response.Statistics.LastStaffedAt = nullable.NewNullableWithValue(*last)
		}
		if jobs := result.Statistics.Jobs; jobs != nil {
			response.Statistics.Jobs = jobStatisticsDTO(jobs)
		}
	}
	if result.Balance != nil {
		response.Balance = new(balanceDTO(*result.Balance))
	}
	if result.RecentOrders != nil {
		recent := ownOrdersDTO(result.RecentOrders)
		response.RecentOrders = &recent
	}
	if result.RecentJobs != nil {
		recent := recentJobsDTO(result.RecentJobs)
		response.RecentJobs = &recent
	}
	return openapi.GetPersonalDashboard200JSONResponse(response), nil
}

func (s *Server) GetPersonBalance(
	ctx context.Context,
	request openapi.GetPersonBalanceRequestObject,
) (openapi.GetPersonBalanceResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = s.people.Get(ctx, principal, request.PersonId); err != nil {
		return nil, err
	}
	balance, err := s.dashboard.Balance(ctx, principal, request.PersonId)
	if err != nil {
		return nil, err
	}
	return openapi.GetPersonBalance200JSONResponse(balanceDTO(balance)), nil
}

func (s *Server) GetPersonStatistics(
	ctx context.Context,
	request openapi.GetPersonStatisticsRequestObject,
) (openapi.GetPersonStatisticsResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.dashboard.PersonStatistics(ctx, principal, request.PersonId)
	if err != nil {
		return nil, err
	}
	response := openapi.PersonStatistics{
		MemberSince: openapi_types.Date{Time: result.MemberSince},
		Membership:  membershipDTO(result.Membership),
	}
	if days := result.OpenDays; days != nil {
		response.OpenDaysStaffed = &days.Staffed
		response.OpenDayHours = new(dashboard.Hours(days.Duration))
	}
	if shifts := result.Shifts; shifts != nil {
		response.EventShifts = &shifts.Shifts
		response.EventShiftHours = new(dashboard.Hours(shifts.Duration))
	}
	if result.OpenDays != nil || result.Shifts != nil {
		response.LastStaffedAt = nullable.NewNullNullable[time.Time]()
		if last := result.LastStaffedAt; last != nil {
			response.LastStaffedAt = nullable.NewNullableWithValue(*last)
		}
	}
	if result.Jobs != nil {
		response.Jobs = jobStatisticsDTO(result.Jobs)
		response.RecentJobs = new(recentJobsDTO(result.RecentJobs))
	}
	if result.RecentOrders != nil {
		response.RecentOrders = new(ownOrdersDTO(result.RecentOrders))
	}
	return openapi.GetPersonStatistics200JSONResponse(response), nil
}

func membershipDTO(membership *dashboard.Membership) nullable.Nullable[openapi.PersonalMembership] {
	if membership == nil {
		return nullable.NewNullNullable[openapi.PersonalMembership]()
	}
	return nullable.NewNullableWithValue(openapi.PersonalMembership{
		Membership: openapi.Membership(membership.Membership),
		Since:      membership.Since,
	})
}

func recentJobsDTO(jobs []machinelogbook.OwnRecentJob) []openapi.PersonalRecentJob {
	result := make([]openapi.PersonalRecentJob, 0, len(jobs))
	for _, job := range jobs {
		result = append(result, recentJobDTO(job))
	}
	return result
}

func balanceDTO(balance dashboard.Balance) openapi.PersonalBalance {
	dto := openapi.PersonalBalance{
		UnpaidOrders:      ownOrdersDTO(balance.UnpaidOrders),
		UnbilledJobs:      make([]openapi.PersonalUnbilledJob, 0, len(balance.UnbilledJobs)),
		UnpaidOrdersTotal: balance.UnpaidOrdersTotal,
		UnbilledJobsTotal: balance.UnbilledJobsTotal,
		Total:             balance.Total,
	}
	for _, job := range balance.UnbilledJobs {
		dto.UnbilledJobs = append(dto.UnbilledJobs, openapi.PersonalUnbilledJob{
			Id:          job.ID,
			DisplayId:   job.DisplayID,
			Title:       job.Title,
			MachineName: job.MachineName,
			StartedAt:   job.StartedAt,
			Price:       job.Price.StringFixed(2),
		})
	}
	return dto
}

func ownOrdersDTO(items []orders.OwnOrder) []openapi.PersonalOrder {
	result := make([]openapi.PersonalOrder, 0, len(items))
	for _, order := range items {
		result = append(result, openapi.PersonalOrder{
			Id:                order.ID,
			Reference:         order.Reference,
			Status:            openapi.PersonalOrderStatus(order.Status),
			CreatedAt:         order.CreatedAt,
			ItemSummary:       order.ItemSummary,
			ItemCount:         order.ItemCount,
			NetCharge:         order.NetCharge,
			OutstandingAmount: order.OutstandingAmount,
			SettlementState:   openapi.PersonalOrderSettlementState(order.SettlementState),
			Invoiced:          order.Invoiced,
			Payable:           order.Payable,
		})
	}
	return result
}

func recentJobDTO(job machinelogbook.OwnRecentJob) openapi.PersonalRecentJob {
	dto := openapi.PersonalRecentJob{
		Id:             job.ID,
		DisplayId:      job.DisplayID,
		Title:          job.Title,
		MachineName:    job.MachineName,
		StartedAt:      nullable.NewNullNullable[time.Time](),
		EndedAt:        nullable.NewNullNullable[time.Time](),
		Status:         openapi.WorkItemStatus(job.Status),
		Price:          nullable.NewNullNullable[openapi.Money](),
		Own:            job.Own,
		BillingState:   nullable.NewNullNullable[openapi.JobBillingState](),
		OrderReference: nullable.NewNullNullable[string](),
	}
	if job.StartedAt != nil {
		dto.StartedAt = nullable.NewNullableWithValue(*job.StartedAt)
	}
	if job.EndedAt != nil {
		dto.EndedAt = nullable.NewNullableWithValue(*job.EndedAt)
	}
	if job.Price != nil {
		dto.Price = nullable.NewNullableWithValue(*job.Price)
	}
	if job.Billing != nil {
		dto.BillingState = nullable.NewNullableWithValue(openapi.JobBillingState(*job.Billing))
	}
	if job.OrderReference != nil {
		dto.OrderReference = nullable.NewNullableWithValue(*job.OrderReference)
	}
	return dto
}

func jobStatisticsDTO(jobs *machinelogbook.OwnJobStatistics) *openapi.PersonalJobStatistics {
	dto := &openapi.PersonalJobStatistics{
		Jobs:             jobs.Jobs,
		SuccessfulJobs:   jobs.SuccessfulJobs,
		FailedJobs:       jobs.FailedJobs,
		FinishedJobs:     jobs.FinishedJobs,
		SuccessRate:      nullable.NewNullNullable[int](),
		MaterialGrams:    jobs.MaterialGrams,
		MachineSeconds:   jobs.MachineSeconds,
		FavouriteMachine: nullable.NewNullNullable[openapi.PersonalFavouriteMachine](),
		Machines:         make([]openapi.PersonalMachineTime, 0, len(jobs.Machines)),
		Materials:        make([]openapi.PersonalMaterialUse, 0, len(jobs.Materials)),
		JobsPerMonth:     make([]openapi.PersonalJobMonth, 0, len(jobs.JobsPerMonth)),
	}
	for _, machine := range jobs.Machines {
		dto.Machines = append(dto.Machines, openapi.PersonalMachineTime{
			Name: machine.Name, MachineSeconds: machine.MachineSeconds, Jobs: machine.Jobs,
		})
	}
	for _, material := range jobs.Materials {
		dto.Materials = append(dto.Materials, openapi.PersonalMaterialUse{
			Name: material.Name, Dimension: openapi.MaterialDimension(material.Dimension), Amount: material.Amount,
			Jobs: material.Jobs,
		})
	}
	if jobs.SuccessRate != nil {
		dto.SuccessRate = nullable.NewNullableWithValue(*jobs.SuccessRate)
	}
	if favourite := jobs.FavouriteMachine; favourite != nil {
		dto.FavouriteMachine = nullable.NewNullableWithValue(
			openapi.PersonalFavouriteMachine{Name: favourite.Name, Jobs: favourite.Jobs},
		)
	}
	for _, month := range jobs.JobsPerMonth {
		dto.JobsPerMonth = append(dto.JobsPerMonth, openapi.PersonalJobMonth{Month: month.Month, Jobs: month.Jobs})
	}
	return dto
}

func staffingDTO(section *dashboard.Staffing) *openapi.PersonalDashboardStaffing {
	response := &openapi.PersonalDashboardStaffing{
		Kind:              openapi.StaffingKind(section.Kind),
		Semester:          semesterDTO(section.Semester),
		Minimum:           section.Minimum.Value,
		MinimumSource:     openapi.StaffingMinimumSource(section.Minimum.Source),
		TraineeThreshold:  section.TraineeThreshold,
		WarningWindowDays: section.WarningWindowDays,
		Staffed:           section.Counts.Staffed,
		Booked:            section.Counts.Booked,
		StaffedAsTrainee:  section.Counts.StaffedAsTrainee,
		Days:              make([]openapi.StaffingDay, 0, len(section.Days)),
		Status:            openapi.StaffingStatus(section.Standing.Status),
		Missing:           section.Standing.Missing,
		NextOpenPlace:     nullable.NewNullNullable[openapi.OpenPlace](),
		NextOpenDay:       nullable.NewNullNullable[openapi.NextOpenDayStaffing](),
	}
	for _, day := range section.Days {
		response.Days = append(response.Days, openapi.StaffingDay{
			OpenDayId: day.OpenDayID, StartsAt: day.StartsAt, Ended: day.Ended, AsTrainee: day.AsTrainee,
		})
	}
	if place := section.NextOpenPlace; place != nil {
		response.NextOpenPlace = nullable.NewNullableWithValue(openapi.OpenPlace{
			OpenDayId: place.OpenDayID, PeriodId: place.PeriodID, RequirementId: place.RequirementID,
			StartsAt: place.StartsAt, EndsAt: place.EndsAt, FreePlaces: place.FreePlaces,
		})
	}
	if day := section.NextOpenDay; day != nil {
		response.NextOpenDay = nullable.NewNullableWithValue(openapi.NextOpenDayStaffing{
			OpenDayId: day.OpenDayID, StartsAt: day.StartsAt, EndsAt: day.EndsAt,
			OpenSupervisorPlaces: day.OpenSupervisorPlaces, ShortStaffed: day.ShortStaffed,
		})
	}
	return response
}
