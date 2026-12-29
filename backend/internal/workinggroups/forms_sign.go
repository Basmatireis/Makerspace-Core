package workinggroups

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/htuforms"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// formAmount writes an amount the way the forms do.
func formAmount(value string) string { return strings.Replace(value, ".", ",", 1) }

func formDate(value *time.Time) string {
	if value == nil {
		return ""
	}
	return value.Format(formDateLayout)
}

// spacedIBAN writes an account number in groups of four.
func spacedIBAN(iban string) string {
	var out []string
	for ; len(iban) > 4; iban = iban[4:] {
		out = append(out, iban[:4])
	}
	return strings.Join(append(out, iban), " ")
}

// formValues are the fields of the PDF of a form as it is now.
func (s *Service) formValues(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (htuforms.Values, error) {
	rows, err := q.ListWorkingGroupForms(ctx, workinggroupsdb.ListWorkingGroupFormsParams{FormIds: uuidTexts([]uuid.UUID{id}), ProjectIds: []string{}})
	if err != nil {
		return htuforms.Values{}, err
	}
	if len(rows) == 0 {
		return htuforms.Values{}, apperror.NotFound
	}
	row := rows[0]
	defaults, err := q.GetWorkingGroupRequestDefaults(ctx)
	if err != nil {
		return htuforms.Values{}, err
	}
	unit, unitName := htuforms.Unit(defaults.RequestUnitKind), defaults.RequestUnitName
	now := time.Now().In(s.location)
	today, first, last := formDate(&now), defaults.ResponsibleFirstName, defaults.ResponsibleLastName
	switch row.Kind {
	case FormProjectRequest:
		project, err := s.loadProject(ctx, q, p, *row.ProjectID)
		if err != nil {
			return htuforms.Values{}, err
		}
		dates := formDate(project.StartsOn)
		if to := formDate(project.EndsOn); to != dates {
			dates = strings.TrimSpace(dates + " bis " + to)
		}
		return htuforms.ProjectRequestData{
			Unit: unit, UnitName: unitName, Project: project.Title, Alcohol: project.Alcohol, Advance: project.AdvanceRequested,
			Dates: dates, People: strconv.Itoa(int(project.People)), Description: project.Goal,
			Expenses: formAmount(project.Totals.Planned), Income: formAmount(project.PlannedIncome), FirstName: first, LastName: last,
			DatePlace: strings.TrimSuffix(today+", "+defaults.RequestPlace, ", "),
		}.Values(), nil
	case FormAdvance:
		return htuforms.AdvanceData{
			Unit: unit, UnitName: unitName, Number: row.ProjectNumber, Project: row.Title, PayeeFirstName: row.PayeeFirstName,
			PayeeLastName: row.PayeeLastName, IBAN: spacedIBAN(row.Iban), TransferOn: formDate(pgDate(row.TransferOn)),
			Amount: formAmount(moneyText(dbMoney(row.Amount))), FirstName: first, LastName: last, Date: today, Place: defaults.RequestPlace,
		}.Values(), nil
	}
	invoices, err := invoicesOf(ctx, q, []uuid.UUID{id})
	if err != nil {
		return htuforms.Values{}, err
	}
	data := htuforms.IncomingInvoiceData{
		Unit: unit, UnitName: unitName, Number: row.ProjectNumber, Purpose: row.Title, Pay: htuforms.Pay(row.Pay),
		Payee: row.PayeeName, IBAN: spacedIBAN(row.Iban), Total: formAmount(moneyText(dbMoney(row.Amount))),
		FirstName: first, LastName: last, Date: today, Place: defaults.RequestPlace,
	}
	if row.PayeePersonID != nil {
		data.Payee = row.PayeeDisplayName
	}
	for _, invoice := range invoices[id] {
		data.Lines = append(data.Lines, htuforms.InvoiceLine{Date: formDate(&invoice.Date), Text: invoice.Text, Amount: formAmount(invoice.Amount)})
	}
	return data.Values(), nil
}

var formNames = map[string]string{
	FormProjectRequest: "Projektantrag", FormIncomingInvoice: "Eingangsrechnung", FormAdvance: "Vorschussantrag",
}

// formPDF is the signed copy of a form, or HTU's original filled in.
func (s *Service) formPDF(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, form Form) (string, []byte, error) {
	title := []rune(form.Title)
	name := formNames[form.Kind] + " " + strings.TrimSpace(strings.NewReplacer("/", "-").Replace(sanitizeFileName(string(title[:min(len(title), 60)])))) + ".pdf"
	scope, err := q.GetWorkingGroupFormScope(ctx, form.ID)
	if err != nil {
		return name, nil, noRows(err)
	}
	if scope.SignedFileID != nil {
		data, err := s.readFile(ctx, scope.SignedFileID)
		return name, data, err
	}
	if form.Status != FormSign && form.Status != FormReturned {
		// What was sent is gone or on paper; filling the form again would show something else.
		return name, nil, apperror.NotFound
	}
	original, err := s.formTemplate(ctx, q, form.Kind)
	if err != nil {
		return name, nil, err
	}
	values, err := s.formValues(ctx, q, p, form.ID)
	if err != nil {
		return name, nil, err
	}
	pdf, err := htuforms.Fill(ctx, original, values)
	return name, pdf, err
}

// OpenFormPDF returns the PDF of a form and its name. Whoever only sees the form does not get one with an account number.
func (s *Service) OpenFormPDF(ctx context.Context, p authorization.Principal, id uuid.UUID) (string, []byte, error) {
	form, err := s.GetForm(ctx, p, id)
	if err != nil {
		return "", nil, err
	}
	if !form.CanDownload {
		return "", nil, apperror.PermissionDenied
	}
	return s.formPDF(ctx, workinggroupsdb.New(s.pool), p, form)
}

// formTemplate is the PDF a form is filled into: the version uploaded last, or the one built into the application.
func (s *Service) formTemplate(ctx context.Context, q *workinggroupsdb.Queries, kind string) ([]byte, error) {
	fileID, err := q.GetWorkingGroupFormTemplate(ctx, kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return htuforms.Original(htuforms.Kind(kind))
	}
	if err != nil {
		return nil, err
	}
	return s.readFile(ctx, &fileID)
}

func requirePDF(upload FileUpload) error {
	declared, err := validateFinanceFile(upload)
	if err == nil && declared != "application/pdf" {
		return apperror.Invalid("the file must be a PDF")
	}
	return err
}

func missingInvoiceFiles(form Form) error {
	for _, invoice := range form.Invoices {
		if invoice.Original == OriginalDigital && !invoice.HasFile {
			return apperror.Conflicting("form_files_missing", "The file of a digital invoice is missing")
		}
	}
	return nil
}

// requireResponsible refuses a form without the name of the cost centre manager: HTU does not take incomplete forms.
func requireResponsible(ctx context.Context, q *workinggroupsdb.Queries) error {
	defaults, err := q.GetWorkingGroupRequestDefaults(ctx)
	if err == nil && defaults.RequestResponsiblePersonID == nil {
		err = apperror.Conflicting("form_responsible_missing", "No cost centre manager is set in the finance rules")
	}
	return err
}

func unprocessable(code, message string) error {
	return apperror.New(http.StatusUnprocessableEntity, code, message)
}

// CheckFormSign is the refusal the upload of a signed copy runs before it reads the body.
func (s *Service) CheckFormSign(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64) (Form, error) {
	form, err := s.GetForm(ctx, p, id)
	if err != nil {
		return Form{}, err
	}
	return form, checkFormChange(form, form.accessOf(p), expected, signChange(nil))
}

func signChange(change func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error)) formChange {
	return formChange{
		role:   func(a formAccess) bool { return a.finance || a.payee },
		state:  func(f Form) bool { return f.Status == FormSign && !f.OnPaper },
		change: change,
	}
}

