package httpapi

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func wgDateNullable(v *time.Time) nullable.Nullable[openapi_types.Date] {
	if v == nil {
		return nil
	}
	return nullable.NewNullableWithValue(openapi_types.Date{Time: *v})
}

func nullableText[T any](v *T) nullable.Nullable[T] {
	if v == nil {
		return nil
	}
	return nullable.NewNullableWithValue(*v)
}

func wgOptional[T any](v nullable.Nullable[T]) *T {
	if !v.IsSpecified() || v.IsNull() {
		return nil
	}
	value := v.MustGet()
	return &value
}

func optionalDay(v nullable.Nullable[openapi_types.Date]) *time.Time {
	if date := wgOptional(v); date != nil {
		return &date.Time
	}
	return nil
}

type projectBody struct {
	Title, Goal               string
	BudgetSource              openapi.WorkingGroupBudgetSource
	BudgetGroupID             nullable.Nullable[openapi.UUIDv7]
	StartsOn, EndsOn          nullable.Nullable[openapi_types.Date]
	People                    int
	PlannedIncome             string
	Alcohol, AdvanceRequested bool
}

func projectFieldsFrom(v projectBody) workinggroups.ProjectFields {
	return workinggroups.ProjectFields{
		Title: v.Title, Goal: v.Goal,
		Budget:   workinggroups.BudgetChoice{Source: string(v.BudgetSource), GroupID: wgOptional(v.BudgetGroupID)},
		StartsOn: optionalDay(v.StartsOn), EndsOn: optionalDay(v.EndsOn),
		People: v.People, PlannedIncome: v.PlannedIncome, Alcohol: v.Alcohol, AdvanceRequested: v.AdvanceRequested,
	}
}

func budgetChoiceFrom(v openapi.WorkingGroupBudgetChoice) workinggroups.BudgetChoice {
	return workinggroups.BudgetChoice{Source: string(v.Source), GroupID: wgOptional(v.GroupId)}
}

func personNullable(v *workinggroups.Person) nullable.Nullable[openapi.WorkingGroupPerson] {
	return nullableText(workingGroupPersonDTO(v))
}

func projectDTO(v workinggroups.Project) openapi.WorkingGroupProject {
	out := openapi.WorkingGroupProject{
		Id: v.ID, GroupId: nullableText(v.GroupID), GroupName: v.GroupName, Title: v.Title, Goal: v.Goal,
		BudgetSource: openapi.WorkingGroupBudgetSource(v.Budget.Source), BudgetGroupId: nullableText(v.Budget.GroupID), BudgetName: v.BudgetName,
		EventId:  nullableText(v.EventID),
		StartsOn: wgDateNullable(v.StartsOn), EndsOn: wgDateNullable(v.EndsOn), People: int(v.People), PlannedIncome: v.PlannedIncome,
		Alcohol: v.Alcohol, AdvanceRequested: v.AdvanceRequested, Status: openapi.WorkingGroupProjectStatus(v.Status),
		WirefNeeded: v.WiRefNeeded, RequestMissing: v.RequestMissing, Settled: v.Settled,
		HasAwarenessConcept: v.HasAwarenessConcept, AwarenessAdvised: v.AwarenessAdvised, Forms: formDTOs(v.Forms),
		CanEdit: v.CanEdit, CanSubmit: v.CanSubmit, CanDecide: v.CanDecide, CanComplete: v.CanComplete,
		CanReopen: v.CanReopen, CanStop: v.CanStop, CanDelete: v.CanDelete, CanAskAdvance: v.CanAskAdvance, CanAttachConcept: v.CanAttachConcept,
		CreatedAt: v.CreatedAt, Version: v.Version,
		Totals: openapi.WorkingGroupProjectTotals{
			Planned: v.Totals.Planned, InPurchases: v.Totals.InPurchases, Spent: v.Totals.Spent, Left: v.Totals.Left,
		},
		Checklist: openapi.WorkingGroupProjectChecklist{Complete: v.Checklist.Complete, Open: nonNil(v.Checklist.Open)},
		Items:     make([]openapi.WorkingGroupProjectItem, 0, len(v.Items)),
		History:   make([]openapi.WorkingGroupProjectHistoryEntry, 0, len(v.History)),
	}
	if v.EventName != "" {
		out.EventName = &v.EventName
	}
	if a := v.Advance; a != nil {
		advance := openapi.WorkingGroupProjectAdvance{
			FormId: a.FormID, Amount: a.Amount, Status: openapi.WorkingGroupProjectAdvanceStatus(a.Status), Spent: a.Spent, Open: a.Open,
			Payee: personNullable(a.Payee),
		}
		out.Advance = nullable.NewNullableWithValue(advance)
	}
	if v.WiRefNumber != "" {
		out.WirefNumber = &v.WiRefNumber
	}
	if v.CompletionReport != "" {
		out.CompletionReport = &v.CompletionReport
	}
	out.Requester = personNullable(v.Requester)
	for _, item := range v.Items {
		dto := openapi.WorkingGroupProjectItem{
			Id: item.ID, Position: int(item.Position), Text: item.Text, Quantity: int(item.Quantity),
			UnitPrice: item.UnitPrice, PlannedAmount: item.PlannedAmount, Link: item.Link, Note: item.Note,
			NeedsOffers: item.NeedsOffers, OffersWaived: item.OffersWaived, ChosenOfferId: nullableText(item.ChosenOfferID),
			Offers:    make([]openapi.WorkingGroupProjectOffer, 0, len(item.Offers)),
			Purchases: make([]openapi.WorkingGroupProjectPurchase, 0, len(item.Purchases)),
		}
		for _, o := range item.Offers {
			dto.Offers = append(dto.Offers, openapi.WorkingGroupProjectOffer{Id: o.ID, Shop: o.Shop, Price: o.Price, HasFile: o.HasFile})
		}
		for _, pu := range item.Purchases {
			dto.Purchases = append(dto.Purchases, openapi.WorkingGroupProjectPurchase{
				Id: pu.ID, ItemId: nullableText(pu.ItemID), Item: pu.Item, Link: pu.Link, Quantity: int(pu.Quantity),
				UnitPrice: pu.UnitPrice, Status: openapi.WorkingGroupPurchaseStatus(pu.Status), HasAttachment: pu.HasAttachment,
			})
		}
		out.Items = append(out.Items, dto)
	}
	for _, h := range v.History {
		entry := openapi.WorkingGroupProjectHistoryEntry{Status: h.Status, At: h.At}
		if h.Reason != "" {
			entry.Reason = &h.Reason
		}
		if h.Actor != nil {
			entry.Actor = nullable.NewNullableWithValue(*workingGroupPersonDTO(h.Actor))
		}
		out.History = append(out.History, entry)
	}
	out.LinkedTasks = linkedTasksDTO(v.LinkedTasks)
	return out
}

