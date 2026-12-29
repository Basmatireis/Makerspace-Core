-- name: CreateConnector :one
INSERT INTO printer_connectors (id, name, location_label)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.narg(location_label)) RETURNING *;

-- name: ListConnectors :many
SELECT * FROM printer_connectors ORDER BY lower(name), id;

-- name: GetConnector :one
SELECT * FROM printer_connectors WHERE id=sqlc.arg(id);

-- name: GetConnectorForUpdate :one
SELECT * FROM printer_connectors WHERE id=sqlc.arg(id) FOR UPDATE;

-- name: UpdateConnector :one
UPDATE printer_connectors SET name=sqlc.arg(name), location_label=sqlc.narg(location_label),
    configuration_revision=configuration_revision + CASE WHEN lifecycle <> sqlc.arg(lifecycle) THEN 1 ELSE 0 END,
    lifecycle=sqlc.arg(lifecycle), disabled_at=sqlc.narg(disabled_at), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version) RETURNING *;

-- name: RevokeOpenEnrollments :exec
UPDATE printer_connector_enrollments SET revoked_at=COALESCE(revoked_at, now())
WHERE connector_id=sqlc.arg(connector_id) AND consumed_at IS NULL AND revoked_at IS NULL;

-- name: CreateEnrollment :one
INSERT INTO printer_connector_enrollments (id, connector_id, token_digest, expires_at, created_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(connector_id), sqlc.arg(token_digest), sqlc.arg(expires_at), sqlc.narg(created_by_account_id)) RETURNING *;

-- name: GetEnrollmentByDigestForUpdate :one
SELECT * FROM printer_connector_enrollments WHERE token_digest=sqlc.arg(token_digest) FOR UPDATE;

-- name: CreateCredential :one
INSERT INTO printer_connector_credentials (id, connector_id, token_digest, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(connector_id), sqlc.arg(token_digest), sqlc.arg(expires_at)) RETURNING *;

-- name: BeginCredentialRotation :exec
UPDATE printer_connector_credentials SET state='retiring', retire_after=now()+interval '24 hours'
WHERE connector_id=sqlc.arg(connector_id) AND state='current';

-- name: RevokeRetiringCredentials :exec
UPDATE printer_connector_credentials SET state='revoked', revoked_at=COALESCE(revoked_at, now())
WHERE connector_id=sqlc.arg(connector_id) AND state='retiring';

-- name: GetConnectorCredential :one
SELECT * FROM printer_connector_credentials WHERE id=sqlc.arg(id) AND connector_id=sqlc.arg(connector_id);

-- name: CreateRotatedCredential :one
INSERT INTO printer_connector_credentials (id, connector_id, token_digest, expires_at, state)
VALUES (sqlc.arg(id), sqlc.arg(connector_id), sqlc.arg(token_digest), sqlc.arg(expires_at), 'current') RETURNING *;

-- name: CompleteEnrollment :one
UPDATE printer_connector_enrollments
SET consumed_at=COALESCE(consumed_at, now()), credential_fingerprint=COALESCE(credential_fingerprint, sqlc.arg(credential_fingerprint)),
    accepted_credential_id=COALESCE(accepted_credential_id, sqlc.arg(credential_id))
WHERE id=sqlc.arg(id) RETURNING *;

-- name: ActivateConnector :one
UPDATE printer_connectors SET lifecycle='active', enrolled_at=COALESCE(enrolled_at, now()), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND lifecycle='pending' RETURNING *;

-- name: ReenrollConnector :one
UPDATE printer_connectors SET configuration_revision=configuration_revision+1, version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND lifecycle IN ('active','disabled') RETURNING *;

-- name: AuthenticateConnector :one
SELECT c.*, cr.id AS credential_id
FROM printer_connector_credentials cr JOIN printer_connectors c ON c.id=cr.connector_id
WHERE cr.token_digest=sqlc.arg(token_digest) AND cr.state IN ('current','retiring')
  AND cr.expires_at > now() AND (cr.retire_after IS NULL OR cr.retire_after > now())
  AND c.lifecycle IN ('active','disabled');

-- name: TouchCredential :exec
UPDATE printer_connector_credentials SET last_used_at=now()
WHERE id=sqlc.arg(id) AND (last_used_at IS NULL OR last_used_at < now()-interval '5 minutes');

-- name: RevokeConnectorCredentials :exec
UPDATE printer_connector_credentials SET state='revoked', revoked_at=COALESCE(revoked_at, now())
WHERE connector_id=sqlc.arg(connector_id) AND state <> 'revoked';

-- name: RevokeConnector :one
UPDATE printer_connectors SET lifecycle='revoked', revoked_at=now(), disabled_at=NULL,
    configuration_revision=configuration_revision+1, version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version) AND lifecycle <> 'revoked' RETURNING *;

-- name: EndConnectorAssignments :exec
UPDATE printer_connector_assignments SET ended_at=COALESCE(ended_at, now()), enabled=false, version=version+1, updated_at=now()
WHERE connector_id=sqlc.arg(connector_id) AND ended_at IS NULL;

-- name: CreateAssignment :one
INSERT INTO printer_connector_assignments (id, connector_id, machine_id, adapter_kind, adapter_schema_version, settings, encrypted_secrets, enabled, camera_streaming)
VALUES (sqlc.arg(id), sqlc.arg(connector_id), sqlc.arg(machine_id), sqlc.arg(adapter_kind), sqlc.arg(adapter_schema_version), sqlc.arg(settings), sqlc.narg(encrypted_secrets), sqlc.arg(enabled), sqlc.arg(camera_streaming)) RETURNING *;

-- name: GetAssignmentForUpdate :one
SELECT * FROM printer_connector_assignments
WHERE id=sqlc.arg(id) AND connector_id=sqlc.arg(connector_id) FOR UPDATE;

