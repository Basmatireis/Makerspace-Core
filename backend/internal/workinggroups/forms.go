package workinggroups

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/htuforms"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

const (
	maxFormTextRunes  = 500
	maxPayeeNameRunes = 120
	formDateLayout    = "02.01.2006"
)

func formStateConflict() error {
	return apperror.Conflicting("working_group_form_state", "The form cannot be changed this way in its current state")
}

// formAccess is what the caller is to a form.
type formAccess struct {
	finance, payee, creator bool
}

func accessToForm(p authorization.Principal, payee, creator *uuid.UUID) formAccess {
	return formAccess{finance: isFinance(p), payee: isCaller(p, payee), creator: isCaller(p, creator)}
}

// involved: whoever may see the account number and correct the form.
func (a formAccess) involved() bool { return a.finance || a.payee || a.creator }

// showsIBAN says whether the PDF of a form shows somebody's account number.
func showsIBAN(kind, pay string) bool { return kind != FormProjectRequest && pay != PayAdvance }

func changeableForm(kind, status string) bool {
	return kind != FormProjectRequest && (status == FormSign || status == FormReturned)
}

func withdrawableForm(kind, status, projectStatus string) bool {
	if kind == FormProjectRequest && projectStatus == ProjectWiRef {
		return false
	}
	return status == FormSign || status == FormReturned || status == FormDeclined
}

// planning: the project is not with the management or HTU yet, so its advance can still change with the plan.
func planning(projectStatus string) bool {
	return slices.Contains([]string{ProjectDraft, ProjectSubmitted, ProjectReturned, ProjectDeclined}, projectStatus)
}

// goesWithRequest: an advance asked for before the Projektantrag left goes to HTU in the same mail.
func goesWithRequest(row workinggroupsdb.ListWorkingGroupFormsRow) bool {
	return row.Kind == FormAdvance && (row.Status == FormSign || row.Status == FormReturned) &&
		(planning(row.ProjectStatus) || row.RequestStatus == FormSign)
}

// waitingFor says whose signature is missing.
func waitingFor(kind, status string, recipientSigned, managementSigned bool) string {
	switch {
	case status != FormSign:
		return ""
	case kind == FormAdvance && !recipientSigned:
		return WaitingForRecipient
	case !managementSigned:
		return WaitingForManagement
	}
	return ""
}

// signableBy: whoever gets an advance signs it first, everything else is signed by the management.
func signableBy(a formAccess, status, waiting string, onPaper bool) bool {
	if status != FormSign || onPaper {
		return false
	}
	if waiting == WaitingForRecipient {
		return a.payee
	}
	return a.finance
}

func queryForms(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, formIDs, projectIDs []uuid.UUID) ([]Form, error) {
	if len(formIDs)+len(projectIDs) == 0 {
		return []Form{}, nil
	}
	rows, err := q.ListWorkingGroupForms(ctx, workinggroupsdb.ListWorkingGroupFormsParams{
		FormIds: uuidTexts(formIDs), ProjectIds: uuidTexts(projectIDs),
	})
	if err != nil {
		return nil, err
	}
	found := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		found = append(found, row.ID)
	}
	invoices, err := invoicesOf(ctx, q, found)
	if err != nil {
		return nil, err
	}
	offers, err := q.ListWorkingGroupFormOfferFiles(ctx, uuidTexts(found))
	if err != nil {
		return nil, err
	}
	offerFiles := map[uuid.UUID]int{}
	for _, offer := range offers {
		offerFiles[offer.FormID]++
	}
	forms := make([]Form, 0, len(rows))
	for _, row := range rows {
		form, err := formFromRow(p, row, invoices[row.ID])
		if err != nil {
			return nil, err
		}
		form.OfferFiles = offerFiles[row.ID]
		forms = append(forms, form)
	}
	return forms, nil
}

func invoicesOf(ctx context.Context, q *workinggroupsdb.Queries, formIDs []uuid.UUID) (map[uuid.UUID][]FormInvoice, error) {
	texts := uuidTexts(formIDs)
	rows, err := q.ListWorkingGroupFormInvoices(ctx, texts)
	if err != nil {
		return nil, err
	}
	purchases, err := q.ListWorkingGroupFormPurchaseIDs(ctx, texts)
	if err != nil {
		return nil, err
	}
	of := map[uuid.UUID][]uuid.UUID{}
	for _, pu := range purchases {
		of[pu.InvoiceID] = append(of[pu.InvoiceID], pu.ID)
	}
	out := map[uuid.UUID][]FormInvoice{}
	for _, row := range rows {
		ids := of[row.ID]
		if ids == nil {
			ids = []uuid.UUID{}
		}
		out[row.FormID] = append(out[row.FormID], FormInvoice{
			ID: row.ID, Text: row.Text, Date: row.InvoiceDate.Time, Amount: moneyText(dbMoney(row.Amount)), Original: row.Original,
			HasFile: row.FileID != nil, PurchaseIDs: ids,
		})
	}
	return out, nil
}

