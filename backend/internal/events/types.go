package events

import (
	"time"

	"github.com/google/uuid"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
)

// EventStatus is where an event stands in its lifecycle. Drafts are visible to organizers only; completed and
// cancelled events are closed.
type EventStatus string

const (
	EventStatusDraft     EventStatus = "draft"
	EventStatusConfirmed EventStatus = "confirmed"
	EventStatusCompleted EventStatus = "completed"
	EventStatusCancelled EventStatus = "cancelled"
)

// Closed reports whether the event is completed or cancelled: details, programme and helpers are read-only then.
func (s EventStatus) Closed() bool {
	return s == EventStatusCompleted || s == EventStatusCancelled
}

// SessionStatus is whether an event session takes place.
type SessionStatus string

const (
	SessionStatusScheduled SessionStatus = "scheduled"
	SessionStatusCancelled SessionStatus = "cancelled"
)

// TaskStatus is whether an event task is still to do.
type TaskStatus string

const (
	TaskStatusOpen TaskStatus = "open"
	TaskStatusDone TaskStatus = "done"
)

// ShiftStatus is whether a staffing shift accepts signups.
type ShiftStatus string

const (
	ShiftStatusDraft     ShiftStatus = "draft"
	ShiftStatusOpen      ShiftStatus = "open"
	ShiftStatusClosed    ShiftStatus = "closed"
	ShiftStatusCancelled ShiftStatus = "cancelled"
)

// EligibilityMode is who may fill a staffing requirement.
type EligibilityMode string

const (
	EligibilityAnyone EligibilityMode = "anyone"
	EligibilityRoles  EligibilityMode = "roles"
)

// PublicSignup is whether people without an account may sign up for a position or register as attendees, and how:
// not at all, with name and a confirmed e-mail address, or anonymously (only counted).
type PublicSignup string

const (
	PublicSignupNone      PublicSignup = "none"
	PublicSignupVerified  PublicSignup = "verified"
	PublicSignupAnonymous PublicSignup = "anonymous"
)

// RequirementAvailability is whether the public can still sign up for a requirement.
type RequirementAvailability string

const (
	AvailabilityAvailable         RequirementAvailability = "available"
	AvailabilityFull              RequirementAvailability = "full"
	AvailabilityAuthenticatedOnly RequirementAvailability = "authenticated_only"
	AvailabilityNotOpen           RequirementAvailability = "not_open"
	AvailabilityClosed            RequirementAvailability = "closed"
)

// ReadinessCode names a requirement for confirming, publishing or opening helper signup that is not met yet.
type ReadinessCode string

const (
	ReadinessEventClosed          ReadinessCode = "event_closed"
	ReadinessEventNotConfirmed    ReadinessCode = "event_not_confirmed"
	ReadinessOwnerMissing         ReadinessCode = "owner_missing"
	ReadinessProgrammeMissing     ReadinessCode = "programme_missing"
	ReadinessPublicTitleMissing   ReadinessCode = "public_title_missing"
	ReadinessPublicContentMissing ReadinessCode = "public_content_missing"
	ReadinessPublicPageOff        ReadinessCode = "public_page_off"
	ReadinessSignupDisabled       ReadinessCode = "signup_disabled"
	ReadinessNoPublicOpenShift    ReadinessCode = "no_public_open_shift"
	ReadinessSignupPeriodOver     ReadinessCode = "signup_period_over"
)

// PublicPageState is whether the public event page is reachable.
type PublicPageState string

const (
	PublicPageOff  PublicPageState = "off"
	PublicPageLive PublicPageState = "live"
)

// HelperSignupState is whether the public accepts helper signups right now.
type HelperSignupState string

const (
	HelperSignupOff     HelperSignupState = "off"
	HelperSignupOpen    HelperSignupState = "open"
	HelperSignupOpensAt HelperSignupState = "opens_at"
	HelperSignupClosed  HelperSignupState = "closed"
)

// GoLive is the derived readiness of an event for the public page and helper signup.
type GoLive struct {
	PublicPageState   PublicPageState
	PublicPageUnmet   []ReadinessCode
	HelperSignupState HelperSignupState
	HelperSignupOpens *time.Time
	HelperSignupUnmet []ReadinessCode
	ShiftsAccepting   int
	ShiftsTotal       int
	ShiftsNotPublic   int
	ConfirmUnmet      []ReadinessCode
}

// AssignmentStatus is whether a signup still counts.
type AssignmentStatus string

const (
	AssignmentStatusActive    AssignmentStatus = "active"
	AssignmentStatusCancelled AssignmentStatus = "cancelled"
)

// AssignmentSource is how a signup came about.
type AssignmentSource string

