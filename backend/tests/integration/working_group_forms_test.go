package integration_test

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/htuforms"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/digitorus/pkcs7"
	"github.com/google/uuid"
	pdfread "github.com/ledongthuc/pdf"
)

// pdfPageTexts is the text of every page with all white space removed.
func pdfPageTexts(t *testing.T, data []byte) []string {
	t.Helper()
	reader, err := pdfread.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatalf("read pdf: %v", err)
	}
	var pages []string
	for i := 1; i <= reader.NumPage(); i++ {
		var b strings.Builder
		for _, c := range reader.Page(i).Content().Text {
			b.WriteString(c.S)
		}
		pages = append(pages, strings.Join(strings.Fields(b.String()), ""))
	}
	return pages
}

// signPDF appends one digital signature to a PDF the way a signing service does, with a throwaway certificate.
func signPDF(t *testing.T, pdf []byte, signer string) []byte {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: signer}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	const valueLength = 8192
	// The appended object is not in the cross-reference table; the old one is named again so the file stays readable.
	xref := pdf[bytes.LastIndex(pdf, []byte("startxref")):]
	head := append(bytes.Clone(bytes.TrimRight(pdf, "\n")), "\n9999 0 obj\n<< /Type /Sig /ByteRange [0 "...)
	first := len(head) + len("0000000000 0000000000 0000000000] /Contents ")
	tail := append([]byte(" >>\nendobj\n"), bytes.TrimSpace(xref)...)
	head = append(head, fmt.Sprintf("%010d %010d %010d] /Contents ", first, first+valueLength+2, len(tail))...)
	data, err := pkcs7.NewSignedData(append(bytes.Clone(head), tail...))
	if err != nil {
		t.Fatal(err)
	}
	if err := data.AddSigner(cert, key, pkcs7.SignerInfoConfig{}); err != nil {
		t.Fatal(err)
	}
	data.Detach()
	value, err := data.Finish()
	if err != nil {
		t.Fatal(err)
	}
	hexed := hex.EncodeToString(value)
	head = append(head, "<"+hexed+strings.Repeat("0", valueLength-len(hexed))+">"...)
	return append(head, tail...)
}

// signed is the PDF of a form as the caller gets it, with their signature.
func (f financeFixture) signed(t *testing.T, p authorization.Principal, form workinggroups.Form, signer string) workinggroups.FileUpload {
	t.Helper()
	_, pdf, err := f.service.OpenFormPDF(testContext(t), p, form.ID)
	if err != nil {
		t.Fatal(err)
	}
	return workinggroups.FileUpload{Filename: "signed.pdf", ContentType: "application/pdf", Data: signPDF(t, pdf, signer)}
}

func (f financeFixture) sign(t *testing.T, p authorization.Principal, form workinggroups.Form) workinggroups.Form {
	t.Helper()
	form, err := f.service.SignForm(testContext(t), p, form.ID, form.Version, f.signed(t, p, form, "Kim Example"), nil)
	if err != nil {
		t.Fatal(err)
	}
	return form
}

func (f financeFixture) storedForm(t *testing.T, id uuid.UUID) (iban *string, signedFile *uuid.UUID) {
	t.Helper()
	if err := f.pool.QueryRow(testContext(t), `SELECT iban, signed_file_id FROM working_group_forms WHERE id = $1`, id).Scan(&iban, &signedFile); err != nil {
		t.Fatal(err)
	}
	return iban, signedFile
}