-- name: UpdateAssignment :one
UPDATE printer_connector_assignments SET adapter_kind=sqlc.arg(adapter_kind),
    adapter_schema_version=sqlc.arg(adapter_schema_version), settings=sqlc.arg(settings),
    encrypted_secrets=sqlc.narg(encrypted_secrets),
    enabled=CASE WHEN sqlc.arg(end_assignment)::boolean THEN false ELSE sqlc.arg(enabled) END,
    ended_at=CASE WHEN sqlc.arg(end_assignment)::boolean THEN now() ELSE ended_at END,
    -- The reported relay status belongs to the previous switch position: switching resets it.
    camera_health=CASE WHEN camera_streaming = (NOT sqlc.arg(end_assignment)::boolean AND sqlc.arg(camera_streaming)::boolean) THEN camera_health END,
    camera_viewers=CASE WHEN camera_streaming = (NOT sqlc.arg(end_assignment)::boolean AND sqlc.arg(camera_streaming)::boolean) THEN camera_viewers ELSE 0 END,
    camera_reported_at=CASE WHEN camera_streaming = (NOT sqlc.arg(end_assignment)::boolean AND sqlc.arg(camera_streaming)::boolean) THEN camera_reported_at END,
    camera_streaming=(NOT sqlc.arg(end_assignment)::boolean AND sqlc.arg(camera_streaming)::boolean),
    configuration_version=configuration_version+1, version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND connector_id=sqlc.arg(connector_id)
  AND version=sqlc.arg(expected_version) AND ended_at IS NULL
RETURNING *;

-- name: GetAssignment :one
SELECT a.*, m.name AS machine_name
FROM printer_connector_assignments a JOIN machines m ON m.id=a.machine_id
WHERE a.id=sqlc.arg(id) AND a.connector_id=sqlc.arg(connector_id);

-- name: ListActiveAssignments :many
SELECT a.*, p.enabled AS printer_enabled, m.name AS machine_name
FROM printer_connector_assignments a
JOIN printer_profiles p ON p.machine_id=a.machine_id
JOIN machines m ON m.id=a.machine_id
WHERE a.connector_id=sqlc.arg(connector_id) AND a.ended_at IS NULL
ORDER BY lower(m.name), a.id;

-- name: ListConnectorAssignments :many
SELECT a.*, m.name AS machine_name
FROM printer_connector_assignments a JOIN machines m ON m.id=a.machine_id
WHERE a.connector_id=sqlc.arg(connector_id)
ORDER BY a.ended_at NULLS FIRST, lower(m.name), a.id;

-- name: GetAssignmentForIngress :one
SELECT a.*, c.lifecycle AS connector_lifecycle
FROM printer_connector_assignments a JOIN printer_connectors c ON c.id=a.connector_id
WHERE a.id=sqlc.arg(id) AND a.connector_id=sqlc.arg(connector_id) FOR UPDATE OF a, c;

-- name: BumpConnectorConfiguration :one
UPDATE printer_connectors SET configuration_revision=configuration_revision+1, version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) RETURNING *;

-- name: RecordHeartbeat :one
UPDATE printer_connectors SET last_heartbeat_at=now(), software_version=sqlc.arg(software_version),
    protocol_version=sqlc.arg(protocol_version), applied_configuration_revision=sqlc.arg(applied_configuration_revision),
    health_state=sqlc.arg(health_state), health_summary=sqlc.narg(health_summary),
    pending_event_count=sqlc.arg(pending_event_count), quarantined_event_count=sqlc.arg(quarantined_event_count), updated_at=now()
WHERE id=sqlc.arg(id) AND lifecycle='active' RETURNING *;

-- name: UpdateAssignmentRuntime :exec
UPDATE printer_connector_assignments SET applied_configuration_version=sqlc.arg(applied_configuration_version),
    runtime_state=sqlc.arg(runtime_state), runtime_error_code=sqlc.narg(runtime_error_code), updated_at=now()
WHERE id=sqlc.arg(id) AND connector_id=sqlc.arg(connector_id) AND ended_at IS NULL;

-- name: UpdateAssignmentCamera :exec
-- Ephemeral relay status from the connector heartbeat: not audited, no configuration change.
UPDATE printer_connector_assignments SET camera_health=sqlc.arg(camera_health), camera_viewers=sqlc.arg(camera_viewers),
    camera_reported_at=now()
WHERE id=sqlc.arg(id) AND connector_id=sqlc.arg(connector_id) AND ended_at IS NULL AND camera_streaming;

-- name: NextPrintSequence :one
SELECT nextval('machine_run_display_sequence')::bigint;

-- name: InsertObservedRun :one
INSERT INTO machine_runs (id, display_id, source, assignment_id, machine_id, vendor_job_id, state, history_complete, first_observed_at, last_observed_at)
VALUES (sqlc.arg(id), sqlc.arg(display_id), 'recorded', sqlc.arg(assignment_id), sqlc.arg(machine_id), sqlc.narg(vendor_job_id), sqlc.arg(state), sqlc.arg(history_complete), sqlc.arg(observed_at), sqlc.arg(observed_at))
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: UpdateObservedRun :one
UPDATE machine_runs SET
    vendor_job_id=COALESCE(vendor_job_id, sqlc.narg(vendor_job_id)::text),
    state=CASE
        WHEN state IN ('finished','failed','cancelled') THEN state
        WHEN sqlc.arg(observed_at)::timestamptz >= last_observed_at THEN sqlc.arg(state)::text
        ELSE state
    END,
    history_complete=history_complete AND sqlc.arg(history_complete)::boolean,
    last_observed_at=GREATEST(last_observed_at, sqlc.arg(observed_at)::timestamptz),
    version=version + CASE
        WHEN sqlc.arg(observed_at)::timestamptz > last_observed_at THEN 1
        ELSE 0
    END,
    updated_at=CASE
        WHEN sqlc.arg(observed_at)::timestamptz > last_observed_at THEN now()
        ELSE updated_at
    END
WHERE id=sqlc.arg(id) AND assignment_id=sqlc.arg(assignment_id) AND machine_id=sqlc.arg(machine_id)
RETURNING *;

-- name: UpdateObservedRunFacts :exec
UPDATE machine_runs SET
    started_at=sqlc.narg(started_at)::timestamptz,
    ended_at=sqlc.narg(ended_at)::timestamptz,
    file_name=COALESCE(sqlc.narg(file_name)::text, file_name),
    progress_percent=COALESCE(sqlc.narg(progress_percent)::smallint, progress_percent),
    estimated_end_at=COALESCE(sqlc.narg(estimated_end_at)::timestamptz, estimated_end_at),
    plate_number=COALESCE(sqlc.narg(plate_number)::integer, plate_number)
