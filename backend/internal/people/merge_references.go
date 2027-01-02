package people

// MergeReference is a foreign-key column that references people(id) or accounts(id) and how a merge treats it.
// TestPeopleMergeHandlesEveryReference compares this list with the database, so a migration that adds such a
// column fails until the merge handles it here and in merge_execute.go.
type MergeReference struct {
	Table, Column, Referenced string
	Rule                      string
}

const (
	ruleMoved         = "moved to the target"
	ruleDeduplicated  = "moved to the target; duplicates resolved as documented"
	ruleConflict      = "moved to the target; more than one blocks the merge"
	ruleActor         = "re-pointed to the surviving account"
	ruleSecondFactor  = "moved to the surviving account"
	ruleTransient     = "deleted for every merged account"
	ruleSessions      = "revoked for every merged account; deleted with the source account"
	ruleSCIM          = "a SCIM-managed source blocks the merge; the target's mapping stays"
	ruleAttached      = "the first source account becomes the target's account when the target has none"
	ruleUnionedRoles  = "roles united on the target; only the highest membership stays"
	ruleKeptIdentity  = "the chosen login email's identity moves to the surviving account; others are deleted"
	ruleSourceFeed    = "deleted with the source person; the target keeps its own calendar link"
	ruleInboxMoved    = "moved to the surviving account; duplicate deliveries dropped"
	ruleGuideProgress = "deleted with the source account; the surviving account keeps its own progress"
	rulePreferences   = "deleted with the source account; the surviving account keeps its own preferences"
	rulePushDevices   = "deleted with the source account; the surviving account keeps its own devices"
	ruleKioskStaffPIN = "deleted with the source account; the surviving account keeps its own kiosk staff PIN"
	ruleAuditRepoint  = "re-pointed to the surviving account (resource IDs of the merged person/account too)"
	ruleNotifyPerson  = "deleted with the source person; the target keeps its own answers and the 90-day delivery log is not merged"
	ruleNotifyAccount = "deleted with the source account; the surviving account keeps its own rules and channel choices"
	ruleAskCooldown   = "deleted with the source person; the target keeps its own ask times"
	ruleWorkingGroups = "moved to the target; where both were members the target stays and takes over a lead role"
	ruleWorkingTasks  = "moved to the target; follows the target already had or that would follow its own ticket are dropped"
	ruleSurveyPreserv = "moved to the target; anonymous responses never carry a person"
)

