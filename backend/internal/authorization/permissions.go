package authorization

import (
	"context"
	"log/slog"
	"sort"
	"sync"
	"time"

	authorizationdb "github.com/Basmatireis/Makerspace-Core/backend/internal/authorization/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
)

type Permission string

const (
	OrdersRead                     Permission = Permission(openapi.OrdersRead)
	OrdersWrite                    Permission = Permission(openapi.OrdersWrite)
	OrdersFinalize                 Permission = Permission(openapi.OrdersFinalize)
	OrdersReverse                  Permission = Permission(openapi.OrdersReverse)
	PaymentsRead                   Permission = Permission(openapi.PaymentsRead)
	PaymentsRecord                 Permission = Permission(openapi.PaymentsRecord)
	PaymentsReverse                Permission = Permission(openapi.PaymentsReverse)
	ExternalInvoiceRequestsRead    Permission = Permission(openapi.ExternalInvoiceRequestsRead)
	ExternalInvoiceRequestsManage  Permission = Permission(openapi.ExternalInvoiceRequestsManage)
	ExternalInvoiceRequestsApprove Permission = Permission(openapi.ExternalInvoiceRequestsApprove)
	CashMovementsRead              Permission = Permission(openapi.CashMovementsRead)
	CashMovementsRecord            Permission = Permission(openapi.CashMovementsRecord)
	CashMovementsManage            Permission = Permission(openapi.CashMovementsManage)

	PeopleReadSelf                     Permission = Permission(openapi.PeopleReadSelf)
	PeopleReadAll                      Permission = Permission(openapi.PeopleReadAll)
	PeopleCreate                       Permission = Permission(openapi.PeopleCreate)
	PeopleUpdateSelf                   Permission = Permission(openapi.PeopleUpdateSelf)
	PeopleUpdateAll                    Permission = Permission(openapi.PeopleUpdateAll)
	PeopleDelete                       Permission = Permission(openapi.PeopleDelete)
	PeopleMerge                        Permission = Permission(openapi.PeopleMerge)
	PeopleReadMatriculation            Permission = Permission(openapi.PeopleReadMatriculation)
	PeopleUpdateMatriculation          Permission = Permission(openapi.PeopleUpdateMatriculation)
	PeopleProfileImageUpdateSelf       Permission = Permission(openapi.PeopleProfileImageUpdateSelf)
	PeopleProfileImageUpdateAll        Permission = Permission(openapi.PeopleProfileImageUpdateAll)
	PeopleProfileImageRemoveSelf       Permission = Permission(openapi.PeopleProfileImageRemoveSelf)
	PeopleProfileImageRemoveAll        Permission = Permission(openapi.PeopleProfileImageRemoveAll)
	AccountsRead                       Permission = Permission(openapi.AccountsRead)
	AccountsCreate                     Permission = Permission(openapi.AccountsCreate)
	AccountsDelete                     Permission = Permission(openapi.AccountsDelete)
	AccountsEnable                     Permission = Permission(openapi.AccountsEnable)
	AccountsDisable                    Permission = Permission(openapi.AccountsDisable)
	AccountsLoginEmailUpdate           Permission = Permission(openapi.AccountsLoginEmailUpdate)
	AccountsPasswordSet                Permission = Permission(openapi.AccountsPasswordSet)
	AccountsPasswordReset              Permission = Permission(openapi.AccountsPasswordReset)
	AccountsPasswordEnrollSelf         Permission = Permission(openapi.AccountsPasswordEnrollSelf)
	AccountsPasswordEnrollAll          Permission = Permission(openapi.AccountsPasswordEnrollAll)
	AccountsPasswordRemoveSelf         Permission = Permission(openapi.AccountsPasswordRemoveSelf)
	AccountsPasswordRemoveAll          Permission = Permission(openapi.AccountsPasswordRemoveAll)
	AccountsEmailCodeManageSelf        Permission = Permission(openapi.AccountsEmailCodeManageSelf)
	AccountsEmailCodeManageAll         Permission = Permission(openapi.AccountsEmailCodeManageAll)
	AccountsMFAReset                   Permission = Permission(openapi.AccountsMfaReset)
	WebSignIn                          Permission = Permission(openapi.WebSignIn)
	PeopleRolesAssign                  Permission = Permission(openapi.PeopleRolesAssign)
	RolesRead                          Permission = Permission(openapi.RolesRead)
	RolesManage                        Permission = Permission(openapi.RolesManage)
	AuditRead                          Permission = Permission(openapi.AuditRead)
	OpenDaysRead                       Permission = Permission(openapi.OpenDaysRead)
	OpenDaysReadAssignments            Permission = Permission(openapi.OpenDaysReadAssignments)
	OpenDaysSignup                     Permission = Permission(openapi.OpenDaysSignup)
	OpenDaysAssign                     Permission = Permission(openapi.OpenDaysAssign)
	OpenDaysManage                     Permission = Permission(openapi.OpenDaysManage)
	OpenDaysEditPast                   Permission = Permission(openapi.OpenDaysEditPast)
	EventsRead                         Permission = Permission(openapi.EventsRead)
	EventsManage                       Permission = Permission(openapi.EventsManage)
	EventsStaffingManage               Permission = Permission(openapi.EventsStaffingManage)
	EventsAssign                       Permission = Permission(openapi.EventsAssign)
	EventsSignup                       Permission = Permission(openapi.EventsSignup)
	EventsReadAssignments              Permission = Permission(openapi.EventsReadAssignments)
	ManagedDevicesRead                 Permission = Permission(openapi.ManagedDevicesRead)
	ManagedDevicesManage               Permission = Permission(openapi.ManagedDevicesManage)
	KioskStaffUnlock                   Permission = Permission(openapi.KioskStaffUnlock)
	SessionPoliciesManage              Permission = Permission(openapi.SessionPoliciesManage)
	AttendanceRead                     Permission = Permission(openapi.AttendanceRead)
	AttendanceAssist                   Permission = Permission(openapi.AttendanceAssist)
	AttendanceCorrect                  Permission = Permission(openapi.AttendanceCorrect)
	AttendanceStatisticsRead           Permission = Permission(openapi.AttendanceStatisticsRead)
	VisitFilesRead                     Permission = Permission(openapi.VisitFilesRead)
	SurveysRead                        Permission = Permission(openapi.SurveysRead)
	SurveysManage                      Permission = Permission(openapi.SurveysManage)
	LaborordnungRead                   Permission = Permission(openapi.LaborordnungRead)
	LaborordnungManage                 Permission = Permission(openapi.LaborordnungManage)
	LaborordnungConfirmationsRead      Permission = Permission(openapi.LaborordnungConfirmationsRead)
	VisitorEnrollmentManage            Permission = Permission(openapi.VisitorEnrollmentManage)
	SupervisorDashboardRead            Permission = Permission(openapi.SupervisorDashboardRead)
	OIDCLinkSelf                       Permission = Permission(openapi.IdentitiesOidcLinkSelf)
	OIDCLinkAll                        Permission = Permission(openapi.IdentitiesOidcLinkAll)
	OIDCUnlinkSelf                     Permission = Permission(openapi.IdentitiesOidcUnlinkSelf)
	OIDCUnlinkAll                      Permission = Permission(openapi.IdentitiesOidcUnlinkAll)
	OIDCManage                         Permission = Permission(openapi.OidcManage)
	SCIMManage                         Permission = Permission(openapi.ScimManage)
	MailManage                         Permission = Permission(openapi.MailManage)
	BrandingManage                     Permission = Permission(openapi.BrandingManage)
	InvoicingSettingsManage            Permission = Permission(openapi.InvoicingSettingsManage)
	PDFTemplatesManage                 Permission = Permission(openapi.PdfTemplatesManage)
	MachinesRead                       Permission = Permission(openapi.MachinesRead)
	MachinesManage                     Permission = Permission(openapi.MachinesManage)
	TrainingsManage                    Permission = Permission(openapi.TrainingsManage)
	TrainingRecordsReadSelf            Permission = Permission(openapi.TrainingRecordsReadSelf)
	TrainingRecordsReadAll             Permission = Permission(openapi.TrainingRecordsReadAll)
	TrainingRecordsUpdate              Permission = Permission(openapi.TrainingRecordsUpdate)
	TrainingRecordsUpdateSelf          Permission = Permission(openapi.TrainingRecordsUpdateSelf)
	WorkingGroupsRead                  Permission = Permission(openapi.WorkingGroupsRead)
	WorkingGroupsManage                Permission = Permission(openapi.WorkingGroupsManage)
	WorkingGroupFinancesManage         Permission = Permission(openapi.WorkingGroupFinancesManage)
	MachineJobsRead                    Permission = Permission(openapi.MachineJobsRead)
	MachineJobsCreate                  Permission = Permission(openapi.MachineJobsCreate)
	MachineJobsEdit                    Permission = Permission(openapi.MachineJobsEdit)
	MachineJobsOverridePrice           Permission = Permission(openapi.MachineJobsOverridePrice)
	MachineJobsDelete                  Permission = Permission(openapi.MachineJobsDelete)
	InventoryRead                      Permission = Permission(openapi.InventoryRead)
	InventoryArticlesManage            Permission = Permission(openapi.InventoryArticlesManage)
	InventoryReceive                   Permission = Permission(openapi.InventoryReceive)
	InventoryConsume                   Permission = Permission(openapi.InventoryConsume)
	InventoryCorrect                   Permission = Permission(openapi.InventoryCorrect)
	InventoryDelete                    Permission = Permission(openapi.InventoryDelete)
	InventoryLedgerDelete              Permission = Permission(openapi.InventoryLedgerDelete)
	FilamentSpoolsManage               Permission = Permission(openapi.FilamentSpoolsManage)
	PrinterSlotsAssign                 Permission = Permission(openapi.PrinterSlotsAssign)
	PrinterConnectorsRead              Permission = Permission(openapi.PrinterConnectorsRead)
	PrinterConnectorsManage            Permission = Permission(openapi.PrinterConnectorsManage)
	PrinterConnectorsCredentialsManage Permission = Permission(openapi.PrinterConnectorsCredentialsManage)
	PrintArtifactsRead                 Permission = Permission(openapi.PrintArtifactsRead)
	OrganizationsRead                  Permission = Permission(openapi.OrganizationsRead)
	OrganizationsManage                Permission = Permission(openapi.OrganizationsManage)
	PricingRead                        Permission = Permission(openapi.PricingRead)
	PricingManage                      Permission = Permission(openapi.PricingManage)
	StatisticsRead                     Permission = Permission(openapi.StatisticsRead)
	StatisticsReportsManage            Permission = Permission(openapi.StatisticsReportsManage)
	SignageRead                        Permission = Permission(openapi.SignageRead)
	SignageManage                      Permission = Permission(openapi.SignageManage)
	SignageContentManage               Permission = Permission(openapi.SignageContentManage)
	SignagePublish                     Permission = Permission(openapi.SignagePublish)
	SignageOverride                    Permission = Permission(openapi.SignageOverride)
	WebsiteRead                        Permission = Permission(openapi.WebsiteRead)
	WebsiteManage                      Permission = Permission(openapi.WebsiteManage)
	WebsitePublish                     Permission = Permission(openapi.WebsitePublish)
	WebsiteConnectionManage            Permission = Permission(openapi.WebsiteConnectionManage)
	ConfigurationExport                Permission = Permission(openapi.ConfigurationExport)
	ConfigurationImport                Permission = Permission(openapi.ConfigurationImport)
	NotificationsSend                  Permission = Permission(openapi.NotificationsSend)
	NotificationRulesRead              Permission = Permission(openapi.NotificationRulesRead)
	NotificationRulesManage            Permission = Permission(openapi.NotificationRulesManage)
	NotificationSettingsReadAll        Permission = Permission(openapi.NotificationSettingsReadAll)
	NotificationSettingsManageAll      Permission = Permission(openapi.NotificationSettingsManageAll)
	PrivacyRead                        Permission = Permission(openapi.PrivacyRead)
	PrivacySettingsManage              Permission = Permission(openapi.PrivacySettingsManage)
	PrivacyPoliciesManage              Permission = Permission(openapi.PrivacyPoliciesManage)
	PrivacyRetentionExecute            Permission = Permission(openapi.PrivacyRetentionExecute)
	PrivacyRequestsManage              Permission = Permission(openapi.PrivacyRequestsManage)
	PrivacyRequestsExecute             Permission = Permission(openapi.PrivacyRequestsExecute)
)