WHERE id=sqlc.arg(id);

-- name: SetObservedRunReport :execrows
UPDATE machine_runs r SET reported_quantity_g=sqlc.arg(quantity_g), reported_quantity_basis=sqlc.arg(quantity_basis),
    reported_spool_id=sqlc.narg(spool_id), reported_event_id=sqlc.arg(event_id)
WHERE r.id=sqlc.arg(id) AND (r.reported_event_id IS NULL OR sqlc.arg(report_revision)::bigint >= COALESCE((SELECT e.report_revision FROM printer_events e WHERE e.id=r.reported_event_id), 0));

-- name: InsertReportedUsageItem :execrows
INSERT INTO machine_run_reported_usage_items (
    id, run_id, source_printer_event_id, report_revision, line_number,
    slicer_filament_id, extruder, input_unit_external_id, slot_external_id,
    planned_quantity_g, planned_length_mm, estimated_quantity_g, material_id, spool_id,
    method, calculation_version, quality, customer_assignment_id, unregistered_spool_id
) VALUES (
    sqlc.arg(id), sqlc.arg(run_id), sqlc.arg(source_printer_event_id), sqlc.arg(report_revision), sqlc.arg(line_number),
    sqlc.narg(slicer_filament_id), sqlc.narg(extruder), sqlc.narg(input_unit_external_id), sqlc.narg(slot_external_id),
    sqlc.narg(planned_quantity_g), sqlc.narg(planned_length_mm), sqlc.narg(estimated_quantity_g), sqlc.narg(material_id), sqlc.narg(spool_id),
    sqlc.arg(method), sqlc.arg(calculation_version), sqlc.arg(quality), sqlc.narg(customer_assignment_id),
    sqlc.narg(unregistered_spool_id)
) ON CONFLICT (run_id, report_revision, line_number) DO NOTHING;

-- name: InsertReportedUsageSegment :exec
INSERT INTO machine_run_reported_usage_segments (
    id, item_id, segment_index, input_unit_external_id, slot_external_id, started_at, start_layer,
    estimated_quantity_g, split, spool_id, customer_assignment_id, unregistered_spool_id
) VALUES (
    sqlc.arg(id), sqlc.arg(item_id), sqlc.arg(segment_index), sqlc.narg(input_unit_external_id), sqlc.narg(slot_external_id),
    sqlc.arg(started_at), sqlc.narg(start_layer), sqlc.narg(estimated_quantity_g), sqlc.narg(split), sqlc.narg(spool_id),
    sqlc.narg(customer_assignment_id), sqlc.narg(unregistered_spool_id)
);

-- name: UpsertPrinterErrorOccurrence :one
-- inserted is true when this is the first observation of a still open occurrence.
INSERT INTO printer_error_occurrences (
    id, machine_id, assignment_id, run_id, source_family, original_code, severity,
    first_observed_at, last_observed_at, context
) VALUES (
    sqlc.arg(id), sqlc.arg(machine_id), sqlc.arg(assignment_id), sqlc.narg(run_id),
    sqlc.arg(source_family), sqlc.arg(original_code), sqlc.narg(severity), sqlc.arg(observed_at), sqlc.arg(observed_at), sqlc.arg(context)
)
ON CONFLICT (assignment_id, source_family, original_code) WHERE resolved_at IS NULL
DO UPDATE SET last_observed_at=GREATEST(printer_error_occurrences.last_observed_at, EXCLUDED.last_observed_at),
              run_id=COALESCE(printer_error_occurrences.run_id, EXCLUDED.run_id),
              severity=COALESCE(EXCLUDED.severity, printer_error_occurrences.severity),
              context=EXCLUDED.context, updated_at=now()
RETURNING (xmax = 0)::boolean AS inserted;

-- name: ListPrinterErrorOccurrences :many
-- Open errors first (newest first), then errors resolved within the window, newest first.
SELECT o.id, o.source_family, o.original_code, o.severity, o.first_observed_at, o.last_observed_at, o.resolved_at, o.run_id,
       c.title AS catalog_title, c.description AS catalog_description, c.link AS catalog_link
FROM printer_error_occurrences o
LEFT JOIN printer_error_codes c ON c.source_family = o.source_family AND c.code = o.original_code
WHERE o.machine_id = sqlc.arg(machine_id)
  AND (o.resolved_at IS NULL OR o.resolved_at >= sqlc.arg(resolved_since)::timestamptz)
ORDER BY (o.resolved_at IS NULL) DESC, o.last_observed_at DESC, o.id DESC
LIMIT sqlc.arg(row_limit);

-- name: ResolveOpenPrinterErrorOccurrences :execrows
UPDATE printer_error_occurrences
SET resolved_at = GREATEST(first_observed_at, sqlc.arg(now)::timestamptz), cleared_by_account_id = sqlc.arg(account_id), updated_at = now()
WHERE machine_id = sqlc.arg(machine_id) AND resolved_at IS NULL;

-- name: DeleteResolvedPrinterErrorOccurrences :execrows
DELETE FROM printer_error_occurrences WHERE machine_id = sqlc.arg(machine_id) AND resolved_at IS NOT NULL;

-- name: ListPrinterErrorCodes :many
SELECT * FROM printer_error_codes
WHERE (sqlc.arg(search)::text = '' OR lower(code) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(title) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(description) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.arg(source_family)::text = '' OR source_family = sqlc.arg(source_family)::text)
  AND (sqlc.arg(source)::text = '' OR source = sqlc.arg(source)::text)
ORDER BY source_family, code
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountPrinterErrorCodes :one
SELECT count(*) FROM printer_error_codes
WHERE (sqlc.arg(search)::text = '' OR lower(code) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(title) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(description) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.arg(source_family)::text = '' OR source_family = sqlc.arg(source_family)::text)
  AND (sqlc.arg(source)::text = '' OR source = sqlc.arg(source)::text);

-- name: ListPrinterErrorCodesByCodes :many
SELECT * FROM printer_error_codes WHERE code = ANY(sqlc.arg(codes)::text[]);

