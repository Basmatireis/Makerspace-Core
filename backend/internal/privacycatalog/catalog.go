// Package privacycatalog declares the data categories of the built-in
// modules: which columns hold personal data, which module owns them, which
// retention triggers and actions the data supports, and how the installation
// handled the data before the privacy registry existed. It holds declarations
// only; retention handlers live with the owning modules.
package privacycatalog

import (
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacy"
)

// Category identifiers.
const (
	PeopleIdentity       privacy.CategoryID = "people.identity"
	AccountsCredentials  privacy.CategoryID = "accounts.credentials"
	AuthSessions         privacy.CategoryID = "auth.sessions"
	AuthPendingState     privacy.CategoryID = "auth.pending_state"
	SCIMMappings         privacy.CategoryID = "scim.mappings"
	AttendanceVisits     privacy.CategoryID = "attendance.visits"
	SurveyInvitations    privacy.CategoryID = "surveys.invitations"
	SurveyResponses      privacy.CategoryID = "surveys.responses"
	EventExternalSignups privacy.CategoryID = "events.external_signups"
	EventContent         privacy.CategoryID = "events.content"
	OpenDayAssignments   privacy.CategoryID = "opendays.assignments"
	StaffingExcusals     privacy.CategoryID = "opendays.staffing_excusals"
	RoomAccess           privacy.CategoryID = "opendays.room_access"
	TrainingRecords      privacy.CategoryID = "trainings.records"
	WorkingGroupMembers  privacy.CategoryID = "working_groups.members"
	WorkingGroupTasks    privacy.CategoryID = "working_groups.tasks"
	WorkingGroupFinances privacy.CategoryID = "working_groups.finances"
	// LabRulesConfirmations keeps the identifier it had when confirmations were paper requests: policies,
	// retention holds and subject requests store category identifiers.
	LabRulesConfirmations  privacy.CategoryID = "laborordnung.requests"
	AuditEvents            privacy.CategoryID = "audit.events"
	OrdersFinancialRecords privacy.CategoryID = "orders.financial_records"
	OrdersIdempotency      privacy.CategoryID = "orders.idempotency"
	OrganizationContacts   privacy.CategoryID = "organizations.contacts"
	MachineJobs            privacy.CategoryID = "machinelogbook.jobs"
	InventoryNotes         privacy.CategoryID = "machinelogbook.inventory"
	PrintArtifacts         privacy.CategoryID = "printing.artifacts"
	PrinterTelemetry       privacy.CategoryID = "printing.telemetry"
	RunTimelapses          privacy.CategoryID = "runrecordings.timelapses"
	InboxNotifications     privacy.CategoryID = "inbox.notifications"
	PushDevices            privacy.CategoryID = "push.devices"
	GuideProgress          privacy.CategoryID = "guides.progress"
	AccountPreferences     privacy.CategoryID = "accounts.preferences"
	CalendarFeeds          privacy.CategoryID = "calendar.feeds"
	NotificationConsents   privacy.CategoryID = "notifications.consents"
	SurveyOffers           privacy.CategoryID = "surveys.offers"
	NotificationRules      privacy.CategoryID = "notifications.rules"
	NotificationDeliveries privacy.CategoryID = "notifications.deliveries"
	SignageAnnouncements   privacy.CategoryID = "signage.announcements"
	DeviceCredentials      privacy.CategoryID = "devices.credentials" //nolint:gosec // a category identifier, not a credential
	ActorReferences        privacy.CategoryID = "platform.actor_references"
	FileBlobs              privacy.CategoryID = "files.blobs"
	ConfigurationContacts  privacy.CategoryID = "configuration.contacts"
	ConfigurationPDF       privacy.CategoryID = "configuration.pdf_templates"
	PrivacyRecords         privacy.CategoryID = "privacy.records"
)

// Owner modules: the built-in feature areas that own data categories.
const (
	Identity      privacy.ModuleID = "identity"
	Platform      privacy.ModuleID = "platform"
	Laborordnung  privacy.ModuleID = "laborordnung"
	Attendance    privacy.ModuleID = "attendance"
	Trainings     privacy.ModuleID = "trainings"
	WorkingGroups privacy.ModuleID = "working_groups"
	OpenDays      privacy.ModuleID = "open_days"
	Events        privacy.ModuleID = "events"
	Orders        privacy.ModuleID = "orders"
	Machines      privacy.ModuleID = "machines"
	Signage       privacy.ModuleID = "signage"
)

const day = 24 * time.Hour

// Catalog returns the validated privacy catalog.
func Catalog() (*privacy.Catalog, error) {
	return privacy.NewCatalog(Definitions()...)
}

