package workinggroups

import (
	"time"

	"github.com/google/uuid"
)

// Statuses of a project.
const (
	ProjectDraft     = "draft"
	ProjectSubmitted = "submitted"
	ProjectReturned  = "returned"
	ProjectDeclined  = "declined"
	ProjectWiRef     = "wiref"
	ProjectRunning   = "running"
	ProjectCompleted = "completed"

	ProjectStopped = "stopped"

	// Whose money it is, independent of the group that does the project.
	BudgetGroup    = "group"
	BudgetShared   = "shared"
	BudgetExternal = "external"

	AdvanceAsked    = "asked"
	AdvanceReceived = "received"
	AdvanceReturned = "returned"

	UnitStv     = "stv"
	UnitUV      = "uv"
	UnitReferat = "referat"

	MaxProjectItems       = 100
	MaxOffersPerItem      = 10
	MaxProjectListRows    = 200
	MinOffersForThreshold = 3
	// awarenessPeople is from how many people on HTU asks for an awareness concept.
	awarenessPeople = 100
)

// ProjectFields are the editable fields of a project.
type ProjectFields struct {
	Title            string
	Goal             string
	Budget           BudgetChoice
	StartsOn, EndsOn *time.Time
	People           int
	PlannedIncome    string
	Alcohol          bool
	// AdvanceRequested tells HTU on the Projektantrag that an advance will be asked for.
	AdvanceRequested bool
}

// BudgetChoice is who pays: the budget of a group (GroupID), the part kept back for everybody, or somebody else.
type BudgetChoice struct {
	Source  string
	GroupID *uuid.UUID
}

// CreateProjectInput starts a project draft.
type CreateProjectInput struct {
	GroupID, EventID *uuid.UUID
	ProjectFields
}

// UpdateProjectInput replaces the editable fields of a project.
type UpdateProjectInput struct {
	ExpectedVersion int64
	ProjectFields
}

// ProjectItemInput is a cost plan item. ExpectedVersion is checked when it is positive.
type ProjectItemInput struct {
	ExpectedVersion int64
	Text            string
	Quantity        int
	UnitPrice       string
	Link, Note      *string
}

// ProjectOfferInput is an offer for a cost plan item; Price is for one piece.
type ProjectOfferInput struct {
	ExpectedVersion int64
	Shop, Price     string
}

// ProjectOffer is an offer of an item.
type ProjectOffer struct {
	ID      uuid.UUID
	Shop    string
	Price   string
	HasFile bool
}

// ProjectPurchase is the summary of a purchase that belongs to a project.
type ProjectPurchase struct {
	ID            uuid.UUID
	ItemID        *uuid.UUID
	Item          string
	Link          *string
	Quantity      int32
	UnitPrice     string
	Status        string
	HasAttachment bool
}

// ProjectItem is one line of the cost plan.
type ProjectItem struct {
	ID            uuid.UUID
	Position      int32
	Text          string
	Quantity      int32
	UnitPrice     string
	PlannedAmount string
	Link, Note    *string
	NeedsOffers   bool
	OffersWaived  bool
	ChosenOfferID *uuid.UUID
	Offers        []ProjectOffer
	Purchases     []ProjectPurchase
}

// ProjectChecklist is what is still open before a project can be handed in.
type ProjectChecklist struct {
	Complete bool
	Open     []string
}

// ProjectTotals are the sums of a project.
type ProjectTotals struct {
	Planned, InPurchases, Spent, Left string
}

// ProjectHistoryEntry is one status change or decision.
type ProjectHistoryEntry struct {
	Status string
	Actor  *Person
	Reason string
	At     time.Time
}

// RequestDefaults are what every form for HTU has in common, kept in the finance rules.
type RequestDefaults struct {
	UnitKind          string
	UnitName          string
	AddGroupName      bool
	ResponsiblePerson *Person
	Place             string
	// AwarenessEmail gets the awareness concepts besides the wiRef address.
	AwarenessEmail string
}

// RequestDefaultsInput sets the defaults of the forms.
type RequestDefaultsInput struct {
	UnitKind            string
	UnitName            string
	AddGroupName        bool
	ResponsiblePersonID *uuid.UUID
	Place               string
	AwarenessEmail      string
}

// ApproveProjectInput approves a submitted project.
type ApproveProjectInput struct {
	ExpectedVersion int64
	// Budget changes who pays in the same step; nil keeps what the project asks for.
	Budget *BudgetChoice
}

// ChosenOffer is the offer the wiRef chose for an item.
type ChosenOffer struct {
	ItemID, OfferID uuid.UUID
}

// ProjectAdvance is the money a project got (or asked for) ahead. Open is what still has to go back.
type ProjectAdvance struct {
	FormID      uuid.UUID
	Amount      string
	Status      string
	Payee       *Person
	Spent, Open string
}

// AdvanceInput asks for an advance that is paid out to the caller.
type AdvanceInput struct {
	ExpectedVersion int64
	Amount, IBAN    string
	NeededOn        time.Time
}

// WiRefDecisionInput records the decision of the wiRef.
type WiRefDecisionInput struct {
	ExpectedVersion int64
	Number          string
	ChosenOffers    []ChosenOffer
}

// Project is a bigger plan of a group, or of an event, with its cost plan.
type Project struct {
	ID               uuid.UUID
	GroupID          *uuid.UUID
	GroupName        string
	Title, Goal      string
	Budget           BudgetChoice
	BudgetName       string
	EventID          *uuid.UUID
	EventName        string
	StartsOn, EndsOn *time.Time
	People           int32
	PlannedIncome    string
	Alcohol          bool
	AdvanceRequested bool
	Advance          *ProjectAdvance
	WiRefNumber      string
	Status           string
	Requester        *Person
	CompletionReport string
	Totals           ProjectTotals
	// WiRefNeeded: HTU has to decide. RequestMissing: it runs all the same, without a Projektantrag.
	WiRefNeeded, RequestMissing           bool
	HasAwarenessConcept, AwarenessAdvised bool
	// Settled: everything is paid and the advance is settled.
	Settled          bool
	Forms            []Form
	CanEdit          bool
	CanSubmit        bool
	CanDecide        bool
	CanComplete      bool
	CanReopen        bool
	CanStop          bool
	CanDelete        bool
	CanAskAdvance    bool
	CanAttachConcept bool
	Items            []ProjectItem
	Checklist        ProjectChecklist
	History          []ProjectHistoryEntry
	CreatedAt        time.Time
	Version          int64
	// LinkedTasks are the tickets and to-dos linked to the project, for people inside the group.
	LinkedTasks []LinkedTask
}

// ProjectFilter narrows the project list.
type ProjectFilter struct {
	GroupID *uuid.UUID
	EventID *uuid.UUID
	Status  *string
}