-- name: UpsertPrinterErrorCode :one
-- A meaning written here is a manual one, whatever the row was before.
INSERT INTO printer_error_codes (id, source_family, code, title, description, link, source)
VALUES (sqlc.arg(id), sqlc.arg(source_family), sqlc.arg(code), sqlc.arg(title), sqlc.arg(description), sqlc.narg(link), 'manual')
ON CONFLICT (source_family, code)
DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, link = EXCLUDED.link, source = 'manual', updated_at = now()
RETURNING *;

-- name: UpsertFetchedPrinterErrorCode :execrows
-- Fetched meanings fill gaps and refresh earlier fetched rows; a row someone wrote here stays as it is.
INSERT INTO printer_error_codes (id, source_family, code, title, description, link, source)
VALUES (sqlc.arg(id), sqlc.arg(source_family), sqlc.arg(code), sqlc.arg(title), sqlc.arg(description), NULL, 'bambu')
ON CONFLICT (source_family, code)
DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, updated_at = now()
WHERE printer_error_codes.source = 'bambu'
  AND (printer_error_codes.title <> EXCLUDED.title OR printer_error_codes.description <> EXCLUDED.description);

-- name: GetPrinterErrorCodeSync :one
SELECT last_attempt_at, last_success_at, last_error, imported_count FROM printer_error_code_sync WHERE singleton;

-- name: RecordPrinterErrorCodeSyncSuccess :exec
UPDATE printer_error_code_sync
SET last_attempt_at = sqlc.arg(at), last_success_at = sqlc.arg(at), last_error = NULL, imported_count = sqlc.arg(imported_count), updated_at = now()
WHERE singleton;

-- name: RecordPrinterErrorCodeSyncFailure :exec
UPDATE printer_error_code_sync SET last_attempt_at = sqlc.arg(at), last_error = sqlc.arg(last_error), updated_at = now() WHERE singleton;

-- name: DeletePrinterErrorCode :execrows
DELETE FROM printer_error_codes WHERE source_family = sqlc.arg(source_family) AND code = sqlc.arg(code);

-- name: MachineExists :one
SELECT EXISTS(SELECT 1 FROM machines WHERE id = sqlc.arg(id))::boolean;

-- name: CountRolesByID :one
SELECT count(*) FROM roles WHERE id = sqlc.arg(id);

-- name: ResolvePrinterErrorOccurrence :exec
UPDATE printer_error_occurrences
SET last_observed_at=GREATEST(last_observed_at, sqlc.arg(observed_at)::timestamptz),
    resolved_at=GREATEST(first_observed_at, sqlc.arg(observed_at)::timestamptz), updated_at=now()
WHERE assignment_id=sqlc.arg(assignment_id) AND source_family=sqlc.arg(source_family)
  AND original_code=sqlc.arg(original_code) AND resolved_at IS NULL;

-- name: ListSlotMountsAt :many
-- The mounts a slot had at a point in time: a spool, or customer filament (spool_id is null).
SELECT a.id, a.spool_id
FROM printer_spool_assignments a
JOIN printer_slots s ON s.id=a.slot_id
JOIN printer_input_units u ON u.id=s.input_unit_id
WHERE u.machine_id=sqlc.arg(machine_id) AND s.external_identifier=sqlc.arg(slot_external_id)
  AND (sqlc.narg(input_unit_external_id)::text IS NULL OR u.external_identifier=sqlc.narg(input_unit_external_id))
  AND a.mounted_at <= sqlc.arg(at)::timestamptz AND (a.unmounted_at IS NULL OR a.unmounted_at > sqlc.arg(at)::timestamptz);

-- name: ListNFCSpoolsAt :many
SELECT i.spool_id
FROM filament_spool_identifiers i
WHERE i.kind='nfc' AND lower(i.value)=lower(sqlc.arg(tag_uid))
  AND i.created_at <= sqlc.arg(at)::timestamptz
  AND (i.retired_at IS NULL OR i.retired_at > sqlc.arg(at)::timestamptz);

-- name: ListTrayUUIDSpoolsAt :many
-- The Bambu tray_uuid both RFID chips of a spool store.
SELECT i.spool_id
FROM filament_spool_identifiers i
WHERE i.kind='bambu_tray_uuid' AND lower(i.value)=lower(sqlc.arg(tray_uuid))
  AND i.created_at <= sqlc.arg(at)::timestamptz
  AND (i.retired_at IS NULL OR i.retired_at > sqlc.arg(at)::timestamptz);

-- name: ListObservedRuns :many
SELECT r.*, m.name AS machine_name
FROM machine_runs r JOIN machines m ON m.id=r.machine_id
WHERE r.deleted_at IS NULL AND r.assignment_id IN (SELECT id FROM printer_connector_assignments WHERE connector_id=sqlc.arg(connector_id))
ORDER BY r.last_observed_at DESC, r.id DESC LIMIT 100;

-- name: ListConnectorEvents :many
SELECT id, machine_id, connector_assignment_id, kind, occurred_at, received_at,
    application_state, application_reason, payload
FROM printer_events
WHERE connector_id=sqlc.arg(connector_id)
  AND (sqlc.arg(include_cleared)::boolean OR received_at > COALESCE((SELECT c.events_cleared_at FROM printer_connectors c WHERE c.id=sqlc.arg(connector_id)), '-infinity'::timestamptz))
ORDER BY received_at DESC, id DESC LIMIT 100;

-- name: ClearConnectorEvents :one
-- The database clock sets events_cleared_at, like received_at of the events it is compared with.
UPDATE printer_connectors SET events_cleared_at=now(), events_cleared_by=sqlc.narg(cleared_by)
WHERE id=sqlc.arg(id) RETURNING *;

-- name: GetObservedRunForUpdate :one
SELECT * FROM machine_runs WHERE id=sqlc.arg(id) AND source='recorded' FOR UPDATE;

-- name: GetConnectorEventByKey :one
SELECT * FROM printer_events WHERE source_id=sqlc.arg(source_id) AND event_key=sqlc.arg(event_key);

-- name: GetConnectorEventBySequence :one
SELECT * FROM printer_events WHERE connector_assignment_id=sqlc.arg(assignment_id) AND source_sequence=sqlc.arg(source_sequence);

-- name: GetConnectorAssignmentNextSequence :one
SELECT (COALESCE(max(source_sequence), 0) + 1)::bigint AS next_sequence
FROM printer_events WHERE connector_assignment_id=sqlc.arg(assignment_id);

