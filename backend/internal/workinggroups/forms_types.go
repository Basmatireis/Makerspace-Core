package workinggroups

import (
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/htuforms"
	"github.com/google/uuid"
)

// Kinds, statuses and ways of payment of a form for HTU.
const (
	FormProjectRequest  = string(htuforms.ProjectRequest)
	FormIncomingInvoice = string(htuforms.IncomingInvoice)
	FormAdvance         = string(htuforms.Advance)

	FormSign     = "sign"
	FormSent     = "sent"
	FormReturned = "returned"
	FormDeclined = "declined"
	FormDone     = "done"

	PayRefund   = "refund"
	PaySupplier = "supplier"
	PayAdvance  = "advance"

	OriginalDigital = "digital"
	OriginalPaper   = "paper"

	// WaitingForRecipient and WaitingForManagement say whose signature is missing.
	WaitingForRecipient  = "recipient"
	WaitingForManagement = "management"
)

// Form is one form for HTU: a Projektantrag, an Eingangsrechnung or a Vorschussantrag. The PDF is filled from it
// whenever somebody opens it; only the signed copy is stored.
type Form struct {
	ID            uuid.UUID
	Kind, Status  string
	Title         string
	ProjectID     *uuid.UUID
	ProjectNumber string
	Pay           string
	Payee         *Person
	PayeeName     string
	// IBAN is only set for whoever may see it, and only until the form is done.
	IBAN       string
	Amount     string
	TransferOn *time.Time
	CreatedBy  *Person
	CreatedAt  time.Time
	Invoices   []FormInvoice
	// OfferFiles counts the files of the offers that go to HTU with an Eingangsrechnung.
	OfferFiles    int
	HasSignedFile bool
	Signatures    []FormSignature
	OnPaper       bool
	WaitingFor    string
	SentAt        *time.Time
	SentBy        *Person
	AnswerReason  string
	DoneAt        *time.Time
	// WithRequest: an advance that goes to HTU together with the Projektantrag of its project.
	WithRequest bool
	CanEdit     bool
	CanWithdraw bool
	CanDownload bool
	CanSign     bool
	CanSend     bool
	CanAnswer   bool
	Version     int64
}

// FormInvoice is one invoice on an Eingangsrechnung with the purchases it covers.
type FormInvoice struct {
	ID          uuid.UUID
	Text        string
	Date        time.Time
	Amount      string
	Original    string
	HasFile     bool
	PurchaseIDs []uuid.UUID
}

// FormSignature is what the signed copy says about one of its signatures.
type FormSignature struct {
	Signer    string     `json:"signer"`
	Issuer    string     `json:"issuer"`
	Intact    bool       `json:"intact"`
	Qualified bool       `json:"qualified"`
	SignedAt  *time.Time `json:"signedAt,omitempty"`
}

// InvoiceInput hands in one invoice for purchases. JoinFormID adds it to an unsigned refund form of the same person.
type InvoiceInput struct {
	PurchaseIDs     []uuid.UUID
	Date            time.Time
	Amount          string
	Original        string
	Pay             string
	PayeeName, IBAN *string
	JoinFormID      *uuid.UUID
}

// FormInvoiceUpdate corrects an invoice of a form.
type FormInvoiceUpdate struct {
	ID       uuid.UUID
	Date     time.Time
	Amount   string
	Original string
}

// FormUpdate corrects a form; a nil field stays as it is.
type FormUpdate struct {
	ExpectedVersion int64
	PayeeName, IBAN *string
	AdvanceAmount   *string
	TransferOn      *time.Time
	Invoices        []FormInvoiceUpdate
}

// FormTemplate says which version of a form of HTU is filled in.
type FormTemplate struct {
	Kind       string
	UploadedAt *time.Time
}

// EventMoney is the money side of an event. Project is only set for whoever sees it.
type EventMoney struct {
	GroupID              *uuid.UUID
	GroupName            string
	Budget               BudgetChoice
	BudgetName           string
	ProjectRequestNeeded bool
	HasProject           bool
	Project              *Project
	CanManage            bool
}

// EventMoneyInput sets the money side of an event.
type EventMoneyInput struct {
	GroupID              *uuid.UUID
	Budget               BudgetChoice
	ProjectRequestNeeded bool
}
