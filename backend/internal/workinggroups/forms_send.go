package workinggroups

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/invoicing"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	deliveryTimeout = 60 * time.Second
	// maxMailAttachmentBytes bounds the files attached to one mail; what does not fit is listed in the body.
	maxMailAttachmentBytes = 20 << 20
)

// WiRefMailer sends messages to the wiRef address that the wiRef settings configure, or to another address with the
// same cc and Reply-To addresses.
type WiRefMailer interface {
	SendMessage(ctx context.Context, subject string, paragraphs []string, attachments []mailservice.Attachment) invoicing.Outcome
	SendMessageTo(ctx context.Context, to, subject string, paragraphs []string, attachments []mailservice.Attachment) invoicing.Outcome
}

// WithWiRefMailer gives the service the mailer the forms are sent with.
func (s *Service) WithWiRefMailer(mailer WiRefMailer) *Service {
	s.mailer = mailer
	return s
}

func deliveryFailed(code string) error {
	if code == string(invoicing.DeliveryNotConfigured) {
		return apperror.Conflicting("wiref_not_configured", "No address of wiRef is set up")
	}
	return apperror.Conflicting("wiref_delivery_failed", "The form could not be sent ("+code+")")
}

func (s *Service) readFile(ctx context.Context, id *uuid.UUID) ([]byte, error) {
	_, reader, err := s.openFile(ctx, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = reader.Close() }()
	return io.ReadAll(io.LimitReader(reader, MaxFinanceFileBytes+1))
}