// SignForm takes the signed copy of a form back. The signatures are read from the file and the filled fields are
// compared with the form as it is now, so nobody signs an old version. A payee who is also a finance manager signs
// once for both.
func (s *Service) SignForm(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	upload FileUpload,
	requestID *uuid.UUID,
) (Form, error) {
	form, err := s.CheckFormSign(ctx, p, id, expected)
	if err != nil {
		return Form{}, err
	}
	if !form.CanSign {
		return Form{}, apperror.PermissionDenied
	}
	if err := requireResponsible(ctx, workinggroupsdb.New(s.pool)); err != nil {
		return Form{}, err
	}
	if err := missingInvoiceFiles(form); err != nil {
		return Form{}, err
	}
	if err := requirePDF(upload); err != nil {
		return Form{}, err
	}
	signatures, err := s.checkSigned(ctx, p, form, upload.Data)
	if err != nil {
		return Form{}, err
	}
	raw, err := json.Marshal(signatures)
	if err != nil {
		return Form{}, err
	}
	stored, err := s.storeFile(ctx, p, upload, requestID)
	if err != nil {
		return Form{}, err
	}
	err = s.changeForm(ctx, p, id, expected, signChange(func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
		if !fc.form.CanSign {
			return nil, apperror.PermissionDenied
		}
		recipient := fc.form.WaitingFor == WaitingForRecipient
		if err := fc.q.SetWorkingGroupFormSigned(ctx, workinggroupsdb.SetWorkingGroupFormSignedParams{
			ID: id, FileID: &stored.ID, Signatures: string(raw), RecipientSigned: recipient, ManagementSigned: fc.access.finance,
		}); err != nil {
			return nil, err
		}
		return []*uuid.UUID{fc.core.SignedFileID}, auditForm(ctx, tx, p, "signed", id, requestID, "signedFile", "signatures")
	}))
	if err != nil {
		s.discardFiles(&stored.ID)
	}
	return s.reloadedForm(ctx, p, id, err)
}