func formFromRow(p authorization.Principal, row workinggroupsdb.ListWorkingGroupFormsRow, invoices []FormInvoice) (Form, error) {
	a := accessToForm(p, row.PayeePersonID, row.CreatedByPersonID)
	form := Form{
		ID: row.ID, Kind: row.Kind, Status: row.Status, Title: row.Title, ProjectID: row.ProjectID, ProjectNumber: row.ProjectNumber,
		Pay: row.Pay, Payee: personRef(row.PayeePersonID, row.PayeeDisplayName), PayeeName: row.PayeeName,
		Amount: moneyText(dbMoney(row.Amount)), TransferOn: pgDate(row.TransferOn),
		CreatedBy: personRef(row.CreatedByPersonID, row.CreatedByDisplayName), CreatedAt: row.CreatedAt,
		Invoices: invoices, HasSignedFile: row.HasSignedFile, Signatures: []FormSignature{}, OnPaper: row.OnPaper,
		SentAt: timeValue(row.SentAt), SentBy: personRef(row.SentByPersonID, row.SentByDisplayName),
		AnswerReason: row.AnswerReason, DoneAt: timeValue(row.DoneAt), Version: row.Version,
	}
	if form.Invoices == nil {
		form.Invoices = []FormInvoice{}
	}
	if err := json.Unmarshal([]byte(row.Signatures), &form.Signatures); err != nil {
		return Form{}, err
	}
	if a.involved() {
		form.IBAN = row.Iban
	}
	form.WaitingFor = waitingFor(row.Kind, row.Status, row.RecipientSignedAt.Valid, row.ManagementSignedAt.Valid)
	form.CanEdit = a.involved() && changeableForm(row.Kind, row.Status)
	form.CanWithdraw = (a.creator || a.finance) && withdrawableForm(row.Kind, row.Status, row.ProjectStatus)
	form.CanDownload = !showsIBAN(row.Kind, row.Pay) || a.involved()
	form.WithRequest = goesWithRequest(row)
	early := form.WithRequest && planning(row.ProjectStatus)
	form.CanSign = !early && signableBy(a, row.Status, form.WaitingFor, row.OnPaper)
	// Once signed, an advance that goes with the Projektantrag waits for it, and HTU answers both at once.
	form.CanSend = a.finance && row.Status == FormSign && !early && (!form.WithRequest || form.WaitingFor != "")
	form.CanAnswer = a.finance && row.Status == FormSent && (row.Kind != FormAdvance || row.RequestStatus != FormSent)
	if p.RoomAccessWithdrawn {
		form.CanEdit, form.CanWithdraw, form.CanSign, form.CanSend, form.CanAnswer = false, false, false, false, false
	}
	return form, nil
}

func findForm(forms []Form, id uuid.UUID) *Form {
	for i := range forms {
		if forms[i].ID == id {
			return &forms[i]
		}
	}
	return nil
}

func hasForm(forms []Form, kind string, statuses ...string) bool {
	return slices.ContainsFunc(forms, func(f Form) bool { return f.Kind == kind && slices.Contains(statuses, f.Status) })
}

// setAdvanceRequested notes whether the project has an advance. The Projektantrag says so, so one that was not sent yet
// needs a new signature; its signed copy is returned for deletion.
func setAdvanceRequested(ctx context.Context, q *workinggroupsdb.Queries, projectID uuid.UUID, requested bool) (*uuid.UUID, error) {
	params := workinggroupsdb.SetWorkingGroupProjectAdvanceRequestedParams{ID: projectID, Requested: requested}
	if err := q.SetWorkingGroupProjectAdvanceRequested(ctx, params); err != nil {
		return nil, err
	}
	request, err := q.OpenWorkingGroupFormOfProject(ctx, workinggroupsdb.OpenWorkingGroupFormOfProjectParams{ProjectID: &projectID, Kind: FormProjectRequest})
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && request.Status != FormSign) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return request.SignedFileID, q.UnsignWorkingGroupForm(ctx, request.ID)
}