-- name: InsertConnectorEvent :one
INSERT INTO printer_events (id, source_id, event_key, fingerprint, protocol_version, machine_id, kind, occurred_at,
    source_sequence, external_print_id, payload, connector_id, connector_assignment_id,
    run_id, configuration_version, application_state, application_reason, report_revision)
VALUES (sqlc.arg(id), sqlc.arg(source_id), sqlc.arg(event_key), sqlc.arg(fingerprint), sqlc.arg(protocol_version), sqlc.arg(machine_id),
    sqlc.arg(kind), sqlc.arg(occurred_at), sqlc.arg(source_sequence), sqlc.narg(external_print_id), sqlc.arg(payload),
    sqlc.arg(connector_id), sqlc.arg(assignment_id), sqlc.narg(run_id),
    sqlc.arg(configuration_version), sqlc.arg(application_state), sqlc.narg(application_reason), sqlc.narg(report_revision)) RETURNING *;

-- name: BumpConnectorsOfMachine :exec
UPDATE printer_connectors SET configuration_revision=configuration_revision+1, version=version+1, updated_at=now()
WHERE id IN (SELECT connector_id FROM printer_connector_assignments WHERE machine_id=sqlc.arg(machine_id) AND ended_at IS NULL);

-- name: GetAssignmentForLiveStatus :one
SELECT a.id, a.machine_id, a.configuration_version, a.enabled, a.ended_at, c.lifecycle AS connector_lifecycle
FROM printer_connector_assignments a JOIN printer_connectors c ON c.id=a.connector_id
WHERE a.id=sqlc.arg(id) AND a.connector_id=sqlc.arg(connector_id);

-- name: UpsertPrinterLiveStatus :exec
INSERT INTO printer_live_statuses (assignment_id, machine_id, observed_at, received_at, configuration_version, snapshot)
VALUES (sqlc.arg(assignment_id), sqlc.arg(machine_id), sqlc.arg(observed_at), sqlc.arg(received_at), sqlc.arg(configuration_version), sqlc.arg(snapshot))
ON CONFLICT (assignment_id) DO UPDATE SET machine_id=EXCLUDED.machine_id, observed_at=EXCLUDED.observed_at,
    received_at=EXCLUDED.received_at, configuration_version=EXCLUDED.configuration_version, snapshot=EXCLUDED.snapshot
WHERE printer_live_statuses.observed_at <= EXCLUDED.observed_at;

-- name: GetActivePrinterLiveStatus :one
SELECT s.* FROM printer_live_statuses s JOIN printer_connector_assignments a ON a.id=s.assignment_id
WHERE s.machine_id=sqlc.arg(machine_id) AND a.ended_at IS NULL;

-- name: ListEnabledPrinterLiveStatuses :many
-- Newest snapshots of the assignments that are still collecting (not ended, enabled).
SELECT s.machine_id, m.name AS machine_name, s.observed_at, s.snapshot
FROM printer_live_statuses s
JOIN printer_connector_assignments a ON a.id=s.assignment_id
JOIN machines m ON m.id=s.machine_id
WHERE a.ended_at IS NULL AND a.enabled
ORDER BY m.name, s.machine_id;

-- name: ListConfiguredSlotsByExternalIDs :many
-- Same matching rule as LockAvailableSlotByExternalIDs, without the lock.
SELECT u.machine_id, u.external_identifier AS input_unit_external_id, s.external_identifier AS slot_external_id,
       s.id AS slot_id, s.name AS slot_name, u.name AS input_unit_name
FROM printer_slots s JOIN printer_input_units u ON u.id=s.input_unit_id
WHERE u.machine_id=ANY(sqlc.arg(machine_ids)::uuid[]) AND u.enabled AND s.status='available'
  AND u.external_identifier IS NOT NULL AND s.external_identifier IS NOT NULL;

-- name: ListActiveSpoolsByNFCTags :many
-- tag_uids must be lower case; the match is case-insensitive like LockActiveSpoolByNFCTag.
SELECT lower(i.value)::text AS tag_uid, s.id AS spool_id, s.display_id
FROM filament_spool_identifiers i JOIN filament_spools s ON s.id=i.spool_id
WHERE i.kind='nfc' AND i.retired_at IS NULL AND lower(i.value)=ANY(sqlc.arg(tag_uids)::text[]);

-- name: ListActiveSpoolsByTrayUUIDs :many
-- tray_uuids must be lower case; the match is case-insensitive like LockActiveSpoolByTrayUUID.
SELECT lower(i.value)::text AS tray_uuid, s.id AS spool_id, s.display_id
FROM filament_spool_identifiers i JOIN filament_spools s ON s.id=i.spool_id
WHERE i.kind='bambu_tray_uuid' AND i.retired_at IS NULL AND lower(i.value)=ANY(sqlc.arg(tray_uuids)::text[]);

-- name: GetAccountDisplayName :one
SELECT btrim(p.first_name || ' ' || p.last_name)::text AS display_name
FROM accounts a JOIN people p ON p.id=a.person_id WHERE a.id=sqlc.arg(id);

-- name: SettleRunsOfConnector :exec
-- Runs still shown as running when their connector is deleted can never be finished by it.
UPDATE machine_runs SET state='unknown', history_complete=false, version=version+1, updated_at=now()
WHERE source='recorded' AND state='running'
  AND assignment_id IN (SELECT id FROM printer_connector_assignments WHERE connector_id=sqlc.arg(connector_id));

-- name: ResolveErrorOccurrencesOfConnector :exec
UPDATE printer_error_occurrences SET resolved_at=GREATEST(now(), last_observed_at), updated_at=now()
WHERE resolved_at IS NULL
  AND assignment_id IN (SELECT id FROM printer_connector_assignments WHERE connector_id=sqlc.arg(connector_id));

-- name: DeleteUnreferencedConnectorEvents :exec
-- Events that no run, usage or spool mount rests on are pure diagnostics.
DELETE FROM printer_events e
WHERE e.connector_id=sqlc.arg(connector_id)::uuid AND e.run_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM machine_run_reported_usage_items i WHERE i.source_printer_event_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.source_printer_event_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM printer_spool_assignments a WHERE a.source_event_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM machine_runs r WHERE r.reported_event_id=e.id);