func (s *Service) checkSigned(ctx context.Context, p authorization.Principal, form Form, pdf []byte) ([]FormSignature, error) {
	found, err := htuforms.Signatures(ctx, pdf)
	if err != nil {
		return nil, apperror.Invalid("the file is not a readable PDF")
	}
	needed := 1
	if form.Kind == FormAdvance && form.WaitingFor != WaitingForRecipient {
		// The management signs the copy the recipient has signed.
		needed = len(form.Signatures)
		if form.WaitingFor == WaitingForManagement {
			needed++
		}
	}
	if len(found) < needed {
		return nil, unprocessable("form_not_signed", "The file does not have the digital signature that is missing")
	}
	signatures := make([]FormSignature, 0, len(found))
	for _, f := range found {
		if !f.Intact {
			return nil, unprocessable("form_signature_broken", "The file was changed after it was signed, or a signature cannot be read")
		}
		signatures = append(signatures, FormSignature{Signer: f.Signer, Issuer: f.Issuer, Intact: true, Qualified: f.Qualified, SignedAt: f.SignedAt})
	}
	values, err := s.formValues(ctx, workinggroupsdb.New(s.pool), p, form.ID)
	if err != nil {
		return nil, err
	}
	if matches, known := htuforms.Matches(ctx, pdf, values); known && !matches {
		return nil, unprocessable("form_does_not_match", "The signed file says something else than the form does now")
	}
	return signatures, nil
}

// ListFormTemplates says for every form of HTU which version is filled in.
func (s *Service) ListFormTemplates(ctx context.Context, p authorization.Principal) ([]FormTemplate, error) {
	if err := s.CheckFormTemplates(p); err != nil {
		return nil, err
	}
	rows, err := workinggroupsdb.New(s.pool).ListWorkingGroupFormTemplates(ctx)
	if err != nil {
		return nil, err
	}
	out := []FormTemplate{}
	for _, kind := range []string{FormProjectRequest, FormIncomingInvoice, FormAdvance} {
		template := FormTemplate{Kind: kind}
		for _, row := range rows {
			if row.Kind == kind {
				at := row.UpdatedAt
				template.UploadedAt = &at
			}
		}
		out = append(out, template)
	}
	return out, nil
}