// advanceOf sums up the advance of a project from its forms.
func advanceOf(forms []Form, returned bool) *ProjectAdvance {
	var advance *ProjectAdvance
	for _, form := range forms {
		if form.Kind != FormAdvance || form.Status == FormDeclined || (advance != nil && form.Status == FormReturned) {
			continue
		}
		status := AdvanceAsked
		if form.Status == FormDone {
			status = AdvanceReceived
			if returned {
				status = AdvanceReturned
			}
		}
		advance = &ProjectAdvance{FormID: form.ID, Amount: form.Amount, Status: status, Payee: form.Payee}
	}
	if advance == nil {
		return nil
	}
	spent := decimal.Zero
	for _, form := range forms {
		if form.Pay == PayAdvance && form.Status != FormDeclined {
			spent = spent.Add(dbMoney(form.Amount))
		}
	}
	open := decimal.Zero
	if advance.Status == AdvanceReceived {
		open = decimal.Max(decimal.Zero, dbMoney(advance.Amount).Sub(spent))
	}
	advance.Spent, advance.Open = moneyText(spent), moneyText(open)
	return advance
}

// loadForm returns a form for whoever sees its project or one of its purchases, or is involved in it.
func (s *Service) loadForm(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (Form, error) {
	if !seesEveryGroupsMoney(p) {
		sees, err := q.CallerSeesWorkingGroupForm(ctx, workinggroupsdb.CallerSeesWorkingGroupFormParams{FormID: id, CallerPersonID: p.PersonID})
		if err != nil {
			return Form{}, err
		}
		if !sees {
			return Form{}, apperror.NotFound
		}
	}
	forms, err := queryForms(ctx, q, p, []uuid.UUID{id}, nil)
	if err != nil {
		return Form{}, err
	}
	if len(forms) == 0 {
		return Form{}, apperror.NotFound
	}
	return forms[0], nil
}

// GetForm returns one form.
func (s *Service) GetForm(ctx context.Context, p authorization.Principal, id uuid.UUID) (Form, error) {
	if err := requireRead(p); err != nil {
		return Form{}, err
	}
	return s.loadForm(ctx, workinggroupsdb.New(s.pool), p, id)
}

// formCtx is a form locked for a change, with what the caller is to it.
type formCtx struct {
	q      *workinggroupsdb.Queries
	core   workinggroupsdb.LockWorkingGroupFormRow
	form   Form
	access formAccess
}

func (fc *formCtx) pay() string { return optionalText(fc.core.Pay) }

// refuseClosed refuses a change of figures that count in a closed budget period.
func (fc *formCtx) refuseClosed(ctx context.Context) error {
	closed, err := fc.q.CountWorkingGroupFormPurchasesInClosedPeriods(ctx, fc.core.ID)
	if err == nil && closed > 0 {
		return periodClosedError()
	}
	return err
}

// resign stores the fields of a corrected form. Its signatures no longer fit, so the signed copy goes.
func (fc *formCtx) resign(ctx context.Context) (*uuid.UUID, error) {
	return fc.core.SignedFileID, fc.q.UpdateWorkingGroupForm(ctx, workinggroupsdb.UpdateWorkingGroupFormParams{
		ID: fc.core.ID, Title: fc.core.Title, PayeeName: fc.core.PayeeName, Iban: fc.core.Iban,
		AdvanceAmount: optionalMoney(fc.core.AdvanceAmount), TransferOn: fc.core.TransferOn,
	})
}

// lockForm locks whatever a form belongs to and then the form. Whoever may not see it gets 404.
func (s *Service) lockForm(ctx context.Context, tx pgx.Tx, p authorization.Principal, id uuid.UUID) (*formCtx, error) {
	q := workinggroupsdb.New(tx)
	scope, err := q.GetWorkingGroupFormScope(ctx, id)
	if err != nil {
		return nil, noRows(err)
	}
	if err := lockOwner(ctx, q, scope.GroupID, scope.ProjectID); err != nil {
		return nil, err
	}
	core, err := q.LockWorkingGroupForm(ctx, id)
	if err != nil {
		return nil, noRows(err)
	}
	form, err := s.loadForm(ctx, q, p, id)
	if err != nil {
		return nil, err
	}
	return &formCtx{q: q, core: core, form: form, access: accessToForm(p, core.PayeePersonID, core.CreatedByPersonID)}, nil
}

// formChange describes one change of a form: who may do it, in which states, and what it does. A negative version
// skips the optimistic lock.
type formChange struct {
	role   func(a formAccess) bool
	state  func(f Form) bool
	change func(tx pgx.Tx, fc *formCtx) (discard []*uuid.UUID, err error)
}

const anyVersion = -1

func formFinance(a formAccess) bool { return a.finance }

// changeForm runs a change in one transaction: unknown or invisible (404), not allowed to (403), invalid (422) or
// stale version (409), wrong state (409). Files that nothing refers to any more are deleted afterwards.
func (s *Service) changeForm(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, c formChange) error {
	if err := requireRead(p); err != nil {
		return err
	}
	var discard []*uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		fc, err := s.lockForm(ctx, tx, p, id)
		if err != nil {
			return err
		}
		if err := checkFormChange(fc.form, fc.access, expected, c); err != nil {
			return err
		}
		discard, err = c.change(tx, fc)
		return err
	})
	if err == nil {
		s.discardFiles(discard...)
	}
	return err
}