const (
	SourcePublicSignup          AssignmentSource = "public_signup"
	SourceStaffEntry            AssignmentSource = "staff_entry"
	SourceAuthenticatedSelf     AssignmentSource = "authenticated_self"
	SourceAuthenticatedOnBehalf AssignmentSource = "authenticated_on_behalf"
)

// SignupFor is whom an authenticated public signup is for.
type SignupFor string

const (
	SignupForSelf  SignupFor = "self"
	SignupForOther SignupFor = "other"
)

// FileVisibility is who may download an event file.
type FileVisibility string

const (
	FileVisibilityInternal FileVisibility = "internal"
	FileVisibilityPublic   FileVisibility = "public"
)

type Event struct {
	ID                  uuid.UUID
	Name                string
	InternalDescription *string
	Location            *string
	OwnerPersonID       *uuid.UUID
	Color               *string
	// Pinned events show at the top of the dashboard pinboard.
	Pinned               bool
	Status               EventStatus
	PublicTitle          *string
	PublicDescription    *string
	PublicLocation       *string
	PublicTitleEn        *string
	PublicDescriptionEn  *string
	PublicLocationEn     *string
	PublicID             string
	IsPublic             bool
	PublicSignupEnabled  bool
	HasBanner            bool
	OverviewDrawing      *string
	PageDrawing          *string
	ClosedAt             *time.Time
	Version              int64
	CreatedAt            time.Time
	UpdatedAt            time.Time
	RangeStartsAt        *time.Time
	RangeEndsAt          *time.Time
	TaskTotal            int64
	TaskCompleted        int64
	TasksOverdue         int64
	FilledCount          int64
	RequiredCount        int64
	HasAssignmentHistory bool
	OpenPlaces           int64
	GoLive               GoLive
	// MyShifts are the requesting person's own active assignments.
	MyShifts       []MyAssignment
	NextDeadline   *time.Time
	NextScheduleAt *time.Time
	OwnerName      *string
}

type EventInput struct {
	Name                string
	InternalDescription *string
	Location            *string
	OwnerPersonID       *uuid.UUID
	Color               *string
	PublicTitle         *string
	PublicDescription   *string
	PublicLocation      *string
	// The English texts need the German one; the website falls back to that.
	PublicTitleEn       *string
	PublicDescriptionEn *string
	PublicLocationEn    *string
	PublicSignupEnabled bool
	// Pinned pins or unpins the event on the dashboard; nil leaves it as it is.
	Pinned *bool
	// FirstSession is created with a new event in the same transaction.
	FirstSession    *SessionInput
	ExpectedVersion int64
}