type Definition struct {
	ID          Permission
	Description string
}

var registry = []Permission{
	OrdersRead,
	OrdersWrite,
	OrdersFinalize,
	OrdersReverse,
	PaymentsRead,
	PaymentsRecord,
	PaymentsReverse,
	ExternalInvoiceRequestsRead,
	ExternalInvoiceRequestsManage,
	ExternalInvoiceRequestsApprove,
	CashMovementsRead,
	CashMovementsRecord,
	CashMovementsManage,
	PeopleReadSelf, PeopleReadAll, PeopleCreate, PeopleUpdateSelf, PeopleUpdateAll,
	PeopleDelete, PeopleMerge, PeopleReadMatriculation, PeopleUpdateMatriculation,
	PeopleProfileImageUpdateSelf,
	PeopleProfileImageUpdateAll,
	PeopleProfileImageRemoveSelf,
	PeopleProfileImageRemoveAll,
	AccountsRead, AccountsCreate, AccountsDelete, AccountsEnable, AccountsDisable,
	AccountsLoginEmailUpdate, AccountsPasswordSet, AccountsPasswordReset,
	AccountsPasswordEnrollSelf, AccountsPasswordEnrollAll, AccountsPasswordRemoveSelf, AccountsPasswordRemoveAll,
	AccountsEmailCodeManageSelf, AccountsEmailCodeManageAll,
	AccountsMFAReset,
	WebSignIn,
	PeopleRolesAssign,
	RolesRead, RolesManage, AuditRead,
	OpenDaysRead, OpenDaysReadAssignments, OpenDaysSignup, OpenDaysAssign, OpenDaysManage, OpenDaysEditPast,
	EventsRead, EventsManage, EventsStaffingManage, EventsAssign, EventsSignup, EventsReadAssignments,
	ManagedDevicesRead, ManagedDevicesManage, KioskStaffUnlock, SessionPoliciesManage,
	AttendanceRead, AttendanceAssist, AttendanceCorrect, AttendanceStatisticsRead, VisitFilesRead,
	SurveysRead, SurveysManage,
	LaborordnungRead, LaborordnungManage, LaborordnungConfirmationsRead,
	VisitorEnrollmentManage, SupervisorDashboardRead,
	OIDCLinkSelf, OIDCLinkAll, OIDCUnlinkSelf, OIDCUnlinkAll, OIDCManage, SCIMManage, MailManage, BrandingManage, InvoicingSettingsManage, PDFTemplatesManage,
	MachinesRead, MachinesManage,
	TrainingsManage, TrainingRecordsReadSelf, TrainingRecordsReadAll, TrainingRecordsUpdate,
	TrainingRecordsUpdateSelf,
	WorkingGroupsRead, WorkingGroupsManage, WorkingGroupFinancesManage,
	MachineJobsRead, MachineJobsCreate, MachineJobsEdit, MachineJobsOverridePrice, MachineJobsDelete,
	InventoryRead, InventoryArticlesManage, InventoryReceive, InventoryConsume, InventoryCorrect,
	InventoryDelete, InventoryLedgerDelete, FilamentSpoolsManage, PrinterSlotsAssign,
	PrinterConnectorsRead, PrinterConnectorsManage, PrinterConnectorsCredentialsManage, PrintArtifactsRead,
	OrganizationsRead, OrganizationsManage, PricingRead, PricingManage, StatisticsRead,
	StatisticsReportsManage,
	SignageRead, SignageManage, SignageContentManage, SignagePublish, SignageOverride,
	WebsiteRead, WebsiteManage, WebsitePublish, WebsiteConnectionManage,
	ConfigurationExport, ConfigurationImport, NotificationsSend, NotificationRulesRead, NotificationRulesManage,
	NotificationSettingsReadAll, NotificationSettingsManageAll,
	PrivacyRead, PrivacySettingsManage, PrivacyPoliciesManage, PrivacyRetentionExecute,
	PrivacyRequestsManage, PrivacyRequestsExecute,
}