func checkFormChange(form Form, a formAccess, expected int64, c formChange) error {
	switch {
	case !c.role(a):
		return apperror.PermissionDenied
	case expected == 0 || expected < anyVersion:
		return apperror.Invalid("expectedVersion must be positive")
	case expected != anyVersion && expected != form.Version:
		return apperror.StaleWrite
	case !c.state(form):
		return formStateConflict()
	}
	return nil
}

func (s *Service) reloadedForm(ctx context.Context, p authorization.Principal, id uuid.UUID, err error) (Form, error) {
	if err != nil {
		return Form{}, err
	}
	return s.loadForm(ctx, workinggroupsdb.New(s.pool), p, id)
}

func auditForm(ctx context.Context, tx pgx.Tx, p authorization.Principal, action string, id uuid.UUID, requestID *uuid.UUID, fields ...string) error {
	return writeTaskAudit(ctx, tx, p, "working_group_form."+action, "working_group_form", id, requestID, fields)
}

// parsePositive reads an amount above zero.
func parsePositive(value, field string) (decimal.Decimal, error) {
	amount, err := parseMoney(value, field)
	if err == nil && !amount.IsPositive() {
		return amount, apperror.InvalidField(field)
	}
	return amount, err
}

// parseIBAN normalizes an account number and checks its check digits (ISO 13616, modulo 97).
func parseIBAN(value string) (string, error) {
	iban := strings.ToUpper(strings.Join(strings.Fields(value), ""))
	if len(iban) < 15 || len(iban) > 34 {
		return "", apperror.InvalidField("iban")
	}
	var digits strings.Builder
	for i, r := range iban[4:] + iban[:4] {
		position := (i + 4) % len(iban)
		letter := r >= 'A' && r <= 'Z'
		if (!letter && (r < '0' || r > '9')) || (position < 2 && !letter) || (position >= 2 && position < 4 && letter) {
			return "", apperror.InvalidField("iban")
		}
		if letter {
			digits.WriteString(strconv.Itoa(int(r-'A') + 10))
		} else {
			digits.WriteRune(r)
		}
	}
	n, ok := new(big.Int).SetString(digits.String(), 10)
	if !ok || n.Mod(n, big.NewInt(97)).Int64() != 1 {
		return "", apperror.InvalidField("iban")
	}
	return iban, nil
}

func validPayeeName(value *string) (*string, error) {
	name, err := validateShortText(optionalText(value), "payeeName", maxPayeeNameRunes)
	if err == nil {
		err = noControl(name, "payeeName")
	}
	return &name, err
}

func (s *Service) validInvoice(date time.Time, amount, original string) (time.Time, decimal.Decimal, error) {
	date = day(date)
	if date.Year() < 2000 || date.After(s.today()) {
		return date, decimal.Zero, apperror.InvalidField("invoiceDate")
	}
	if original != OriginalDigital && original != OriginalPaper {
		return date, decimal.Zero, apperror.InvalidField("original")
	}
	total, err := parsePositive(amount, "amount")
	return date, total, err
}

// shorten cuts a text to what a form may hold.
func shorten(text string) string {
	if utf8.RuneCountInString(text) <= maxFormTextRunes {
		return text
	}
	return strings.TrimSpace(string([]rune(text)[:maxFormTextRunes-1])) + "…"
}

// shares splits an amount in the ratio of the estimates; the last one takes what rounding leaves.
func shares(amount decimal.Decimal, estimates []decimal.Decimal) []decimal.Decimal {
	total := decimal.Zero
	for _, e := range estimates {
		total = total.Add(e)
	}
	out, left := make([]decimal.Decimal, len(estimates)), amount
	for i := range estimates {
		if i == len(estimates)-1 {
			out[i] = left
			break
		}
		if total.IsZero() {
			out[i] = amount.Div(decimal.NewFromInt(int64(len(estimates)))).Truncate(2)
		} else {
			out[i] = amount.Mul(estimates[i]).Div(total).Truncate(2)
		}
		left = left.Sub(out[i])
	}
	return out
}