func nonNil(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

func (s *Server) ListWorkingGroupProjects(
	ctx context.Context,
	r openapi.ListWorkingGroupProjectsRequestObject,
) (openapi.ListWorkingGroupProjectsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	filter := workinggroups.ProjectFilter{GroupID: r.Params.GroupId, EventID: r.Params.EventId}
	if r.Params.Status != nil {
		status := string(*r.Params.Status)
		filter.Status = &status
	}
	items, truncated, err := s.workingGroups.ListProjects(ctx, p, filter)
	if err != nil {
		return nil, err
	}
	out := make([]openapi.WorkingGroupProject, 0, len(items))
	for _, item := range items {
		out = append(out, projectDTO(item))
	}
	return openapi.ListWorkingGroupProjects200JSONResponse{Items: out, Truncated: truncated}, nil
}

func (s *Server) CreateWorkingGroupProject(
	ctx context.Context,
	r openapi.CreateWorkingGroupProjectRequestObject,
) (openapi.CreateWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	b := r.Body
	item, err := s.workingGroups.CreateProject(ctx, p, workinggroups.CreateProjectInput{
		GroupID: wgOptional(b.GroupId), EventID: wgOptional(b.EventId),
		ProjectFields: projectFieldsFrom(projectBody{
			Title: b.Title, Goal: b.Goal, BudgetSource: b.BudgetSource, BudgetGroupID: b.BudgetGroupId,
			StartsOn: b.StartsOn, EndsOn: b.EndsOn, People: b.People,
			PlannedIncome: b.PlannedIncome, Alcohol: b.Alcohol, AdvanceRequested: b.AdvanceRequested,
		}),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWorkingGroupProject201JSONResponse(projectDTO(item)), nil
}

func (s *Server) GetWorkingGroupProject(
	ctx context.Context,
	r openapi.GetWorkingGroupProjectRequestObject,
) (openapi.GetWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.GetProject(ctx, p, r.ProjectId)
	if err != nil {
		return nil, err
	}
	return openapi.GetWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) UpdateWorkingGroupProject(
	ctx context.Context,
	r openapi.UpdateWorkingGroupProjectRequestObject,
) (openapi.UpdateWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	b := r.Body
	item, err := s.workingGroups.UpdateProject(ctx, p, r.ProjectId, workinggroups.UpdateProjectInput{
		ExpectedVersion: b.ExpectedVersion,
		ProjectFields: projectFieldsFrom(projectBody{
			Title: b.Title, Goal: b.Goal, BudgetSource: b.BudgetSource, BudgetGroupID: b.BudgetGroupId,
			StartsOn: b.StartsOn, EndsOn: b.EndsOn, People: b.People,
			PlannedIncome: b.PlannedIncome, Alcohol: b.Alcohol, AdvanceRequested: b.AdvanceRequested,
		}),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) DeleteWorkingGroupProject(
	ctx context.Context,
	r openapi.DeleteWorkingGroupProjectRequestObject,
) (openapi.DeleteWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.DeleteProject(ctx, p, r.ProjectId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupProject204Response{}, nil
}

func (s *Server) CreateWorkingGroupProjectItem(
	ctx context.Context,
	r openapi.CreateWorkingGroupProjectItemRequestObject,
) (openapi.CreateWorkingGroupProjectItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.CreateProjectItem(ctx, p, r.ProjectId, workinggroups.ProjectItemInput{
		Text: r.Body.Text, Quantity: r.Body.Quantity,
		UnitPrice: r.Body.UnitPrice, Link: r.Body.Link, Note: r.Body.Note,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWorkingGroupProjectItem201JSONResponse(projectDTO(item)), nil
}

func (s *Server) AddWorkingGroupProjectPurchaseToPlan(
	ctx context.Context,
	r openapi.AddWorkingGroupProjectPurchaseToPlanRequestObject,
) (openapi.AddWorkingGroupProjectPurchaseToPlanResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	project, err := s.workingGroups.AddPurchaseToPlan(ctx, p, r.ProjectId, r.PurchaseId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.AddWorkingGroupProjectPurchaseToPlan201JSONResponse(projectDTO(project)), nil
}

func (s *Server) ReorderWorkingGroupProjectItems(
	ctx context.Context,
	r openapi.ReorderWorkingGroupProjectItemsRequestObject,
) (openapi.ReorderWorkingGroupProjectItemsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.ReorderProjectItems(ctx, p, r.ProjectId, r.Body.ExpectedVersion, r.Body.ItemIds, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReorderWorkingGroupProjectItems200JSONResponse(projectDTO(item)), nil
}

func (s *Server) UpdateWorkingGroupProjectItem(
	ctx context.Context,
	r openapi.UpdateWorkingGroupProjectItemRequestObject,
) (openapi.UpdateWorkingGroupProjectItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.UpdateProjectItem(ctx, p, r.ProjectId, r.ItemId, workinggroups.ProjectItemInput{
		ExpectedVersion: r.Body.ExpectedVersion, Text: r.Body.Text, Quantity: r.Body.Quantity,
		UnitPrice: r.Body.UnitPrice, Link: r.Body.Link, Note: r.Body.Note,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWorkingGroupProjectItem200JSONResponse(projectDTO(item)), nil
}

func (s *Server) DeleteWorkingGroupProjectItem(
	ctx context.Context,
	r openapi.DeleteWorkingGroupProjectItemRequestObject,
) (openapi.DeleteWorkingGroupProjectItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.DeleteProjectItem(ctx, p, r.ProjectId, r.ItemId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupProjectItem200JSONResponse(projectDTO(item)), nil
}

func (s *Server) CreateWorkingGroupProjectOffer(
	ctx context.Context,
	r openapi.CreateWorkingGroupProjectOfferRequestObject,
) (openapi.CreateWorkingGroupProjectOfferResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.CreateProjectOffer(ctx, p, r.ProjectId, r.ItemId, workinggroups.ProjectOfferInput{
		ExpectedVersion: r.Body.ExpectedVersion, Shop: r.Body.Shop, Price: r.Body.Price,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWorkingGroupProjectOffer201JSONResponse(projectDTO(item)), nil
}

func (s *Server) DeleteWorkingGroupProjectOffer(
	ctx context.Context,
	r openapi.DeleteWorkingGroupProjectOfferRequestObject,
) (openapi.DeleteWorkingGroupProjectOfferResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.DeleteProjectOffer(ctx, p, r.ProjectId, r.OfferId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupProjectOffer200JSONResponse(projectDTO(item)), nil
}

func (s *Server) UploadWorkingGroupProjectOfferFile(
	ctx context.Context,
	r openapi.UploadWorkingGroupProjectOfferFileRequestObject,
) (openapi.UploadWorkingGroupProjectOfferFileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.CheckProjectOfferUpload(ctx, p, r.ProjectId); err != nil {
		return nil, err
	}
	upload, err := readFinanceFile(r.Body, r.Params.XFileName, r.Params.XFileContentType)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.SetProjectOfferFile(ctx, p, r.ProjectId, r.OfferId, upload, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWorkingGroupProjectOfferFile200JSONResponse(projectDTO(item)), nil
}

func (s *Server) DownloadWorkingGroupProjectOfferFile(
	ctx context.Context,
	r openapi.DownloadWorkingGroupProjectOfferFileRequestObject,
) (openapi.DownloadWorkingGroupProjectOfferFileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, reader, err := s.workingGroups.OpenProjectOfferFile(ctx, p, r.ProjectId, r.OfferId)
	if err != nil {
		return nil, err
	}
	return openapi.DownloadWorkingGroupProjectOfferFile200ApplicationoctetStreamResponse{
		Body: reader, ContentLength: file.Size,
		Headers: openapi.DownloadWorkingGroupProjectOfferFile200ResponseHeaders{
			CacheControl: "no-store", ContentDisposition: attachmentDisposition(file.OriginalFilename),
			XContentTypeOptions: "nosniff", ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func (s *Server) SubmitWorkingGroupProject(
	ctx context.Context,
	r openapi.SubmitWorkingGroupProjectRequestObject,
) (openapi.SubmitWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.SubmitProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SubmitWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) ReturnWorkingGroupProject(
	ctx context.Context,
	r openapi.ReturnWorkingGroupProjectRequestObject,
) (openapi.ReturnWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.ReturnProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, r.Body.Reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReturnWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) DeclineWorkingGroupProject(
	ctx context.Context,
	r openapi.DeclineWorkingGroupProjectRequestObject,
) (openapi.DeclineWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.DeclineProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, r.Body.Reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeclineWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) ApproveWorkingGroupProject(
	ctx context.Context,
	r openapi.ApproveWorkingGroupProjectRequestObject,
) (openapi.ApproveWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := workinggroups.ApproveProjectInput{ExpectedVersion: r.Body.ExpectedVersion}
	if r.Body.Budget != nil {
		budget := budgetChoiceFrom(*r.Body.Budget)
		input.Budget = &budget
	}
	item, err := s.workingGroups.ApproveProject(ctx, p, r.ProjectId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ApproveWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) RecordWorkingGroupProjectWiRefDecision(
	ctx context.Context,
	r openapi.RecordWorkingGroupProjectWiRefDecisionRequestObject,
) (openapi.RecordWorkingGroupProjectWiRefDecisionResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := workinggroups.WiRefDecisionInput{ExpectedVersion: r.Body.ExpectedVersion, Number: r.Body.Number}
	for _, c := range r.Body.ChosenOffers {
		input.ChosenOffers = append(input.ChosenOffers, workinggroups.ChosenOffer{ItemID: c.ItemId, OfferID: c.OfferId})
	}
	item, err := s.workingGroups.RecordWiRefDecision(ctx, p, r.ProjectId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.RecordWorkingGroupProjectWiRefDecision200JSONResponse(projectDTO(item)), nil
}

func (s *Server) SetWorkingGroupProjectItemOffersWaiver(
	ctx context.Context,
	r openapi.SetWorkingGroupProjectItemOffersWaiverRequestObject,
) (openapi.SetWorkingGroupProjectItemOffersWaiverResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.SetProjectItemOffersWaiver(
		ctx, p, r.ProjectId, r.ItemId, r.Body.ExpectedVersion, r.Body.Waived, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWorkingGroupProjectItemOffersWaiver200JSONResponse(projectDTO(item)), nil
}

func (s *Server) CompleteWorkingGroupProject(
	ctx context.Context,
	r openapi.CompleteWorkingGroupProjectRequestObject,
) (openapi.CompleteWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	report := ""
	if r.Body.Report != nil {
		report = *r.Body.Report
	}
	item, err := s.workingGroups.CompleteProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, report, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CompleteWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) ConvertWorkingGroupPurchaseToProject(
	ctx context.Context,
	r openapi.ConvertWorkingGroupPurchaseToProjectRequestObject,
) (openapi.ConvertWorkingGroupPurchaseToProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.ConvertPurchaseToProject(ctx, p, r.PurchaseId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ConvertWorkingGroupPurchaseToProject201JSONResponse(projectDTO(item)), nil
}

func (s *Server) SetWorkingGroupProjectBudget(
	ctx context.Context,
	r openapi.SetWorkingGroupProjectBudgetRequestObject,
) (openapi.SetWorkingGroupProjectBudgetResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	reason := ""
	if r.Body.Reason != nil {
		reason = *r.Body.Reason
	}
	item, err := s.workingGroups.SetProjectBudget(ctx, p, r.ProjectId, r.Body.ExpectedVersion, budgetChoiceFrom(r.Body.Budget), reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SetWorkingGroupProjectBudget200JSONResponse(projectDTO(item)), nil
}

func (s *Server) SetWorkingGroupProjectEvent(
	ctx context.Context,
	r openapi.SetWorkingGroupProjectEventRequestObject,
) (openapi.SetWorkingGroupProjectEventResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.SetProjectEvent(ctx, p, r.ProjectId, r.Body.ExpectedVersion, wgOptional(r.Body.EventId), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SetWorkingGroupProjectEvent200JSONResponse(projectDTO(item)), nil
}

func (s *Server) ReopenWorkingGroupProject(
	ctx context.Context,
	r openapi.ReopenWorkingGroupProjectRequestObject,
) (openapi.ReopenWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.ReopenProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReopenWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) StopWorkingGroupProject(
	ctx context.Context,
	r openapi.StopWorkingGroupProjectRequestObject,
) (openapi.StopWorkingGroupProjectResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.StopProject(ctx, p, r.ProjectId, r.Body.ExpectedVersion, r.Body.Reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.StopWorkingGroupProject200JSONResponse(projectDTO(item)), nil
}

func (s *Server) CreateWorkingGroupProjectRequestForm(
	ctx context.Context,
	r openapi.CreateWorkingGroupProjectRequestFormRequestObject,
) (openapi.CreateWorkingGroupProjectRequestFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.CreateProjectRequestForm(ctx, p, r.ProjectId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWorkingGroupProjectRequestForm200JSONResponse(projectDTO(item)), nil
}

func (s *Server) RequestWorkingGroupProjectAdvance(
	ctx context.Context,
	r openapi.RequestWorkingGroupProjectAdvanceRequestObject,
) (openapi.RequestWorkingGroupProjectAdvanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.RequestProjectAdvance(ctx, p, r.ProjectId, workinggroups.AdvanceInput{
		ExpectedVersion: r.Body.ExpectedVersion, Amount: r.Body.Amount, IBAN: r.Body.Iban, NeededOn: r.Body.NeededOn.Time,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.RequestWorkingGroupProjectAdvance200JSONResponse(projectDTO(item)), nil
}

func (s *Server) ReturnWorkingGroupProjectAdvance(
	ctx context.Context,
	r openapi.ReturnWorkingGroupProjectAdvanceRequestObject,
) (openapi.ReturnWorkingGroupProjectAdvanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.ReturnProjectAdvance(ctx, p, r.ProjectId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReturnWorkingGroupProjectAdvance200JSONResponse(projectDTO(item)), nil
}

func (s *Server) UploadWorkingGroupProjectAwarenessConcept(
	ctx context.Context,
	r openapi.UploadWorkingGroupProjectAwarenessConceptRequestObject,
) (openapi.UploadWorkingGroupProjectAwarenessConceptResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.CheckConceptUpload(ctx, p, r.ProjectId); err != nil {
		return nil, err
	}
	upload, err := readFinanceFile(r.Body, r.Params.XFileName, r.Params.XFileContentType)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.SetAwarenessConcept(ctx, p, r.ProjectId, upload, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWorkingGroupProjectAwarenessConcept200JSONResponse(projectDTO(item)), nil
}

func (s *Server) DownloadWorkingGroupProjectAwarenessConcept(
	ctx context.Context,
	r openapi.DownloadWorkingGroupProjectAwarenessConceptRequestObject,
) (openapi.DownloadWorkingGroupProjectAwarenessConceptResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, reader, err := s.workingGroups.OpenAwarenessConcept(ctx, p, r.ProjectId)
	if err != nil {
		return nil, err
	}
	return openapi.DownloadWorkingGroupProjectAwarenessConcept200ApplicationoctetStreamResponse{
		Body: reader, ContentLength: file.Size,
		Headers: openapi.DownloadWorkingGroupProjectAwarenessConcept200ResponseHeaders{
			CacheControl: "no-store", ContentDisposition: attachmentDisposition(file.OriginalFilename),
			XContentTypeOptions: "nosniff", ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func (s *Server) DeleteWorkingGroupProjectAwarenessConcept(
	ctx context.Context,
	r openapi.DeleteWorkingGroupProjectAwarenessConceptRequestObject,
) (openapi.DeleteWorkingGroupProjectAwarenessConceptResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.DeleteAwarenessConcept(ctx, p, r.ProjectId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupProjectAwarenessConcept200JSONResponse(projectDTO(item)), nil
}