var known = func() map[Permission]struct{} {
	result := make(map[Permission]struct{}, len(registry))
	for _, permission := range registry {
		result[permission] = struct{}{}
	}
	return result
}()

var descriptions = map[Permission]string{ //nolint:gosec // human-readable permission descriptions, not credentials
	OrdersRead:                     "Read internal orders and their charge snapshots.",
	OrdersWrite:                    "Create and edit draft orders.",
	OrdersFinalize:                 "Finalize internal charges.",
	OrdersReverse:                  "Reverse charges and commit replacements.",
	PaymentsRead:                   "Read payments and reconciliation activity.",
	PaymentsRecord:                 "Record receipts and carry them to authorized replacements.",
	PaymentsReverse:                "Record full refunds and payment corrections.",
	ExternalInvoiceRequestsRead:    "Read external invoicing snapshots and evidence.",
	ExternalInvoiceRequestsManage:  "Prepare and manage external invoicing requests.",
	ExternalInvoiceRequestsApprove: "Approve external invoice requests: edit, return for correction, forward to wiRef, or cancel while they await approval.",
	CashMovementsRead:              "Read cash withdrawals and deposits.",
	CashMovementsRecord:            "Record cash withdrawals and deposits.",
	CashMovementsManage:            "Edit and delete cash movements and counts.",

	PeopleReadSelf:                     "Read the person record linked to the current account.",
	PeopleReadAll:                      "Read every person record.",
	PeopleCreate:                       "Create person records.",
	PeopleUpdateSelf:                   "Update the person record linked to the current account.",
	PeopleUpdateAll:                    "Update every person record.",
	PeopleDelete:                       "Permanently delete person records.",
	PeopleMerge:                        "Merge duplicate people into one, permanently deleting the duplicates.",
	PeopleReadMatriculation:            "Read matriculation numbers on otherwise-readable people.",
	PeopleUpdateMatriculation:          "Set or clear matriculation numbers on otherwise-writable people.",
	PeopleProfileImageUpdateSelf:       "Upload or replace the current Person's profile image.",
	PeopleProfileImageUpdateAll:        "Upload or replace any Person's profile image.",
	PeopleProfileImageRemoveSelf:       "Remove the current Person's profile image.",
	PeopleProfileImageRemoveAll:        "Remove any Person's profile image.",
	AccountsRead:                       "Read account status and authentication identities.",
	AccountsCreate:                     "Create an active account for a person.",
	AccountsDelete:                     "Permanently delete accounts and authentication data.",
	AccountsEnable:                     "Activate accounts independently of their authentication methods.",
	AccountsDisable:                    "Disable accounts and revoke their sessions.",
	AccountsLoginEmailUpdate:           "Change an account login email and revoke sessions.",
	AccountsPasswordSet:                "Administratively set an account password.",
	AccountsPasswordReset:              "Issue one-time account password reset links.",
	AccountsPasswordEnrollSelf:         "Enroll a password method for the current account.",
	AccountsPasswordEnrollAll:          "Invite or enroll password methods for any account.",
	AccountsPasswordRemoveSelf:         "Remove the current account's password method.",
	AccountsPasswordRemoveAll:          "Remove another account's password method and revoke its sessions.",
	AccountsEmailCodeManageSelf:        "Turn sign-in with an emailed one-time code on or off for the current account.",
	AccountsEmailCodeManageAll:         "Turn sign-in with an emailed one-time code on or off for any account and revoke its sessions.",
	AccountsMFAReset:                   "Remove every second factor of another account (a master account's only by a master).",
	WebSignIn:                          "Sign in to the web application (password, single sign-on, passkey); the kiosk is unaffected.",
	PeopleRolesAssign:                  "Assign or remove permitted roles on people.",
	RolesRead:                          "Read roles and the application permission registry.",
	RolesManage:                        "Create, update, and delete permitted configurable roles.",
	AuditRead:                          "Read privacy-minimized audit events.",
	OpenDaysRead:                       "Read visible Open Day periods and staffing summaries.",
	OpenDaysReadAssignments:            "Read the identities assigned to Open Days.",
	OpenDaysSignup:                     "Sign up for and leave eligible Open Day assignments.",
	OpenDaysAssign:                     "Assign and remove eligible people on Open Days.",
	OpenDaysManage:                     "Manage Open Day periods, schedules, calendar context, lifecycle, staffing rules, excusals, and recorded room access.",
	OpenDaysEditPast:                   "Correct Open Days that have ended: their timeslots, details and assignments.",
	EventsRead:                         "Read confirmed and past Events with their programme, planning data, files, and staffing counts; drafts need an organizer permission.",
	EventsManage:                       "Create and manage Events including drafts, lifecycle, publication, schedules, planning, and files.",
	EventsStaffingManage:               "Manage Event shifts, staffing requirements, eligibility, and staffing identities; see drafts.",
	EventsAssign:                       "Create, move, cancel, link, and conflict-override Event assignments; see drafts.",
	EventsSignup:                       "Join and leave open places in confirmed Events for yourself.",
	EventsReadAssignments:              "Read the names (not contact details) of the helpers in each Event shift.",
	ManagedDevicesRead:                 "Read managed devices and device types.",
	ManagedDevicesManage:               "Create, edit, revoke, rotate, and delete managed devices and device types.",
	KioskStaffUnlock:                   "Set an own staff PIN that opens the staff area of entrance kiosks (needs every permission the staff area holds).",
	SessionPoliciesManage:              "Create and change reusable server-enforced session policies.",
	AttendanceRead:                     "Read identified visit and current-presence records.",
	AttendanceAssist:                   "Check people in or out through a supervised attendance flow.",
	AttendanceCorrect:                  "Correct or void attendance records.",
	AttendanceStatisticsRead:           "Read attendance statistics and visitor-hour reports.",
	VisitFilesRead:                     "List and download the files people who are here uploaded at the kiosk.",
	SurveysRead:                        "Read survey definitions and summarized responses.",
	SurveysManage:                      "Build, publish, close, and trigger surveys.",
	LaborordnungRead:                   "Read Lab Rules versions and exact PDFs.",
	LaborordnungManage:                 "Upload and publish immutable Lab Rules versions.",
	LaborordnungConfirmationsRead:      "Read who confirmed which Lab Rules version.",
	VisitorEnrollmentManage:            "Configure controlled visitor-kiosk enrollment.",
	SupervisorDashboardRead:            "Read the privacy-minimized supervisor dashboard, including recorded room access and its notes.",
	OIDCLinkSelf:                       "Link an OIDC identity to the current Account after recent password or OIDC reauthentication.",
	OIDCLinkAll:                        "Reserved for a future administrative ownership-proof flow; no operation currently supports this permission.",
	OIDCUnlinkSelf:                     "Unlink an OIDC identity from the current Account.",
	OIDCUnlinkAll:                      "Unlink an OIDC identity from another Account.",
	OIDCManage:                         "Manage OIDC providers and trusted ACR mappings.",
	SCIMManage:                         "Manage SCIM connectors and one-time bearer tokens.",
	MailManage:                         "Configure transactional SMTP delivery and sender identity.",
	BrandingManage:                     "Manage public organization identity, branding, and legal notices.",
	InvoicingSettingsManage:            "Configure the delivery of approved invoice requests to wiRef: recipient, mail and PDF templates.",
	PDFTemplatesManage:                 "Edit and publish PDF templates and manage their images.",
	MachinesRead:                       "Read machine types, machines, and their operational metrics.",
	MachinesManage:                     "Create and update machine types and machines, set their status and working group, and plan and record their maintenance.",
	TrainingsManage:                    "Create, update and deactivate trainings and the competency categories they feed.",
	TrainingRecordsReadSelf:            "Read the training records of the person linked to the current account.",
	TrainingRecordsReadAll:             "Read every person's training records, including internal notes.",
	TrainingRecordsUpdate:              "Set another person's training status and read every person's records.",
	TrainingRecordsUpdateSelf:          "Set the own training status and read the own records including internal notes.",
	WorkingGroupsRead:                  "See the working groups, their members' names, all tickets with their public comments; write tickets, follow them and comment; reporting a problem can set the machine or place to limited or out of order. Members of a group (and managers) also plan and close its tickets, write internal comments, use its to-dos, set the status of its machines and places and record their maintenance.",
	WorkingGroupsManage:                "Create, rename and delete working groups, choose their lead and edit any group; act as the lead of every group, including its purchases, projects and budget figures.",
	WorkingGroupFinancesManage:         "Manage the working groups' budget: set up budget periods and each group's share, approve or decline purchases, place collective orders, return money for receipts, book costs directly, and set the finance rules.",
	MachineJobsRead:                    "Read machine jobs and their pricing and usage details.",
	MachineJobsCreate:                  "Create manual jobs and ingest automatically detected jobs.",
	MachineJobsEdit:                    "Correct confirmed machine-job facts and material usage.",
	MachineJobsOverridePrice:           "Set and clear final machine-job price overrides.",
	MachineJobsDelete:                  "Delete machine jobs and runs, optionally restoring their consumed material.",
	InventoryRead:                      "Read materials, balances, valuation, and inventory history.",
	InventoryArticlesManage:            "Create and edit articles, material types and variants, and register filament spools.",
	InventoryReceive:                   "Record goods receipts and purchases.",
	InventoryConsume:                   "Record consumption and move stock between spools.",
	InventoryCorrect:                   "Correct stock, mark spools empty, and retire or restore spools.",
	InventoryDelete:                    "Move articles to the inventory recycle bin, restore them, and delete articles and retired spools for good.",
	InventoryLedgerDelete:              "Delete, restore, and purge single inventory ledger entries, reversing their effect on stock.",
	FilamentSpoolsManage:               "Manage physical filament spool records and identifiers.",
	PrinterSlotsAssign:                 "Mount, unmount, and move filament spools in printer slots.",
	PrinterConnectorsRead:              "Read printer connector identity, status, assignments, and diagnostics.",
	PrinterConnectorsManage:            "Create and configure printer connectors and printer assignments.",
	PrinterConnectorsCredentialsManage: "Issue enrollment credentials and revoke printer connector access.",
	PrintArtifactsRead:                 "Read protected print artifact metadata, previews, and original archived files.",
	OrganizationsRead:                  "Read organizations usable as billing parties.",
	OrganizationsManage:                "Create and update organizations.",
	PricingRead:                        "Read pricing groups, rules, and billing-party defaults.",
	PricingManage:                      "Create and update pricing groups, rules, and billing-party defaults.",
	StatisticsRead:                     "Read the statistics of visits, machines, jobs, money, and material, and build reports from them.",
	StatisticsReportsManage:            "Save, change, and delete report templates of the statistics.",
	SignageRead:                        "Read digital signage displays, health, content, media, rules, and announcements.",
	SignageManage:                      "Pair, rename, revoke, and delete signage displays; edit their rules, default scenes, and settings.",
	SignageContentManage:               "Create, edit, and delete signage scenes, media assets, and announcement templates.",
	SignagePublish:                     "Publish a signage display so its player receives the current content.",
	SignageOverride:                    "Write, edit, and stop announcements on the screens and the entrance tablets.",
	WebsiteRead:                        "Read the website area: posts including drafts, images, colours, and what the website shows of material and devices.",
	WebsiteManage:                      "Create, edit, and delete website drafts and images.",
	WebsitePublish:                     "Publish and withdraw website content; with the right to edit also change what is public, announcements on the website, material, and colours.",
	WebsiteConnectionManage:            "Decide which website visitors can sign in to: its address and its key.",
	ConfigurationExport:                "Download configuration sections as a file; each section also needs its own read permission.",
	ConfigurationImport:                "Preview and import configuration files; each section also needs its own read and manage permissions.",
	NotificationsSend:                  "Announce in the app to roles and see who was reached.",
	NotificationRulesRead:              "See the central notification rules, the notification categories and what the rules sent.",
	NotificationRulesManage:            "Create, change and delete central notification rules and categories; run rules and test them.",
	NotificationSettingsReadAll:        "See any person's notification settings: consents and channel choices.",
	NotificationSettingsManageAll:      "Change any person's channel choices. Consents stay the person's own.",
	PrivacyRead:                        "Read the privacy registry: data categories, their owners, status and the privacy settings.",
	PrivacySettingsManage:              "Change the installation's privacy settings (controller, contact, automatic retention runs).",
	PrivacyPoliciesManage:              "Create, approve, activate and retire retention policies and place or release holds.",
	PrivacyRetentionExecute:            "Start retention dry runs and executions.",
	PrivacyRequestsManage:              "Record data-subject requests, verify identities, assess, approve or reject them.",
	PrivacyRequestsExecute:             "Execute approved data-subject requests and download access exports.",
}