// MergeReferences lists every handled reference column.
var MergeReferences = []MergeReference{
	{"accounts", "person_id", "people", ruleAttached},
	{"calendar_feeds", "person_id", "people", ruleSourceFeed},
	{"cash_counts", "recorded_by_person_id", "people", ruleMoved},
	{"cash_movements", "recorded_by_person_id", "people", ruleMoved},
	{"event_attendees", "person_id", "people", ruleDeduplicated},
	{"event_invitations", "person_id", "people", ruleDeduplicated},
	{"event_shift_assignments", "person_id", "people", ruleDeduplicated},
	{"event_tasks", "assignee_person_id", "people", ruleMoved},
	{"events", "owner_person_id", "people", ruleMoved},
	{"external_invoice_request_details", "contact_person_id", "people", ruleMoved},
	{"external_invoice_request_details", "recipient_person_id", "people", ruleMoved},
	{"laborordnung_confirmations", "person_id", "people", ruleDeduplicated},
	{"kiosk_rule_notices", "person_id", "people", ruleNotifyPerson},
	{"machine_jobs", "customer_person_id", "people", ruleMoved},
	{"machine_jobs", "operator_person_id", "people", ruleMoved},
	{"machine_hour_readings", "read_by_person_id", "people", ruleMoved},
	{"machine_maintenance_plans", "assignee_person_id", "people", ruleMoved},
	{"machine_maintenance_plans", "created_by_person_id", "people", ruleMoved},
	{"machine_maintenance_plans", "working_by_person_id", "people", ruleMoved},
	{"machine_maintenance_records", "done_by_person_id", "people", ruleMoved},
	{"machines", "condition_changed_by", "people", ruleMoved},
	{"working_group_status_changes", "changed_by_person_id", "people", ruleMoved},
	{"open_day_assignments", "person_id", "people", ruleDeduplicated},
	{"orders", "customer_person_id", "people", ruleMoved},
	{"organization_members", "person_id", "people", ruleDeduplicated},
	{"notification_consents", "person_id", "people", ruleNotifyPerson},
	{"notification_firing_recipients", "person_id", "people", ruleNotifyPerson},
	{"notification_presence_waits", "person_id", "people", ruleNotifyPerson},
	{"person_roles", "person_id", "people", ruleUnionedRoles},
	{"room_access_entries", "person_id", "people", ruleMoved},
	{"scim_users", "person_id", "people", ruleSCIM},
	{"staffing_excusals", "person_id", "people", ruleDeduplicated},
	{"survey_ask_cooldowns", "person_id", "people", ruleAskCooldown},
	{"survey_invitations", "person_id", "people", ruleMoved},
	{"survey_offers", "person_id", "people", ruleMoved},
	{"survey_responses", "identified_person_id", "people", ruleSurveyPreserv},
	{"training_records", "person_id", "people", ruleDeduplicated},
	{"visits", "person_id", "people", ruleConflict},
	{"working_group_comments", "author_person_id", "people", ruleWorkingTasks},
	{"working_group_members", "person_id", "people", ruleWorkingGroups},
	{"working_group_notes", "author_person_id", "people", ruleWorkingTasks},
	{"working_group_places", "status_changed_by", "people", ruleWorkingTasks},
	{"working_group_finance_rules", "request_responsible_person_id", "people", ruleWorkingTasks},
	{"working_group_forms", "created_by_person_id", "people", ruleWorkingTasks},
	{"working_group_forms", "payee_person_id", "people", ruleWorkingTasks},
	{"working_group_forms", "sent_by_person_id", "people", ruleWorkingTasks},
	{"working_group_project_history", "actor_person_id", "people", ruleWorkingTasks},
	{"working_group_income", "created_by_person_id", "people", ruleWorkingTasks},
	{"working_group_projects", "requester_person_id", "people", ruleWorkingTasks},
	{"working_group_purchases", "requester_person_id", "people", ruleWorkingTasks},
	{"working_group_ticket_followers", "person_id", "people", ruleWorkingTasks},
	{"working_group_tickets", "assignee_person_id", "people", ruleWorkingTasks},
	{"working_group_tickets", "author_person_id", "people", ruleWorkingTasks},
	{"working_group_todos", "assignee_person_id", "people", ruleWorkingTasks},
	{"working_group_todos", "created_by_person_id", "people", ruleWorkingTasks},

	{"audit_events", "actor_account_id", "accounts", ruleAuditRepoint},
	{"auth_challenges", "account_id", "accounts", ruleTransient},
	{"auth_challenges", "created_by_account_id", "accounts", ruleActor},
	{"auth_identities", "account_id", "accounts", ruleKeptIdentity},
	{"branding_asset_overrides", "updated_by_account_id", "accounts", ruleActor},
	{"branding_configuration", "updated_by_account_id", "accounts", ruleActor},
	{"email_code_failures", "account_id", "accounts", ruleTransient},
	{"event_attendees", "cancelled_by_account_id", "accounts", ruleActor},
	{"event_attendees", "created_by_account_id", "accounts", ruleActor},
	{"event_invitations", "invited_by_account_id", "accounts", ruleActor},
	{"event_shift_assignments", "cancelled_by_account_id", "accounts", ruleActor},
	{"event_shift_assignments", "conflict_overridden_by_account_id", "accounts", ruleActor},
	{"event_shift_assignments", "created_by_account_id", "accounts", ruleActor},
	{"event_tasks", "completed_by_account_id", "accounts", ruleActor},
	{"event_tasks", "created_by_account_id", "accounts", ruleActor},
	{"events", "created_by_account_id", "accounts", ruleActor},
	{"external_invoice_request_events", "actor_account_id", "accounts", ruleActor},
	{"files", "created_by_account_id", "accounts", ruleActor},
	{"inbox_notifications", "created_by_account_id", "accounts", ruleActor},
	{"account_guide_progress", "account_id", "accounts", ruleGuideProgress},
	{"account_preferences", "account_id", "accounts", rulePreferences},
	{"push_subscriptions", "account_id", "accounts", rulePushDevices},
	{"kiosk_staff_pins", "account_id", "accounts", ruleKioskStaffPIN},
	{"account_device_presence", "account_id", "accounts", ruleTransient},
	{"account_presence", "account_id", "accounts", ruleTransient},
	{"inbox_recipients", "account_id", "accounts", ruleInboxMoved},
	{"filament_spools", "retired_by", "accounts", ruleActor},
	{"inventory_transactions", "actor_account_id", "accounts", ruleActor},
	{"inventory_transactions", "deleted_by", "accounts", ruleActor},
	{"laborordnung_confirmations", "confirmed_by_account_id", "accounts", ruleActor},
	{"laborordnung_versions", "created_by_account_id", "accounts", ruleActor},
	{"pdf_template_assets", "created_by_account_id", "accounts", ruleActor},
	{"pdf_template_versions", "created_by_account_id", "accounts", ruleActor},
	{"pdf_template_versions", "published_by_account_id", "accounts", ruleActor},
	{"machine_job_pricing_snapshots", "captured_by_account_id", "accounts", ruleActor},
	{"machine_jobs", "deleted_by", "accounts", ruleActor},
	{"machine_jobs", "price_adjusted_by_account_id", "accounts", ruleActor},
	{"machine_runs", "deleted_by", "accounts", ruleActor},
	{"materials", "deleted_by", "accounts", ruleActor},
	{"mail_configuration", "updated_by_account_id", "accounts", ruleActor},
	{"mfa_recovery_codes", "account_id", "accounts", ruleSecondFactor},
	{"mfa_totp_credentials", "account_id", "accounts", ruleSecondFactor},
	{"notification_rule_preferences", "account_id", "accounts", ruleNotifyAccount},
	{"notification_rules", "owner_account_id", "accounts", ruleNotifyAccount},
	{"oidc_flows", "account_id", "accounts", ruleTransient},
	{"open_day_assignments", "created_by_account_id", "accounts", ruleActor},
	{"order_adjustments", "actor_account_id", "accounts", ruleActor},
	{"order_items", "created_by_account_id", "accounts", ruleActor},
	{"order_items", "removed_by_account_id", "accounts", ruleActor},
	{"order_operations", "actor_account_id", "accounts", ruleActor},
	{"orders", "created_by_account_id", "accounts", ruleActor},
	{"organization_invoicing_requirements", "updated_by_account_id", "accounts", ruleActor},
	{"organization_pricing_group_assignments", "assigned_by_account_id", "accounts", ruleActor},
	{"password_reset_tokens", "account_id", "accounts", ruleTransient},
	{"password_reset_tokens", "created_by_account_id", "accounts", ruleActor},
	{"payment_allocations", "actor_account_id", "accounts", ruleActor},
	{"payments", "actor_account_id", "accounts", ruleActor},
	{"pending_logins", "account_id", "accounts", ruleTransient},
	{"person_roles", "assigned_by_account_id", "accounts", ruleActor},
	{"privacy_policy_versions", "activated_by_account_id", "accounts", ruleActor},
	{"privacy_policy_versions", "approved_by_account_id", "accounts", ruleActor},
	{"privacy_policy_versions", "created_by_account_id", "accounts", ruleActor},
	{"privacy_retention_holds", "created_by_account_id", "accounts", ruleActor},
	{"privacy_retention_holds", "released_by_account_id", "accounts", ruleActor},
	{"privacy_retention_holds", "subject_person_id", "people", ruleMoved},
	{"privacy_subject_requests", "subject_person_id", "people", ruleMoved},
	{"privacy_retention_runs", "actor_account_id", "accounts", ruleActor},
	{"privacy_processing_activities", "updated_by_account_id", "accounts", ruleActor},
	{"privacy_settings", "updated_by_account_id", "accounts", ruleActor},
	{"privacy_subject_request_steps", "actor_account_id", "accounts", ruleActor},
	{"privacy_subject_requests", "approved_by_account_id", "accounts", ruleActor},
	{"privacy_subject_requests", "created_by_account_id", "accounts", ruleActor},
	{"privacy_subject_requests", "executed_by_account_id", "accounts", ruleActor},
	{"privacy_subject_requests", "identity_verified_by_account_id", "accounts", ruleActor},
	{"printer_connector_enrollments", "created_by_account_id", "accounts", ruleActor},
	{"printer_connectors", "events_cleared_by", "accounts", ruleActor},
	{"printer_error_occurrences", "cleared_by_account_id", "accounts", ruleActor},
	{"printer_discovery_requests", "requested_by_account_id", "accounts", ruleActor},
	{"printer_spool_assignments", "mounted_by_account_id", "accounts", ruleActor},
	{"printer_spool_assignments", "unmounted_by_account_id", "accounts", ruleActor},
	{"organization_kind_pricing_groups", "updated_by_account_id", "accounts", ruleActor},
	{"role_pricing_groups", "updated_by_account_id", "accounts", ruleActor},
	{"scim_connector_tokens", "created_by_account_id", "accounts", ruleActor},
	{"scim_users", "account_id", "accounts", ruleSCIM},
	{"second_factor_throttles", "account_id", "accounts", ruleTransient},
	{"sessions", "account_id", "accounts", ruleSessions},
	{"signage_announcements", "created_by_account_id", "accounts", ruleActor},
	{"media_items", "created_by_account_id", "accounts", ruleActor},
	{"signage_publications", "published_by_account_id", "accounts", ruleActor},
	{"room_access_entries", "recorded_by_account_id", "accounts", ruleActor},
	{"staffing_excusals", "created_by_account_id", "accounts", ruleActor},
	{"staffing_rules", "updated_by_account_id", "accounts", ruleActor},
	{"training_records", "recorded_by_account_id", "accounts", ruleActor},
	{"visitor_enrollment_configuration", "updated_by_account_id", "accounts", ruleActor},
	{"visits", "checked_in_by_account_id", "accounts", ruleActor},
	{"visits", "checked_out_by_account_id", "accounts", ruleActor},
	{"webauthn_challenges", "account_id", "accounts", ruleTransient},
	{"webauthn_credentials", "account_id", "accounts", ruleSecondFactor},
	{"wiref_delivery_settings", "updated_by_account_id", "accounts", ruleActor},
}