// sanitizeFileName keeps an attachment name readable but free of quotes, backslashes and control characters, which
// would break the mail headers.
func sanitizeFileName(name string) string {
	var b strings.Builder
	for _, r := range name {
		switch {
		case r == '"':
			b.WriteRune('\'')
		case r == '\\':
			b.WriteRune('-')
		case unicode.IsControl(r):
			b.WriteRune(' ')
		default:
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(b.String())
}

// mailFiles collects the files of one mail; what exceeds the size bound is only listed.
type mailFiles struct {
	s        *Service
	total    int
	attached []mailservice.Attachment
	listed   []string
}

func (m *mailFiles) addPDF(name string, data []byte) {
	m.total += len(data)
	m.attached = append(m.attached, mailservice.Attachment{Name: name, ContentType: "application/pdf", Data: data})
}

func (m *mailFiles) addFile(ctx context.Context, id *uuid.UUID, label string) error {
	if id == nil {
		return nil
	}
	file, reader, err := m.s.openFile(ctx, id)
	if err != nil {
		return err
	}
	defer func() { _ = reader.Close() }()
	name := sanitizeFileName(label + " - " + file.OriginalFilename)
	if m.total+int(file.Size) > maxMailAttachmentBytes {
		m.listed = append(m.listed, name)
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(reader, MaxFinanceFileBytes+1))
	if err != nil {
		return err
	}
	m.total += len(data)
	m.attached = append(m.attached, mailservice.Attachment{Name: name, ContentType: file.ContentType, Data: data})
	return nil
}

// addProject adds what belongs to a Projektantrag: the cost plan, the offers HTU chooses from, the files of the
// purchases and the awareness concept.
func (m *mailFiles) addProject(ctx context.Context, q *workinggroupsdb.Queries, project Project) error {
	pdf, name, err := m.s.renderCostPlan(ctx, project)
	if err != nil {
		return err
	}
	m.addPDF(name, pdf)
	offers, err := q.ListWorkingGroupProjectOfferFiles(ctx, project.ID)
	if err != nil {
		return err
	}
	needs := map[uuid.UUID]bool{}
	for _, item := range project.Items {
		needs[item.ID] = item.NeedsOffers || item.OffersWaived
	}
	for _, o := range offers {
		if needs[o.ItemID] {
			if err := m.addFile(ctx, o.FileID, "Angebot "+o.Shop); err != nil {
				return err
			}
		}
	}
	purchases, err := q.ListWorkingGroupProjectPurchases(ctx, &project.ID)
	if err != nil {
		return err
	}
	for _, pu := range purchases {
		if pu.Status != PurchaseDeclined {
			if err := m.addFile(ctx, pu.AttachmentFileID, "Einkauf "+pu.Item); err != nil {
				return err
			}
		}
	}
	concept, err := q.GetWorkingGroupProjectAwarenessFile(ctx, project.ID)
	if err != nil {
		return err
	}
	return m.addFile(ctx, concept, "Awarenesskonzept")
}

// SendForm sends a signed form to HTU. With onPaper nothing is mailed: the paper was signed by hand and is handed in;
// as long as the recipient of an advance has not signed, that only records their signature.
func (s *Service) SendForm(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, onPaper bool, requestID *uuid.UUID) (Form, error) {
	unsent := func(f Form) bool { return f.Status == FormSign }
	if onPaper {
		err := s.changeForm(ctx, p, id, expected, formChange{
			role: formFinance, state: unsent,
			change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
				if err := requireResponsible(ctx, fc.q); err != nil {
					return nil, err
				}
				recipient := fc.form.WaitingFor == WaitingForRecipient
				if fc.core.Kind == FormAdvance && !fc.form.CanSend {
					return nil, formStateConflict()
				}
				if fc.core.Kind == FormProjectRequest {
					if _, err := advanceWithRequest(ctx, fc.q, p, *fc.core.ProjectID); err != nil {
						return nil, err
					}
				}
				if err := fc.q.SetWorkingGroupFormSigned(ctx, workinggroupsdb.SetWorkingGroupFormSignedParams{
					ID: id, Signatures: "[]", OnPaper: true, RecipientSigned: recipient, ManagementSigned: !recipient,
				}); err != nil {
					return nil, err
				}
				discard := []*uuid.UUID{fc.core.SignedFileID}
				if recipient || fc.form.WithRequest {
					return discard, auditForm(ctx, tx, p, "signed", id, requestID, "onPaper")
				}
				return discard, s.markSent(ctx, tx, fc, p, true, requestID)
			},
		})
		return s.reloadedForm(ctx, p, id, err)
	}
	form, err := s.GetForm(ctx, p, id)
	if err != nil {
		return Form{}, err
	}
	if err := checkFormChange(form, form.accessOf(p), expected, formChange{role: formFinance, state: unsent}); err != nil {
		return Form{}, err
	}
	if form.Kind == FormAdvance && form.WaitingFor == "" && !form.CanSend {
		return Form{}, formStateConflict()
	}
	if form.WaitingFor != "" || form.OnPaper {
		return Form{}, apperror.Conflicting("form_unsigned", "The form is not signed digitally yet")
	}
	if err := missingInvoiceFiles(form); err != nil {
		return Form{}, err
	}
	return s.mailForm(ctx, p, form, requestID)
}

// advanceWithRequest is the advance that goes to HTU together with the Projektantrag of a project, or nil. It has to
// be signed by then.
func advanceWithRequest(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, projectID uuid.UUID) (*Form, error) {
	forms, err := queryForms(ctx, q, p, nil, []uuid.UUID{projectID})
	if err != nil {
		return nil, err
	}
	for i := range forms {
		if forms[i].WithRequest {
			if forms[i].Status != FormSign || forms[i].WaitingFor != "" {
				return nil, apperror.Conflicting("advance_unsigned", "The Vorschussantrag that goes along is not signed yet")
			}
			return &forms[i], nil
		}
	}
	return nil, nil
}

// mailForm mails a form outside any transaction and records it afterwards. Across a crash between the two the delivery
// is at least once.
func (s *Service) mailForm(ctx context.Context, p authorization.Principal, form Form, requestID *uuid.UUID) (Form, error) {
	if s.mailer == nil {
		return Form{}, deliveryFailed(string(invoicing.DeliveryNotConfigured))
	}
	if _, busy := s.sending.LoadOrStore(form.ID, struct{}{}); busy {
		return Form{}, apperror.Conflicting("wiref_delivery_in_progress", "The form is being sent right now")
	}
	defer s.sending.Delete(form.ID)
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), deliveryTimeout)
	defer cancel()
	q := workinggroupsdb.New(s.pool)
	mail := mailFiles{s: s}
	name, pdf, err := s.formPDF(ctx, q, p, form)
	if err != nil {
		return Form{}, err
	}
	mail.addPDF(name, pdf)
	subject := formNames[form.Kind] + ": " + truncateRunes(form.Title, 120)
	paragraphs := []string{"Im Anhang ist der unterschriebene " + formNames[form.Kind] + "."}
	if form.Kind == FormIncomingInvoice {
		paragraphs = []string{"Im Anhang ist die unterschriebene Eingangsrechnung mit ihren Rechnungen."}
	}
	paragraphs = append(paragraphs, fmt.Sprintf("Summe: %s €.", formAmount(form.Amount)))
	if form.ProjectNumber != "" {
		paragraphs = append(paragraphs, "Projektnummer: "+form.ProjectNumber+".")
	}
	hasConcept := false
	switch form.Kind {
	case FormProjectRequest:
		project, err := s.loadProject(ctx, q, p, *form.ProjectID)
		if err != nil {
			return Form{}, err
		}
		hasConcept = project.HasAwarenessConcept
		advance, err := advanceWithRequest(ctx, q, p, project.ID)
		if err != nil {
			return Form{}, err
		}
		if advance != nil {
			ask := fmt.Sprintf("Wir beantragen dazu einen Vorschuss von %s €, Überweisung am %s.", formAmount(advance.Amount), formDate(advance.TransferOn))
			if advance.OnPaper {
				ask += " Den unterschriebenen Vorschussantrag geben wir auf Papier ab."
			} else {
				name, pdf, err := s.formPDF(ctx, q, p, *advance)
				if err != nil {
					return Form{}, err
				}
				mail.addPDF(name, pdf)
				paragraphs[0] = "Im Anhang sind der unterschriebene Projektantrag und der unterschriebene Vorschussantrag."
			}
			paragraphs = append(paragraphs, ask)
		}
		if err := mail.addProject(ctx, q, project); err != nil {
			return Form{}, err
		}
	case FormIncomingInvoice:
		invoices, err := q.ListWorkingGroupFormInvoices(ctx, uuidTexts([]uuid.UUID{form.ID}))
		if err != nil {
			return Form{}, err
		}
		paper := false
		for _, invoice := range invoices {
			paper = paper || invoice.Original == OriginalPaper
			if err := mail.addFile(ctx, invoice.FileID, "Rechnung"); err != nil {
				return Form{}, err
			}
		}
		// Gebarungsordnung 5.9: the offers go along with the invoice of what they were for.
		offers, err := q.ListWorkingGroupFormOfferFiles(ctx, uuidTexts([]uuid.UUID{form.ID}))
		if err != nil {
			return Form{}, err
		}
		for _, o := range offers {
			if err := mail.addFile(ctx, o.FileID, "Angebot "+o.Shop); err != nil {
				return Form{}, err
			}
		}
		if len(offers) > 0 {
			paragraphs[0] = "Im Anhang ist die unterschriebene Eingangsrechnung mit ihren Rechnungen und den Angeboten dazu."
		}
		if paper {
			paragraphs = append(paragraphs, "Rechnungen, die wir auf Papier bekommen haben, geben wir im Original ab.")
		}
	}
	if len(mail.listed) > 0 {
		paragraphs = append(paragraphs, "Zu groß für den Anhang, wir schicken sie gerne nach: "+strings.Join(mail.listed, ", ")+".")
	}
	if outcome := s.mailer.SendMessage(ctx, subject, paragraphs, mail.attached); outcome.Status != invoicing.DeliverySent {
		return Form{}, deliveryFailed(string(outcome.Status))
	}
	err = s.changeForm(ctx, p, form.ID, form.Version, formChange{
		role: formFinance, state: func(f Form) bool { return f.Status == FormSign },
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			return nil, s.markSent(ctx, tx, fc, p, false, requestID)
		},
	})
	if err != nil {
		return Form{}, err
	}
	if hasConcept {
		// The request has left; the concept can be sent again by attaching it once more.
		_ = s.mailConcept(ctx, q, *form.ProjectID, form.Title, false)
	}
	return s.reloadedForm(ctx, p, form.ID, nil)
}