// CheckFormTemplates: only finance managers see and replace the forms of HTU.
func (s *Service) CheckFormTemplates(p authorization.Principal) error {
	if err := requireRead(p); err != nil {
		return err
	}
	return requireFinance(p)
}

func (s *Service) formTemplateInfo(ctx context.Context, p authorization.Principal, kind string) (FormTemplate, error) {
	templates, err := s.ListFormTemplates(ctx, p)
	if err != nil {
		return FormTemplate{}, err
	}
	for _, template := range templates {
		if template.Kind == kind {
			return template, nil
		}
	}
	return FormTemplate{}, apperror.NotFound
}

// OpenFormTemplate returns the empty form that is filled in now.
func (s *Service) OpenFormTemplate(ctx context.Context, p authorization.Principal, kind string) (string, []byte, error) {
	if err := s.CheckFormTemplates(p); err != nil {
		return "", nil, err
	}
	name, ok := formNames[kind]
	if !ok {
		return "", nil, apperror.NotFound
	}
	data, err := s.formTemplate(ctx, workinggroupsdb.New(s.pool), kind)
	return name + ".pdf", data, err
}

// SetFormTemplate replaces a form with a newer version of HTU's, as long as it has every field the app fills in.
func (s *Service) SetFormTemplate(ctx context.Context, p authorization.Principal, kind string, upload FileUpload, requestID *uuid.UUID) (FormTemplate, error) {
	if err := s.CheckFormTemplates(p); err != nil {
		return FormTemplate{}, err
	}
	if _, ok := formNames[kind]; !ok {
		return FormTemplate{}, apperror.NotFound
	}
	if err := requirePDF(upload); err != nil {
		return FormTemplate{}, err
	}
	missing, err := htuforms.MissingFields(ctx, htuforms.Kind(kind), upload.Data)
	if err != nil {
		return FormTemplate{}, apperror.Invalid("the file is not a PDF form")
	}
	if len(missing) > 0 {
		return FormTemplate{}, &apperror.Error{
			HTTPStatus: http.StatusUnprocessableEntity, Code: "form_fields_missing", Message: fmt.Sprintf("The form lacks %d fields the app fills in", len(missing)),
			Details: map[string]any{"fields": missing},
		}
	}
	stored, err := s.storeFile(ctx, p, upload, requestID)
	if err != nil {
		return FormTemplate{}, err
	}
	if err := s.changeFormTemplate(ctx, p, kind, &stored.ID, requestID); err != nil {
		s.discardFiles(&stored.ID)
		return FormTemplate{}, err
	}
	return s.formTemplateInfo(ctx, p, kind)
}

// ResetFormTemplate goes back to the form built into the application.
func (s *Service) ResetFormTemplate(ctx context.Context, p authorization.Principal, kind string, requestID *uuid.UUID) (FormTemplate, error) {
	if err := s.CheckFormTemplates(p); err != nil {
		return FormTemplate{}, err
	}
	if _, ok := formNames[kind]; !ok {
		return FormTemplate{}, apperror.NotFound
	}
	if err := s.changeFormTemplate(ctx, p, kind, nil, requestID); err != nil {
		return FormTemplate{}, err
	}
	return s.formTemplateInfo(ctx, p, kind)
}

func (s *Service) changeFormTemplate(ctx context.Context, p authorization.Principal, kind string, fileID, requestID *uuid.UUID) error {
	var replaced *uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		old, err := q.DeleteWorkingGroupFormTemplate(ctx, kind)
		switch {
		case err == nil:
			replaced = &old
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		case fileID == nil:
			return nil
		}
		if fileID != nil {
			if err := q.UpsertWorkingGroupFormTemplate(ctx, workinggroupsdb.UpsertWorkingGroupFormTemplateParams{Kind: kind, FileID: *fileID}); err != nil {
				return err
			}
		}
		return auditNoResource(ctx, tx, p, "working_group_form_template.changed", "working_group_form_template", requestID, []string{kind})
	})
	if err == nil {
		s.discardFiles(replaced)
	}
	return err
}