type GrantScope string

const (
	GrantEverywhere          GrantScope = "global"
	GrantAnyManagedDevice    GrantScope = "managed_device"
	GrantSelectedDeviceTypes GrantScope = "device_type"
)

type Assurance string

const (
	AssuranceLow       Assurance = "low"
	AssuranceNormal    Assurance = "normal"
	AssuranceStrong    Assurance = "strong"
	AssuranceStrongMFA Assurance = "strong_mfa"
)

// Bounds of a grant's fresh-sign-in window.
const (
	MinReauthWithinMinutes = 1
	MaxReauthWithinMinutes = 1440
)

type PermissionGrant struct {
	ID               uuid.UUID
	PermissionID     Permission
	Scope            GrantScope
	DeviceTypeIDs    []uuid.UUID
	MinimumAssurance Assurance
	// ReauthWithinMinutes, when set, requires that the session's last (re)authentication at MinimumAssurance is at
	// most this many minutes old. A shorter window is stricter.
	ReauthWithinMinutes *int
}

// ReauthenticationRequirement is what a fresh sign-in must prove for a withheld permission.
type ReauthenticationRequirement struct {
	Assurance     Assurance
	WithinMinutes int
}

// PendingPermission is a permission that a grant (or the master policy) would allow after a fresh sign-in.
type PendingPermission struct {
	Permission  Permission
	Requirement ReauthenticationRequirement
}