-- name: DetachConnectorEvents :exec
-- Remaining events are the evidence behind recorded runs and usage; they keep their payload but lose the connector.
UPDATE printer_events SET connector_id=NULL, connector_assignment_id=NULL, configuration_version=NULL
WHERE connector_id=sqlc.arg(connector_id)::uuid;

-- name: DeleteConnectorAssignments :exec
DELETE FROM printer_connector_assignments WHERE connector_id=sqlc.arg(connector_id);

-- name: DeleteConnector :execrows
DELETE FROM printer_connectors WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version);

-- name: LockEventSource :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(lock_key)::text, 0));

-- name: LockAvailableSlotByExternalIDs :one
SELECT s.id
FROM printer_slots s JOIN printer_input_units u ON u.id=s.input_unit_id
WHERE u.machine_id=sqlc.arg(machine_id) AND u.enabled AND s.status='available'
  AND u.external_identifier=sqlc.arg(input_unit_external_id)::text AND s.external_identifier=sqlc.arg(slot_external_id)::text
FOR UPDATE OF s;

-- name: GetSlotByExternalIDs :one
-- The slot a connector names, with the names people know it by; any status, so a change in a slot that
-- is unavailable right now is still reported.
SELECT s.id, u.name AS unit_name, s.name AS slot_name
FROM printer_slots s JOIN printer_input_units u ON u.id=s.input_unit_id
WHERE u.machine_id=sqlc.arg(machine_id)
  AND u.external_identifier=sqlc.arg(input_unit_external_id)::text AND s.external_identifier=sqlc.arg(slot_external_id)::text;

-- name: GetOpenMountForSlot :one
-- spool_id is null for customer filament.
SELECT id, spool_id FROM printer_spool_assignments WHERE slot_id=sqlc.arg(slot_id) AND unmounted_at IS NULL;

-- name: FindActiveSpoolByNFCTag :one
-- Like LockActiveSpoolByNFCTag without the lock.
SELECT s.id
FROM filament_spool_identifiers i
JOIN filament_spools s ON s.id=i.spool_id
JOIN materials m ON m.id=s.material_id
WHERE i.kind='nfc' AND lower(i.value)=lower(sqlc.arg(tag_uid)) AND i.retired_at IS NULL
  AND s.lifecycle='active' AND m.deleted_at IS NULL
LIMIT 1;

-- name: FindActiveSpoolByTrayUUID :one
-- Like LockActiveSpoolByTrayUUID without the lock.
SELECT s.id
FROM filament_spool_identifiers i
JOIN filament_spools s ON s.id=i.spool_id
JOIN materials m ON m.id=s.material_id
WHERE i.kind='bambu_tray_uuid' AND lower(i.value)=lower(sqlc.arg(tray_uuid)) AND i.retired_at IS NULL
  AND s.lifecycle='active' AND m.deleted_at IS NULL
LIMIT 1;

-- name: LockOpenMountForSlot :one
SELECT id, slot_id, spool_id, source, mounted_at FROM printer_spool_assignments
WHERE slot_id=sqlc.arg(slot_id) AND unmounted_at IS NULL FOR UPDATE;

-- name: LockOpenMountForSpool :one
SELECT id, slot_id, spool_id, source, mounted_at FROM printer_spool_assignments
WHERE spool_id=sqlc.arg(spool_id) AND unmounted_at IS NULL FOR UPDATE;

-- name: CloseOpenMount :exec
UPDATE printer_spool_assignments SET unmounted_at=sqlc.arg(unmounted_at)::timestamptz WHERE id=sqlc.arg(id) AND unmounted_at IS NULL;

-- name: CreateReconciledMount :exec
INSERT INTO printer_spool_assignments (id,slot_id,spool_id,mounted_at,source,source_event_id)
VALUES (sqlc.arg(id), sqlc.arg(slot_id), sqlc.arg(spool_id), sqlc.arg(mounted_at), 'connector_reconciled', sqlc.arg(source_event_id)::uuid);

-- name: LockActiveSpoolByNFCTag :one
SELECT s.id
FROM filament_spool_identifiers i
JOIN filament_spools s ON s.id=i.spool_id
JOIN materials m ON m.id=s.material_id
WHERE i.kind='nfc' AND lower(i.value)=lower(sqlc.arg(tag_uid)) AND i.retired_at IS NULL
  AND s.lifecycle='active' AND m.deleted_at IS NULL
FOR UPDATE OF s;

-- name: LockActiveSpoolByTrayUUID :one
SELECT s.id
FROM filament_spool_identifiers i
JOIN filament_spools s ON s.id=i.spool_id
JOIN materials m ON m.id=s.material_id
WHERE i.kind='bambu_tray_uuid' AND lower(i.value)=lower(sqlc.arg(tray_uuid)) AND i.retired_at IS NULL
  AND s.lifecycle='active' AND m.deleted_at IS NULL
FOR UPDATE OF s;

-- name: GetSpoolRemainingQuantity :one
SELECT filament_spool_remaining(sqlc.arg(spool_id)::uuid)::numeric AS remaining;

-- name: InsertConnectorActivity :exec
INSERT INTO printer_connector_activity (id, connector_id, machine_id, kind, resource_id, event_kind, changed_fields)
VALUES (sqlc.arg(id), sqlc.arg(connector_id), sqlc.narg(machine_id), sqlc.arg(kind), sqlc.narg(resource_id),
    sqlc.narg(event_kind), sqlc.arg(changed_fields)::text[]);

-- name: CountConnectorActivity :one
SELECT count(*)::bigint FROM printer_connector_activity WHERE connector_id=sqlc.arg(connector_id);

-- name: ListConnectorActivity :many
-- Newest first, with the display names of the machine and of the resource while they exist.
SELECT a.id, a.kind, a.machine_id, m.name AS machine_name, a.resource_id, a.event_kind, a.changed_fields, a.occurred_at,
    r.display_id AS run_display_id, j.display_id AS job_display_id, s.name AS slot_name