// Definitions lists every built-in data category with its recommended retention decision.
func Definitions() []privacy.Definition {
	definitions := declarations()
	for index := range definitions {
		if recommendation, ok := recommendations[definitions[index].ID]; ok {
			definitions[index].Recommended = &recommendation
		}
	}
	return definitions
}

func declarations() []privacy.Definition {
	return []privacy.Definition{
		{
			ID: PeopleIdentity, Owner: Identity, Name: "Person records",
			Description:    "Names, contact details, matriculation numbers, membership start, profile images and role assignments of people.",
			Contains:       "First and last name, e-mail, phone, matriculation number, member since, profile photo, role assignments",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"people.first_name", "people.last_name", "people.email", "people.phone", "people.matriculation_number",
				"people.member_since", "people.profile_image_file_id", "people.profile_image_source", "people.photo_reference",
				"person_roles.person_id", "accounts.person_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerAccountClosedAt, privacy.TriggerLastUsedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview, privacy.ActionDelete},
			Subject:  privacy.SubjectPerson,
			RetentionNote: "Deleting a person hard-deletes the record and cascades its account, visits and assignments; " +
				"financial snapshots and audit identifiers stay.",
		},
		{
			ID: AccountsCredentials, Owner: Identity, Name: "Account credentials",
			Description:    "Login identities, password and PIN hashes, authenticator secrets, recovery codes and passkeys.",
			Contains:       "Login identities, password and PIN hashes, authenticator secrets, recovery codes, passkeys",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"auth_identities.identifier_display", "auth_identities.identifier_normalized", "auth_identities.subject",
				"auth_identities.issuer", "password_credentials.password_hash", "kiosk_staff_pins.pin_digest",
				"mfa_totp_credentials.secret_ciphertext", "mfa_recovery_codes.code_digest", "webauthn_credentials.*",
			},
			Triggers: []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:  []privacy.Action{privacy.ActionDelete},
			Subject:  privacy.SubjectAccount,
		},
		{
			ID: AuthSessions, Owner: Identity, Name: "Sessions and sign-in state",
			Description:    "Session and CSRF digests, the browser and system of a session, password-reset tokens, delivery addresses and codes of sign-in challenges, and throttle keys.",
			Contains:       "Session and CSRF digests, browser and system names, password-reset tokens, challenge codes and their delivery addresses, throttle keys",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"sessions.token_digest", "sessions.csrf_digest", "sessions.device_label", "password_reset_tokens.token_digest",
				"auth_challenges.delivery_address", "auth_challenges.code_digest",
				"auth_challenges.request_digest", "auth_challenges.request_device", "auth_rate_limits.key_digest",
				"pin_login_throttles.key_digest", "email_code_failures.*",
			},
			Triggers: []privacy.Trigger{privacy.TriggerExpiredAt},
			Actions:  []privacy.Action{privacy.ActionDelete},
			Subject:  privacy.SubjectAccount,
			Legacy:   &privacy.LegacyDefault{Trigger: privacy.TriggerExpiredAt, Period: 0, Action: privacy.ActionDelete, Source: "admin cleanup (code)"},
		},
		{
			ID: AuthPendingState, Owner: Identity, Name: "Pending sign-in and enrollment state",
			Description:    "Pending second-factor logins, passkey challenges, OIDC flows and kiosk enrollment contexts (with the address being verified and its code digest) that expired.",
			Contains:       "Pending second-factor logins, passkey challenges, OIDC flows, kiosk enrollment contexts with the visitor's email address under verification",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"pending_logins.token_digest", "webauthn_challenges.*", "oidc_flows.*", "visitor_enrollment_contexts.*",
			},
			Triggers:      []privacy.Trigger{privacy.TriggerExpiredAt},
			Actions:       []privacy.Action{privacy.ActionDelete},
			Subject:       privacy.SubjectAccount,
			RetentionNote: "Not pruned by any routine before the privacy registry.",
		},
		{
			ID: SCIMMappings, Owner: Identity, Name: "SCIM provisioning mappings",
			Description:    "External identifiers and provisioning data of people managed by a SCIM connector; they block deletion until deprovisioned.",
			Contains:       "External IDs, user names and provisioning data from the SCIM connector",
			ErasureOutcome: privacy.ErasureManualReview,
			Fields: []string{
				"scim_users.person_id", "scim_users.external_id", "scim_users.user_name", "scim_users.provisioning_data",
				"scim_connector_tokens.token_digest",
			},
			Triggers: []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: AttendanceVisits, Owner: Attendance, Name: "Visits",
			Description: "Who is in the lab right now, the files they uploaded at the kiosk during the visit, and the " +
				"date of each person's last visit.",
			Contains: "Check-in time, method and device of open visits; files uploaded to an open visit and their " +
				"upload links; date of the last completed visit",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"visits.*", "visit_files.*", "visit_upload_links.*", "people.last_visit_on"},
			Triggers:       []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:        []privacy.Action{privacy.ActionAnonymize, privacy.ActionDelete},
			Subject:        privacy.SubjectPerson,
			Legacy:         &privacy.LegacyDefault{Trigger: privacy.TriggerCompletedAt, Period: 90 * day, Action: privacy.ActionAnonymize, Source: "admin cleanup (code)"},
			RetentionNote: "Check-out rolls the visit into non-identifying daily aggregates and deletes it in the same " +
				"transaction, keeping only the person's last visit date; voiding deletes an open visit. Files uploaded to " +
				"the visit and their blobs go in the same transaction; upload links end after 15 minutes. Nothing completed " +
				"is left for this policy, and open visits are never removed. The last visit date stays until the person " +
				"is deleted.",
		},
		{
			ID: SurveyInvitations, Owner: Attendance, Name: "Survey invitations",
			Description:    "Delivery identity of post-visit survey invitations and of the tablet's check-out offers: recipient address and the link to the person.",
			Contains:       "Recipient e-mail, link to the person, check-out reference, invitation token",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"survey_invitations.recipient_email", "survey_invitations.person_id", "survey_invitations.visit_id", "survey_invitations.token_digest", "survey_offers.person_id", "survey_ask_cooldowns.person_id"},
			Triggers:       []privacy.Trigger{privacy.TriggerExpiredAt},
			Actions:        []privacy.Action{privacy.ActionUnlink, privacy.ActionDelete},
			Subject:        privacy.SubjectPerson,
			Legacy:         &privacy.LegacyDefault{Trigger: privacy.TriggerExpiredAt, Period: 7 * day, Action: privacy.ActionUnlink, Source: "admin cleanup (code)"},
		},
		{
			ID: SurveyOffers, Owner: Attendance, Name: "Tablet survey offers",
			Description: "A survey the tablet offered after a check-out, also after a tap in the presence list: the digest of its single-use token, the person, the tablet and the survey, valid for 15 minutes. Answers after a tap are stored without a person.",
			Contains:    "The digest of the offer's token, the person and a check-out reference (both cleared when the offer is used), whether it followed a tap, the tablet, the survey and the expiry time",
			Fields:      []string{"survey_offers.token_digest", "survey_offers.visit_id"},
			Triggers:    []privacy.Trigger{privacy.TriggerExpiredAt},
			Actions:     []privacy.Action{privacy.ActionDelete},
			Subject:     privacy.SubjectNone,
			Legacy:      &privacy.LegacyDefault{Trigger: privacy.TriggerExpiredAt, Period: day, Action: privacy.ActionDelete, Source: "tablet survey offers (code)", Automatic: true},
			RetentionNote: "The survey delivery loop deletes offers as soon as they expire (about every minute); this policy " +
				"catches the rest one day after expiry. Deleting the person deletes their open offers.",
		},
		{
			ID: SurveyResponses, Owner: Attendance, Name: "Survey responses",
			Description:    "Identified survey responses and free-text answers.",
			Contains:       "Identified responses, free-text answers",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields:         []string{"survey_responses.identified_person_id", "survey_answers.text_value"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionUnlink, privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectPerson,
		},
		{
			ID: EventExternalSignups, Owner: Events, Name: "External event sign-ups",
			Description:    "Name and contact snapshots of people who signed up for an event shift or registered as attendees, with their management token and the codes that confirmed their e-mail address.",
			Contains:       "Name and e-mail snapshots of helpers and attendees, management token, e-mail confirmation codes",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"event_shift_assignments.first_name_snapshot", "event_shift_assignments.last_name_snapshot",
				"event_shift_assignments.email_snapshot", "event_shift_assignments.email_normalized",

				"event_shift_assignments.management_token_digest", "event_shift_assignments.person_id",
				"event_attendees.first_name_snapshot", "event_attendees.last_name_snapshot",
				"event_attendees.email_snapshot", "event_attendees.email_normalized",
				"event_attendees.management_token_digest", "event_attendees.person_id",
				"event_email_codes.email_normalized", "event_email_codes.code_digest",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCompletedAt, privacy.TriggerCancelledAt},
			Actions:  []privacy.Action{privacy.ActionRedact},
			Subject:  privacy.SubjectPerson,
			Legacy: &privacy.LegacyDefault{
				Trigger: privacy.TriggerCompletedAt, Period: 180 * day, Action: privacy.ActionRedact,
				Source: "EVENT_SIGNUP_RETENTION", ZeroDisables: true,
			},
		},
		{
			ID: EventContent, Owner: Events, Name: "Event planning content",
			Description:    "Event owners, task assignees, invited people and free-text descriptions.",
			Contains:       "Event owners, task assignees, invitations, internal descriptions",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"events.owner_person_id", "events.internal_description", "event_tasks.assignee_person_id",
				"event_tasks.title", "event_tasks.description", "event_invitations.person_id",
				"event_invitations.invited_by_account_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: OpenDayAssignments, Owner: OpenDays, Name: "Open day assignments",
			Description:    "Who staffed which timeslot of which open day.",
			Contains:       "Who staffed which timeslot of which open day",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"open_day_assignments.person_id"},
			Triggers:       []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:        []privacy.Action{privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectPerson,
		},
		{
			ID: StaffingExcusals, Owner: OpenDays, Name: "Staffing excusals",
			Description:    "Who is excused from the open-day minimum of a semester, with the reason.",
			Contains:       "Person, semester, free-text reason",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"staffing_excusals.person_id", "staffing_excusals.reason"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectPerson,
		},
		{
			ID: RoomAccess, Owner: OpenDays, Name: "Room access",
			Description:    "When a person was given or lost access to the rooms, as recorded by hand.",
			Contains:       "Person, access given or taken away, time, free-text note",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"room_access_entries.person_id", "room_access_entries.has_access", "room_access_entries.note",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: TrainingRecords, Owner: Trainings, Name: "Training records",
			Description:    "Training status per person with internal notes.",
			Contains:       "Training status per person, internal notes, completion date",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"training_records.person_id", "training_records.notes", "training_records.completed_on"},
			Triggers:       []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:        []privacy.Action{privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectPerson,
		},
		{
			ID: WorkingGroupMembers, Owner: WorkingGroups, Name: "Working group memberships",
			Description:    "Which working groups a person belongs to or leads.",
			Contains:       "Person, group, lead flag, join time",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"working_group_members.person_id"},
			Triggers:       []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:        []privacy.Action{privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectPerson,
		},
		{
			ID: WorkingGroupTasks, Owner: WorkingGroups, Name: "Working group tickets, to-dos, notes, status and machine maintenance",
			Description:    "Tickets people wrote for a group, who has the same problem, to-dos of the group or the whole makerspace, the comments on both, pinboard notes, who set the status of a machine or place, and who plans, carries out and records the maintenance of machines.",
			Contains:       "Authors, assignees, followers, subjects, descriptions, titles, comments, pinboard notes, status notes, who changed a status, maintenance tasks with their notes and who did them, and who read the hours of a machine",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"working_group_tickets.author_person_id", "working_group_tickets.assignee_person_id",
				"working_group_tickets.subject", "working_group_tickets.body",
				"working_group_ticket_followers.person_id",
				"working_group_todos.assignee_person_id", "working_group_todos.created_by_person_id",
				"working_group_todos.title",
				"working_group_comments.author_person_id", "working_group_comments.text",
				"working_group_notes.author_person_id", "working_group_notes.text",
				"machines.condition_note", "machines.condition_changed_by",
				"working_group_places.status_note", "working_group_places.status_changed_by",
				"working_group_status_changes.note", "working_group_status_changes.changed_by_person_id",
				"machine_maintenance_plans.assignee_person_id", "machine_maintenance_plans.working_by_person_id",
				"machine_maintenance_plans.created_by_person_id", "machine_maintenance_plans.held_condition_note",
				"machine_maintenance_plans.task", "machine_maintenance_plans.steps", "machine_maintenance_plans.part",
				"machine_maintenance_records.done_by_person_id", "machine_maintenance_records.note",
				"machine_maintenance_records.task",
				"machine_hour_readings.read_by_person_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: WorkingGroupFinances, Owner: WorkingGroups, Name: "Working group purchases and receipts",
			Description:    "What members asked their group to buy, the offers and receipts they handed in, the forms for the HTU with the account the money goes to, collective orders with their invoices and costs booked against a group's budget. An account number and the signed copy that shows it are deleted as soon as the money has arrived.",
			Contains:       "Requesters, item texts, shop links, offers, receipts and invoices (files that may show names or addresses), shop names and booking texts, account numbers of open forms, names in signatures",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"working_group_purchases.requester_person_id", "working_group_purchases.item", "working_group_purchases.link",
				"working_group_purchases.decline_reason", "working_group_purchases.attachment_file_id",
				"working_group_purchases.receipt_file_id", "working_group_purchase_orders.shop",
				"working_group_purchase_orders.invoice_file_id", "working_group_bookings.text",
				"working_group_income.created_by_person_id", "working_group_income.note",
				"working_group_projects.requester_person_id", "working_group_projects.title", "working_group_projects.goal",
				"working_group_projects.completion_report", "working_group_projects.awareness_file_id",
				"working_group_project_items.text", "working_group_project_items.link", "working_group_project_items.note",
				"working_group_project_offers.shop", "working_group_project_offers.file_id",
				"working_group_project_history.actor_person_id", "working_group_project_history.reason",
				"working_group_forms.created_by_person_id", "working_group_forms.sent_by_person_id", "working_group_forms.payee_person_id",
				"working_group_forms.title", "working_group_forms.payee_name", "working_group_forms.iban", "working_group_forms.signatures",
				"working_group_forms.signed_file_id", "working_group_forms.answer_reason",
				"working_group_form_invoices.text", "working_group_form_invoices.file_id",
				"working_group_finance_rules.request_responsible_person_id", "working_group_finance_rules.request_place",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: LabRulesConfirmations, Owner: Laborordnung, Name: "Lab Rules confirmations",
			Description:    "Who confirmed which Lab Rules version, when and how; for older paper confirmations also the document reference, signed date and archive note.",
			Contains:       "Confirmed version, time and method; physical document reference, signed date, archive note",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"laborordnung_confirmations.person_id", "laborordnung_confirmations.physical_document_reference",
				"laborordnung_confirmations.signed_date", "laborordnung_confirmations.archive_note",
			},
			Triggers: []privacy.Trigger{privacy.TriggerAccountClosedAt, privacy.TriggerLegalPeriodEnd},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: AuditEvents, Owner: Platform, Name: "Audit events",
			Description:    "Who did what when, as identifiers and changed field names only.",
			Contains:       "Actor, action, affected record, changed field names, timestamp",
			ErasureOutcome: privacy.ErasureRetainedLegal,
			Fields:         []string{"audit_events.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionDelete, privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectAccount,
			Legacy: &privacy.LegacyDefault{
				Trigger: privacy.TriggerCreatedAt, Period: 365 * day, Action: privacy.ActionDelete,
				Source: "AUDIT_RETENTION", ZeroDisables: true,
			},
		},
		{
			ID: OrdersFinancialRecords, Owner: Orders, Name: "Financial records",
			Description: "Orders, their customer snapshots, payments, cash movements, counts of the cash register and " +
				"invoice requests with recipient and service details.",
			Contains:       "Orders, customer snapshots, payments, cash movements and counts, invoice request recipients",
			ErasureOutcome: privacy.ErasureRetainedLegal,
			Fields: []string{
				"orders.customer_person_id", "order_customer_snapshots.display_name", "order_items.description",
				"order_items.machine_job_snapshot", "order_adjustments.reason", "payments.reason", "payments.external_reference",
				"cash_movements.reason", "cash_movements.note", "cash_movements.recorded_by_person_id",
				"cash_counts.note", "cash_counts.recorded_by_person_id",
				"external_invoice_request_details.*", "external_invoice_request_events.reason",
				"external_invoice_request_events.external_reference",
			},
			Triggers: []privacy.Trigger{privacy.TriggerLegalPeriodEnd},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
			RetentionNote: "Immutable by database triggers; person links detach on deletion, text snapshots stay until a " +
				"reviewed legal retention period ends.",
		},
		{
			ID: OrdersIdempotency, Owner: Orders, Name: "Idempotency evidence",
			Description:    "Operation keys and request fingerprints that make financial commands safe to retry.",
			Contains:       "Operation keys and request fingerprints of financial commands",
			ErasureOutcome: privacy.ErasureRetainedLegal,
			Fields:         []string{"order_operations.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionDelete, privacy.ActionRetainWithReview},
			Subject:        privacy.SubjectAccount,
		},
		{
			ID: OrganizationContacts, Owner: Machines, Name: "Organization contacts",
			Description:    "Contact and address details of billing organizations and their associated people.",
			Contains:       "Contact name and e-mail, address of billing organizations, member links",
			ErasureOutcome: privacy.ErasureErased,
			Fields: []string{
				"organizations.contact_name", "organizations.contact_email", "organizations.address_line",
				"organizations.postal_code", "organizations.locality", "organization_members.person_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerLastUsedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
		},
		{
			ID: MachineJobs, Owner: Machines, Name: "Machine jobs and runs",
			Description:    "Customer and operator links, job titles and notes, and file names of recorded runs.",
			Contains:       "Customer and operator links, job titles and notes, run file names",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"machine_jobs.customer_person_id", "machine_jobs.operator_person_id", "machine_jobs.title",
				"machine_jobs.notes", "machine_jobs.price_adjustment_reason", "machine_runs.file_name", "machine_runs.vendor_job_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:  []privacy.Action{privacy.ActionRedact, privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectPerson,
			RetentionNote: "Jobs with recorded material consumption cannot be hard-deleted; free text can be redacted and " +
				"person links detach on deletion.",
		},
		{
			ID: InventoryNotes, Owner: Machines, Name: "Inventory ledger notes",
			Description: "Supplier, purchase reference and notes on inventory transactions.",
			Contains:    "Supplier, purchase reference, notes on stock transactions",
			Fields:      []string{"inventory_transactions.note", "inventory_transactions.supplier", "inventory_transactions.purchase_reference"},
			Triggers:    []privacy.Trigger{privacy.TriggerLegalPeriodEnd},
			Actions:     []privacy.Action{privacy.ActionRetainWithReview},
			Subject:     privacy.SubjectNone,
		},
		{
			ID: PrintArtifacts, Owner: Machines, Name: "Print files and previews",
			Description:   "3MF files with their embedded metadata and the preview images generated from them. Staff and the job's recipient (on the print page) can download them.",
			Contains:      "3MF files with embedded metadata, generated previews",
			Fields:        []string{"print_artifacts.*", "print_artifact_previews.*"},
			Triggers:      []privacy.Trigger{privacy.TriggerCreatedAt, privacy.TriggerCompletedAt},
			Actions:       []privacy.Action{privacy.ActionDelete, privacy.ActionRetainWithReview},
			Subject:       privacy.SubjectNone,
			RetentionNote: "Kept until their run is deleted unless the recording settings set a period (artifactRetentionDays).",
			Legacy: &privacy.LegacyDefault{
				Trigger: privacy.TriggerCreatedAt, Period: 0, Action: privacy.ActionDelete,
				Source: "run_recording_settings.artifact_retention_days", ZeroDisables: true,
			},
		},
		{
			ID: PrinterTelemetry, Owner: Machines, Name: "Printer telemetry",
			Description: "Printer events, live status snapshots, error context and connector activity.",
			Contains:    "Printer events, live status snapshots, error context, connector activity",
			Fields:      []string{"printer_events.*", "printer_live_statuses.*", "printer_error_occurrences.*", "printer_connector_activity.*"},
			Triggers:    []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:     []privacy.Action{privacy.ActionDelete},
			Subject:     privacy.SubjectNone,
			Legacy:      &privacy.LegacyDefault{Trigger: privacy.TriggerCreatedAt, Period: 30 * day, Action: privacy.ActionDelete, Source: "lazy prune of connector activity (code)"},
		},
		{
			ID: RunTimelapses, Owner: Machines, Name: "Run timelapses",
			Description: "Timelapse videos of recorded runs; the camera may show people at the printer. Staff and the job's recipient (on the print page) can view them.",
			Contains:    "Timelapse videos of recorded runs",
			Fields:      []string{"machine_run_timelapses.*"},
			Triggers:    []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:     []privacy.Action{privacy.ActionDelete},
			Subject:     privacy.SubjectNone,
			Legacy: &privacy.LegacyDefault{
				Trigger: privacy.TriggerCreatedAt, Period: 90 * day, Action: privacy.ActionDelete,
				Source: "run_recording_settings.timelapse_retention_days", ZeroDisables: true,
			},
		},
		{
			ID: InboxNotifications, Owner: Platform, Name: "In-app notifications",
			Description:    "Notification titles, bodies and who received and read them.",
			Contains:       "Notification titles and bodies, who received and read them",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"inbox_notifications.*", "inbox_recipients.*", "notification_mail_outbox.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectAccount,
			Legacy:         &privacy.LegacyDefault{Trigger: privacy.TriggerCreatedAt, Period: 90 * day, Action: privacy.ActionDelete, Source: "lazy sweep on read (code)", Automatic: true},
		},
		{
			ID: PushDevices, Owner: Platform, Name: "Push notification devices",
			Description:    "Browsers a person turned push notifications on in: the address and keys the browser's push service gave out, the browser and system name, and messages waiting to be sent.",
			Contains:       "Push service addresses and keys, browser and system names, titles and bodies of waiting messages, per account",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"push_subscriptions.*", "push_outbox.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerLastUsedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectAccount,
			Legacy: &privacy.LegacyDefault{
				Trigger: privacy.TriggerLastUsedAt, Period: 180 * day, Action: privacy.ActionDelete,
				Source: "push notifications (code)", Automatic: true,
			},
		},
		{
			ID: GuideProgress, Owner: Platform, Name: "Guided tour progress",
			Description:   "Which in-app guided tours an account has completed or dismissed.",
			Contains:      "Guide identifiers with their status and the time of the last change, per account",
			Fields:        []string{"account_guide_progress.*"},
			Triggers:      []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:       []privacy.Action{privacy.ActionDelete},
			Subject:       privacy.SubjectNone,
			RetentionNote: "Rows are deleted with the account; a person can also reset them at any time.",
		},
		{
			ID: AccountPreferences, Owner: Platform, Name: "Interface preferences",
			Description:   "Small interface choices stored per account, such as the open-day list or calendar view.",
			Contains:      "Preference keys with their value and the time of the last change, per account",
			Fields:        []string{"account_preferences.*"},
			Triggers:      []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:       []privacy.Action{privacy.ActionDelete},
			Subject:       privacy.SubjectNone,
			RetentionNote: "Rows are deleted with the account.",
		},
		{
			ID: CalendarFeeds, Owner: Platform, Name: "Calendar subscriptions",
			Description:    "A person's private calendar link: only the digest of its secret, when it was created and when a calendar last read it.",
			Contains:       "The digest of the link's secret token, the creation time and the hour of the last read, per person",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"calendar_feeds.token_digest", "calendar_feeds.person_id"},
			Triggers:       []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectPerson,
			RetentionNote: "The row is deleted with the person; a person can also revoke it at any time. The link's content " +
				"is read from live open-day and event data and is never stored.",
		},
		{
			ID: NotificationConsents, Owner: Platform, Name: "Notification consents",
			Description:    "A person's answers to the notification categories that need consent.",
			Contains:       "The answer (yes or no) to each consent category, the version of its text, and the time and place of the answer, per person",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"notification_consents.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerAccountClosedAt, privacy.TriggerEndedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectPerson,
			Legacy:         &privacy.LegacyDefault{Trigger: privacy.TriggerEndedAt, Period: 3 * 365 * day, Action: privacy.ActionDelete, Source: "withdrawn consents (code)", Automatic: true},
			RetentionNote: "Rows are deleted with the person. A consent that was withdrawn stays as proof of the withdrawal " +
				"and is deleted three years after the withdrawal (the trigger \"ended\" is the time of the withdrawal); " +
				"a decline that was never granted has no end and stays while the person exists.",
		},
		{
			ID: NotificationRules, Owner: Platform, Name: "Personal notification rules",
			Description:    "An account's own notification subscriptions and its channel choice for each central rule.",
			Contains:       "The account's personal rules (name and conditions) and which channels it switched on or off per central rule",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"notification_rules.owner_account_id", "notification_rule_preferences.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectAccount,
			RetentionNote:  "Rows are deleted with the account; a person can also delete their rules and choices at any time.",
		},
		{
			ID: NotificationDeliveries, Owner: Platform, Name: "Notification delivery log",
			Description:    "Which rule fired, who it was delivered to over which channel, and what became of each delivery.",
			Contains:       "Firing time, rule name, a short summary, and per recipient the channel and outcome",
			ErasureOutcome: privacy.ErasureErased,
			Fields:         []string{"notification_firings.*", "notification_firing_recipients.*", "notification_pending_actions.*", "notification_presence_waits.*", "kiosk_rule_notices.*", "signage_rule_notices.*"},
			Triggers:       []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:        []privacy.Action{privacy.ActionDelete},
			Subject:        privacy.SubjectPerson,
			Legacy:         &privacy.LegacyDefault{Trigger: privacy.TriggerCreatedAt, Period: 90 * day, Action: privacy.ActionDelete, Source: "notification delivery log (code)"},
		},
		{
			ID: SignageAnnouncements, Owner: Signage, Name: "Announcements",
			Description: "Announcement texts for the website, the displays, the entrance tablets and the app, with the roles the app shows them to.",
			Contains:    "Announcement texts and the roles they are for",
			Fields: []string{
				"announcements.*", "announcement_roles.*", "announcement_displays.*", "signage_announcements.*", "signage_announcement_values.*",
			},
			Triggers: []privacy.Trigger{privacy.TriggerEndedAt},
			Actions:  []privacy.Action{privacy.ActionDelete},
			Subject:  privacy.SubjectNone,
			Legacy:   &privacy.LegacyDefault{Trigger: privacy.TriggerEndedAt, Period: 30 * day, Action: privacy.ActionDelete, Source: "lazy sweep on read (code)", Automatic: true},
		},
		{
			ID: DeviceCredentials, Owner: Platform, Name: "Device and service credentials",
			Description: "Token digests of managed devices, printer connectors and signage displays, kiosk staff PIN hashes and the token digests of unlocked kiosk staff areas.",
			Contains:    "Token digests of kiosks, printer connectors and signage displays, kiosk staff PIN hashes",
			Fields: []string{
				"managed_devices.token_digest", "kiosk_staff_unlocks.*", "printer_connector_credentials.*", "printer_connector_enrollments.*",
				"signage_pairing_requests.*", "signage_display_states.*",
			},
			Triggers: []privacy.Trigger{privacy.TriggerExpiredAt},
			Actions:  []privacy.Action{privacy.ActionDelete},
			Subject:  privacy.SubjectNone,
		},
		{
			ID: ActorReferences, Owner: Platform, Name: "Actor references",
			Description:    "Columns that name the account which created or changed a record; they become NULL when the account is deleted.",
			Contains:       "Which account created or changed a record",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"privacy_settings.updated_by_account_id", "privacy_policy_versions.created_by_account_id",
				"privacy_policy_versions.approved_by_account_id", "privacy_policy_versions.activated_by_account_id",
				"privacy_retention_holds.created_by_account_id", "privacy_retention_holds.released_by_account_id",
				"privacy_retention_runs.actor_account_id", "privacy_processing_activities.updated_by_account_id",
				"privacy_subject_requests.identity_verified_by_account_id", "privacy_subject_requests.approved_by_account_id",
				"privacy_subject_requests.executed_by_account_id", "privacy_subject_requests.created_by_account_id",
				"privacy_subject_request_steps.actor_account_id", "pdf_template_versions.created_by_account_id",
				"media_items.created_by_account_id",
				"pdf_template_versions.published_by_account_id", "pdf_template_assets.created_by_account_id",
				"room_access_entries.recorded_by_account_id",
			},
			Triggers: []privacy.Trigger{privacy.TriggerAccountClosedAt},
			Actions:  []privacy.Action{privacy.ActionUnlink},
			Subject:  privacy.SubjectAccount,
		},
		{
			ID: FileBlobs, Owner: Platform, Name: "Stored files",
			Description:   "File rows with the original file names clients supplied, and the private objects behind them.",
			Contains:      "Original file names, uploader, queued deletions",
			Fields:        []string{"files.original_filename", "files.created_by_account_id", "file_blob_deletions.*"},
			Triggers:      []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:       []privacy.Action{privacy.ActionDelete},
			Subject:       privacy.SubjectNone,
			RetentionNote: "Files are deleted with the record that references them; queued blob deletions are drained by the scheduler.",
		},
		{
			ID: PrivacyRecords, Owner: Platform, Name: "Privacy registry records",
			Description:    "Retention holds naming a person, retention runs and data-subject requests of the privacy registry itself.",
			Contains:       "Holds naming a person, run results, data-subject requests and exports",
			ErasureOutcome: privacy.ErasureUnlinked,
			Fields: []string{
				"privacy_retention_holds.subject_person_id", "privacy_retention_holds.reason", "privacy_retention_run_items.*",
				"privacy_subject_requests.subject_person_id", "privacy_subject_requests.reference", "privacy_subject_requests.notes",
				"privacy_subject_requests.rejection_reason", "privacy_subject_requests.assessment", "privacy_subject_requests.result",
				"privacy_subject_requests.export_file_id", "privacy_subject_request_steps.note",
			},
			Triggers:      []privacy.Trigger{privacy.TriggerCompletedAt},
			Actions:       []privacy.Action{privacy.ActionRetainWithReview, privacy.ActionDelete},
			Subject:       privacy.SubjectPerson,
			RetentionNote: "Runs and released holds are evidence of what retention did; keep them as long as the audit log. Deletion removes closed data-subject requests and their export archives.",
		},
		{
			ID: ConfigurationContacts, Owner: Platform, Name: "Configured contact addresses",
			Description: "Sender, recipient and reply-to addresses in email and invoicing settings.",
			Contains:    "Sender, recipient and reply-to addresses in mail and invoicing settings",
			Fields: []string{
				"mail_configuration.from_address", "mail_configuration.smtp_username", "wiref_delivery_settings.recipient_email",
				"wiref_delivery_settings.cc_emails", "wiref_delivery_settings.reply_to_email",
			},
			Triggers: []privacy.Trigger{privacy.TriggerLastUsedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectNone,
		},
		{
			ID: ConfigurationPDF, Owner: Platform, Name: "PDF template content",
			Description: "Template documents of the wiRef, cashbook and receipt PDFs with their archived versions, and the images and graphics uploaded for them.",
			Contains:    "Template texts and layout, uploaded images and graphics, their file names",
			Fields: []string{
				"pdf_template_versions.document", "pdf_template_assets.data", "pdf_template_assets.file_name",
			},
			Triggers: []privacy.Trigger{privacy.TriggerCreatedAt},
			Actions:  []privacy.Action{privacy.ActionRetainWithReview},
			Subject:  privacy.SubjectNone,
			RetentionNote: "Archived versions and unused images are kept until an administrator deletes them (an image only while no " +
				"draft or published template uses it); there is no automatic deletion. Image metadata is stripped at upload.",
		},
	}
}