// EvaluationContext is the request context relevant to conditional permission
// grants. A nil DeviceTypeID represents an unmanaged device.
type EvaluationContext struct {
	Assurance    Assurance
	DeviceTypeID *uuid.UUID
}

type ManagedDevice struct {
	ID             uuid.UUID
	Name           string
	DeviceTypeID   uuid.UUID
	DeviceTypeName string
	ExpiresAt      *time.Time
}

type Principal struct {
	SessionID       uuid.UUID
	AccountID       uuid.UUID
	PersonID        uuid.UUID
	FirstName       string
	LastName        string
	Assurance       Assurance
	AuthenticatedAt time.Time
	// AuthenticatedAssurance is the assurance proven at AuthenticatedAt; empty means Assurance.
	AuthenticatedAssurance Assurance
	// Master is the effective master bypass: the account holds the master role and the session has strong_mfa
	// assurance. A master session below strong_mfa only gets what its other roles grant.
	Master bool
	// HoldsMasterRole reports the role assignment regardless of the session's assurance.
	HoldsMasterRole bool
	// RoomAccessWithdrawn: the person is recorded without room access. Only the permissions that KeptWithoutRoomAccess
	// are then loaded, and the HTTP layer refuses every change the contract does not mark `x-without-room-access`. It
	// never applies to the master role, which has to be able to record the access again.
	RoomAccessWithdrawn bool
	permissions         map[Permission]struct{}
	grants              map[Permission][]PermissionGrant
	pending             map[Permission]ReauthenticationRequirement
	denials             *reauthenticationDenials
	Device              *ManagedDevice
	// KioskStaff marks the principal of an unlocked kiosk staff area: Device acts itself, no person or account is
	// signed in (AccountID and PersonID are zero), and only KioskStaffPermissions apply.
	KioskStaff bool
}