func truncateRunes(text string, limit int) string {
	if runes := []rune(text); len(runes) > limit {
		return string(runes[:limit-1]) + "…"
	}
	return text
}

func (s *Service) markSent(ctx context.Context, tx pgx.Tx, fc *formCtx, p authorization.Principal, onPaper bool, requestID *uuid.UUID) error {
	id, person := fc.core.ID, p.PersonID
	if _, err := fc.q.SetWorkingGroupFormSent(ctx, workinggroupsdb.SetWorkingGroupFormSentParams{ID: id, SentBy: &person, OnPaper: onPaper}); err != nil {
		return err
	}
	if fc.core.Kind == FormProjectRequest {
		if err := addProjectHistory(ctx, fc.q, p, *fc.core.ProjectID, "htu_request_sent", ""); err != nil {
			return err
		}
		if err := sendAdvance(ctx, tx, fc.q, p, *fc.core.ProjectID, onPaper, requestID); err != nil {
			return err
		}
	}
	return auditForm(ctx, tx, p, "sent", id, requestID, "status", "onPaper")
}

// sendAdvance marks the advance that left with the Projektantrag. One that was signed digitally cannot be handed in on
// paper; it stays signed and is mailed on its own.
func sendAdvance(
	ctx context.Context, tx pgx.Tx, q *workinggroupsdb.Queries, p authorization.Principal, projectID uuid.UUID, onPaper bool, requestID *uuid.UUID,
) error {
	advance, err := q.LockWorkingGroupProjectAdvance(ctx, &projectID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (advance.Status != FormSign || !advance.Signed || (onPaper && !advance.OnPaper))) {
		return nil
	}
	if err != nil {
		return err
	}
	person := p.PersonID
	params := workinggroupsdb.SetWorkingGroupFormSentParams{ID: advance.ID, SentBy: &person, OnPaper: advance.OnPaper}
	if _, err := q.SetWorkingGroupFormSent(ctx, params); err != nil {
		return err
	}
	return auditForm(ctx, tx, p, "sent", advance.ID, requestID, "status", "onPaper")
}