// An invoice is handed in, joined by a second one, signed, mailed, sent back, corrected, and paid; then the account
// number and the signed copy that shows it are gone.
func TestWorkingGroupInvoiceFormFromHandInToMoney(t *testing.T) {
	f := newProjectFixture(t, "wgform-er")
	ctx := testContext(t)
	first, second := f.buy(t, f.member, workinggroups.HowSelf, "Glue", 1, "10.00"), f.buy(t, f.member, workinggroups.HowSelf, "Tape", 2, "4.00")
	f.financeFixture.approve(t, first.ID)
	f.financeFixture.approve(t, second.ID)
	input := workinggroups.InvoiceInput{
		PurchaseIDs: []uuid.UUID{first.ID}, Date: time.Now().UTC(), Amount: "11.00", Original: workinggroups.OriginalDigital,
		Pay: workinggroups.PayRefund, IBAN: ptr("AT61 1904 3002 3457 3202"),
	}
	_, err := f.service.CreateInvoiceForm(ctx, f.member, input, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	input.IBAN = ptr("AT61 1904 3002 3457 3201")
	input.Pay = workinggroups.PayAdvance
	_, err = f.service.CreateInvoiceForm(ctx, f.member, input, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	input.Pay = workinggroups.PayRefund
	form, err := f.service.CreateInvoiceForm(ctx, f.member, input, nil)
	if err != nil || form.IBAN != "AT611904300234573201" || form.WaitingFor != workinggroups.WaitingForManagement || form.CanSign || !form.CanEdit {
		t.Fatalf("form = %+v, %v", form, err)
	}
	joined := input
	joined.PurchaseIDs, joined.Amount, joined.Original, joined.JoinFormID, joined.IBAN = []uuid.UUID{second.ID}, "8.50", workinggroups.OriginalPaper, &form.ID, nil
	if form, err = f.service.CreateInvoiceForm(ctx, f.member, joined, nil); err != nil || len(form.Invoices) != 2 || form.Amount != "19.50" || form.Title != "Glue, Tape" {
		t.Fatalf("joined = %+v, %v", form, err)
	}

	// The form names the makerspace, not the working group.
	_, pdf, err := f.service.OpenFormPDF(ctx, f.member, form.ID)
	if err != nil {
		t.Fatal(err)
	}
	unit := htuforms.IncomingInvoiceData{Unit: htuforms.UnitReferat, UnitName: "Makerspace"}.Values()
	unit.Checks = nil
	if matches, known := htuforms.Matches(ctx, pdf, unit); !matches || !known {
		t.Error("the form does not name the makerspace")
	}

	// Nobody signs a form without the name of the cost centre manager.
	mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET request_responsible_person_id = NULL`)
	_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, pdfUpload("signed.pdf"), nil)
	requireAppError(t, err, http.StatusConflict, "form_responsible_missing")
	_, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, true, nil)
	requireAppError(t, err, http.StatusConflict, "form_responsible_missing")
	mergeExec(t, f.pool, `UPDATE working_group_finance_rules SET request_responsible_person_id = $1`, f.finance.PersonID)

	// Others of the group see the form without the account number and do not get its PDF; outsiders see nothing.
	seen, err := f.service.GetForm(ctx, f.third, form.ID)
	if err != nil || seen.IBAN != "" || seen.CanDownload || seen.CanEdit || seen.CanWithdraw {
		t.Fatalf("a colleague sees %+v, %v", seen, err)
	}
	_, _, err = f.service.OpenFormPDF(ctx, f.third, form.ID)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.UpdateForm(ctx, f.third, form.ID, workinggroups.FormUpdate{ExpectedVersion: form.Version, IBAN: input.IBAN}, nil)
	is(t, err, apperror.PermissionDenied)
	is(t, f.service.DeleteForm(ctx, f.third, form.ID, nil), apperror.PermissionDenied)
	_, err = f.service.SetFormInvoiceFile(ctx, f.third, form.ID, form.Invoices[0].ID, pdfUpload("i.pdf"), nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.GetForm(ctx, f.outsider, form.ID)
	is(t, err, apperror.NotFound)
	is(t, f.service.DeleteForm(ctx, f.outsider, form.ID, nil), apperror.NotFound)
	noRead, _ := groupPrincipal(t, f.pool, "wgform-er-noread")
	_, err = f.service.GetForm(ctx, noRead, form.ID)
	is(t, err, apperror.PermissionDenied)

	// The digital invoice needs its file before anybody signs.
	upload := f.signed(t, f.finance, form, "Kim Example")
	_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, upload, nil)
	requireAppError(t, err, http.StatusConflict, "form_files_missing")
	if form, err = f.service.SetFormInvoiceFile(ctx, f.member, form.ID, form.Invoices[0].ID, pdfUpload("invoice.pdf"), nil); err != nil {
		t.Fatal(err)
	}
	// Whoever gets the money does not sign it off, an unsigned or changed file is refused, and so is one of an older state.
	_, err = f.service.SignForm(ctx, f.member, form.ID, form.Version, upload, nil)
	is(t, err, apperror.PermissionDenied)
	_, plain, err := f.service.OpenFormPDF(ctx, f.finance, form.ID)
	if err != nil {
		t.Fatal(err)
	}
	for code, data := range map[string][]byte{
		"form_not_signed":       plain,
		"form_signature_broken": append(bytes.Clone(upload.Data), "\n% added later\nstartxref\n0\n%%EOF"...),
	} {
		_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, workinggroups.FileUpload{Filename: "x.pdf", ContentType: "application/pdf", Data: data}, nil)
		if !apperror.IsCode(err, code) {
			t.Fatalf("%s: %v", code, err)
		}
	}
	old := form.Version
	if form, err = f.service.UpdateForm(ctx, f.member, form.ID, workinggroups.FormUpdate{
		ExpectedVersion: old, Invoices: []workinggroups.FormInvoiceUpdate{{
			ID: form.Invoices[0].ID, Date: time.Now().UTC(), Amount: "12.00", Original: workinggroups.OriginalDigital,
		}},
	}, nil); err != nil || form.Amount != "20.50" {
		t.Fatalf("corrected = %+v, %v", form, err)
	}
	if p := f.financeFixture.get(t, first.ID); *p.ActualTotal != "12.00" {
		t.Fatalf("purchase after the correction = %+v", p)
	}
	_, err = f.service.SignForm(ctx, f.finance, form.ID, old, upload, nil)
	is(t, err, apperror.StaleWrite)
	_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, upload, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "form_does_not_match")

	form = f.sign(t, f.finance, form)
	if len(form.Signatures) != 1 || form.Signatures[0].Signer != "Kim Example" || form.Signatures[0].Qualified || form.WaitingFor != "" {
		t.Fatalf("signed = %+v", form)
	}
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil || f.mail.count() != 1 {
		t.Fatalf("sent = %+v, %v", form, err)
	}
	if names := strings.Join(f.mail.sent[0].names(), "|"); names != "Eingangsrechnung Glue, Tape.pdf|Rechnung - invoice.pdf" ||
		!strings.Contains(strings.Join(f.mail.sent[0].paragraphs, " "), "20,50 €") || !strings.Contains(strings.Join(f.mail.sent[0].paragraphs, " "), "Papier") {
		t.Fatalf("mail %q %q", names, f.mail.sent[0].paragraphs)
	}
	is(t, f.service.DeletePurchase(ctx, f.finance, uuid.New(), nil), apperror.NotFound)
	requireAppError(t, f.service.DeleteForm(ctx, f.member, form.ID, nil), http.StatusConflict, "working_group_form_state")

	// HTU sends it back; the payee corrects the account number, which takes a new signature.
	_, err = f.service.AnswerForm(ctx, f.member, form.ID, form.Version, workinggroups.FormReturned, "x", nil)
	is(t, err, apperror.PermissionDenied)
	if form, err = f.service.AnswerForm(ctx, f.finance, form.ID, form.Version, workinggroups.FormReturned, "Wrong account", nil); err != nil {
		t.Fatal(err)
	}
	if form, err = f.service.UpdateForm(ctx, f.member, form.ID, workinggroups.FormUpdate{ExpectedVersion: form.Version, IBAN: ptr("DE89370400440532013000")}, nil); err != nil ||
		form.Status != workinggroups.FormSign || form.HasSignedFile || form.WaitingFor != workinggroups.WaitingForManagement {
		t.Fatalf("corrected = %+v, %v", form, err)
	}
	form = f.sign(t, f.finance, form)
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil {
		t.Fatal(err)
	}
	_, signedFile := f.storedForm(t, form.ID)
	_, err = f.service.FinishForm(ctx, f.member, form.ID, form.Version, nil)
	is(t, err, apperror.PermissionDenied)
	if form, err = f.service.FinishForm(ctx, f.finance, form.ID, form.Version, nil); err != nil || form.Status != workinggroups.FormDone || form.IBAN != "" || form.HasSignedFile {
		t.Fatalf("done = %+v, %v", form, err)
	}
	if iban, file := f.storedForm(t, form.ID); iban != nil || file != nil || signedFile == nil {
		t.Fatalf("kept account number %v or signed copy %v (was %v)", iban != nil, file, signedFile)
	}
	if _, _, err := f.fileService.Open(ctx, *signedFile); err == nil {
		t.Fatal("the signed copy with the account number is still stored")
	}
	for _, id := range []uuid.UUID{first.ID, second.ID} {
		if p := f.financeFixture.get(t, id); p.Status != workinggroups.PurchaseRefunded {
			t.Fatalf("purchase after the money arrived = %+v", p)
		}
	}
	for _, action := range []string{"signed", "sent"} {
		assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE resource_id = $1 AND action = 'working_group_form.'||$2`, 2, form.ID, action)
	}
}

