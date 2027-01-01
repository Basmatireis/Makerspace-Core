package httpapi

import (
	"bytes"
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func formNullable(v *workinggroups.Form) nullable.Nullable[openapi.WorkingGroupForm] {
	if v == nil {
		return nil
	}
	return nullable.NewNullableWithValue(formDTO(*v))
}

func formDTOs(items []workinggroups.Form) []openapi.WorkingGroupForm {
	out := make([]openapi.WorkingGroupForm, 0, len(items))
	for _, item := range items {
		out = append(out, formDTO(item))
	}
	return out
}

func formDTO(v workinggroups.Form) openapi.WorkingGroupForm {
	out := openapi.WorkingGroupForm{
		Id: v.ID, Kind: openapi.WorkingGroupFormKind(v.Kind), Status: openapi.WorkingGroupFormStatus(v.Status), Title: v.Title,
		ProjectId: nullableText(v.ProjectID), ProjectNumber: v.ProjectNumber, Payee: personNullable(v.Payee), PayeeName: v.PayeeName,
		Amount: v.Amount, TransferOn: wgDateNullable(v.TransferOn), CreatedBy: personNullable(v.CreatedBy), CreatedAt: v.CreatedAt,
		Invoices: make([]openapi.WorkingGroupFormInvoice, 0, len(v.Invoices)), HasSignedFile: v.HasSignedFile,
		Signatures: make([]openapi.WorkingGroupFormSignature, 0, len(v.Signatures)), OnPaper: v.OnPaper,
		SentAt: nullableText(v.SentAt), SentBy: personNullable(v.SentBy), DoneAt: nullableText(v.DoneAt),
		CanEdit: v.CanEdit, CanWithdraw: v.CanWithdraw, CanDownload: v.CanDownload, CanSign: v.CanSign, CanSend: v.CanSend,
		CanAnswer: v.CanAnswer, WithRequest: v.WithRequest, OfferFiles: v.OfferFiles, Version: v.Version,
	}
	if v.Pay != "" {
		out.Pay = nullable.NewNullableWithValue(openapi.WorkingGroupFormPay(v.Pay))
	}
	if v.IBAN != "" {
		out.Iban = nullable.NewNullableWithValue(v.IBAN)
	}
	if v.WaitingFor != "" {
		out.WaitingFor = nullable.NewNullableWithValue(openapi.WorkingGroupFormWaitingFor(v.WaitingFor))
	}
	if v.AnswerReason != "" {
		out.AnswerReason = &v.AnswerReason
	}
	for _, invoice := range v.Invoices {
		out.Invoices = append(out.Invoices, openapi.WorkingGroupFormInvoice{
			Id: invoice.ID, Text: invoice.Text, Date: openapi_types.Date{Time: invoice.Date}, Amount: invoice.Amount,
			Original: openapi.WorkingGroupInvoiceOriginal(invoice.Original), HasFile: invoice.HasFile, PurchaseIds: invoice.PurchaseIDs,
		})
	}
	for _, signature := range v.Signatures {
		out.Signatures = append(out.Signatures, openapi.WorkingGroupFormSignature{
			Signer: signature.Signer, Issuer: signature.Issuer, Intact: signature.Intact, Qualified: signature.Qualified,
			SignedAt: nullableText(signature.SignedAt),
		})
	}
	return out
}

func formTemplateDTO(v workinggroups.FormTemplate) openapi.WorkingGroupFormTemplate {
	return openapi.WorkingGroupFormTemplate{
		Kind: openapi.WorkingGroupFormKind(v.Kind), Uploaded: v.UploadedAt != nil, UploadedAt: nullableText(v.UploadedAt),
	}
}

func formTemplatesDTO(items []workinggroups.FormTemplate) openapi.WorkingGroupFormTemplateList {
	out := openapi.WorkingGroupFormTemplateList{Items: make([]openapi.WorkingGroupFormTemplate, 0, len(items))}
	for _, item := range items {
		out.Items = append(out.Items, formTemplateDTO(item))
	}
	return out
}

func eventMoneyDTO(v workinggroups.EventMoney) openapi.EventMoney {
	out := openapi.EventMoney{
		WorkingGroupId: nullableText(v.GroupID), WorkingGroupName: v.GroupName, BudgetSource: openapi.WorkingGroupBudgetSource(v.Budget.Source),
		BudgetGroupId: nullableText(v.Budget.GroupID), BudgetName: v.BudgetName, ProjectRequestNeeded: v.ProjectRequestNeeded,
		HasProject: v.HasProject, CanManage: v.CanManage,
	}
	if v.Project != nil {
		out.Project = nullable.NewNullableWithValue(projectDTO(*v.Project))
	}
	return out
}

func (s *Server) CreateWorkingGroupInvoiceForm(
	ctx context.Context,
	r openapi.CreateWorkingGroupInvoiceFormRequestObject,
) (openapi.CreateWorkingGroupInvoiceFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.CreateInvoiceForm(ctx, p, workinggroups.InvoiceInput{
		PurchaseIDs: r.Body.PurchaseIds, Date: r.Body.InvoiceDate.Time, Amount: r.Body.Amount, Original: string(r.Body.Original),
		Pay: string(r.Body.Pay), PayeeName: r.Body.PayeeName, IBAN: r.Body.Iban, JoinFormID: r.Body.JoinFormId,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWorkingGroupInvoiceForm201JSONResponse(formDTO(item)), nil
}

func (s *Server) GetWorkingGroupForm(
	ctx context.Context,
	r openapi.GetWorkingGroupFormRequestObject,
) (openapi.GetWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.GetForm(ctx, p, r.FormId)
	if err != nil {
		return nil, err
	}
	return openapi.GetWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) UpdateWorkingGroupForm(
	ctx context.Context,
	r openapi.UpdateWorkingGroupFormRequestObject,
) (openapi.UpdateWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input := workinggroups.FormUpdate{
		ExpectedVersion: r.Body.ExpectedVersion, PayeeName: r.Body.PayeeName, IBAN: r.Body.Iban, AdvanceAmount: r.Body.AdvanceAmount,
	}
	if r.Body.TransferOn != nil {
		input.TransferOn = &r.Body.TransferOn.Time
	}
	if r.Body.Invoices != nil {
		for _, invoice := range *r.Body.Invoices {
			input.Invoices = append(input.Invoices, workinggroups.FormInvoiceUpdate{
				ID: invoice.Id, Date: invoice.Date.Time, Amount: invoice.Amount, Original: string(invoice.Original),
			})
		}
	}
	item, err := s.workingGroups.UpdateForm(ctx, p, r.FormId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) DeleteWorkingGroupForm(
	ctx context.Context,
	r openapi.DeleteWorkingGroupFormRequestObject,
) (openapi.DeleteWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.DeleteForm(ctx, p, r.FormId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupForm204Response{}, nil
}

func (s *Server) DownloadWorkingGroupFormPdf(
	ctx context.Context,
	r openapi.DownloadWorkingGroupFormPdfRequestObject,
) (openapi.DownloadWorkingGroupFormPdfResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	name, data, err := s.workingGroups.OpenFormPDF(ctx, p, r.FormId)
	if err != nil {
		return nil, err
	}
	return openapi.DownloadWorkingGroupFormPdf200ApplicationoctetStreamResponse{
		Body: bytes.NewReader(data), ContentLength: int64(len(data)),
		Headers: openapi.DownloadWorkingGroupFormPdf200ResponseHeaders{
			CacheControl: "no-store", ContentDisposition: attachmentDisposition(name),
			XContentTypeOptions: "nosniff", ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func (s *Server) UploadWorkingGroupFormSigned(
	ctx context.Context,
	r openapi.UploadWorkingGroupFormSignedRequestObject,
) (openapi.UploadWorkingGroupFormSignedResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := s.workingGroups.CheckFormSign(ctx, p, r.FormId, r.Params.XExpectedVersion); err != nil {
		return nil, err
	}
	upload, err := readFinanceFile(r.Body, r.Params.XFileName, r.Params.XFileContentType)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.SignForm(ctx, p, r.FormId, r.Params.XExpectedVersion, upload, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWorkingGroupFormSigned200JSONResponse(formDTO(item)), nil
}

func (s *Server) SendWorkingGroupForm(
	ctx context.Context,
	r openapi.SendWorkingGroupFormRequestObject,
) (openapi.SendWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.SendForm(ctx, p, r.FormId, r.Body.ExpectedVersion, r.Body.OnPaper, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SendWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) ReturnWorkingGroupForm(
	ctx context.Context,
	r openapi.ReturnWorkingGroupFormRequestObject,
) (openapi.ReturnWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.AnswerForm(ctx, p, r.FormId, r.Body.ExpectedVersion, workinggroups.FormReturned, r.Body.Reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ReturnWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) DeclineWorkingGroupForm(
	ctx context.Context,
	r openapi.DeclineWorkingGroupFormRequestObject,
) (openapi.DeclineWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.AnswerForm(ctx, p, r.FormId, r.Body.ExpectedVersion, workinggroups.FormDeclined, r.Body.Reason, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeclineWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) FinishWorkingGroupForm(
	ctx context.Context,
	r openapi.FinishWorkingGroupFormRequestObject,
) (openapi.FinishWorkingGroupFormResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.FinishForm(ctx, p, r.FormId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.FinishWorkingGroupForm200JSONResponse(formDTO(item)), nil
}

func (s *Server) DeleteWorkingGroupFormInvoice(
	ctx context.Context,
	r openapi.DeleteWorkingGroupFormInvoiceRequestObject,
) (openapi.DeleteWorkingGroupFormInvoiceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.DeleteFormInvoice(ctx, p, r.FormId, r.InvoiceId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DeleteWorkingGroupFormInvoice200JSONResponse(formDTO(item)), nil
}

func (s *Server) UploadWorkingGroupFormInvoiceFile(
	ctx context.Context,
	r openapi.UploadWorkingGroupFormInvoiceFileRequestObject,
) (openapi.UploadWorkingGroupFormInvoiceFileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.CheckFormUpload(ctx, p, r.FormId); err != nil {
		return nil, err
	}
	upload, err := readFinanceFile(r.Body, r.Params.XFileName, r.Params.XFileContentType)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.SetFormInvoiceFile(ctx, p, r.FormId, r.InvoiceId, upload, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWorkingGroupFormInvoiceFile200JSONResponse(formDTO(item)), nil
}

func (s *Server) DownloadWorkingGroupFormInvoiceFile(
	ctx context.Context,
	r openapi.DownloadWorkingGroupFormInvoiceFileRequestObject,
) (openapi.DownloadWorkingGroupFormInvoiceFileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, reader, err := s.workingGroups.OpenFormInvoiceFile(ctx, p, r.FormId, r.InvoiceId)
	if err != nil {
		return nil, err
	}
	return openapi.DownloadWorkingGroupFormInvoiceFile200ApplicationoctetStreamResponse{
		Body: reader, ContentLength: file.Size,
		Headers: openapi.DownloadWorkingGroupFormInvoiceFile200ResponseHeaders{
			CacheControl: "no-store", ContentDisposition: attachmentDisposition(file.OriginalFilename),
			XContentTypeOptions: "nosniff", ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func (s *Server) ListWorkingGroupFormTemplates(
	ctx context.Context,
	_ openapi.ListWorkingGroupFormTemplatesRequestObject,
) (openapi.ListWorkingGroupFormTemplatesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.ListFormTemplates(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWorkingGroupFormTemplates200JSONResponse(formTemplatesDTO(item)), nil
}

func (s *Server) UploadWorkingGroupFormTemplate(
	ctx context.Context,
	r openapi.UploadWorkingGroupFormTemplateRequestObject,
) (openapi.UploadWorkingGroupFormTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.workingGroups.CheckFormTemplates(p); err != nil {
		return nil, err
	}
	upload, err := readFinanceFile(r.Body, r.Params.XFileName, r.Params.XFileContentType)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.SetFormTemplate(ctx, p, string(r.FormKind), upload, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWorkingGroupFormTemplate200JSONResponse(formTemplateDTO(item)), nil
}

func (s *Server) ResetWorkingGroupFormTemplate(
	ctx context.Context,
	r openapi.ResetWorkingGroupFormTemplateRequestObject,
) (openapi.ResetWorkingGroupFormTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.ResetFormTemplate(ctx, p, string(r.FormKind), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.ResetWorkingGroupFormTemplate200JSONResponse(formTemplateDTO(item)), nil
}

func (s *Server) DownloadWorkingGroupFormTemplate(
	ctx context.Context,
	r openapi.DownloadWorkingGroupFormTemplateRequestObject,
) (openapi.DownloadWorkingGroupFormTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	name, data, err := s.workingGroups.OpenFormTemplate(ctx, p, string(r.FormKind))
	if err != nil {
		return nil, err
	}
	return openapi.DownloadWorkingGroupFormTemplate200ApplicationoctetStreamResponse{
		Body: bytes.NewReader(data), ContentLength: int64(len(data)),
		Headers: openapi.DownloadWorkingGroupFormTemplate200ResponseHeaders{
			CacheControl: "no-store", ContentDisposition: attachmentDisposition(name),
			XContentTypeOptions: "nosniff", ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func (s *Server) GetEventMoney(
	ctx context.Context,
	r openapi.GetEventMoneyRequestObject,
) (openapi.GetEventMoneyResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.workingGroups.GetEventMoney(ctx, p, r.EventId)
	if err != nil {
		return nil, err
	}
	return openapi.GetEventMoney200JSONResponse(eventMoneyDTO(item)), nil
}

func (s *Server) SetEventMoney(
	ctx context.Context,
	r openapi.SetEventMoneyRequestObject,
) (openapi.SetEventMoneyResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.workingGroups.SetEventMoney(ctx, p, r.EventId, workinggroups.EventMoneyInput{
		GroupID: wgOptional(r.Body.WorkingGroupId), Budget: budgetChoiceFrom(r.Body.Budget), ProjectRequestNeeded: r.Body.ProjectRequestNeeded,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SetEventMoney200JSONResponse(eventMoneyDTO(item)), nil
}