// invoicePurchases locks the purchases an invoice covers and checks that they fit on one form and that the caller may
// hand in their invoice.
func invoicePurchases(ctx context.Context, tx pgx.Tx, p authorization.Principal, purchaseIDs []uuid.UUID) ([]*purchaseCtx, error) {
	order := slices.SortedFunc(slices.Values(purchaseIDs), func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	if len(order) == 0 || len(order) > MaxPurchasesPerRequest || len(slices.Compact(slices.Clone(order))) != len(order) {
		return nil, apperror.InvalidField("purchaseIds")
	}
	// Every group is locked in one order before the first purchase, so two callers never wait for each other.
	q := workinggroupsdb.New(tx)
	groups := []uuid.UUID{}
	for _, id := range order {
		owner, err := q.GetWorkingGroupPurchaseGroup(ctx, id)
		if err != nil {
			return nil, noRows(err)
		}
		if owner.GroupID != nil {
			groups = append(groups, *owner.GroupID)
		}
	}
	slices.SortFunc(groups, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	for _, id := range slices.Compact(groups) {
		if _, err := q.LockWorkingGroup(ctx, id); err != nil {
			return nil, noRows(err)
		}
	}
	out := make([]*purchaseCtx, 0, len(order))
	for _, id := range order {
		pc, err := lockPurchase(ctx, tx, p, id)
		if err != nil {
			return nil, err
		}
		if !roleRequesterLeadFinance(pc.access) || (pc.core.How == HowCentral && !pc.access.finance) {
			return nil, apperror.PermissionDenied
		}
		if pc.closed {
			return nil, periodClosedError()
		}
		if !pc.state().handInBy(pc.access) {
			return nil, purchaseStateConflict()
		}
		first := pc
		if len(out) > 0 {
			first = out[0]
		}
		central := pc.core.How == HowCentral && first.core.How == HowCentral
		if !sameID(pc.core.ProjectID, first.core.ProjectID) || (!central && !sameID(pc.core.GroupID, first.core.GroupID)) ||
			pc.core.OrderProjectNumber != first.core.OrderProjectNumber {
			return nil, apperror.InvalidField("purchaseIds")
		}
		out = append(out, pc)
	}
	return out, nil
}

// CreateInvoiceForm hands in an invoice: it creates the Eingangsrechnung for HTU, or adds the invoice to one of the
// same person that nobody signed yet.
func (s *Service) CreateInvoiceForm(ctx context.Context, p authorization.Principal, input InvoiceInput, requestID *uuid.UUID) (Form, error) {
	if err := requireRead(p); err != nil {
		return Form{}, err
	}
	var formID uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		purchases, err := invoicePurchases(ctx, tx, p, input.PurchaseIDs)
		if err != nil {
			return err
		}
		date, amount, err := s.validInvoice(input.Date, input.Amount, input.Original)
		if err != nil {
			return err
		}
		texts, estimates := []string{}, []decimal.Decimal{}
		for _, pc := range purchases {
			texts, estimates = append(texts, pc.core.Item), append(estimates, dbMoney(pc.core.EstimatedTotal))
		}
		text := shorten(strings.Join(texts, ", "))
		if formID, err = s.formForInvoice(ctx, tx, p, input, purchases, text); err != nil {
			return err
		}
		q, invoiceID := workinggroupsdb.New(tx), ids.New()
		if err := q.CreateWorkingGroupFormInvoice(ctx, workinggroupsdb.CreateWorkingGroupFormInvoiceParams{
			ID: invoiceID, FormID: formID, Text: text, InvoiceDate: dateParam(&date), Amount: moneyText(amount), Original: input.Original,
		}); err != nil {
			return err
		}
		for i, share := range shares(amount, estimates) {
			id := purchases[i].core.ID
			if err := q.SetWorkingGroupPurchaseInvoice(ctx, workinggroupsdb.SetWorkingGroupPurchaseInvoiceParams{
				ID: id, InvoiceID: &invoiceID, Amount: moneyText(share),
			}); err != nil {
				return err
			}
			if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.invoice_handed_in", "working_group_purchase", id, requestID,
				[]string{"status", "invoiceId", "receiptAmount"}); err != nil {
				return err
			}
		}
		return auditForm(ctx, tx, p, "invoice_added", formID, requestID, "invoiceId", "date", "amount", "original")
	})
	return s.reloadedForm(ctx, p, formID, err)
}