// Withdrawing a form gives its purchases back; what HTU declined loses the account number at once.
func TestWorkingGroupInvoiceFormWithdrawnAndDeclined(t *testing.T) {
	f := newProjectFixture(t, "wgform-del")
	ctx := testContext(t)
	purchase := f.buy(t, f.member, workinggroups.HowSelf, "Glue", 1, "10.00")
	f.financeFixture.approve(t, purchase.ID)
	form, err := f.handIn(t, f.member, purchase.ID, "9.00")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.handIn(t, f.member, purchase.ID, "9.00"); !apperror.IsCode(err, "working_group_purchase_state") {
		t.Fatalf("a second form for the same purchase: %v", err)
	}
	if err := f.service.DeleteForm(ctx, f.member, form.ID, nil); err != nil {
		t.Fatal(err)
	}
	if p := f.financeFixture.get(t, purchase.ID); p.Status != workinggroups.PurchaseApproved || p.Form != nil || !p.CanHandInReceipt {
		t.Fatalf("purchase after withdrawing = %+v", p)
	}
	if form, err = f.handIn(t, f.member, purchase.ID, "9.00"); err != nil {
		t.Fatal(err)
	}
	form = f.sign(t, f.finance, form)
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil {
		t.Fatal(err)
	}
	if form, err = f.service.AnswerForm(ctx, f.finance, form.ID, form.Version, workinggroups.FormDeclined, "Too late", nil); err != nil || form.HasSignedFile || form.IBAN != "" {
		t.Fatalf("declined = %+v, %v", form, err)
	}
	if iban, file := f.storedForm(t, form.ID); iban != nil || file != nil {
		t.Fatal("a declined form keeps the account number")
	}
}