// answerAdvance: what HTU says about a Projektantrag holds for the advance that came with it.
func answerAdvance(
	ctx context.Context, tx pgx.Tx, q *workinggroupsdb.Queries, p authorization.Principal, projectID uuid.UUID, status, reason string, requestID *uuid.UUID,
) (*uuid.UUID, error) {
	advance, err := q.LockWorkingGroupProjectAdvance(ctx, &projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	declined := status == FormDeclined
	if err := q.AnswerWorkingGroupForm(ctx, workinggroupsdb.AnswerWorkingGroupFormParams{
		ID: advance.ID, Status: status, Reason: optionalMoney(reason), DropSigned: declined,
	}); err != nil {
		return nil, err
	}
	var discard *uuid.UUID
	if declined {
		discard = advance.SignedFileID
	}
	return discard, auditForm(ctx, tx, p, status, advance.ID, requestID, "status", "reason")
}

// AnswerForm records that HTU sent a form back or declined it. The Projektantrag of a project that waits for HTU takes
// the project along.
func (s *Service) AnswerForm(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	status, reason string,
	requestID *uuid.UUID,
) (Form, error) {
	err := s.changeForm(ctx, p, id, expected, formChange{
		role: formFinance, state: func(f Form) bool { return f.CanAnswer },
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(reason, "reason", maxFormTextRunes, status == FormReturned)
			if err != nil {
				return nil, err
			}
			drop := status == FormDeclined && showsIBAN(fc.core.Kind, fc.pay())
			if err := fc.q.AnswerWorkingGroupForm(ctx, workinggroupsdb.AnswerWorkingGroupFormParams{
				ID: id, Status: status, Reason: optionalMoney(clean), DropSigned: drop,
			}); err != nil {
				return nil, err
			}
			var discard []*uuid.UUID
			if fc.core.Kind == FormProjectRequest {
				if err := s.answerProject(ctx, tx, fc, p, status, clean, requestID); err != nil {
					return nil, err
				}
				signed, err := answerAdvance(ctx, tx, fc.q, p, *fc.core.ProjectID, status, clean, requestID)
				if err != nil {
					return nil, err
				}
				discard = append(discard, signed)
			}
			if drop {
				discard = append(discard, fc.core.SignedFileID)
			}
			return discard, auditForm(ctx, tx, p, status, id, requestID, "status", "reason")
		},
	})
	return s.reloadedForm(ctx, p, id, err)
}