// formForInvoice returns the form an invoice goes on.
func (s *Service) formForInvoice(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	input InvoiceInput,
	purchases []*purchaseCtx,
	text string,
) (uuid.UUID, error) {
	first := purchases[0].core
	params := workinggroupsdb.CreateWorkingGroupFormParams{
		ID: ids.New(), Kind: FormIncomingInvoice, GroupID: first.GroupID, ProjectID: first.ProjectID, Title: text, Pay: &input.Pay,
	}
	for _, pc := range purchases {
		if !sameID(pc.core.GroupID, first.GroupID) {
			params.GroupID = nil
		}
	}
	switch input.Pay {
	case PayRefund:
		for _, pc := range purchases {
			if pc.core.How == HowCentral || pc.core.RequesterPersonID == nil || !sameID(pc.core.RequesterPersonID, first.RequesterPersonID) {
				return uuid.Nil, apperror.InvalidField("pay")
			}
		}
		params.PayeePersonID = first.RequesterPersonID
	case PaySupplier:
		name, err := validPayeeName(input.PayeeName)
		if err != nil {
			return uuid.Nil, err
		}
		params.PayeeName = name
	case PayAdvance:
		if first.ProjectID == nil {
			return uuid.Nil, apperror.InvalidField("pay")
		}
		forms, err := queryForms(ctx, purchases[0].q, p, nil, []uuid.UUID{*first.ProjectID})
		if err != nil {
			return uuid.Nil, err
		}
		if advance := advanceOf(forms, false); advance == nil || advance.Status != AdvanceReceived {
			return uuid.Nil, apperror.InvalidField("pay")
		}
	default:
		return uuid.Nil, apperror.InvalidField("pay")
	}
	if input.JoinFormID != nil {
		return *input.JoinFormID, s.joinForm(ctx, tx, p, *input.JoinFormID, params, text)
	}
	if input.Pay != PayAdvance {
		iban, err := parseIBAN(optionalText(input.IBAN))
		if err != nil {
			return uuid.Nil, err
		}
		params.Iban = &iban
	}
	params.ProjectNumber = optionalMoney(first.OrderProjectNumber)
	person := p.PersonID
	params.CreatedByPersonID = &person
	return params.ID, purchases[0].q.CreateWorkingGroupForm(ctx, params)
}

// joinForm prepares an unsigned refund form for one more invoice.
func (s *Service) joinForm(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	id uuid.UUID,
	want workinggroupsdb.CreateWorkingGroupFormParams,
	text string,
) error {
	fc, err := s.lockForm(ctx, tx, p, id)
	if err != nil {
		return err
	}
	c := fc.core
	if fc.pay() != PayRefund || optionalText(want.Pay) != PayRefund || !sameID(c.PayeePersonID, want.PayeePersonID) ||
		!sameID(c.ProjectID, want.ProjectID) || !sameID(c.GroupID, want.GroupID) {
		return apperror.InvalidField("joinFormId")
	}
	if !fc.access.involved() {
		return apperror.PermissionDenied
	}
	if c.Status != FormSign || c.OnPaper || c.ManagementSignedAt.Valid || len(fc.form.Invoices) >= htuforms.MaxInvoiceLines {
		return formStateConflict()
	}
	fc.core.Title = shorten(c.Title + ", " + text)
	_, err = fc.resign(ctx)
	return err
}

func editableForm(f Form) bool { return changeableForm(f.Kind, f.Status) }

// UpdateForm corrects a form; it needs new signatures afterwards. A form HTU sent back can be signed again.
func (s *Service) UpdateForm(ctx context.Context, p authorization.Principal, id uuid.UUID, input FormUpdate, requestID *uuid.UUID) (Form, error) {
	err := s.changeForm(ctx, p, id, input.ExpectedVersion, formChange{
		role: formAccess.involved, state: editableForm,
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			fields := []string{"status"}
			if input.PayeeName != nil {
				if fc.pay() != PaySupplier {
					return nil, apperror.InvalidField("payeeName")
				}
				name, err := validPayeeName(input.PayeeName)
				if err != nil {
					return nil, err
				}
				fc.core.PayeeName, fields = name, append(fields, "payeeName")
			}
			if input.IBAN != nil {
				if !showsIBAN(fc.core.Kind, fc.pay()) {
					return nil, apperror.InvalidField("iban")
				}
				iban, err := parseIBAN(*input.IBAN)
				if err != nil {
					return nil, err
				}
				fc.core.Iban, fields = &iban, append(fields, "iban")
			}
			if (input.AdvanceAmount != nil || input.TransferOn != nil) && fc.core.Kind != FormAdvance {
				return nil, apperror.InvalidField("advanceAmount")
			}
			if input.AdvanceAmount != nil {
				amount, err := parsePositive(*input.AdvanceAmount, "advanceAmount")
				if err != nil {
					return nil, err
				}
				project, err := fc.q.LockWorkingGroupProject(ctx, *fc.core.ProjectID)
				if err != nil {
					return nil, err
				}
				if amount.GreaterThan(dbMoney(project.PlannedTotal)) {
					return nil, apperror.InvalidField("advanceAmount")
				}
				fc.core.AdvanceAmount, fields = moneyText(amount), append(fields, "advanceAmount")
			}
			if input.TransferOn != nil {
				on := day(*input.TransferOn)
				if on.Before(s.today()) {
					return nil, apperror.InvalidField("transferOn")
				}
				fc.core.TransferOn, fields = dateParam(&on), append(fields, "transferOn")
			}
			for _, in := range input.Invoices {
				if err := s.updateInvoice(ctx, fc, in); err != nil {
					return nil, err
				}
				fields = append(fields, "invoices")
			}
			signed, err := fc.resign(ctx)
			if err != nil {
				return nil, uniqueConflict(err, "advance_open", "The project already has an advance")
			}
			return []*uuid.UUID{signed}, auditForm(ctx, tx, p, "updated", id, requestID, slices.Compact(fields)...)
		},
	})
	return s.reloadedForm(ctx, p, id, err)
}