type Session struct {
	ID, EventID          uuid.UUID
	Name, Location       *string
	Description          *string
	NameEn, LocationEn   *string
	DescriptionEn        *string
	StartsAt, EndsAt     time.Time
	IsPublic             bool
	Status               SessionStatus
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

type SessionInput struct {
	Name, Location, Description *string
	// The English texts need the German one; the website falls back to that.
	NameEn, LocationEn, DescriptionEn *string
	StartsAt, EndsAt                  time.Time
	IsPublic                          bool
	Status                            SessionStatus
	ExpectedVersion                   int64
}

type TaskList struct {
	ID, EventID          uuid.UUID
	Name                 string
	Description          *string
	SortOrder            int
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

type TaskListInput struct {
	Name            string
	Description     *string
	SortOrder       int
	ExpectedVersion int64
}

type Task struct {
	ID, EventID          uuid.UUID
	TaskListID           *uuid.UUID
	Title                string
	Description          *string
	Status               TaskStatus
	Important            bool
	AssigneePersonID     *uuid.UUID
	AssigneeName         *string
	DueAt, CompletedAt   *time.Time
	CompletedByAccount   *uuid.UUID
	SortOrder            int
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

type TaskInput struct {
	TaskListID       *uuid.UUID
	Title            string
	Description      *string
	Status           TaskStatus
	Important        bool
	AssigneePersonID *uuid.UUID
	DueAt            *time.Time
	SortOrder        int
	ExpectedVersion  int64
}

// TaskFilter narrows a task list. A zero filter excludes done tasks; callers that want them set IncludeDone.
type TaskFilter struct {
	Mine, Overdue, IncludeDone bool
}

type Shift struct {
	ID, EventID                   uuid.UUID
	SessionID                     *uuid.UUID
	Name                          string
	Description                   *string
	StartsAt, EndsAt              time.Time
	SignupOpensAt, SignupClosesAt *time.Time
	IsPublic                      bool
	// EligibleOnly hides the shift from members who could not join any of its positions.
	EligibleOnly         bool
	Status               ShiftStatus
	LinkedSessionStatus  *SessionStatus
	Requirements         []Requirement
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

type ShiftInput struct {
	SessionID                     *uuid.UUID
	Name                          string
	Description                   *string
	StartsAt, EndsAt              time.Time
	SignupOpensAt, SignupClosesAt *time.Time
	IsPublic                      bool
	EligibleOnly                  bool
	Status                        ShiftStatus
	// Requirements is the complete list of positions; on update an entry with ID changes that position, one without
	// creates a position and a position left out is deleted.
	Requirements    []RequirementInput
	ExpectedVersion int64
}

type Requirement struct {
	ID, EventID, ShiftID uuid.UUID
	Name                 string
	Description          *string
	RequiredCount        int
	FilledCount          int
	EligibilityMode      EligibilityMode
	EligibleRoleIDs      []uuid.UUID
	PublicSignup         PublicSignup
	IsPublic             bool
	TrainingIDs          []uuid.UUID
	Availability         RequirementAvailability
	Version              int64
	CreatedAt, UpdatedAt time.Time
}

type RequirementInput struct {
	ID              *uuid.UUID
	Name            string
	Description     *string
	RequiredCount   int
	EligibilityMode EligibilityMode
	EligibleRoleIDs []uuid.UUID
	PublicSignup    PublicSignup
	// IsPublic lists the position on the public page; always true when PublicSignup is not none.
	IsPublic        bool
	TrainingIDs     []uuid.UUID
	ExpectedVersion int64
}

type Assignment struct {
	ID, EventID, ShiftID, RequirementID uuid.UUID
	PublicID                            string
	PersonID                            *uuid.UUID
	FirstName, LastName                 *string
	Email                               *string
	Source                              AssignmentSource
	Status                              AssignmentStatus
	IsAnonymous                         bool
	ConflictOverriddenByAccountID       *uuid.UUID
	CancelledAt, PersonalDataErasedAt   *time.Time
	Version                             int64
	CreatedAt, UpdatedAt                time.Time
}

type AssignmentInput struct {
	ShiftID, RequirementID uuid.UUID
	PersonID               *uuid.UUID
	FirstName, LastName    string
	Email                  *string
	OverrideConflict       bool
	// EmailCode confirms Email for a signup without an account on a position that needs a confirmed address.
	EmailCode *string
	// Anonymous signs up without any details on a position that takes anonymous helpers.
	Anonymous bool
	// caller decides where the management link leads.
	caller Caller
}

type AssignmentUpdateInput struct {
	FirstName, LastName string
	Email               *string
	FirstNameSet        bool
	LastNameSet         bool
	EmailSet            bool
	ShiftID             *uuid.UUID
	RequirementID       *uuid.UUID
	ExpectedVersion     int64
	OverrideConflict    bool
}

type SignupResult struct {
	Assignment    Assignment
	ManagementURL *string
	// ConfirmationSent is whether ManagementURL was also mailed.
	ConfirmationSent bool
}

type PublicEvent struct {
	PublicID            string
	Title               string
	Description         *string
	Location            *string
	TitleEn             *string
	DescriptionEn       *string
	LocationEn          *string
	Color               string
	Status              EventStatus
	TimeZone            string
	PublicSignupEnabled bool
	HasBanner           bool
	// BannerTextColor is set when the banner fills the head of the page behind the text; nil puts it beside the text.
	BannerTextColor *string
	// BannerBackgroundColor fills a box behind the text on the banner; nil for text right on the image.
	BannerBackgroundColor *string
	// Drawing is shown when there is no banner; nil leaves the choice to the website.
	Drawing    *string
	Sessions   []Session
	Shifts     []PublicShift
	Files      []EventFile
	Attendance []PublicAttendance
}

type PublicShift struct {
	Shift
	Requirements []Requirement
}

type EventFile struct {
	ID, EventID, FileID uuid.UUID
	Description         *string
	Visibility          FileVisibility
	IsBanner            bool
	IsOverviewBanner    bool
	// BannerTextColor is set when the image fills the head of the event's page behind the text.
	BannerTextColor *string
	// BannerBackgroundColor fills a box behind the text on the banner; nil for text right on the image.
	BannerBackgroundColor *string
	OriginalFilename      string
	ContentType           string
	SizeBytes             int64
	Version               int64
	CreatedAt, UpdatedAt  time.Time
}

type Role struct {
	ID   uuid.UUID
	Name string
}
type PersonOption struct {
	ID                  uuid.UUID
	FirstName, LastName string
	identity.Details
}

// ListScope selects which events a list shows; see ListEvents.
type ListScope string

const (
	ListScopeUpcoming ListScope = "upcoming"
	ListScopeDrafts   ListScope = "drafts"
	ListScopePlanned  ListScope = "planned"
	ListScopePast     ListScope = "past"
)

// List paging limits shared with the HTTP layer.
const (
	DefaultListPageSize = 25
	MaxListPageSize     = 100
	maxSearchLength     = 200
)

// ListQuery filters and pages the event list.
type ListQuery struct {
	Scope         ListScope
	Search        string
	OwnerPersonID *uuid.UUID
	// Statuses narrows the scope; empty keeps all of its statuses.
	Statuses []EventStatus
	// HelpersMissing keeps only events with open places.
	HelpersMissing bool
	// From and To keep the events that take place at least partly in [From, To).
	From, To *time.Time
	Page     int
	PageSize int
}

// EventPage is one page of events and the number of matching events.
type EventPage struct {
	Items          []Event
	Page, PageSize int
	Total          int64
}

// LeaveBlock says why a helper cannot leave an own assignment.
type LeaveBlock string

const (
	LeaveBlockEventClosed LeaveBlock = "event_closed"
	LeaveBlockShiftEnded  LeaveBlock = "shift_ended"
)

// MyAssignment is one of the requesting person's own active assignments.
type MyAssignment struct {
	AssignmentID, ShiftID, RequirementID uuid.UUID
	ShiftName, RequirementName           string
	StartsAt, EndsAt                     time.Time
	ShiftStatus                          ShiftStatus
	Version                              int64
	// LeaveBlocked is empty when the person may leave.
	LeaveBlocked LeaveBlock
}

// JoinReason says why the requesting person cannot join a position.
type JoinReason string

const (
	JoinReasonNoPermission  JoinReason = "no_permission"
	JoinReasonClosed        JoinReason = "closed"
	JoinReasonNotOpen       JoinReason = "not_open"
	JoinReasonOpensAt       JoinReason = "opens_at"
	JoinReasonAlreadyJoined JoinReason = "already_joined"
	JoinReasonFull          JoinReason = "full"
	JoinReasonRolesOnly     JoinReason = "roles_only"
	JoinReasonTraining      JoinReason = "training_missing"
)

// ParticipationHelper is a co-helper as members see them: a name only.
type ParticipationHelper struct {
	// DisplayName is nil when the personal data was erased.
	DisplayName *string
	IsMe        bool
	// IsAnonymous marks a helper who signed up without any details.
	IsAnonymous bool
}

// ParticipationPosition is a position as the participant view shows it.
type ParticipationPosition struct {
	ID                         uuid.UUID
	Name                       string
	Description                *string
	RequiredCount, FilledCount int
	MyAssignmentID             *uuid.UUID
	Joinable                   bool
	// Reason is empty when Joinable.
	Reason    JoinReason
	OpensAt   *time.Time
	RoleNames []string
	// TrainingNames are the trainings the position requires; MissingTrainings the ones the person does not hold.
	TrainingNames, MissingTrainings []string
	PublicSignup                    PublicSignup
	IsPublic                        bool
	// Helpers is nil without permission to see names.
	Helpers []ParticipationHelper
}

// ParticipationShift is a shift of the participant view with its positions.
type ParticipationShift struct {
	Shift
	Positions []ParticipationPosition
}

// Participation is the helper view of one event.
type Participation struct {
	EventID     uuid.UUID
	EventName   string
	EventColor  *string
	EventPinned bool
	// Invited is true when the caller was invited to the event.
	Invited       bool
	Location      *string
	Status        EventStatus
	CanSignup     bool
	CanSeeNames   bool
	MyAssignments []MyAssignment
	Sessions      []Session
	// Attendance lists the event's registrations as ListAttendance returns them to the caller.
	Attendance []Attendance
	Shifts     []ParticipationShift
}

// HelperShift is one active assignment of a helper in the helpers overview.
type HelperShift struct {
	AssignmentID, ShiftID, RequirementID uuid.UUID
	ShiftName, RequirementName           string
	StartsAt, EndsAt                     time.Time
	Source                               AssignmentSource
	ConflictOverridden                   bool
	Version                              int64
}

// Helper is one person (or one unlinked signup identity) with their shifts in an event.
type Helper struct {
	// Key is opaque and stable within one response; it never carries contact data.
	Key         string
	PersonID    *uuid.UUID
	DisplayName *string
	// IsAnonymous marks a helper who signed up without any details; such a helper has no name.
	IsAnonymous bool
	// Email is set only for principals that may see helper contact details.
	Email              *string
	Sources            []AssignmentSource
	ConflictOverridden bool
	Shifts             []HelperShift
}

// UnlinkedSignup is an active public signup without a person, with people that match its contact.
type UnlinkedSignup struct {
	AssignmentID uuid.UUID
	Version      int64
	DisplayName  *string
	Suggestions  []PersonOption
}

// Helpers is the helpers overview of an event.
type Helpers struct {
	RequiredCount, FilledCount, OpenPlaces int64
	Helpers                                []Helper
	UnlinkedSignups                        []UnlinkedSignup
	OverriddenAssignmentIDs                []uuid.UUID
}