func (s *Service) answerProject(
	ctx context.Context,
	tx pgx.Tx,
	fc *formCtx,
	p authorization.Principal,
	status, reason string,
	requestID *uuid.UUID,
) error {
	project, err := fc.q.LockWorkingGroupProject(ctx, *fc.core.ProjectID)
	if err != nil {
		return err
	}
	if err := addProjectHistory(ctx, fc.q, p, project.ID, "htu_"+status, reason); err != nil {
		return err
	}
	if project.Status != ProjectWiRef {
		return nil
	}
	// The statuses of a project and of its request have the same names here.
	if err := fc.q.SetWorkingGroupProjectStatus(ctx, workinggroupsdb.SetWorkingGroupProjectStatusParams{ID: project.ID, Status: status}); err != nil {
		return err
	}
	return writeTaskAudit(ctx, tx, p, "working_group_project."+status, "working_group_project", project.ID, requestID, []string{"status", "reason"})
}

// FinishForm records that the money of an Eingangsrechnung or an advance arrived. Nothing needs the account number any
// more, so it goes together with the signed copy that shows it.
func (s *Service) FinishForm(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Form, error) {
	err := s.changeForm(ctx, p, id, expected, formChange{
		role: formFinance, state: func(f Form) bool { return f.CanAnswer && f.Kind != FormProjectRequest },
		change: func(tx pgx.Tx, fc *formCtx) ([]*uuid.UUID, error) {
			drop := showsIBAN(fc.core.Kind, fc.pay())
			if err := fc.q.AnswerWorkingGroupForm(ctx, workinggroupsdb.AnswerWorkingGroupFormParams{ID: id, Status: FormDone, DropSigned: drop}); err != nil {
				return nil, err
			}
			settled, err := fc.q.SettleWorkingGroupFormPurchases(ctx, id)
			if err != nil {
				return nil, err
			}
			for _, purchaseID := range settled {
				if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.refunded", "working_group_purchase", purchaseID, requestID, []string{"status"}); err != nil {
					return nil, err
				}
			}
			if fc.core.Kind == FormAdvance {
				if err := addProjectHistory(ctx, fc.q, p, *fc.core.ProjectID, "advance_received", ""); err != nil {
					return nil, err
				}
			}
			var discard []*uuid.UUID
			if drop {
				discard = []*uuid.UUID{fc.core.SignedFileID}
			}
			return discard, auditForm(ctx, tx, p, "done", id, requestID, "status", "iban", "signedFile")
		},
	})
	return s.reloadedForm(ctx, p, id, err)
}

func conceptState(pc *projectCtx) bool { return !projectOver(pc.status()) }

// CheckConceptUpload is the refusal the upload of an awareness concept runs before it reads the body.
func (s *Service) CheckConceptUpload(ctx context.Context, p authorization.Principal, id uuid.UUID) error {
	if err := requireRead(p); err != nil {
		return err
	}
	return s.precheckProject(ctx, p, id, rolePlan)
}