func (s *Service) updateInvoice(ctx context.Context, fc *formCtx, in FormInvoiceUpdate) error {
	at := slices.IndexFunc(fc.form.Invoices, func(i FormInvoice) bool { return i.ID == in.ID })
	if at < 0 {
		return apperror.InvalidField("invoices")
	}
	date, amount, err := s.validInvoice(in.Date, in.Amount, in.Original)
	if err != nil {
		return err
	}
	if _, err := fc.q.UpdateWorkingGroupFormInvoice(ctx, workinggroupsdb.UpdateWorkingGroupFormInvoiceParams{
		ID: in.ID, FormID: fc.core.ID, InvoiceDate: dateParam(&date), Amount: moneyText(amount), Original: in.Original,
	}); err != nil {
		return err
	}
	if amount.Equal(dbMoney(fc.form.Invoices[at].Amount)) {
		return nil
	}
	if err := fc.refuseClosed(ctx); err != nil {
		return err
	}
	purchases, err := fc.q.LockWorkingGroupInvoicePurchases(ctx, &in.ID)
	if err != nil {
		return err
	}
	estimates := make([]decimal.Decimal, 0, len(purchases))
	for _, pu := range purchases {
		estimates = append(estimates, dbMoney(pu.EstimatedTotal))
	}
	for i, share := range shares(amount, estimates) {
		if err := fc.q.SetWorkingGroupPurchaseInvoice(ctx, workinggroupsdb.SetWorkingGroupPurchaseInvoiceParams{
			ID: purchases[i].ID, InvoiceID: &in.ID, Amount: moneyText(share),
		}); err != nil {
			return err
		}
	}
	return nil
}

func auditReleased(ctx context.Context, tx pgx.Tx, p authorization.Principal, purchases []uuid.UUID, requestID *uuid.UUID) error {
	for _, id := range purchases {
		if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.invoice_withdrawn", "working_group_purchase", id, requestID,
			[]string{"status", "invoiceId", "receiptAmount"}); err != nil {
			return err
		}
	}
	return nil
}

func (fc *formCtx) invoiceFiles(ctx context.Context) ([]workinggroupsdb.ListWorkingGroupFormInvoicesRow, error) {
	return fc.q.ListWorkingGroupFormInvoices(ctx, uuidTexts([]uuid.UUID{fc.core.ID}))
}

// DeleteForm withdraws a form: its purchases are open again, its files are deleted.
func (s *Service) DeleteForm(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	return s.changeForm(ctx, p, id, anyVersion, formChange{
		role:  func(a formAccess) bool { return a.creator || a.finance },
		state: func(f Form) bool { return f.CanWithdraw },
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			if err := fc.refuseClosed(ctx); err != nil {
				return nil, err
			}
			invoices, err := fc.invoiceFiles(ctx)
			if err != nil {
				return nil, err
			}
			released, err := fc.q.ReleaseWorkingGroupFormPurchases(ctx, id)
			if err != nil {
				return nil, err
			}
			if err := auditReleased(ctx, tx, p, released, requestID); err != nil {
				return nil, err
			}
			signed, err := fc.q.DeleteWorkingGroupForm(ctx, id)
			if err != nil {
				return nil, err
			}
			discard := []*uuid.UUID{signed}
			for _, invoice := range invoices {
				discard = append(discard, invoice.FileID)
			}
			if fc.form.WithRequest {
				request, err := setAdvanceRequested(ctx, fc.q, *fc.core.ProjectID, false)
				if err != nil {
					return nil, err
				}
				discard = append(discard, request)
			}
			return discard, auditForm(ctx, tx, p, "withdrawn", id, requestID)
		},
	})
}