// KioskStaffPermissions is the fixed set of registered permissions an unlocked kiosk staff area holds. It is the
// whole authority of a kiosk's /terminal/staff/* operations, independent of any role; each phase of the kiosk staff
// tools adds exactly the permissions its operations check.
func KioskStaffPermissions() []Permission {
	return []Permission{
		// Jobs & runs: the kiosk's own recent jobs, new manual jobs, claiming recorded runs and correcting the
		// manual runs of its jobs. The machine logbook limits every one of them to the kiosk's own jobs.
		MachineJobsRead, MachineJobsCreate, MachineJobsEdit,
		// The machine and material pickers of a job; Machines & spools reads the printers, their slots and spools.
		MachinesRead, InventoryRead,
		// Machines & spools: mount and unmount spools and the recipient's own filament, keep a mounted spool against
		// a contradicting printer report, and register a new spool (which, like in the app, needs both spool and
		// article management) that is mounted at once.
		PrinterSlotsAssign, FilamentSpoolsManage, InventoryArticlesManage,
	}
}

// MayUseKioskStaffPIN reports whether a person's staff PIN may open the staff area of a kiosk: they hold
// kiosk_staff.unlock and every permission the staff area holds, so an unlock never hands the kiosk more than the
// person has; or they hold the master role. Callers load the principal at the assurance and on the device the PIN
// is used at.
func MayUseKioskStaffPIN(p Principal) bool {
	if p.HoldsMasterRole {
		return true
	}
	if !p.Has(KioskStaffUnlock) {
		return false
	}
	for _, permission := range KioskStaffPermissions() {
		if !p.Has(permission) {
			return false
		}
	}
	return true
}

// KioskStaffPrincipal is the principal of the unlocked staff area of a kiosk: the device is the actor and holds
// exactly KioskStaffPermissions.
func KioskStaffPrincipal(device ManagedDevice) Principal {
	permissions := map[Permission]struct{}{}
	for _, permission := range KioskStaffPermissions() {
		permissions[permission] = struct{}{}
	}
	return Principal{
		Assurance:   AssuranceLow,
		permissions: permissions,
		grants:      map[Permission][]PermissionGrant{},
		pending:     map[Permission]ReauthenticationRequirement{},
		Device:      &device,
		KioskStaff:  true,
	}
}

// reauthenticationDenials records, for one request, the permission checks that failed only because a fresh sign-in
// is missing. Principal values are copied freely; they share this pointer, so the HTTP layer can turn the
// resulting permission_denied into reauthentication_required.
type reauthenticationDenials struct {
	mu          sync.Mutex
	permissions []Permission
	easiest     *ReauthenticationRequirement
}

func (d *reauthenticationDenials) record(permission Permission, requirement ReauthenticationRequirement) {
	if d == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.permissions = append(d.permissions, permission)
	if d.easiest == nil || easierRequirement(requirement, *d.easiest) {
		value := requirement
		d.easiest = &value
	}
}

// easierRequirement prefers the lower assurance, then the longer window.
func easierRequirement(candidate, current ReauthenticationRequirement) bool {
	if assuranceRank(candidate.Assurance) != assuranceRank(current.Assurance) {
		return assuranceRank(candidate.Assurance) < assuranceRank(current.Assurance)
	}
	return candidate.WithinMinutes > current.WithinMinutes
}

func Registry() []Permission {
	result := append([]Permission(nil), registry...)
	sort.Slice(result, func(i, j int) bool { return result[i] < result[j] })
	return result
}

func Known(permission Permission) bool {
	_, ok := known[permission]
	return ok
}

func Definitions() []Definition {
	permissions := Registry()
	result := make([]Definition, 0, len(permissions))
	for _, permission := range permissions {
		result = append(result, Definition{ID: permission, Description: descriptions[permission]})
	}
	return result
}

// Has reports whether the permission is effective. A permission withheld only for a missing fresh sign-in is
// recorded so the denial can be reported as reauthentication_required.
func (p Principal) Has(permission Permission) bool {
	if !Known(permission) {
		return false
	}
	if _, ok := p.permissions[permission]; ok {
		return true
	}
	if requirement, pending := p.pending[permission]; pending {
		p.denials.record(permission, requirement)
		return false
	}
	return p.Master
}

func (p Principal) PermissionIDs() []string {
	set := make(map[Permission]struct{}, len(p.permissions))
	for permission := range p.permissions {
		set[permission] = struct{}{}
	}
	if p.Master {
		for _, permission := range registry {
			if _, pending := p.pending[permission]; !pending {
				set[permission] = struct{}{}
			}
		}
	}
	result := make([]string, 0, len(set))
	for permission := range set {
		result = append(result, string(permission))
	}
	sort.Strings(result)
	return result
}

// PendingPermissions lists the permissions withheld until a fresh sign-in, sorted by permission.
func (p Principal) PendingPermissions() []PendingPermission {
	result := make([]PendingPermission, 0, len(p.pending))
	for permission, requirement := range p.pending {
		result = append(result, PendingPermission{Permission: permission, Requirement: requirement})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Permission < result[j].Permission })
	return result
}

// ReauthenticationDenial returns the easiest fresh sign-in that would have allowed a permission check of this
// request that failed, if any failed for that reason.
func (p Principal) ReauthenticationDenial() (ReauthenticationRequirement, bool) {
	if p.denials == nil {
		return ReauthenticationRequirement{}, false
	}
	p.denials.mu.Lock()
	defer p.denials.mu.Unlock()
	if p.denials.easiest == nil {
		return ReauthenticationRequirement{}, false
	}
	return *p.denials.easiest, true
}

// MaySignInToWeb reports whether the account may hold a web session: it holds the master role or one of its roles
// grants web.sign_in. Scope and assurance of that grant do not matter, because the right is checked before a session
// (and its assurance and device) exists.
func (p Principal) MaySignInToWeb() bool {
	return p.HoldsMasterRole || len(p.grants[WebSignIn]) > 0
}

func (p Principal) CanReadPerson(personID uuid.UUID) bool {
	return p.Has(PeopleReadAll) || (p.PersonID == personID && p.Has(PeopleReadSelf))
}

// PicksPeopleOnKiosk reports whether the principal is an unlocked kiosk staff area that names people in jobs: it may
// list them by name and see their pictures, but no contact data.
func (p Principal) PicksPeopleOnKiosk() bool {
	return p.KioskStaff && p.Device != nil && (p.Has(MachineJobsCreate) || p.Has(MachineJobsEdit))
}

func (p Principal) CanUpdatePerson(personID uuid.UUID) bool {
	return p.Has(PeopleUpdateAll) || (p.PersonID == personID && p.Has(PeopleUpdateSelf))
}

// ProofAssurance is the assurance proven by the session's last (re)authentication.
func (p Principal) ProofAssurance() Assurance {
	if validAssurance(p.AuthenticatedAssurance) {
		return p.AuthenticatedAssurance
	}
	return p.Assurance
}

