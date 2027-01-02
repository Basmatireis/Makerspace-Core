package httpapi

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func (s *Server) ListProcesses(
	ctx context.Context,
	_ openapi.ListProcessesRequestObject,
) (openapi.ListProcessesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.machineLogbook.ListProcesses(ctx, p)
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.Process, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlProcessDTO(item))
	}
	return openapi.ListProcesses200JSONResponse{Items: dto}, nil
}

func (s *Server) CreateProcess(
	ctx context.Context,
	r openapi.CreateProcessRequestObject,
) (openapi.CreateProcessResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	var measures []machinelogbook.ProcessMeasure
	if r.Body.Measures != nil {
		measures = processMeasuresInput(*r.Body.Measures)
	}
	item, err := s.machineLogbook.CreateProcess(
		ctx,
		p,
		r.Body.Name,
		machinelogbook.ProcessIntegration(r.Body.Integration),
		measures,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreateProcess201JSONResponse(mlProcessDTO(item)), nil
}

func (s *Server) UpdateProcess(
	ctx context.Context,
	r openapi.UpdateProcessRequestObject,
) (openapi.UpdateProcessResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	changes := machinelogbook.ProcessChanges{Name: r.Body.Name, Active: r.Body.Active}
	if r.Body.Integration != nil {
		integration := machinelogbook.ProcessIntegration(*r.Body.Integration)
		changes.Integration = &integration
	}
	if r.Body.Measures != nil {
		measures := processMeasuresInput(*r.Body.Measures)
		changes.Measures = &measures
	}
	item, err := s.machineLogbook.UpdateProcess(
		ctx,
		p,
		r.ProcessId,
		r.Body.ExpectedVersion,
		changes,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateProcess200JSONResponse(mlProcessDTO(item)), nil
}

func (s *Server) ListMachines(
	ctx context.Context,
	r openapi.ListMachinesRequestObject,
) (openapi.ListMachinesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, total, err := s.machineLogbook.ListMachines(
		ctx,
		p,
		defaultString(r.Params.Search),
		stringEnum(r.Params.Status),
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.Machine, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlMachineDTO(item))
	}
	return openapi.ListMachines200JSONResponse{
		Items:    dto,
		Page:     defaultInt(r.Params.Page, 1),
		PageSize: defaultInt(r.Params.PageSize, 25),
		Total:    total,
	}, nil
}

func (s *Server) CreateMachine(
	ctx context.Context,
	r openapi.CreateMachineRequestObject,
) (openapi.CreateMachineResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.CreateMachine(
		ctx,
		p,
		r.Body.ProcessId,
		r.Body.Name,
		machinelogbook.MachineStatus(r.Body.Status),
		nullableStringPointer(r.Body.ExternalIdentifier),
		r.Body.AutomaticCollectionEnabled,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreateMachine201JSONResponse(mlMachineDTO(item)), nil
}

func (s *Server) GetMachine(
	ctx context.Context,
	r openapi.GetMachineRequestObject,
) (openapi.GetMachineResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.machineLogbook.GetMachine(ctx, p, r.MachineId)
	if err != nil {
		return nil, err
	}
	return openapi.GetMachine200JSONResponse(mlMachineDTO(item)), nil
}

func (s *Server) UpdateMachine(
	ctx context.Context,
	r openapi.UpdateMachineRequestObject,
) (openapi.UpdateMachineResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.UpdateMachine(
		ctx,
		p,
		r.MachineId,
		r.Body.ExpectedVersion,
		r.Body.ProcessId,
		r.Body.Name,
		machinelogbook.MachineStatus(r.Body.Status),
		nullableStringPointer(r.Body.ExternalIdentifier),
		r.Body.AutomaticCollectionEnabled,
		machinelogbook.MachineDetails{
			SerialNumber:    machineChange(r.Body.SerialNumber, func(v string) string { return v }),
			InventoryNumber: machineChange(r.Body.InventoryNumber, func(v string) string { return v }),
			BoughtOn:        machineChange(r.Body.BoughtOn, func(v openapi_types.Date) time.Time { return v.Time }),
			WarrantyUntil:   machineChange(r.Body.WarrantyUntil, func(v openapi_types.Date) time.Time { return v.Time }),
			Icon:            machineChange(r.Body.Icon, func(v openapi.ItemIcon) string { return string(v) }),
		},
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateMachine200JSONResponse(mlMachineDTO(item)), nil
}

func machineChange[T, V any](value nullable.Nullable[T], convert func(T) V) machinelogbook.Change[V] {
	if !value.IsSpecified() || value.IsNull() {
		return machinelogbook.Change[V]{Set: value.IsSpecified()}
	}
	converted := convert(value.MustGet())
	return machinelogbook.Change[V]{Set: true, Value: &converted}
}

func (s *Server) DeleteMachine(
	ctx context.Context,
	r openapi.DeleteMachineRequestObject,
) (openapi.DeleteMachineResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err = s.machineLogbook.DeleteMachine(
		ctx,
		p,
		r.MachineId,
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeleteMachine204Response{}, nil
}

func (s *Server) ListMachineJobs(
	ctx context.Context,
	r openapi.ListMachineJobsRequestObject,
) (openapi.ListMachineJobsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, total, err := s.machineLogbook.ListJobs(
		ctx,
		p,
		machinelogbook.JobFilters{
			Search:     defaultString(r.Params.Search),
			MachineID:  r.Params.MachineId,
			CustomerID: r.Params.CustomerId,
			OperatorID: r.Params.OperatorPersonId,
			MaterialID: r.Params.MaterialId,
			Outcome:    optional.Convert[machinelogbook.JobOutcome](r.Params.Outcome),
			From:       r.Params.From,
			To:         r.Params.To,
			Page:       defaultInt(r.Params.Page, 1),
			PageSize:   defaultInt(r.Params.PageSize, 25),
		},
	)
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.MachineJob, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlJobDTO(item))
	}
	return openapi.ListMachineJobs200JSONResponse{
		Items:    dto,
		Page:     defaultInt(r.Params.Page, 1),
		PageSize: defaultInt(r.Params.PageSize, 25),
		Total:    total,
	}, nil
}

func (s *Server) CreateMachineJob(
	ctx context.Context,
	r openapi.CreateMachineJobRequestObject,
) (openapi.CreateMachineJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	run := manualRunInput(r.Body.Run)
	outcome := machinelogbook.JobOutcome("")
	if run.Outcome != nil {
		outcome = machinelogbook.JobOutcome(*run.Outcome)
	}
	item, err := s.machineLogbook.CreateManualJob(
		ctx,
		p,
		machinelogbook.JobInput{
			MachineID:         r.Body.MachineId,
			StartsAt:          run.StartsAt,
			EndsAt:            run.EndsAt,
			Customer:          partyInput(r.Body.Customer),
			OperatorPersonID:  r.Body.OperatorPersonId,
			Outcome:           outcome,
			Title:             nullableStringPointer(r.Body.Title),
			Notes:             nullableStringPointer(r.Body.Notes),
			PricingGroupID:    uuidNullable(r.Body.PricingGroupId),
			Usages:            run.Usages,
			Measures:          run.Measures,
			HiddenFromSignage: r.Body.HiddenFromSignage != nil && *r.Body.HiddenFromSignage,
		},
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreateMachineJob201JSONResponse(mlJobDTO(item)), nil
}

func (s *Server) GetMachineJob(
	ctx context.Context,
	r openapi.GetMachineJobRequestObject,
) (openapi.GetMachineJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.machineLogbook.GetJob(ctx, p, r.MachineJobId)
	if err != nil {
		return nil, err
	}
	return openapi.GetMachineJob200JSONResponse(mlJobDTO(item)), nil
}

func (s *Server) UpdateMachineJob(
	ctx context.Context,
	r openapi.UpdateMachineJobRequestObject,
) (openapi.UpdateMachineJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	customer := machinelogbook.PartyReference{}
	if r.Body.Customer != nil {
		customer = partyInput(*r.Body.Customer)
	}
	item, err := s.machineLogbook.UpdateJobFacts(
		ctx,
		p,
		r.MachineJobId,
		r.Body.ExpectedVersion,
		machinelogbook.JobUpdate{
			MachineID:         r.Body.MachineId,
			Customer:          customer,
			OperatorPersonID:  r.Body.OperatorPersonId,
			OutcomeOverride:   optional.Convert[machinelogbook.RunOutcome](nullableStringPointer(r.Body.OutcomeOverride)),
			Title:             nullableStringPointer(r.Body.Title),
			Notes:             nullableStringPointer(r.Body.Notes),
			PricingGroupID:    uuidNullable(r.Body.PricingGroupId),
			HiddenFromSignage: r.Body.HiddenFromSignage,
		},
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateMachineJob200JSONResponse(mlJobDTO(item)), nil
}

func (s *Server) SetMachineJobPriceAdjustment(
	ctx context.Context,
	r openapi.SetMachineJobPriceAdjustmentRequestObject,
) (openapi.SetMachineJobPriceAdjustmentResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.SetJobPriceAdjustment(
		ctx,
		p,
		r.MachineJobId,
		r.Body.ExpectedVersion,
		machinelogbook.PriceAdjustmentKind(r.Body.Kind),
		r.Body.Value,
		r.Body.Reason,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetMachineJobPriceAdjustment200JSONResponse(mlJobDTO(item)), nil
}

func (s *Server) ClearMachineJobPriceAdjustment(
	ctx context.Context,
	r openapi.ClearMachineJobPriceAdjustmentRequestObject,
) (openapi.ClearMachineJobPriceAdjustmentResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.ClearJobPriceAdjustment(
		ctx,
		p,
		r.MachineJobId,
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.ClearMachineJobPriceAdjustment200JSONResponse(mlJobDTO(item)), nil
}
func derefSlice[T any](values *[]T) []T {
	if values == nil {
		return nil
	}
	return *values
}
func stringSlice[T ~string](values *[]T) []string {
	result := make([]string, 0, len(derefSlice(values)))
	for _, v := range derefSlice(values) {
		result = append(result, string(v))
	}
	return result
}

func (s *Server) ListMachineLogbookWorkItems(
	ctx context.Context,
	r openapi.ListMachineLogbookWorkItemsRequestObject,
) (openapi.ListMachineLogbookWorkItemsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	page, size := defaultInt(r.Params.Page, 1), defaultInt(r.Params.PageSize, 25)
	items, total, err := s.machineLogbook.ListWorkItems(
		ctx,
		p,
		machinelogbook.WorkItemFilters{
			Search:   defaultString(r.Params.Search),
			Statuses: optional.ConvertSlice[machinelogbook.WorkItemStatus](stringSlice(r.Params.Status)),
			Sources:  optional.ConvertSlice[machinelogbook.RunSource](stringSlice(r.Params.Source)),
			Billing: optional.ConvertSlice[machinelogbook.BillingState](stringSlice(
				r.Params.Billing,
			)),
			Attention:   r.Params.Attention != nil && *r.Params.Attention,
			MachineIDs:  derefSlice(r.Params.MachineId),
			MaterialIDs: derefSlice(r.Params.MaterialId),
			CustomerID:  r.Params.CustomerId,
			OperatorID:  r.Params.OperatorPersonId,
			From:        r.Params.From,
			To:          r.Params.To,
			Sort:        defaultString(stringEnum(r.Params.Sort)),
			Direction:   machinelogbook.SortDirection(defaultString(stringEnum(r.Params.Direction))),
			Page:        page,
			PageSize:    size,
		},
	)
	if err != nil {
		return nil, err
	}
	return openapi.ListMachineLogbookWorkItems200JSONResponse{
		Items:    mlWorkItemDTOs(items),
		Page:     page,
		PageSize: size,
		Total:    total,
	}, nil
}

func (s *Server) ListMachineActivity(
	ctx context.Context,
	_ openapi.ListMachineActivityRequestObject,
) (openapi.ListMachineActivityResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.machineLogbook.MachineActivity(ctx, p)
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.MachineActivity, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlMachineActivityDTO(item))
	}
	return openapi.ListMachineActivity200JSONResponse{Items: dto}, nil
}

func (s *Server) GetMachineLogbookOverview(
	ctx context.Context,
	_ openapi.GetMachineLogbookOverviewRequestObject,
) (openapi.GetMachineLogbookOverviewResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.machineLogbook.Overview(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.GetMachineLogbookOverview200JSONResponse(mlOverviewDTO(item)), nil
}

func (s *Server) GetMachineLogbookStatistics(
	ctx context.Context,
	r openapi.GetMachineLogbookStatisticsRequestObject,
) (openapi.GetMachineLogbookStatisticsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	from, to := utcDayBounds(r.Params.From.Time, r.Params.To.Time)
	item, err := s.machineLogbook.Statistics(ctx, p, from, to)
	if err != nil {
		return nil, err
	}
	return openapi.GetMachineLogbookStatistics200JSONResponse(mlStatisticsDTO(item)), nil
}

func valueString[T ~string](value *T) string {
	if value == nil {
		return ""
	}
	return string(*value)
}

func (s *Server) DeleteMachineJob(
	ctx context.Context,
	r openapi.DeleteMachineJobRequestObject,
) (openapi.DeleteMachineJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err := s.machineLogbook.DeleteJob(
		ctx,
		p,
		r.MachineJobId,
		machinelogbook.DeleteJobInput{
			ExpectedVersion:    r.Body.ExpectedVersion,
			ReverseConsumption: r.Body.ReverseConsumption,
			DeleteRecordedRuns: r.Body.DeleteRecordedRuns,
		},
		requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeleteMachineJob204Response{}, nil
}

func (s *Server) RepriceMachineJob(
	ctx context.Context,
	r openapi.RepriceMachineJobRequestObject,
) (openapi.RepriceMachineJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.RepriceMachineJob(
		ctx,
		p,
		r.MachineJobId,
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.RepriceMachineJob200JSONResponse(mlJobDTO(item)), nil
}