// The recipient of an advance signs first, then the management; both signatures stay in one file. Purchases paid from
// the advance go on a form without an account number, and the rest goes back.
func TestWorkingGroupAdvanceFromRequestToSettlement(t *testing.T) {
	f := newProjectFixture(t, "wgform-va")
	ctx := testContext(t)
	p := f.project(t, "Festival", "300")
	planned := f.planned(t, p, "300")
	p = f.approve(t, f.submit(t, f.get(t, p.ID)), workinggroups.BudgetGroup)
	p = f.handInRequest(t, p)
	ask := workinggroups.AdvanceInput{ExpectedVersion: p.Version, Amount: "200", IBAN: "AT611904300234573201", NeededOn: *f.day(14)}
	_, err := f.service.RequestProjectAdvance(ctx, f.lead, p.ID, ask, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_project_state")
	if p, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, workinggroups.WiRefDecisionInput{ExpectedVersion: p.Version, Number: "PA-7"}, nil); err != nil {
		t.Fatal(err)
	}
	ask.ExpectedVersion, ask.Amount = p.Version, "301"
	_, err = f.service.RequestProjectAdvance(ctx, f.lead, p.ID, ask, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "validation_failed")
	ask.Amount = "200"
	if p, err = f.service.RequestProjectAdvance(ctx, f.lead, p.ID, ask, nil); err != nil || p.Advance == nil || p.Advance.Status != workinggroups.AdvanceAsked || p.CanAskAdvance {
		t.Fatalf("advance = %+v, %v", p.Advance, err)
	}
	ask.ExpectedVersion = p.Version
	_, err = f.service.RequestProjectAdvance(ctx, f.lead, p.ID, ask, nil)
	requireAppError(t, err, http.StatusConflict, "advance_open")

	form := formOf(t, p, workinggroups.FormAdvance)
	if form.WaitingFor != workinggroups.WaitingForRecipient || form.ProjectNumber != "PA-7" || !form.CanSign || form.TransferOn == nil {
		t.Fatalf("form = %+v", form)
	}
	_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, f.signed(t, f.finance, form, "Kim Example"), nil)
	is(t, err, apperror.PermissionDenied)
	form = f.sign(t, f.lead, form)
	if form.WaitingFor != workinggroups.WaitingForManagement || len(form.Signatures) != 1 {
		t.Fatalf("signed by the recipient = %+v", form)
	}
	_, once, err := f.service.OpenFormPDF(ctx, f.finance, form.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.SignForm(ctx, f.finance, form.ID, form.Version, workinggroups.FileUpload{Filename: "x.pdf", ContentType: "application/pdf", Data: once}, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "form_not_signed")
	form = f.sign(t, f.finance, form)
	if form.WaitingFor != "" || len(form.Signatures) != 2 {
		t.Fatalf("signed by both = %+v", form)
	}
	if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil); err != nil {
		t.Fatal(err)
	}
	if form, err = f.service.FinishForm(ctx, f.finance, form.ID, form.Version, nil); err != nil || form.IBAN != "" || form.HasSignedFile {
		t.Fatalf("advance received = %+v, %v", form, err)
	}
	if p = f.get(t, p.ID); p.Advance.Status != workinggroups.AdvanceReceived || p.Advance.Open != "200.00" {
		t.Fatalf("advance = %+v", p.Advance)
	}

	invoice, err := f.service.CreateInvoiceForm(ctx, f.lead, workinggroups.InvoiceInput{
		PurchaseIDs: []uuid.UUID{planned.ID}, Date: time.Now().UTC(), Amount: "150", Original: workinggroups.OriginalPaper, Pay: workinggroups.PayAdvance,
	}, nil)
	if err != nil || invoice.IBAN != "" || invoice.ProjectNumber != "PA-7" {
		t.Fatalf("invoice from the advance = %+v, %v", invoice, err)
	}
	if invoice, err = f.service.SendForm(ctx, f.finance, invoice.ID, invoice.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.FinishForm(ctx, f.finance, invoice.ID, invoice.Version, nil); err != nil {
		t.Fatal(err)
	}
	if p = f.get(t, p.ID); p.Advance.Spent != "150.00" || p.Advance.Open != "50.00" || p.Settled {
		t.Fatalf("advance = %+v, settled %v", p.Advance, p.Settled)
	}
	if p, err = f.service.ReturnProjectAdvance(ctx, f.finance, p.ID, p.Version, nil); err != nil || p.Advance.Status != workinggroups.AdvanceReturned || !p.Settled {
		t.Fatalf("returned = %+v, %v", p, err)
	}
	_, err = f.service.ReturnProjectAdvance(ctx, f.finance, p.ID, p.Version, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_project_state")
	requireAppError(t, f.service.DeleteProject(ctx, f.lead, p.ID, nil), http.StatusConflict, "")
	if p, err = f.service.CompleteProject(ctx, f.lead, p.ID, p.Version, "Great", nil); err != nil || p.Status != workinggroups.ProjectCompleted {
		t.Fatalf("completed = %+v, %v", p, err)
	}
	_, err = f.service.ReopenProject(ctx, f.lead, p.ID, p.Version, nil)
	is(t, err, apperror.PermissionDenied)
	if p, err = f.service.ReopenProject(ctx, f.finance, p.ID, p.Version, nil); err != nil || p.Status != workinggroups.ProjectRunning {
		t.Fatalf("reopened = %+v, %v", p, err)
	}
}

// flagAdvance notes in the plan whether the project needs an advance.
func (f projectFixture) flagAdvance(t *testing.T, p workinggroups.Project, title string, needed bool) workinggroups.Project {
	t.Helper()
	p, err := f.service.UpdateProject(testContext(t), f.lead, p.ID, workinggroups.UpdateProjectInput{
		ExpectedVersion: p.Version, ProjectFields: workinggroups.ProjectFields{
			Title: title, Goal: p.Goal, People: int(p.People), PlannedIncome: p.PlannedIncome, StartsOn: p.StartsOn, EndsOn: p.EndsOn,
			Budget: p.Budget, AdvanceRequested: needed,
		},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// An advance for a part of the costs is filled in with the plan, signed after the approval and leaves in the same mail
// as the Projektantrag; what HTU says about that holds for both.
func TestWorkingGroupAdvanceGoesWithTheRequest(t *testing.T) {
	f := newProjectFixture(t, "wgform-both")
	ctx := testContext(t)
	p := f.flagAdvance(t, f.project(t, "Festival", "300"), "Festival", true)
	if p.Checklist.Complete || !slices.Contains(p.Checklist.Open, "advance_missing") || !p.CanAskAdvance {
		t.Fatalf("checklist = %+v, ask %v", p.Checklist, p.CanAskAdvance)
	}
	ask := workinggroups.AdvanceInput{ExpectedVersion: p.Version, Amount: "120", IBAN: "AT611904300234573201", NeededOn: *f.day(14)}
	p, err := f.service.RequestProjectAdvance(ctx, f.lead, p.ID, ask, nil)
	if err != nil || !p.Checklist.Complete {
		t.Fatalf("asked = %+v, %v", p.Checklist, err)
	}
	p = f.flagAdvance(t, p, "Big festival", true)
	form := formOf(t, p, workinggroups.FormAdvance)
	if !form.WithRequest || form.CanSign || form.CanSend || form.Title != "Big festival" {
		t.Fatalf("advance in the plan = %+v", form)
	}
	_, err = f.service.SignForm(ctx, f.lead, form.ID, form.Version, f.signed(t, f.lead, form, "Kim Example"), nil)
	is(t, err, apperror.PermissionDenied)

	p = f.approve(t, f.submit(t, p), workinggroups.BudgetGroup)
	request := f.sign(t, f.finance, formOf(t, p, workinggroups.FormProjectRequest))
	_, err = f.service.SendForm(ctx, f.finance, request.ID, request.Version, false, nil)
	requireAppError(t, err, http.StatusConflict, "advance_unsigned")
	_, err = f.service.SendForm(ctx, f.finance, request.ID, request.Version, true, nil)
	requireAppError(t, err, http.StatusConflict, "advance_unsigned")
	form = f.sign(t, f.finance, f.sign(t, f.lead, formOf(t, f.get(t, p.ID), workinggroups.FormAdvance)))
	if form.WaitingFor != "" || form.CanSend {
		t.Fatalf("signed advance = %+v", form)
	}
	_, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, false, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_form_state")
	if _, err = f.service.SendForm(ctx, f.finance, request.ID, request.Version, false, nil); err != nil || f.mail.count() != 1 {
		t.Fatalf("send: %v, %d mails", err, f.mail.count())
	}
	names, text := strings.Join(f.mail.sent[0].names(), "|"), strings.Join(f.mail.sent[0].paragraphs, " ")
	if !strings.Contains(names, "Projektantrag Big festival.pdf|Vorschussantrag Big festival.pdf") || !strings.Contains(text, "120,00 €") {
		t.Fatalf("mail %q %q", names, text)
	}
	p = f.get(t, p.ID)
	form, request = formOf(t, p, workinggroups.FormAdvance), formOf(t, p, workinggroups.FormProjectRequest)
	if form.Status != workinggroups.FormSent || form.CanAnswer {
		t.Fatalf("sent along = %+v", form)
	}
	_, err = f.service.FinishForm(ctx, f.finance, form.ID, form.Version, nil)
	requireAppError(t, err, http.StatusConflict, "working_group_form_state")

	// HTU sends both back; approved again, both need new signatures.
	if _, err = f.service.AnswerForm(ctx, f.finance, request.ID, request.Version, workinggroups.FormReturned, "Less", nil); err != nil {
		t.Fatal(err)
	}
	p = f.get(t, p.ID)
	if form = formOf(t, p, workinggroups.FormAdvance); form.Status != workinggroups.FormReturned || form.AnswerReason != "Less" || !form.CanEdit {
		t.Fatalf("returned = %+v", form)
	}
	p = f.approve(t, f.submit(t, p), workinggroups.BudgetGroup)
	if form = formOf(t, p, workinggroups.FormAdvance); form.WaitingFor != workinggroups.WaitingForRecipient || form.HasSignedFile || !form.WithRequest {
		t.Fatalf("again = %+v", form)
	}
	// On paper: both signatures are noted, then both forms are handed in.
	for range 2 {
		if form, err = f.service.SendForm(ctx, f.finance, form.ID, form.Version, true, nil); err != nil || form.Status != workinggroups.FormSign {
			t.Fatalf("on paper = %+v, %v", form, err)
		}
	}
	p = f.handInRequest(t, p)
	if form = formOf(t, p, workinggroups.FormAdvance); form.Status != workinggroups.FormSent || !form.OnPaper {
		t.Fatalf("handed in = %+v", form)
	}
	if p, err = f.service.RecordWiRefDecision(ctx, f.finance, p.ID, workinggroups.WiRefDecisionInput{ExpectedVersion: p.Version, Number: "PA-8"}, nil); err != nil {
		t.Fatal(err)
	}
	if form = formOf(t, p, workinggroups.FormAdvance); !form.CanAnswer || form.ProjectNumber != "PA-8" {
		t.Fatalf("approved = %+v", form)
	}
	if form, err = f.service.FinishForm(ctx, f.finance, form.ID, form.Version, nil); err != nil || form.IBAN != "" {
		t.Fatalf("arrived = %+v, %v", form, err)
	}
}

// Changing one's mind about the advance: the Projektantrag names it, so its signature goes, and no account number stays.
func TestWorkingGroupAdvanceWithdrawnBeforeTheRequest(t *testing.T) {
	f := newProjectFixture(t, "wgform-less")
	ctx := testContext(t)
	ask := func(p workinggroups.Project) workinggroups.Project {
		t.Helper()
		p, err := f.service.RequestProjectAdvance(ctx, f.lead, p.ID, workinggroups.AdvanceInput{
			ExpectedVersion: p.Version, Amount: "300", IBAN: "AT611904300234573201", NeededOn: *f.day(14),
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	p := ask(f.project(t, "Festival", "300"))
	if !p.AdvanceRequested {
		t.Fatal("asking does not note the advance")
	}
	item := p.Items[0]
	if _, err := f.service.UpdateProjectItem(ctx, f.lead, p.ID, item.ID, workinggroups.ProjectItemInput{Text: "Part", Quantity: 1, UnitPrice: "200"}, nil); err != nil {
		t.Fatal(err)
	}
	if p = f.get(t, p.ID); !slices.Contains(p.Checklist.Open, "advance_outdated") {
		t.Fatalf("more than the plan: %+v", p.Checklist)
	}
	if p = f.flagAdvance(t, p, "Festival", false); p.Advance != nil || !p.Checklist.Complete {
		t.Fatalf("without = %+v", p)
	}

	p = f.approve(t, f.submit(t, p), workinggroups.BudgetGroup)
	request := f.sign(t, f.finance, formOf(t, p, workinggroups.FormProjectRequest))
	p, err := f.service.RequestProjectAdvance(ctx, f.lead, p.ID, workinggroups.AdvanceInput{
		ExpectedVersion: f.get(t, p.ID).Version, Amount: "50", IBAN: "AT611904300234573201", NeededOn: *f.day(14),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if request = formOf(t, p, workinggroups.FormProjectRequest); request.WaitingFor != workinggroups.WaitingForManagement || request.HasSignedFile {
		t.Fatalf("the request keeps its signature: %+v", request)
	}
	request = f.sign(t, f.finance, request)
	if err := f.service.DeleteForm(ctx, f.lead, formOf(t, p, workinggroups.FormAdvance).ID, nil); err != nil {
		t.Fatal(err)
	}
	p = f.get(t, p.ID)
	if request = formOf(t, p, workinggroups.FormProjectRequest); request.HasSignedFile || p.AdvanceRequested || p.Advance != nil {
		t.Fatalf("withdrawn = %+v", p)
	}

	q := ask(f.project(t, "Trip", "300"))
	id := formOf(t, q, workinggroups.FormAdvance).ID
	q = f.submit(t, q)
	if q, err = f.service.DeclineProject(ctx, f.finance, q.ID, q.Version, "No", nil); err != nil || q.Advance != nil {
		t.Fatalf("declined = %+v, %v", q.Advance, err)
	}
	_, err = f.service.GetForm(ctx, f.finance, id)
	is(t, err, apperror.NotFound)
}

// The management uploads a newer version of a form of HTU; one that lacks a field the app fills in is refused.
func TestWorkingGroupFormTemplates(t *testing.T) {
	f := newFinanceFixture(t, "wgform-tpl")
	ctx := testContext(t)
	original, err := htuforms.Original(htuforms.Advance)
	if err != nil {
		t.Fatal(err)
	}
	upload := workinggroups.FileUpload{Filename: "va.pdf", ContentType: "application/pdf", Data: original}
	for _, p := range []authorization.Principal{f.lead, f.manager} {
		_, err := f.service.ListFormTemplates(ctx, p)
		is(t, err, apperror.PermissionDenied)
		_, _, err = f.service.OpenFormTemplate(ctx, p, workinggroups.FormAdvance)
		is(t, err, apperror.PermissionDenied)
		_, err = f.service.SetFormTemplate(ctx, p, workinggroups.FormAdvance, upload, nil)
		is(t, err, apperror.PermissionDenied)
		_, err = f.service.ResetFormTemplate(ctx, p, workinggroups.FormAdvance, nil)
		is(t, err, apperror.PermissionDenied)
	}
	_, err = f.service.SetFormTemplate(ctx, f.finance, workinggroups.FormProjectRequest, upload, nil)
	requireAppError(t, err, http.StatusUnprocessableEntity, "form_fields_missing")
	_, err = f.service.SetFormTemplate(ctx, f.finance, "other", upload, nil)
	is(t, err, apperror.NotFound)
	template, err := f.service.SetFormTemplate(ctx, f.finance, workinggroups.FormAdvance, upload, nil)
	if err != nil || template.UploadedAt == nil {
		t.Fatalf("template = %+v, %v", template, err)
	}
	if name, data, err := f.service.OpenFormTemplate(ctx, f.finance, workinggroups.FormAdvance); err != nil || name != "Vorschussantrag.pdf" || !bytes.Equal(data, original) {
		t.Fatalf("open template: %s, %v", name, err)
	}
	if template, err = f.service.ResetFormTemplate(ctx, f.finance, workinggroups.FormAdvance, nil); err != nil || template.UploadedAt != nil {
		t.Fatalf("reset = %+v, %v", template, err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM working_group_form_templates`, 0)
}

func (f projectFixture) event(t *testing.T, title string) uuid.UUID {
	t.Helper()
	id := ids.New()
	mergeExec(t, f.pool, `INSERT INTO events(id, name, public_id, is_public, status) VALUES($1, $2, $3, false, 'confirmed')`, id, title, strings.Repeat("a", 7)+strings.ReplaceAll(id.String(), "-", "_"))
	return id
}

// The group of an event, the budget that pays and its project request are chosen independently of each other.
func TestEventMoneyLinksGroupBudgetAndProject(t *testing.T) {
	f := newProjectFixture(t, "wgform-event")
	ctx := testContext(t)
	event := f.event(t, "Open house")
	managing, _ := groupPrincipal(t, f.pool, "wgform-event-managing", "working_groups.read", "events.read", "events.manage")
	reading, _ := groupPrincipal(t, f.pool, "wgform-event-reading", "working_groups.read", "events.read")
	noGroups, _ := groupPrincipal(t, f.pool, "wgform-event-nogroups", "events.read", "events.manage")
	input := workinggroups.EventMoneyInput{GroupID: &f.group.ID, Budget: workinggroups.BudgetChoice{Source: workinggroups.BudgetGroup, GroupID: &f.otherGroup.ID}, ProjectRequestNeeded: true}
	for name, p := range map[string]authorization.Principal{"without events.read": f.member, "without working_groups.read": noGroups} {
		if _, err := f.service.GetEventMoney(ctx, p, event); !apperror.IsCode(err, "permission_denied") {
			t.Fatalf("%s: %v", name, err)
		}
	}
	_, err := f.service.SetEventMoney(ctx, reading, event, input, nil)
	is(t, err, apperror.PermissionDenied)
	_, err = f.service.SetEventMoney(ctx, managing, uuid.New(), input, nil)
	is(t, err, apperror.NotFound)
	money, err := f.service.SetEventMoney(ctx, managing, event, input, nil)
	if err != nil || money.GroupName != f.group.Name || money.BudgetName != f.otherGroup.Name || !money.ProjectRequestNeeded || money.HasProject || !money.CanManage {
		t.Fatalf("money = %+v, %v", money, err)
	}
	assertCount(t, f.pool, `SELECT count(*) FROM audit_events WHERE action = 'event.money_changed' AND resource_id = $1`, 1, event)

	create := workinggroups.CreateProjectInput{EventID: &event, ProjectFields: workinggroups.ProjectFields{Title: "Open house", PlannedIncome: "0", People: 40, Budget: input.Budget}}
	_, err = f.service.CreateProject(ctx, reading, create, nil)
	is(t, err, apperror.PermissionDenied)
	p, err := f.service.CreateProject(ctx, managing, create, nil)
	if err != nil || p.EventName != "Open house" {
		t.Fatalf("project = %+v, %v", p, err)
	}
	_, err = f.service.CreateProject(ctx, managing, create, nil)
	requireAppError(t, err, http.StatusConflict, "event_has_project")
	if money, err = f.service.GetEventMoney(ctx, managing, event); err != nil || money.Project == nil || money.Project.ID != p.ID {
		t.Fatalf("money with a project = %+v, %v", money, err)
	}
	// Whoever does not see the project learns only that there is one.
	if money, err = f.service.GetEventMoney(ctx, reading, event); err != nil || money.Project != nil || !money.HasProject {
		t.Fatalf("money for a reader = %+v, %v", money, err)
	}
	if p, err = f.service.SetProjectEvent(ctx, managing, p.ID, p.Version, nil, nil); err != nil || p.EventID != nil {
		t.Fatalf("unlinked = %+v, %v", p, err)
	}
	// The project outlives its event.
	if p, err = f.service.SetProjectEvent(ctx, managing, p.ID, p.Version, &event, nil); err != nil {
		t.Fatal(err)
	}
	mergeExec(t, f.pool, `DELETE FROM events WHERE id = $1`, event)
	if p = f.get(t, p.ID); p.EventID != nil {
		t.Fatalf("project after the event is gone = %+v", p)
	}
}