// HasFreshAssurance reports whether the session currently has at least minimum assurance and its last
// (re)authentication proved at least minimum within maximumAge.
func (p Principal) HasFreshAssurance(minimum Assurance, maximumAge time.Duration, now time.Time) bool {
	return assuranceRank(p.Assurance) >= assuranceRank(minimum) &&
		freshProof(p.ProofAssurance(), p.AuthenticatedAt, minimum, maximumAge, now)
}

func freshProof(proof Assurance, authenticatedAt time.Time, minimum Assurance, maximumAge time.Duration, now time.Time) bool {
	if !validAssurance(minimum) || assuranceRank(proof) < assuranceRank(minimum) || authenticatedAt.IsZero() {
		return false
	}
	age := now.UTC().Sub(authenticatedAt.UTC())
	return age >= 0 && age <= maximumAge
}

// LoadPermissionsFrom rebuilds a principal from current database state while
// keeping authorization persistence owned by this feature.
func LoadPermissionsFrom(ctx context.Context, db authorizationdb.DBTX, principal Principal) (Principal, error) {
	return LoadPermissions(ctx, authorizationdb.New(db), principal)
}

func LoadPermissions(ctx context.Context, queries authorizationdb.Querier, principal Principal) (Principal, error) {
	rows, err := queries.GetPrincipalRolePermissions(ctx, principal.AccountID)
	if err != nil {
		return Principal{}, err
	}
	// Always rebuild authorization state from PostgreSQL. In particular, callers
	// must not be able to retain master privileges by reusing a Principal value
	// after its master assignment has been removed.
	principal.Master = false
	principal.HoldsMasterRole = false
	principal.RoomAccessWithdrawn = false
	for _, row := range rows {
		if row.SystemKey != nil && SystemKey(*row.SystemKey) == SystemKeyMaster {
			principal.HoldsMasterRole = true
		}
		if row.RoomAccessWithdrawn {
			principal.RoomAccessWithdrawn = true
		}
	}
	if principal.HoldsMasterRole {
		principal.RoomAccessWithdrawn = false
	}
	if !validAssurance(principal.Assurance) {
		principal.Assurance = AssuranceNormal
	}
	if principal.denials == nil {
		principal.denials = &reauthenticationDenials{}
	}
	principal.permissions = make(map[Permission]struct{})
	principal.grants = make(map[Permission][]PermissionGrant)
	principal.pending = make(map[Permission]ReauthenticationRequirement)
	byID := make(map[uuid.UUID]PermissionGrant)
	order := make([]uuid.UUID, 0)
	for _, row := range rows {
		if row.PermissionID == nil || row.GrantID == nil {
			continue
		}
		permission := Permission(*row.PermissionID)
		if !Known(permission) {
			slog.WarnContext(ctx, "ignored unknown stored permission",
				"account_id", principal.AccountID,
				"role_id", row.RoleID,
				"permission_id", *row.PermissionID,
			)
			continue
		}
		if principal.RoomAccessWithdrawn && !KeptWithoutRoomAccess(permission) {
			continue
		}
		rowScope := GrantEverywhere
		if row.Scope != nil {
			rowScope = GrantScope(*row.Scope)
		}
		if !validGrantScope(rowScope) {
			slog.WarnContext(ctx, "ignored stored permission with invalid scope",
				"account_id", principal.AccountID,
				"role_id", row.RoleID,
				"permission_id", *row.PermissionID,
			)
			continue
		}
		grant, exists := byID[*row.GrantID]
		if !exists {
			minimum := AssuranceLow
			if row.MinimumAssurance != nil {
				minimum = Assurance(*row.MinimumAssurance)
			}
			if !validAssurance(minimum) {
				continue
			}
			grant = PermissionGrant{
				ID:               *row.GrantID,
				PermissionID:     permission,
				Scope:            rowScope,
				MinimumAssurance: minimum,
			}
			if row.ReauthWithinMinutes != nil {
				window := int(*row.ReauthWithinMinutes)
				grant.ReauthWithinMinutes = &window
			}
			order = append(order, *row.GrantID)
		}
		if row.DeviceTypeID != nil {
			grant.DeviceTypeIDs = appendUniqueUUID(grant.DeviceTypeIDs, *row.DeviceTypeID)
		}
		byID[*row.GrantID] = grant
	}
	now := time.Now()
	for _, id := range order {
		grant := byID[id]
		principal.grants[grant.PermissionID] = append(principal.grants[grant.PermissionID], grant)
		if !principal.grantApplies(grant) {
			continue
		}
		if principal.fresh(grant.MinimumAssurance, grant.ReauthWithinMinutes, now) {
			principal.permissions[grant.PermissionID] = struct{}{}
			continue
		}
		principal.addPending(grant.PermissionID, ReauthenticationRequirement{
			Assurance: grant.MinimumAssurance, WithinMinutes: *grant.ReauthWithinMinutes,
		})
	}
	// The master role's universal permissions need a multi-factor session; below that, the account only has what
	// its other roles grant.
	if principal.HoldsMasterRole && assuranceRank(principal.Assurance) >= assuranceRank(AssuranceStrongMFA) {
		principal.Master = true
		policy, err := queries.ListMasterReauthenticationPermissions(ctx)
		if err != nil {
			return Principal{}, err
		}
		windows := make(map[Permission]int, len(policy))
		for _, entry := range policy {
			windows[Permission(entry.PermissionID)] = int(entry.WithinMinutes)
		}
		for _, permission := range registry {
			window, restricted := windows[permission]
			if restricted && !principal.fresh(AssuranceStrongMFA, &window, now) {
				principal.addPending(permission, ReauthenticationRequirement{
					Assurance: AssuranceStrongMFA, WithinMinutes: window,
				})
				continue
			}
			principal.permissions[permission] = struct{}{}
		}
	}
	for permission := range principal.permissions {
		delete(principal.pending, permission)
	}
	return principal, nil
}

func (p Principal) addPending(permission Permission, requirement ReauthenticationRequirement) {
	if current, exists := p.pending[permission]; !exists || easierRequirement(requirement, current) {
		p.pending[permission] = requirement
	}
}

func (p Principal) fresh(minimum Assurance, withinMinutes *int, now time.Time) bool {
	if withinMinutes == nil {
		return true
	}
	return freshProof(p.ProofAssurance(), p.AuthenticatedAt, minimum, time.Duration(*withinMinutes)*time.Minute, now)
}