// SetAwarenessConcept attaches the awareness concept of a project. HTU gets it with the Projektantrag, or right away
// when that was sent before.
func (s *Service) SetAwarenessConcept(ctx context.Context, p authorization.Principal, id uuid.UUID, upload FileUpload, requestID *uuid.UUID) (Project, error) {
	if err := s.CheckConceptUpload(ctx, p, id); err != nil {
		return Project{}, err
	}
	if err := requirePDF(upload); err != nil {
		return Project{}, err
	}
	stored, err := s.storeFile(ctx, p, upload, requestID)
	if err != nil {
		return Project{}, err
	}
	if err := s.changeConcept(ctx, p, id, &stored.ID, requestID); err != nil {
		s.discardFiles(&stored.ID)
		return Project{}, err
	}
	project, err := s.reloaded(ctx, p, id)
	if err != nil {
		return Project{}, err
	}
	if hasForm(project.Forms, FormProjectRequest, FormSent, FormDone) {
		if err := s.mailConcept(ctx, workinggroupsdb.New(s.pool), id, project.Title, true); err != nil {
			return Project{}, err
		}
	}
	return project, nil
}

// DeleteAwarenessConcept deletes the awareness concept of a project.
func (s *Service) DeleteAwarenessConcept(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if err := s.changeConcept(ctx, p, id, nil, requestID); err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}

func (s *Service) changeConcept(ctx context.Context, p authorization.Principal, id uuid.UUID, fileID, requestID *uuid.UUID) error {
	return s.changeProject(ctx, p, id, projectChange{
		role: rolePlan, state: conceptState, keepVersion: true,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			if fileID == nil && pc.core.AwarenessFileID == nil {
				return nil, apperror.NotFound
			}
			concept := workinggroupsdb.SetWorkingGroupProjectAwarenessFileParams{ID: id, FileID: fileID}
			if err := pc.q.SetWorkingGroupProjectAwarenessFile(ctx, concept); err != nil {
				return nil, err
			}
			return []*uuid.UUID{pc.core.AwarenessFileID},
				writeTaskAudit(ctx, tx, p, "working_group_project.awareness_concept_changed", "working_group_project", id, requestID, []string{"awarenessConcept"})
		},
	})
}

// OpenAwarenessConcept opens the awareness concept for whoever sees the project.
func (s *Service) OpenAwarenessConcept(ctx context.Context, p authorization.Principal, id uuid.UUID) (files.File, io.ReadCloser, error) {
	if _, err := s.GetProject(ctx, p, id); err != nil {
		return files.File{}, nil, err
	}
	fileID, err := workinggroupsdb.New(s.pool).GetWorkingGroupProjectAwarenessFile(ctx, id)
	if err != nil {
		return files.File{}, nil, noRows(err)
	}
	return s.openFile(ctx, fileID)
}

// mailConcept sends the awareness concept to the address of the rules and, when the Projektantrag left without it, to
// the wiRef address, too.
func (s *Service) mailConcept(ctx context.Context, q *workinggroupsdb.Queries, projectID uuid.UUID, title string, toWiRef bool) error {
	failed := func(code string) error {
		return apperror.Conflicting("awareness_not_mailed", "The concept is saved but could not be mailed to HTU ("+code+")")
	}
	if s.mailer == nil {
		return failed("not_configured")
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), deliveryTimeout)
	defer cancel()
	rules, err := q.GetWorkingGroupFinanceRules(ctx)
	if err != nil {
		return err
	}
	fileID, err := q.GetWorkingGroupProjectAwarenessFile(ctx, projectID)
	if err != nil {
		return err
	}
	mail := mailFiles{s: s}
	if err := mail.addFile(ctx, fileID, "Awarenesskonzept"); err != nil {
		return err
	}
	subject := "Awarenesskonzept: " + title
	paragraphs := []string{"Im Anhang ist das Awarenesskonzept für das Projekt „" + title + "“."}
	if toWiRef {
		if outcome := s.mailer.SendMessage(ctx, subject, paragraphs, mail.attached); outcome.Status != invoicing.DeliverySent {
			return failed(string(outcome.Status))
		}
	}
	if rules.AwarenessEmail != "" {
		if outcome := s.mailer.SendMessageTo(ctx, rules.AwarenessEmail, subject, paragraphs, mail.attached); outcome.Status != invoicing.DeliverySent {
			return failed(string(outcome.Status))
		}
	}
	return nil
}