FROM printer_connector_activity a
LEFT JOIN machines m ON m.id=a.machine_id
LEFT JOIN machine_runs r ON a.kind='run_recorded' AND r.id=a.resource_id AND r.deleted_at IS NULL
LEFT JOIN machine_jobs j ON a.kind='job_run_updated' AND j.id=a.resource_id AND j.deleted_at IS NULL
LEFT JOIN printer_slots s ON a.kind IN ('spool_auto_mounted', 'spool_auto_unmounted') AND s.id=a.resource_id
WHERE a.connector_id=sqlc.arg(connector_id)
ORDER BY a.occurred_at DESC, a.id DESC
LIMIT sqlc.arg(page_limit)::int OFFSET sqlc.arg(page_offset)::int;

-- name: PruneConnectorActivity :exec
-- Keeps the newest keep_count entries of the connector that are not older than cutoff.
DELETE FROM printer_connector_activity a
WHERE a.connector_id=sqlc.arg(connector_id)
  AND (a.occurred_at < sqlc.arg(cutoff)::timestamptz
    OR (a.occurred_at, a.id) < (
        SELECT o.occurred_at, o.id FROM printer_connector_activity o
        WHERE o.connector_id=sqlc.arg(connector_id)
        ORDER BY o.occurred_at DESC, o.id DESC
        OFFSET sqlc.arg(keep_count)::int - 1 LIMIT 1));

-- name: RequestConnectorUpdate :one
UPDATE printer_connectors SET update_request_id=sqlc.arg(request_id), update_target_version=sqlc.arg(target_version),
    update_requested_at=now(), update_status='requested', update_status_reason=NULL, update_status_at=now()
WHERE id=sqlc.arg(id) RETURNING *;

-- name: SetConnectorUpdaterAvailable :exec
UPDATE printer_connectors SET updater_available=sqlc.arg(available) WHERE id=sqlc.arg(id) AND updater_available <> sqlc.arg(available);

-- name: SetConnectorUpdateStatus :one
UPDATE printer_connectors SET update_status=sqlc.arg(status), update_status_reason=sqlc.narg(reason), update_status_at=now()
WHERE id=sqlc.arg(id) AND update_request_id=sqlc.arg(request_id) AND update_status IN ('requested', 'in_progress')
RETURNING *;

-- name: GetTimelapseCollectionEnabled :one
SELECT timelapse_enabled FROM run_recording_settings WHERE singleton;

-- name: DeleteConnectorActivityBefore :execrows
DELETE FROM printer_connector_activity WHERE occurred_at < sqlc.arg(before_time);

-- name: DeleteUnreferencedPrinterEventsBefore :execrows
-- Events that a run's reported usage still cites stay until that run is deleted.
DELETE FROM printer_events e
WHERE e.occurred_at < sqlc.arg(before_time)
  AND NOT EXISTS (SELECT 1 FROM machine_run_reported_usage_items u WHERE u.source_printer_event_id = e.id);

-- name: ListKioskPrinterSlots :many
-- The available slots of every enabled printer profile of a machine that is not retired, in display order, with what
-- each holds in Core and the report staff kept for the open mount.
SELECT m.id AS machine_id, m.name AS machine_name,
       sl.id AS slot_id, sl.name AS slot_name, sl.external_identifier AS slot_external_id,
       u.name AS input_unit_name, u.external_identifier AS input_unit_external_id,
       a.id AS assignment_id, a.kind AS mount_kind, a.spool_id,
       ct.name AS customer_material_type_name, a.customer_color_name,
       d.report_key AS kept_report_key
FROM machines m
JOIN printer_profiles pp ON pp.machine_id=m.id AND pp.enabled
JOIN printer_input_units u ON u.machine_id=m.id AND u.enabled
JOIN printer_slots sl ON sl.input_unit_id=u.id AND sl.status='available'
LEFT JOIN printer_spool_assignments a ON a.slot_id=sl.id AND a.unmounted_at IS NULL
LEFT JOIN material_types ct ON ct.id=a.customer_material_type_id
LEFT JOIN printer_slot_report_dismissals d ON d.slot_id=sl.id AND d.assignment_id=a.id
WHERE m.status <> 'retired'
ORDER BY lower(m.name), m.id, u.position, sl.position, sl.id;

-- name: ListCollectingPrinterLiveStatuses :many
-- The latest snapshot of every assignment that is still collecting, with when Core received it.
SELECT s.machine_id, s.received_at, s.snapshot
FROM printer_live_statuses s
JOIN printer_connector_assignments a ON a.id=s.assignment_id
WHERE a.ended_at IS NULL AND a.enabled;

-- name: LockPrinterSlot :one
SELECT id FROM printer_slots WHERE id=sqlc.arg(id) FOR UPDATE;

-- name: UpsertSlotReportDismissal :exec
INSERT INTO printer_slot_report_dismissals (slot_id, assignment_id, report_key, dismissed_at)
VALUES (sqlc.arg(slot_id), sqlc.arg(assignment_id), sqlc.arg(report_key), sqlc.arg(dismissed_at))
ON CONFLICT (slot_id) DO UPDATE
SET assignment_id=EXCLUDED.assignment_id, report_key=EXCLUDED.report_key, dismissed_at=EXCLUDED.dismissed_at;

-- name: ListKioskSpools :many
-- Every active or mounted spool of an article that is not in the recycle bin, with its article, what it still holds
-- and whether it is mounted somewhere.
SELECT s.id, s.display_id, s.lifecycle, s.initial_net_weight_g, filament_spool_remaining(s.id)::numeric AS remaining,
       m.name AS material_name, m.variant, m.manufacturer, m.color_name, m.color_hex,
       mt.name AS material_type_name, mt.code AS material_type_code,
       EXISTS (SELECT 1 FROM printer_spool_assignments a WHERE a.spool_id=s.id AND a.unmounted_at IS NULL)::boolean AS mounted
FROM filament_spools s
JOIN materials m ON m.id=s.material_id
JOIN material_types mt ON mt.id=m.material_type_id
WHERE m.deleted_at IS NULL AND (s.lifecycle='active'
    OR EXISTS (SELECT 1 FROM printer_spool_assignments a WHERE a.spool_id=s.id AND a.unmounted_at IS NULL))
ORDER BY s.display_id;