// grantApplies evaluates scope and assurance of a grant for this principal, without its fresh-sign-in window.
func (p Principal) grantApplies(grant PermissionGrant) bool {
	var deviceTypeID *uuid.UUID
	if p.Device != nil {
		deviceTypeID = &p.Device.DeviceTypeID
	}
	return GrantEffective(grant, EvaluationContext{Assurance: p.Assurance, DeviceTypeID: deviceTypeID})
}

// EffectivePermissions resolves a configured grant set for a hypothetical
// request context. It intentionally shares GrantEffective with live Principal
// authorization so administrative previews cannot drift from enforcement. A grant that requires a fresh sign-in is
// listed as if that sign-in had just happened.
func EffectivePermissions(grants []PermissionGrant, evaluation EvaluationContext) []Permission {
	effective := make(map[Permission]struct{})
	for _, grant := range grants {
		if Known(grant.PermissionID) && GrantEffective(grant, evaluation) {
			effective[grant.PermissionID] = struct{}{}
		}
	}
	result := make([]Permission, 0, len(effective))
	for permission := range effective {
		result = append(result, permission)
	}
	sort.Slice(result, func(i, j int) bool { return result[i] < result[j] })
	return result
}

// GrantEffective reports whether one grant applies in the supplied context, apart from its fresh-sign-in window.
// Invalid grant data and invalid assurance values fail closed.
func GrantEffective(grant PermissionGrant, evaluation EvaluationContext) bool {
	if !Known(grant.PermissionID) || !validGrantScope(grant.Scope) ||
		!validAssurance(grant.MinimumAssurance) || !validAssurance(evaluation.Assurance) ||
		!ValidReauthWindow(grant.ReauthWithinMinutes) {
		return false
	}
	if assuranceRank(evaluation.Assurance) < assuranceRank(grant.MinimumAssurance) {
		return false
	}
	if grant.Scope == GrantEverywhere {
		return true
	}
	if evaluation.DeviceTypeID == nil {
		return false
	}
	if grant.Scope == GrantAnyManagedDevice {
		return true
	}
	if grant.Scope != GrantSelectedDeviceTypes || len(grant.DeviceTypeIDs) == 0 {
		return false
	}
	for _, id := range grant.DeviceTypeIDs {
		if id == *evaluation.DeviceTypeID {
			return true
		}
	}
	return false
}

// ReauthWindowFromDB converts a stored fresh-sign-in window.
func ReauthWindowFromDB(value *int32) *int {
	if value == nil {
		return nil
	}
	window := int(*value)
	return &window
}

// ValidReauthWindow accepts no window or one within the allowed bounds.
func ValidReauthWindow(window *int) bool {
	return window == nil || (*window >= MinReauthWithinMinutes && *window <= MaxReauthWithinMinutes)
}

func (p Principal) DelegablePermissionGrants() []PermissionGrant {
	if p.Master {
		result := make([]PermissionGrant, 0, len(registry))
		for _, v := range Registry() {
			result = append(
				result,
				PermissionGrant{PermissionID: v, Scope: GrantEverywhere, MinimumAssurance: AssuranceLow},
			)
		}
		return result
	}
	result := make([]PermissionGrant, 0)
	for _, grants := range p.grants {
		result = append(result, grants...)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].PermissionID != result[j].PermissionID {
			return result[i].PermissionID < result[j].PermissionID
		}
		return result[i].ID.String() < result[j].ID.String()
	})
	return result
}

func (p Principal) CanDelegate(grant PermissionGrant) bool {
	if !validGrantScope(grant.Scope) || (grant.Scope == GrantSelectedDeviceTypes && len(grant.DeviceTypeIDs) == 0) {
		return false
	}
	if !validAssurance(grant.MinimumAssurance) || !ValidReauthWindow(grant.ReauthWithinMinutes) {
		return false
	}
	if p.Master {
		return true
	}
	envelopes := p.grants[grant.PermissionID]
	if grant.Scope != GrantSelectedDeviceTypes {
		for _, envelope := range envelopes {
			if grantCoveredBy(envelope, grant, uuid.Nil) {
				return true
			}
		}
		return false
	}
	for _, deviceTypeID := range grant.DeviceTypeIDs {
		covered := false
		for _, envelope := range envelopes {
			if grantCoveredBy(envelope, grant, deviceTypeID) {
				covered = true
				break
			}
		}
		if !covered {
			return false
		}
	}
	return true
}

// grantCoveredBy treats the fresh-sign-in window as part of the assurance envelope: a delegated grant may not drop
// or lengthen the window of the grant it is derived from.
func grantCoveredBy(envelope, requested PermissionGrant, selectedType uuid.UUID) bool {
	if !validGrantScope(envelope.Scope) || !validAssurance(envelope.MinimumAssurance) ||
		assuranceRank(envelope.MinimumAssurance) > assuranceRank(requested.MinimumAssurance) {
		return false
	}
	if envelope.ReauthWithinMinutes != nil &&
		(requested.ReauthWithinMinutes == nil || *requested.ReauthWithinMinutes > *envelope.ReauthWithinMinutes) {
		return false
	}
	switch requested.Scope {
	case GrantEverywhere:
		return envelope.Scope == GrantEverywhere
	case GrantAnyManagedDevice:
		return envelope.Scope == GrantEverywhere || envelope.Scope == GrantAnyManagedDevice
	case GrantSelectedDeviceTypes:
		if envelope.Scope == GrantEverywhere || envelope.Scope == GrantAnyManagedDevice {
			return true
		}
		for _, id := range envelope.DeviceTypeIDs {
			if id == selectedType {
				return true
			}
		}
	}
	return false
}

func validAssurance(value Assurance) bool { return assuranceRank(value) >= 0 }

func ValidAssurance(value Assurance) bool { return validAssurance(value) }

// AtLeast reports whether value is at least minimum in the assurance order.
func AtLeast(value, minimum Assurance) bool {
	return validAssurance(value) && validAssurance(minimum) && assuranceRank(value) >= assuranceRank(minimum)
}

func assuranceRank(value Assurance) int {
	switch value {
	case AssuranceLow:
		return 0
	case AssuranceNormal:
		return 1
	case AssuranceStrong:
		return 2
	case AssuranceStrongMFA:
		return 3
	default:
		return -1
	}
}

func validGrantScope(scope GrantScope) bool {
	return scope == GrantEverywhere || scope == GrantAnyManagedDevice || scope == GrantSelectedDeviceTypes
}

func appendUniqueUUID(values []uuid.UUID, candidate uuid.UUID) []uuid.UUID {
	for _, value := range values {
		if value == candidate {
			return values
		}
	}
	return append(values, candidate)
}
