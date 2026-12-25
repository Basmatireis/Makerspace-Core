package httpapi

import (
	"context"
	"slices"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/google/uuid"
)

func (s *Server) SetMachineWorkingGroup(
	ctx context.Context,
	r openapi.SetMachineWorkingGroupRequestObject,
) (openapi.SetMachineWorkingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil || !r.Body.GroupId.IsSpecified() {
		return nil, invalidRequest("request body is required")
	}
	if err := s.workingGroups.SetMachineGroup(ctx, p, r.MachineId, uuidNullable(r.Body.GroupId), requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.SetMachineWorkingGroup204Response{}, nil
}

func (s *Server) GetMachineHours(
	ctx context.Context,
	r openapi.GetMachineHoursRequestObject,
) (openapi.GetMachineHoursResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	hours, err := s.workingGroups.GetMachineHours(ctx, p, r.MachineId)
	if err != nil {
		return nil, err
	}
	return openapi.GetMachineHours200JSONResponse(machineHoursDTO(hours)), nil
}

func (s *Server) ReadMachineHours(
	ctx context.Context,
	r openapi.ReadMachineHoursRequestObject,
) (openapi.ReadMachineHoursResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	hours, err := s.workingGroups.ReadMachineHours(ctx, p, r.MachineId, r.Body.Hours, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReadMachineHours200JSONResponse(machineHoursDTO(hours)), nil
}

// GetMachineHistory merges the errors the printer has shown into what the working groups know about the machine.
func (s *Server) GetMachineHistory(
	ctx context.Context,
	r openapi.GetMachineHistoryRequestObject,
) (openapi.GetMachineHistoryResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	history, err := s.workingGroups.GetMachineHistory(ctx, p, r.MachineId)
	if err != nil {
		return nil, err
	}
	printerErrors, err := s.printerConnectors.ListPrinterErrors(ctx, p, r.MachineId)
	if err != nil {
		return nil, err
	}
	result := openapi.MachineHistory{
		Items:       make([]openapi.MachineHistoryEntry, 0, len(history.Items)+len(printerErrors)),
		Periods:     make([]openapi.MachineStatusPeriod, 0, len(history.Periods)),
		WindowStart: history.WindowStart,
	}
	for _, item := range history.Items {
		result.Items = append(result.Items, machineHistoryEntryDTO(item))
	}
	for _, item := range printerErrors {
		result.Items = append(result.Items, printerHistoryEntryDTO(item))
	}
	slices.SortStableFunc(result.Items, func(a, b openapi.MachineHistoryEntry) int { return b.At.Compare(a.At) })
	if len(result.Items) > workinggroups.MaxHistoryRows {
		result.Items = result.Items[:workinggroups.MaxHistoryRows]
	}
	for _, period := range history.Periods {
		result.Periods = append(result.Periods, openapi.MachineStatusPeriod{
			Status: openapi.WorkingGroupStatus(period.Status), From: period.From, To: period.To,
		})
	}
	return openapi.GetMachineHistory200JSONResponse(result), nil
}

func (s *Server) RemoveMachineHistoryEntry(
	ctx context.Context,
	r openapi.RemoveMachineHistoryEntryRequestObject,
) (openapi.RemoveMachineHistoryEntryResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.RemoveHistoryEntry(ctx, p, r.MachineId, r.EntryId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.RemoveMachineHistoryEntry204Response{}, nil
}

func (s *Server) LogMachineRepair(
	ctx context.Context,
	r openapi.LogMachineRepairRequestObject,
) (openapi.LogMachineRepairResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err := s.workingGroups.LogRepair(ctx, p, r.MachineId, r.Body.Task, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.LogMachineRepair204Response{}, nil
}

func (s *Server) ListMaintenancePlans(
	ctx context.Context,
	r openapi.ListMaintenancePlansRequestObject,
) (openapi.ListMaintenancePlansResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	plans, err := s.workingGroups.ListPlans(ctx, p, r.Params.MachineId)
	if err != nil {
		return nil, err
	}
	return openapi.ListMaintenancePlans200JSONResponse(maintenancePlanListDTO(plans)), nil
}

func (s *Server) CreateMaintenancePlans(
	ctx context.Context,
	r openapi.CreateMaintenancePlansRequestObject,
) (openapi.CreateMaintenancePlansResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	plans, err := s.workingGroups.CreatePlans(ctx, p, r.Body.MachineIds, workinggroups.PlanInput{
		Task: r.Body.Task, EveryDays: r.Body.EveryDays, EveryRunHours: r.Body.EveryRunHours, EveryRuns: r.Body.EveryRuns,
		Steps: r.Body.Steps, Minutes: r.Body.Minutes, Part: r.Body.Part, BlocksUse: r.Body.BlocksUse, AheadDays: r.Body.AheadDays,
		AssigneePersonID: r.Body.AssigneePersonId,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateMaintenancePlans201JSONResponse(maintenancePlanListDTO(plans)), nil
}

func (s *Server) UpdateMaintenancePlan(
	ctx context.Context,
	r openapi.UpdateMaintenancePlanRequestObject,
) (openapi.UpdateMaintenancePlanResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	plan, err := s.workingGroups.UpdatePlan(ctx, p, r.PlanId, workinggroups.PlanInput{
		Task: r.Body.Task, EveryDays: r.Body.EveryDays, EveryRunHours: r.Body.EveryRunHours, EveryRuns: r.Body.EveryRuns,
		Steps: r.Body.Steps, Minutes: r.Body.Minutes, Part: r.Body.Part, BlocksUse: r.Body.BlocksUse, AheadDays: r.Body.AheadDays,
		AssigneePersonID: r.Body.AssigneePersonId,
	}, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateMaintenancePlan200JSONResponse(maintenancePlanDTO(plan)), nil
}

func (s *Server) DeleteMaintenancePlan(
	ctx context.Context,
	r openapi.DeleteMaintenancePlanRequestObject,
) (openapi.DeleteMaintenancePlanResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.DeletePlan(ctx, p, r.PlanId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteMaintenancePlan204Response{}, nil
}

func (s *Server) StartMaintenance(
	ctx context.Context,
	r openapi.StartMaintenanceRequestObject,
) (openapi.StartMaintenanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	plan, err := s.workingGroups.StartPlan(ctx, p, r.PlanId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.StartMaintenance200JSONResponse(maintenancePlanDTO(plan)), nil
}

func (s *Server) StopMaintenance(
	ctx context.Context,
	r openapi.StopMaintenanceRequestObject,
) (openapi.StopMaintenanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	plan, err := s.workingGroups.StopPlan(ctx, p, r.PlanId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.StopMaintenance200JSONResponse(maintenancePlanDTO(plan)), nil
}

func (s *Server) FinishMaintenance(
	ctx context.Context,
	r openapi.FinishMaintenanceRequestObject,
) (openapi.FinishMaintenanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	plan, err := s.workingGroups.FinishPlan(ctx, p, r.PlanId, defaultString(r.Body.Note), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.FinishMaintenance200JSONResponse(maintenancePlanDTO(plan)), nil
}

func machineHoursDTO(item workinggroups.MachineHours) openapi.MachineHours {
	result := openapi.MachineHours{Hours: item.Hours, RunHours: item.RunHours}
	if item.ReadingHours != nil {
		result.Reading = &struct {
			Hours  float64   `json:"hours"`
			ReadAt time.Time `json:"readAt"`
		}{Hours: *item.ReadingHours, ReadAt: item.ReadAt}
	}
	return result
}

func machineHistoryEntryDTO(item workinggroups.HistoryEntry) openapi.MachineHistoryEntry {
	result := openapi.MachineHistoryEntry{
		Id: item.ID, Kind: openapi.MachineHistoryKind(item.Kind), At: item.At, Text: item.Text, Hours: item.Hours,
		Person: workingGroupPersonDTO(item.Person),
	}
	if item.Note != "" {
		result.Note = &item.Note
	}
	if item.Status != nil {
		status := openapi.WorkingGroupStatus(*item.Status)
		result.Status = &status
	}
	if item.TicketStatus != nil {
		status := openapi.WorkingGroupTicketStatus(*item.TicketStatus)
		result.TicketStatus = &status
	}
	return result
}

func printerHistoryEntryDTO(item printerconnectors.PrinterError) openapi.MachineHistoryEntry {
	result := openapi.MachineHistoryEntry{Id: item.ID, Kind: "printer", At: item.FirstObservedAt, Text: item.Code}
	if item.Title != nil && *item.Title != "" {
		code := item.Code
		result.Text, result.Note = *item.Title, &code
	}
	return result
}

func maintenancePlanListDTO(plans []workinggroups.Plan) openapi.MaintenancePlanList {
	items := make([]openapi.MaintenancePlan, 0, len(plans))
	for _, plan := range plans {
		items = append(items, maintenancePlanDTO(plan))
	}
	return openapi.MaintenancePlanList{Items: items}
}

func maintenancePlanDTO(item workinggroups.Plan) openapi.MaintenancePlan {
	limit := item.Due.Limit
	result := openapi.MaintenancePlan{
		Id: item.ID, MachineId: item.MachineID, MachineName: item.MachineName, Task: item.Task, EveryDays: item.EveryDays,
		EveryRunHours: item.EveryRunHours, EveryRuns: item.EveryRuns, Steps: item.Steps, Minutes: item.Minutes, Part: item.Part,
		BlocksUse: item.BlocksUse, AheadDays: item.AheadDays, Assignee: workingGroupPersonDTO(item.Assignee),
		Due: openapi.MaintenanceDue{
			State: openapi.MaintenanceDueState(item.Due.State), By: openapi.MaintenanceDueBy(item.Due.By), Days: item.Due.Days,
			Used: item.Due.Used, Limit: &limit,
		},
		Records: make([]openapi.MaintenanceRecord, 0, len(item.Records)), IsMine: item.IsMine, CanChange: item.CanChange, Version: item.Version,
	}
	if item.GroupID != nil {
		result.WorkingGroup = &struct {
			Id   uuid.UUID `json:"id"`
			Name string    `json:"name"`
		}{Id: *item.GroupID, Name: item.GroupName}
	}
	if item.WorkingSince != nil {
		result.Working = &struct {
			Person *openapi.WorkingGroupPerson `json:"person,omitempty"`
			Since  time.Time                   `json:"since"`
		}{Person: workingGroupPersonDTO(item.WorkingBy), Since: *item.WorkingSince}
	}
	for _, record := range item.Records {
		result.Records = append(result.Records, openapi.MaintenanceRecord{
			Id: record.ID, Kind: openapi.MaintenanceRecordKind(record.Kind), Note: record.Note, At: record.At,
			Person: workingGroupPersonDTO(record.Person),
		})
	}
	return result
}