// DeleteFormInvoice takes one invoice off a form that has more than one.
func (s *Service) DeleteFormInvoice(ctx context.Context, p authorization.Principal, id, invoiceID uuid.UUID, requestID *uuid.UUID) (Form, error) {
	err := s.changeForm(ctx, p, id, anyVersion, formChange{
		role: formAccess.involved, state: editableForm,
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			invoice, err := fc.q.GetWorkingGroupFormInvoice(ctx, workinggroupsdb.GetWorkingGroupFormInvoiceParams{ID: invoiceID, FormID: id})
			if err != nil {
				return nil, noRows(err)
			}
			if len(fc.form.Invoices) < 2 {
				return nil, formStateConflict()
			}
			if err := fc.refuseClosed(ctx); err != nil {
				return nil, err
			}
			released, err := fc.q.ReleaseWorkingGroupInvoicePurchases(ctx, &invoiceID)
			if err != nil {
				return nil, err
			}
			if err := auditReleased(ctx, tx, p, released, requestID); err != nil {
				return nil, err
			}
			if err := fc.q.DeleteWorkingGroupFormInvoice(ctx, invoiceID); err != nil {
				return nil, err
			}
			texts := []string{}
			for _, left := range fc.form.Invoices {
				if left.ID != invoiceID {
					texts = append(texts, left.Text)
				}
			}
			fc.core.Title = shorten(strings.Join(texts, ", "))
			signed, err := fc.resign(ctx)
			if err != nil {
				return nil, err
			}
			return []*uuid.UUID{signed, invoice.FileID}, auditForm(ctx, tx, p, "invoice_removed", id, requestID, "invoiceId")
		},
	})
	return s.reloadedForm(ctx, p, id, err)
}

// CheckFormUpload is the refusal an upload handler runs before it reads the body: unknown or invisible (404), not
// involved in the form (403).
func (s *Service) CheckFormUpload(ctx context.Context, p authorization.Principal, id uuid.UUID) error {
	form, err := s.GetForm(ctx, p, id)
	if err == nil && !form.accessOf(p).involved() {
		return apperror.PermissionDenied
	}
	return err
}

func (f Form) accessOf(p authorization.Principal) formAccess {
	a := formAccess{finance: isFinance(p)}
	a.payee = f.Payee != nil && f.Payee.ID == p.PersonID
	a.creator = f.CreatedBy != nil && f.CreatedBy.ID == p.PersonID
	return a
}

// SetFormInvoiceFile stores the file of an invoice, replacing an earlier one.
func (s *Service) SetFormInvoiceFile(
	ctx context.Context,
	p authorization.Principal,
	id, invoiceID uuid.UUID,
	upload FileUpload,
	requestID *uuid.UUID,
) (Form, error) {
	if err := s.CheckFormUpload(ctx, p, id); err != nil {
		return Form{}, err
	}
	stored, err := s.storeFile(ctx, p, upload, requestID)
	if err != nil {
		return Form{}, err
	}
	err = s.changeForm(ctx, p, id, anyVersion, formChange{
		role: formAccess.involved, state: editableForm,
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			invoice, err := fc.q.GetWorkingGroupFormInvoice(ctx, workinggroupsdb.GetWorkingGroupFormInvoiceParams{ID: invoiceID, FormID: id})
			if err != nil {
				return nil, noRows(err)
			}
			file := workinggroupsdb.SetWorkingGroupFormInvoiceFileParams{ID: invoiceID, FileID: &stored.ID}
			if err := fc.q.SetWorkingGroupFormInvoiceFile(ctx, file); err != nil {
				return nil, err
			}
			return []*uuid.UUID{invoice.FileID}, auditForm(ctx, tx, p, "invoice_file_set", id, requestID, "invoiceId", "file")
		},
	})
	if err != nil {
		s.discardFiles(&stored.ID)
	}
	return s.reloadedForm(ctx, p, id, err)
}

// OpenFormInvoiceFile opens the file of an invoice for whoever sees the form.
func (s *Service) OpenFormInvoiceFile(ctx context.Context, p authorization.Principal, id, invoiceID uuid.UUID) (files.File, io.ReadCloser, error) {
	if _, err := s.GetForm(ctx, p, id); err != nil {
		return files.File{}, nil, err
	}
	invoice, err := workinggroupsdb.New(s.pool).GetWorkingGroupFormInvoice(ctx, workinggroupsdb.GetWorkingGroupFormInvoiceParams{ID: invoiceID, FormID: id})
	if err != nil {
		return files.File{}, nil, noRows(err)
	}
	return s.openFile(ctx, invoice.FileID)
}