-- name: ListAssignmentProblemFacts :many
-- Active assignments with the facts their connector problem is derived from, and ended or disabled assignments
-- whose problem was notified (so the notification is resolved). Locked for the problem watch; a concurrent run skips them.
SELECT a.id, a.machine_id, a.runtime_state, a.runtime_error_code, c.health_state, c.last_heartbeat_at,
       a.problem_kind, a.problem_code, a.problem_since, a.problem_notified_at,
       (a.ended_at IS NULL AND a.enabled AND c.lifecycle = 'active')::boolean AS active
FROM printer_connector_assignments a JOIN printer_connectors c ON c.id = a.connector_id
WHERE (a.ended_at IS NULL AND a.enabled AND c.lifecycle = 'active') OR a.problem_kind IS NOT NULL
ORDER BY a.id
FOR UPDATE OF a SKIP LOCKED;

-- name: SetAssignmentProblem :exec
UPDATE printer_connector_assignments SET problem_kind=sqlc.narg(problem_kind), problem_code=sqlc.narg(problem_code),
    problem_since=sqlc.narg(problem_since), problem_notified_at=sqlc.narg(problem_notified_at)
WHERE id=sqlc.arg(id);

-- name: LockSpoolTag :exec
-- Serialises prints that report a tag nobody registered with the registration of that tag; the key is the same as in
-- the machine logbook.
SELECT pg_advisory_xact_lock(hashtextextended('spool_tag:' || lower(sqlc.arg(value)::text), 0));

-- name: LockUnregisteredSpoolByTag :one
-- The remembered spool a tag belongs to, unless it was registered. The tray UUID identifies the spool; the chip UID
-- only a tag without one.
SELECT id FROM unregistered_spools
WHERE status IN ('open', 'customer')
  AND ((sqlc.arg(tray_uuid)::text <> '' AND lower(tray_uuid)=lower(sqlc.arg(tray_uuid)::text))
    OR (sqlc.arg(tray_uuid)::text = '' AND tray_uuid IS NULL AND lower(tag_uid)=lower(sqlc.arg(tag_uid)::text)))
FOR UPDATE;

-- name: InsertUnregisteredSpool :exec
INSERT INTO unregistered_spools (id, tray_uuid, tag_uid, machine_id, material_type, sub_brand, color_hex, product_code,
    first_used_at, last_used_at)
VALUES (sqlc.arg(id), sqlc.narg(tray_uuid), sqlc.narg(tag_uid), sqlc.arg(machine_id), sqlc.narg(material_type), sqlc.narg(sub_brand),
    sqlc.narg(color_hex), sqlc.narg(product_code), sqlc.arg(used_at), sqlc.arg(used_at));

-- name: TouchUnregisteredSpool :exec
-- What the printer read stays when a later report brings nothing new.
UPDATE unregistered_spools SET
    machine_id = CASE WHEN sqlc.arg(used_at)::timestamptz >= last_used_at THEN sqlc.arg(machine_id)::uuid ELSE machine_id END,
    tag_uid = COALESCE(tag_uid, sqlc.narg(tag_uid)),
    material_type = COALESCE(sqlc.narg(material_type), material_type),
    sub_brand = COALESCE(sqlc.narg(sub_brand), sub_brand),
    color_hex = COALESCE(sqlc.narg(color_hex), color_hex),
    product_code = COALESCE(sqlc.narg(product_code), product_code),
    first_used_at = LEAST(first_used_at, sqlc.arg(used_at)::timestamptz),
    last_used_at = GREATEST(last_used_at, sqlc.arg(used_at)::timestamptz),
    updated_at = now()
WHERE id=sqlc.arg(id);

-- name: FindSettledSpoolOfRun :one
-- What staff decided about an earlier report of the run after the print: the spool that was registered with this tag, or
-- no spool when it was a customer's. A later report revision keeps that decision.
SELECT u.id, u.spool_id FROM unregistered_spools u LEFT JOIN filament_spools s ON s.id=u.spool_id AND s.lifecycle='active'
WHERE (u.status='former_customer' OR (u.status='registered' AND s.id IS NOT NULL))
  AND ((sqlc.arg(tray_uuid)::text <> '' AND lower(u.tray_uuid)=lower(sqlc.arg(tray_uuid)::text))
    OR (sqlc.arg(tray_uuid)::text = '' AND u.tray_uuid IS NULL AND lower(u.tag_uid)=lower(sqlc.arg(tag_uid)::text)))
  AND EXISTS (
    SELECT 1 FROM machine_run_reported_usage_items i
    LEFT JOIN machine_run_reported_usage_segments g ON g.item_id=i.id
    WHERE i.run_id=sqlc.arg(run_id) AND (i.unregistered_spool_id=u.id OR g.unregistered_spool_id=u.id))
ORDER BY u.updated_at DESC LIMIT 1;

-- name: GetLatestTagObservation :one
-- What the printer last read from a tray with this tag, for a spool that is no longer in a tray.
SELECT payload FROM printer_events
WHERE machine_id=sqlc.arg(machine_id)::uuid AND kind='slot_observation' AND occurred_at <= sqlc.arg(at)::timestamptz
  AND occurred_at > sqlc.arg(at)::timestamptz - interval '30 days'
  AND ((sqlc.arg(tray_uuid)::text <> '' AND lower(payload->>'trayUuid')=lower(sqlc.arg(tray_uuid)::text))
    OR (sqlc.arg(tray_uuid)::text = '' AND lower(payload->>'tagUid')=lower(sqlc.arg(tag_uid)::text)))
ORDER BY occurred_at DESC, id DESC LIMIT 1;

-- name: GetMountedSpoolTraits :one
-- What tells a mounted spool apart from another one with a tag: whether it had a tag of its own, its material and colour.
SELECT EXISTS (
         SELECT 1 FROM filament_spool_identifiers i
         WHERE i.spool_id = s.id AND i.kind IN ('nfc', 'bambu_tray_uuid') AND i.created_at <= sqlc.arg(at)::timestamptz
           AND (i.retired_at IS NULL OR i.retired_at > sqlc.arg(at)::timestamptz))::boolean AS tagged,
       t.name AS material_type_name, t.code AS material_type_code, m.color_hex
FROM filament_spools s JOIN materials m ON m.id = s.material_id JOIN material_types t ON t.id = m.material_type_id
WHERE s.id = sqlc.arg(id);
