package statistics

import (
	"time"

	"github.com/google/uuid"
)

// Moment is a place on the makerspace's clock: a day and the hour of the day, 14.5 is half past two.
type Moment struct {
	Day  time.Time
	Hour float64
}

// Machine is a machine with its process.
type Machine struct {
	ID          uuid.UUID
	Name        string
	ProcessID   uuid.UUID
	ProcessName string
	Printer     bool
	Retired     bool
	Since       time.Time
}

// MaterialType is a category of the inventory; the amounts of its articles are in its unit.
type MaterialType struct {
	ID   uuid.UUID
	Name string
	Unit string
}

// Article is an article with what is in stock now.
type Article struct {
	ID          uuid.UUID
	TypeID      uuid.UUID
	Variant     *string
	Name        string
	Active      bool
	Stock       float64
	Minimum     *float64
	UsedPerWeek float64
	UnitCost    float64
}

// Use is the makerspace material of one article in one job.
type Use struct {
	ArticleID                              uuid.UUID
	Quantity, Cost, Lost, LostCost, Charge float64
}

// Billing says how far a job is from being paid.
type Billing string

const (
	NothingToBill Billing = "nothing_due"
	NotOnOrder    Billing = "unordered"
	Ordered       Billing = "awaiting_payment"
	Paid          Billing = "settled"
)

// Job is a job without its people. Customer is a number that means something in one answer only.
type Job struct {
	Reference    string
	Start        Moment
	Hours        float64
	MachineID    uuid.UUID
	Outcome      string
	PricingGroup *string
	Customer     *int
	ListPrice    float64
	Charged      float64
	Billing      Billing
	Materials    []Use
}

// Run is a time a machine ran; Job is the position of its job, nil for a recorded run without one.
type Run struct {
	Job       *int
	MachineID uuid.UUID
	Start     Moment
	Hours     float64
	Outcome   string
}

// OpenDay is a day the lab was open. Visits is nil without the permission to read them, People also for days from
// before visitors were counted by the hour.
type OpenDay struct {
	Day    time.Time
	From   float64
	To     float64
	Staff  float64
	Visits *int
	People []float64
}

// Sale is an item of an order that is no job; without an article it was entered by hand.
type Sale struct {
	Day                     time.Time
	ArticleID               *uuid.UUID
	Quantity, Charged, Cost float64
}

// PurchaseKind is who bought something.
type PurchaseKind string

const (
	StockPurchase PurchaseKind = "inventory"
	GroupPurchase PurchaseKind = "working_group_purchase"
)

// Purchase is money spent on the stock or by a working group.
type Purchase struct {
	Day       time.Time
	Kind      PurchaseKind
	ArticleID *uuid.UUID
	What      *string
	From      *string
	Amount    float64
}

// Outage is a time a machine could not be used.
type Outage struct {
	MachineID   uuid.UUID
	From, To    time.Time
	Maintenance bool
	Note        *string
}

// Break is a time without open days.
type Break struct {
	From, To time.Time
	Name     string
}

// Event is a day something took place.
type Event struct {
	Day  time.Time
	Name string
}

// Activity is everything the Statistics page calculates with.
type Activity struct {
	FirstDay      time.Time
	Machines      []Machine
	MaterialTypes []MaterialType
	Articles      []Article
	Jobs          []Job
	Runs          []Run
	OpenDays      []OpenDay
	Sales         []Sale
	Purchases     []Purchase
	Outages       []Outage
	Breaks        []Break
	Events        []Event
}

// Training counts the people who have a training and those of them who used its machines.
type Training struct {
	ID                           uuid.UUID
	Name                         string
	Trained, Added, Used, Recent int
}
