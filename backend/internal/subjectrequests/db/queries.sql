-- Processing activities ------------------------------------------------------

-- name: ListProcessingActivities :many
SELECT * FROM privacy_processing_activities ORDER BY name, id;

-- name: GetProcessingActivity :one
SELECT * FROM privacy_processing_activities WHERE id = sqlc.arg(id);

-- name: InsertProcessingActivity :one
INSERT INTO privacy_processing_activities (id, name, purpose, legal_basis, category_ids, recipients, retention_note, updated_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(purpose), sqlc.arg(legal_basis), sqlc.arg(category_ids)::text[], sqlc.arg(recipients), sqlc.arg(retention_note), sqlc.narg(updated_by_account_id))
RETURNING *;

-- name: UpdateProcessingActivity :one
UPDATE privacy_processing_activities
SET name = sqlc.arg(name), purpose = sqlc.arg(purpose), legal_basis = sqlc.arg(legal_basis), category_ids = sqlc.arg(category_ids)::text[],
    recipients = sqlc.arg(recipients), retention_note = sqlc.arg(retention_note), updated_by_account_id = sqlc.narg(updated_by_account_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteProcessingActivity :one
DELETE FROM privacy_processing_activities WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) RETURNING id;

-- Subject requests -------------------------------------------------------------

-- name: ListSubjectRequests :many
SELECT * FROM privacy_subject_requests ORDER BY received_at DESC, id DESC LIMIT sqlc.arg(row_limit);

-- name: GetSubjectRequest :one
SELECT * FROM privacy_subject_requests WHERE id = sqlc.arg(id);

-- name: LockSubjectRequest :one
SELECT * FROM privacy_subject_requests WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: InsertSubjectRequest :one
INSERT INTO privacy_subject_requests (id, kind, status, subject_person_id, reference, channel, received_at, due_at, notes, created_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(kind), 'received', sqlc.arg(subject_person_id), sqlc.arg(reference), sqlc.arg(channel), sqlc.arg(received_at), sqlc.arg(due_at), sqlc.arg(notes), sqlc.narg(created_by_account_id))
RETURNING *;

-- name: MarkSubjectRequestIdentityVerified :one
UPDATE privacy_subject_requests
SET status = 'identity_verified', identity_verified_at = now(), identity_verified_by_account_id = sqlc.narg(actor_account_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MarkSubjectRequestAssessed :one
UPDATE privacy_subject_requests
SET status = 'assessed', assessed_at = now(), assessment = (sqlc.arg(assessment)::text)::jsonb, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MarkSubjectRequestApproved :one
UPDATE privacy_subject_requests
SET status = 'approved', approved_at = now(), approved_by_account_id = sqlc.narg(actor_account_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MarkSubjectRequestRejected :one
UPDATE privacy_subject_requests
SET status = 'rejected', rejection_reason = sqlc.arg(rejection_reason), completed_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MarkSubjectRequestExecuted :one
UPDATE privacy_subject_requests
SET status = sqlc.arg(status), executed_at = now(), executed_by_account_id = sqlc.narg(actor_account_id),
    result = (sqlc.arg(result)::text)::jsonb, export_file_id = sqlc.narg(export_file_id), completed_at = now(),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: InsertSubjectRequestStep :exec
INSERT INTO privacy_subject_request_steps (id, request_id, status, actor_account_id, note)
VALUES (sqlc.arg(id), sqlc.arg(request_id), sqlc.arg(status), sqlc.narg(actor_account_id), sqlc.arg(note));

-- name: ListSubjectRequestSteps :many
SELECT * FROM privacy_subject_request_steps WHERE request_id = sqlc.arg(request_id) ORDER BY occurred_at, id;

-- name: CountOpenPersonHolds :one
SELECT count(*)::bigint FROM privacy_retention_holds WHERE subject_person_id = sqlc.arg(subject_person)::uuid AND released_at IS NULL;

-- name: ListSubjectRequestsClosedBefore :many
SELECT id, export_file_id FROM privacy_subject_requests
WHERE status IN ('completed', 'partially_completed', 'rejected') AND completed_at < sqlc.arg(before_time)::timestamptz
ORDER BY completed_at LIMIT sqlc.arg(row_limit);

-- name: DeleteSubjectRequestsByID :execrows
DELETE FROM privacy_subject_requests WHERE id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- name: DeleteExportFilesQueueBlobs :exec
WITH deleted AS (
    DELETE FROM files WHERE id = ANY((sqlc.arg(file_ids)::text[])::uuid[]) RETURNING storage_key
)
INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted
ON CONFLICT (storage_key) DO NOTHING;

-- Names for the request pages: who the request is about and who acted. The person is gone after an erasure.

-- name: ListPeopleNames :many
SELECT id, first_name, last_name FROM people WHERE id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- name: ListAccountPersonNames :many
SELECT a.id AS account_id, p.first_name, p.last_name
FROM accounts a JOIN people p ON p.id = a.person_id
WHERE a.id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- Subject lookups ----------------------------------------------------------------

-- name: GetSubjectPerson :one
SELECT p.id, p.version, p.profile_image_file_id, a.id AS account_id
FROM people p LEFT JOIN accounts a ON a.person_id = p.id
WHERE p.id = sqlc.arg(subject_person)::uuid;

-- Export sections. Every query returns one JSON document for the subject with explicit
-- columns, so a new column never reaches an export without being listed here. Secrets
-- (digests, ciphertexts, tokens) are never selected.

-- name: ExportPersonIdentity :one
SELECT jsonb_build_object(
    'id', p.id, 'firstName', p.first_name, 'lastName', p.last_name, 'email', p.email, 'phone', p.phone,
    'matriculationNumber', p.matriculation_number, 'photoReference', p.photo_reference, 'memberSince', p.member_since,
    'profileImageSource', p.profile_image_source, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
    'roles', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', r.name, 'assignedAt', pr.assigned_at) ORDER BY r.name), '[]'::jsonb)
              FROM person_roles pr JOIN roles r ON r.id = pr.role_id WHERE pr.person_id = p.id)
)::jsonb AS document
FROM people p WHERE p.id = sqlc.arg(subject_person)::uuid;

-- name: ExportAccount :one
SELECT jsonb_build_object(
    'id', a.id, 'status', a.status, 'provisioningSource', a.provisioning_source, 'createdAt', a.created_at,
    'firstAuthenticatedAt', a.first_authenticated_at, 'administrativelyDisabledAt', a.administratively_disabled_at,
    'identities', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'kind', i.kind, 'identifier', i.identifier_display, 'issuer', i.issuer, 'createdAt', i.created_at,
        'verifiedAt', i.verified_at, 'disabledAt', i.disabled_at) ORDER BY i.created_at), '[]'::jsonb)
        FROM auth_identities i WHERE i.account_id = a.id),
    'authenticatorApps', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'createdAt', t.created_at, 'confirmedAt', t.confirmed_at, 'lastUsedAt', t.last_used_at) ORDER BY t.created_at), '[]'::jsonb)
        FROM mfa_totp_credentials t WHERE t.account_id = a.id),
    'passkeys', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'name', w.name, 'createdAt', w.created_at, 'lastUsedAt', w.last_used_at) ORDER BY w.created_at), '[]'::jsonb)
        FROM webauthn_credentials w WHERE w.account_id = a.id),
    'recoveryCodes', (SELECT jsonb_build_object('total', count(*), 'used', count(*) FILTER (WHERE used_at IS NOT NULL))
        FROM mfa_recovery_codes c WHERE c.account_id = a.id)
)::jsonb AS document
FROM accounts a WHERE a.id = sqlc.arg(subject_account)::uuid;

-- name: ExportSessions :one
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'authMethod', s.auth_method, 'device', s.device_label, 'createdAt', s.created_at, 'lastSeenAt', s.last_seen_at, 'authenticatedAt', s.authenticated_at,
    'revokedAt', s.revoked_at, 'revocationReason', s.revocation_reason, 'restriction', s.restriction) ORDER BY s.created_at), '[]'::jsonb)::jsonb AS document
FROM sessions s WHERE s.account_id = sqlc.arg(subject_account)::uuid;

-- name: CountSessions :one
SELECT count(*)::bigint FROM sessions WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportPendingState :one
SELECT jsonb_build_object(
    'pendingLogins', (SELECT count(*) FROM pending_logins pl WHERE pl.account_id = sqlc.arg(subject_account)::uuid),
    'signInChallenges', (SELECT count(*) FROM auth_challenges ac WHERE ac.account_id = sqlc.arg(subject_account)::uuid),
    'passkeyChallenges', (SELECT count(*) FROM webauthn_challenges wc WHERE wc.account_id = sqlc.arg(subject_account)::uuid),
    'oidcFlows', (SELECT count(*) FROM oidc_flows of WHERE of.account_id = sqlc.arg(subject_account)::uuid),
    'passwordResetTokens', (SELECT count(*) FROM password_reset_tokens prt WHERE prt.account_id = sqlc.arg(subject_account)::uuid)
)::jsonb AS document;

-- name: CountPendingState :one
SELECT ((SELECT count(*) FROM pending_logins pl WHERE pl.account_id = sqlc.arg(subject_account)::uuid)
    + (SELECT count(*) FROM auth_challenges ac WHERE ac.account_id = sqlc.arg(subject_account)::uuid)
    + (SELECT count(*) FROM webauthn_challenges wc WHERE wc.account_id = sqlc.arg(subject_account)::uuid)
    + (SELECT count(*) FROM oidc_flows of WHERE of.account_id = sqlc.arg(subject_account)::uuid)
    + (SELECT count(*) FROM password_reset_tokens prt WHERE prt.account_id = sqlc.arg(subject_account)::uuid))::bigint AS total;

-- name: ExportScimMappings :one
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'connector', c.name, 'externalId', u.external_id, 'userName', u.user_name, 'createdAt', u.created_at, 'updatedAt', u.updated_at)
    ORDER BY u.created_at), '[]'::jsonb)::jsonb AS document
FROM scim_users u JOIN scim_connectors c ON c.id = u.connector_id WHERE u.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountScimMappings :one
SELECT count(*)::bigint FROM scim_users WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportVisits :one
SELECT jsonb_build_object(
    'visits', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'checkedInAt', v.checked_in_at, 'checkedOutAt', v.checked_out_at, 'status', v.status, 'checkInMethod', v.check_in_method,
        'checkOutMethod', v.check_out_method, 'admissionDecision', v.admission_decision, 'correctionReason', v.correction_reason)
        ORDER BY v.checked_in_at), '[]'::jsonb) FROM visits v WHERE v.person_id = sqlc.arg(subject_person)::uuid),
    -- Files uploaded at the kiosk to an open visit: name, size and time, never the content.
    'visitFiles', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'fileName', f.original_filename, 'sizeBytes', f.size_bytes, 'uploadedAt', vf.created_at)
        ORDER BY vf.created_at, vf.id), '[]'::jsonb)
        FROM visit_files vf JOIN visits v ON v.id = vf.visit_id JOIN files f ON f.id = vf.file_id
        WHERE v.person_id = sqlc.arg(subject_person)::uuid),
    'lastVisitOn', (SELECT p.last_visit_on FROM people p WHERE p.id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountVisits :one
-- Open visits, the files uploaded to them and the kept last visit date; completed visits are not kept.
SELECT ((SELECT count(*) FROM visits v WHERE v.person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM visit_files vf JOIN visits v ON v.id = vf.visit_id
       WHERE v.person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM people p WHERE p.id = sqlc.arg(subject_person)::uuid AND p.last_visit_on IS NOT NULL))::bigint AS total;

-- name: ExportSurveyInvitations :one
SELECT jsonb_build_object(
    'invitations', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'survey', sv.title, 'recipientEmail', i.recipient_email, 'status', i.status, 'dueAt', i.due_at, 'expiresAt', i.expires_at,
        'sentAt', i.sent_at, 'redeemedAt', i.redeemed_at, 'createdAt', i.created_at) ORDER BY i.created_at)
        FROM survey_invitations i JOIN survey_versions sv ON sv.id = i.survey_version_id
        WHERE i.person_id = sqlc.arg(subject_person)::uuid), '[]'::jsonb),
    -- Only the day the tablet last asked about a survey; it starts the cooldown and holds no answer.
    'askCooldowns', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'survey', (SELECT sv.title FROM survey_versions sv WHERE sv.survey_id = a.survey_id ORDER BY sv.revision DESC LIMIT 1),
        'askedOn', to_char(a.asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')) ORDER BY a.asked_at, a.survey_id)
        FROM survey_ask_cooldowns a WHERE a.person_id = sqlc.arg(subject_person)::uuid), '[]'::jsonb)
)::jsonb AS document;

-- name: CountSurveyInvitations :one
SELECT ((SELECT count(*) FROM survey_invitations WHERE person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM survey_ask_cooldowns WHERE person_id = sqlc.arg(subject_person)::uuid))::bigint;

-- name: ExportSurveyResponses :one
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'survey', sv.title, 'submittedOn', r.submitted_on, 'source', r.source,
    'answers', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'question', q.prompt, 'text', a.text_value, 'number', a.numeric_value, 'boolean', a.boolean_value, 'option', o.label)
        ORDER BY a.position), '[]'::jsonb)
        FROM survey_answers a JOIN survey_questions q ON q.id = a.question_id
        LEFT JOIN survey_question_options o ON o.id = a.option_id WHERE a.response_id = r.id)
) ORDER BY r.submitted_on), '[]'::jsonb)::jsonb AS document
FROM survey_responses r JOIN survey_versions sv ON sv.id = r.survey_version_id WHERE r.identified_person_id = sqlc.arg(subject_person)::uuid;

-- name: CountSurveyResponses :one
SELECT count(*)::bigint FROM survey_responses WHERE identified_person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportEventSignups :one
-- Helper signups and attendee registrations; registrations carry kind "attendee".
SELECT (
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'kind', 'helper', 'event', e.name, 'shift', s.name, 'startsAt', s.starts_at, 'endsAt', s.ends_at,
        'status', a.status, 'source', a.source, 'firstName', a.first_name_snapshot, 'lastName', a.last_name_snapshot,
        'email', a.email_snapshot, 'createdAt', a.created_at) ORDER BY s.starts_at), '[]'::jsonb)
     FROM event_shift_assignments a JOIN event_shifts s ON s.id = a.shift_id JOIN events e ON e.id = a.event_id
     WHERE a.person_id = sqlc.arg(subject_person)::uuid)
    ||
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'kind', 'attendee', 'event', e.name, 'session', se.name, 'shift', sh.name, 'status', ea.status,
        'source', ea.source, 'firstName', ea.first_name_snapshot, 'lastName', ea.last_name_snapshot,
        'email', ea.email_snapshot, 'createdAt', ea.created_at) ORDER BY ea.created_at), '[]'::jsonb)
     FROM event_attendees ea
     JOIN event_attendance at ON at.id = ea.attendance_id
     JOIN events e ON e.id = ea.event_id
     LEFT JOIN event_sessions se ON se.id = at.session_id
     LEFT JOIN event_shifts sh ON sh.id = at.shift_id
     WHERE ea.person_id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountEventSignups :one
SELECT ((SELECT count(*) FROM event_shift_assignments WHERE person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM event_attendees WHERE person_id = sqlc.arg(subject_person)::uuid))::bigint;

-- name: ExportEventContent :one
SELECT jsonb_build_object(
    'ownedEvents', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', e.name, 'status', e.status, 'createdAt', e.created_at) ORDER BY e.created_at), '[]'::jsonb)
        FROM events e WHERE e.owner_person_id = sqlc.arg(subject_person)::uuid),
    'assignedTasks', (SELECT COALESCE(jsonb_agg(jsonb_build_object('event', e.name, 'title', t.title, 'status', t.status, 'dueAt', t.due_at, 'completedAt', t.completed_at) ORDER BY t.created_at), '[]'::jsonb)
        FROM event_tasks t JOIN events e ON e.id = t.event_id WHERE t.assignee_person_id = sqlc.arg(subject_person)::uuid),
    'invitations', (SELECT COALESCE(jsonb_agg(jsonb_build_object('event', e.name, 'role', r.name, 'invitedAt', i.created_at) ORDER BY i.created_at), '[]'::jsonb)
        FROM event_invitations i JOIN events e ON e.id = i.event_id LEFT JOIN roles r ON r.id = i.role_id
        WHERE i.person_id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountEventContent :one
SELECT ((SELECT count(*) FROM events e WHERE e.owner_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM event_tasks et WHERE et.assignee_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM event_invitations ei WHERE ei.person_id = sqlc.arg(subject_person)::uuid))::bigint AS total;

-- name: ExportOpenDayAssignments :one
-- One entry per timeslot held: the timeslot's times, the open day's overall range and status, and the kind of place.
SELECT COALESCE(jsonb_agg(jsonb_build_object('startsAt', t.starts_at, 'endsAt', t.ends_at, 'openDayStartsAt', d.starts_at, 'openDayEndsAt', d.ends_at, 'status', d.status, 'place', r.kind, 'assignedAt', a.created_at) ORDER BY t.starts_at), '[]'::jsonb)::jsonb AS document
FROM open_day_assignments a
JOIN open_days d ON d.id = a.open_day_id
JOIN open_day_timeslots t ON t.id = a.timeslot_id
JOIN open_day_staff_requirements r ON r.id = a.requirement_id
WHERE a.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountOpenDayAssignments :one
SELECT count(*)::bigint FROM open_day_assignments WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportStaffingExcusals :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('semester', p.name, 'reason', e.reason, 'createdAt', e.created_at) ORDER BY p.starts_on), '[]'::jsonb)::jsonb AS document
FROM staffing_excusals e JOIN open_day_periods p ON p.id = e.period_id WHERE e.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountStaffingExcusals :one
SELECT count(*)::bigint FROM staffing_excusals WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportRoomAccess :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('hasAccess', e.has_access, 'note', e.note, 'recordedAt', e.recorded_at) ORDER BY e.recorded_at), '[]'::jsonb)::jsonb AS document
FROM room_access_entries e WHERE e.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountRoomAccess :one
SELECT count(*)::bigint FROM room_access_entries WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportWorkingGroupMemberships :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('group', g.name, 'isLead', m.is_lead, 'joinedAt', m.joined_at) ORDER BY g.name), '[]'::jsonb)::jsonb AS document
FROM working_group_members m JOIN working_groups g ON g.id = m.group_id WHERE m.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountWorkingGroupMemberships :one
SELECT count(*)::bigint FROM working_group_members WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportWorkingGroupTasks :one
-- The subject's own tickets (text only when they wrote them), assignments, to-dos, comments, pinboard notes, status notes and machine maintenance. Follows name only the group and the time: the ticket text
-- belongs to its author.
SELECT jsonb_build_object(
    'tickets', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'kind', t.kind, 'status', t.status,
            'wrote', t.author_person_id = sqlc.arg(subject_person)::uuid,
            'assigned', t.assignee_person_id = sqlc.arg(subject_person)::uuid,
            'dueOn', t.due_on, 'createdAt', t.created_at, 'updatedAt', t.updated_at, 'closedAt', t.closed_at)
            || CASE WHEN t.author_person_id = sqlc.arg(subject_person)::uuid
                    THEN jsonb_build_object('subject', t.subject, 'body', t.body, 'useStatus', t.use_status)
                    ELSE '{}'::jsonb END
            ORDER BY t.created_at), '[]'::jsonb)
        FROM working_group_tickets t LEFT JOIN working_groups g ON g.id = t.group_id
        WHERE t.author_person_id = sqlc.arg(subject_person)::uuid OR t.assignee_person_id = sqlc.arg(subject_person)::uuid),
    'follows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('group', g.name, 'since', f.created_at) ORDER BY f.created_at), '[]'::jsonb)
        FROM working_group_ticket_followers f
        JOIN working_group_tickets t ON t.id = f.ticket_id LEFT JOIN working_groups g ON g.id = t.group_id
        WHERE f.person_id = sqlc.arg(subject_person)::uuid),
    'todos', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'title', d.title, 'dueOn', d.due_on, 'doneAt', d.done_at,
            'assigned', d.assignee_person_id = sqlc.arg(subject_person)::uuid,
            'created', d.created_by_person_id = sqlc.arg(subject_person)::uuid, 'createdAt', d.created_at) ORDER BY d.created_at), '[]'::jsonb)
        FROM working_group_todos d LEFT JOIN working_groups g ON g.id = d.group_id
        WHERE d.assignee_person_id = sqlc.arg(subject_person)::uuid OR d.created_by_person_id = sqlc.arg(subject_person)::uuid),
    'comments', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'text', c.text, 'internal', c.internal, 'on', CASE WHEN c.ticket_id IS NOT NULL THEN 'ticket' ELSE 'todo' END,
            'createdAt', c.created_at) ORDER BY c.created_at), '[]'::jsonb)
        FROM working_group_comments c
        LEFT JOIN working_group_tickets ct ON ct.id = c.ticket_id
        LEFT JOIN working_group_todos cd ON cd.id = c.todo_id
        LEFT JOIN working_groups g ON g.id = COALESCE(ct.group_id, cd.group_id)
        WHERE c.author_person_id = sqlc.arg(subject_person)::uuid),
    'notes', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'public', n.is_public, 'text', n.text, 'createdAt', n.created_at) ORDER BY n.created_at), '[]'::jsonb)
        FROM working_group_notes n LEFT JOIN working_groups g ON g.id = n.group_id
        WHERE n.author_person_id = sqlc.arg(subject_person)::uuid),
    'statusNotes', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', s.group_name, 'item', s.item_name, 'status', s.status, 'note', s.status_note, 'until', s.status_until, 'changedAt', s.status_changed_at)
            ORDER BY s.status_changed_at), '[]'::jsonb)
        FROM (SELECT g.name AS group_name, m.name AS item_name, m.condition AS status, m.condition_note AS status_note,
                     m.condition_until AS status_until, m.condition_changed_at AS status_changed_at
              FROM machines m
              LEFT JOIN working_group_machines wm ON wm.machine_id = m.id
              LEFT JOIN working_groups g ON g.id = wm.group_id
              WHERE m.condition_changed_by = sqlc.arg(subject_person)::uuid AND m.condition_note IS NOT NULL
              UNION ALL
              SELECT g.name, pl.name, pl.status, pl.status_note, pl.status_until, pl.status_changed_at
              FROM working_group_places pl JOIN working_groups g ON g.id = pl.group_id
              WHERE pl.status_changed_by = sqlc.arg(subject_person)::uuid AND pl.status_note IS NOT NULL) s),
    'statusChanges', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'item', COALESCE(m.name, pl.name), 'status', sc.status, 'note', sc.note, 'changedAt', sc.changed_at) ORDER BY sc.changed_at), '[]'::jsonb)
        FROM working_group_status_changes sc
        LEFT JOIN machines m ON m.id = sc.machine_id
        LEFT JOIN working_group_places pl ON pl.id = sc.place_id
        WHERE sc.changed_by_person_id = sqlc.arg(subject_person)::uuid),
    'maintenancePlans', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'machine', m.name, 'task', mp.task, 'assigned', mp.assignee_person_id = sqlc.arg(subject_person)::uuid,
            'created', mp.created_by_person_id = sqlc.arg(subject_person)::uuid,
            'workingSince', CASE WHEN mp.working_by_person_id = sqlc.arg(subject_person)::uuid THEN mp.working_since END,
            'createdAt', mp.created_at) ORDER BY mp.created_at), '[]'::jsonb)
        FROM machine_maintenance_plans mp JOIN machines m ON m.id = mp.machine_id
        WHERE mp.assignee_person_id = sqlc.arg(subject_person)::uuid OR mp.created_by_person_id = sqlc.arg(subject_person)::uuid
           OR mp.working_by_person_id = sqlc.arg(subject_person)::uuid),
    'maintenanceDone', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'machine', m.name, 'kind', mr.kind, 'task', mr.task, 'note', mr.note, 'at', mr.done_at) ORDER BY mr.done_at), '[]'::jsonb)
        FROM machine_maintenance_records mr JOIN machines m ON m.id = mr.machine_id
        WHERE mr.done_by_person_id = sqlc.arg(subject_person)::uuid),
    'hourReadings', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'machine', m.name, 'hours', hr.hours, 'at', hr.read_at) ORDER BY hr.read_at), '[]'::jsonb)
        FROM machine_hour_readings hr JOIN machines m ON m.id = hr.machine_id
        WHERE hr.read_by_person_id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountWorkingGroupTasks :one
SELECT ((SELECT count(*) FROM working_group_tickets
          WHERE author_person_id = sqlc.arg(subject_person)::uuid OR assignee_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM working_group_ticket_followers WHERE person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM working_group_todos
          WHERE assignee_person_id = sqlc.arg(subject_person)::uuid OR created_by_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM working_group_comments WHERE author_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM working_group_notes WHERE author_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM machines WHERE condition_changed_by = sqlc.arg(subject_person)::uuid AND condition_note IS NOT NULL)
    + (SELECT count(*) FROM working_group_places WHERE status_changed_by = sqlc.arg(subject_person)::uuid AND status_note IS NOT NULL)
    + (SELECT count(*) FROM working_group_status_changes WHERE changed_by_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM machine_maintenance_plans
          WHERE assignee_person_id = sqlc.arg(subject_person)::uuid OR created_by_person_id = sqlc.arg(subject_person)::uuid
             OR working_by_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM machine_maintenance_records WHERE done_by_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM machine_hour_readings WHERE read_by_person_id = sqlc.arg(subject_person)::uuid))::bigint AS total;

-- name: ExportTrainingRecords :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('training', t.name, 'status', r.status, 'completedOn', r.completed_on, 'notes', r.notes, 'createdAt', r.created_at) ORDER BY t.name), '[]'::jsonb)::jsonb AS document
FROM training_records r JOIN trainings t ON t.id = r.training_id WHERE r.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountTrainingRecords :one
SELECT count(*)::bigint FROM training_records WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportWorkingGroupFinances :one
-- The subject's own purchases: what they asked for and the metadata of their receipts (never the receipt files, and
-- not the reasons other people gave when declining).
SELECT jsonb_build_object(
    'purchases', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'item', p.item, 'link', p.link, 'quantity', p.quantity, 'unitPrice', p.unit_price,
            'how', p.how, 'status', p.status, 'receiptAmount', p.receipt_amount,
            'hasAttachment', p.attachment_file_id IS NOT NULL,
            'hasReceipt', p.receipt_file_id IS NOT NULL OR p.invoice_id IS NOT NULL,
            'createdAt', p.created_at) ORDER BY p.created_at), '[]'::jsonb)
        FROM working_group_purchases p LEFT JOIN working_groups g ON g.id = p.group_id
        WHERE p.requester_person_id = sqlc.arg(subject_person)::uuid),
    'projects', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'group', g.name, 'title', pr.title, 'goal', pr.goal, 'status', pr.status,
            'plannedIncome', pr.planned_income, 'createdAt', pr.created_at) ORDER BY pr.created_at), '[]'::jsonb)
        FROM working_group_projects pr LEFT JOIN working_groups g ON g.id = pr.group_id
        WHERE pr.requester_person_id = sqlc.arg(subject_person)::uuid),
    'income', (SELECT COALESCE(jsonb_agg(jsonb_build_object('note', i.note, 'amount', i.amount, 'date', i.occurred_on,
            'createdAt', i.created_at) ORDER BY i.created_at), '[]'::jsonb)
        FROM working_group_income i WHERE i.created_by_person_id = sqlc.arg(subject_person)::uuid),
    'forms', (SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', f.kind, 'title', f.title, 'status', f.status,
            'filledIn', COALESCE(f.created_by_person_id = sqlc.arg(subject_person)::uuid, false),
            'sent', COALESCE(f.sent_by_person_id = sqlc.arg(subject_person)::uuid, false),
            'paidTo', COALESCE(f.payee_person_id = sqlc.arg(subject_person)::uuid, false),
            -- The account the money goes to, as long as the form needs it.
            'iban', CASE WHEN f.payee_person_id = sqlc.arg(subject_person)::uuid THEN f.iban END,
            'createdAt', f.created_at) ORDER BY f.created_at), '[]'::jsonb)
        FROM working_group_forms f
        WHERE sqlc.arg(subject_person)::uuid IN (f.created_by_person_id, f.sent_by_person_id, f.payee_person_id))
)::jsonb AS document;

-- name: CountWorkingGroupFinances :one
SELECT ((SELECT count(*) FROM working_group_purchases WHERE requester_person_id = sqlc.arg(subject_person)::uuid)
     + (SELECT count(*) FROM working_group_projects WHERE requester_person_id = sqlc.arg(subject_person)::uuid)
     + (SELECT count(*) FROM working_group_income WHERE created_by_person_id = sqlc.arg(subject_person)::uuid)
     + (SELECT count(*) FROM working_group_forms
        WHERE sqlc.arg(subject_person)::uuid IN (created_by_person_id, sent_by_person_id, payee_person_id)))::bigint;

-- name: ExportLabRulesConfirmations :one
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'revision', v.human_revision, 'method', c.method, 'confirmedAt', c.confirmed_at,
    'signedDate', c.signed_date, 'physicalDocumentReference', c.physical_document_reference, 'archiveNote', c.archive_note)
    ORDER BY c.confirmed_at), '[]'::jsonb)::jsonb AS document
FROM laborordnung_confirmations c JOIN laborordnung_versions v ON v.id = c.version_id
WHERE c.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountLabRulesConfirmations :one
SELECT count(*)::bigint FROM laborordnung_confirmations WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportAuditEvents :one
SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM audit_events ae WHERE ae.actor_account_id = sqlc.arg(subject_account)::uuid),
    'events', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', e.action, 'resourceType', e.resource_type, 'occurredAt', e.occurred_at) ORDER BY e.occurred_at DESC), '[]'::jsonb)
        FROM (SELECT ae.action, ae.resource_type, ae.occurred_at FROM audit_events ae WHERE ae.actor_account_id = sqlc.arg(subject_account)::uuid ORDER BY ae.occurred_at DESC LIMIT 10000) e)
)::jsonb AS document;

-- name: CountAuditEvents :one
SELECT count(*)::bigint FROM audit_events WHERE actor_account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportFinancialRecords :one
SELECT jsonb_build_object(
    'orders', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'reference', o.reference, 'status', o.status, 'currency', o.currency, 'totalAmount', o.total_amount, 'createdAt', o.created_at,
        'finalizedAt', o.finalized_at, 'cancelledAt', o.cancelled_at, 'reversedAt', o.reversed_at,
        'priceChangeReasons', (SELECT COALESCE(jsonb_agg(c.reason ORDER BY c.position), '[]'::jsonb) FROM (
            SELECT i.position, i.change_reason AS reason FROM order_items i WHERE i.order_id = o.id AND i.removed_at IS NULL AND i.change_reason IS NOT NULL
            UNION ALL SELECT 2147483647, o.change_reason WHERE o.change_reason IS NOT NULL) c)) ORDER BY o.created_at), '[]'::jsonb)
        FROM orders o WHERE o.customer_person_id = sqlc.arg(subject_person)::uuid),
    'invoiceRequests', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'reference', r.reference, 'state', r.state, 'role', CASE WHEN d.recipient_person_id = sqlc.arg(subject_person)::uuid THEN 'recipient' ELSE 'contact' END,
        'recipientName', d.recipient_name, 'contactName', d.contact_name, 'createdAt', r.created_at) ORDER BY r.created_at), '[]'::jsonb)
        FROM external_invoice_request_details d JOIN external_invoice_requests r ON r.id = d.request_id
        WHERE d.recipient_person_id = sqlc.arg(subject_person)::uuid OR d.contact_person_id = sqlc.arg(subject_person)::uuid),
    'cashMovementsRecorded', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'reference', m.reference, 'kind', m.kind, 'amount', m.amount, 'reason', m.reason, 'occurredAt', m.occurred_at) ORDER BY m.occurred_at), '[]'::jsonb)
        FROM cash_movements m WHERE m.recorded_by_person_id = sqlc.arg(subject_person)::uuid),
    'cashCountsRecorded', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'reference', c.reference, 'countedAmount', c.counted_amount, 'expectedAmount', c.expected_amount,
        'difference', c.difference, 'reason', c.reason, 'note', c.note, 'countedAt', c.counted_at) ORDER BY c.counted_at), '[]'::jsonb)
        FROM cash_counts c WHERE c.recorded_by_person_id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountFinancialRecords :one
SELECT ((SELECT count(*) FROM orders o WHERE o.customer_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM external_invoice_request_details eird WHERE eird.recipient_person_id = sqlc.arg(subject_person)::uuid OR eird.contact_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM cash_movements cm WHERE cm.recorded_by_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM cash_counts cc WHERE cc.recorded_by_person_id = sqlc.arg(subject_person)::uuid))::bigint AS total;

-- name: CountOrderOperations :one
SELECT count(*)::bigint FROM order_operations WHERE actor_account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportOrganizationMemberships :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('organization', o.name, 'kind', o.kind, 'addedAt', m.added_at) ORDER BY o.name), '[]'::jsonb)::jsonb AS document
FROM organization_members m JOIN organizations o ON o.id = m.organization_id WHERE m.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountOrganizationMemberships :one
SELECT count(*)::bigint FROM organization_members WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportMachineJobs :one
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'displayId', j.display_id, 'machine', m.name, 'title', j.title, 'notes', j.notes,
    'role', CASE WHEN j.customer_person_id = sqlc.arg(subject_person)::uuid AND j.operator_person_id = sqlc.arg(subject_person)::uuid THEN 'customer_and_operator'
                 WHEN j.customer_person_id = sqlc.arg(subject_person)::uuid THEN 'customer' ELSE 'operator' END,
    'effectivePrice', j.effective_price, 'createdAt', j.created_at, 'deletedAt', j.deleted_at) ORDER BY j.created_at), '[]'::jsonb)::jsonb AS document
FROM machine_jobs j JOIN machines m ON m.id = j.machine_id
WHERE j.customer_person_id = sqlc.arg(subject_person)::uuid OR j.operator_person_id = sqlc.arg(subject_person)::uuid;

-- name: CountMachineJobs :one
SELECT count(*)::bigint FROM machine_jobs WHERE customer_person_id = sqlc.arg(subject_person)::uuid OR operator_person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportNotifications :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', n.kind, 'title', n.title, 'createdAt', n.created_at, 'readAt', r.read_at) ORDER BY n.created_at), '[]'::jsonb)::jsonb AS document
FROM inbox_recipients r JOIN inbox_notifications n ON n.id = r.notification_id WHERE r.account_id = sqlc.arg(subject_account)::uuid;

-- name: CountNotifications :one
SELECT count(*)::bigint FROM inbox_recipients WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportGuideProgress :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('guideId', guide_id, 'status', status, 'updatedAt', updated_at) ORDER BY guide_id), '[]'::jsonb)::jsonb AS document
FROM account_guide_progress WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: CountGuideProgress :one
SELECT count(*)::bigint FROM account_guide_progress WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportAccountPreferences :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'value', value, 'updatedAt', updated_at) ORDER BY key), '[]'::jsonb)::jsonb AS document
FROM account_preferences WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: CountAccountPreferences :one
SELECT count(*)::bigint FROM account_preferences WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: ExportCalendarFeed :one
-- Existence and dates only; the link's token is not stored and cannot be exported.
SELECT COALESCE(
    (SELECT jsonb_build_object('active', true, 'createdAt', f.created_at, 'lastUsedAt', f.last_used_at)
     FROM calendar_feeds f WHERE f.person_id = sqlc.arg(subject_person)::uuid),
    jsonb_build_object('active', false)
)::jsonb AS document;

-- name: CountCalendarFeed :one
SELECT count(*)::bigint FROM calendar_feeds WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportNotificationConsents :one
SELECT jsonb_build_object(
    'consents', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'category', c.name, 'granted', n.granted, 'textVersion', n.text_version, 'answeredAt', n.answered_at,
        'place', n.place) ORDER BY c.position, c.id)
        FROM notification_consents n JOIN notification_categories c ON c.id = n.category_id
        WHERE n.person_id = sqlc.arg(subject_person)::uuid), '[]'::jsonb)
)::jsonb AS document;

-- name: CountNotificationConsents :one
SELECT (SELECT count(*) FROM notification_consents WHERE person_id = sqlc.arg(subject_person)::uuid)::bigint;

-- name: ExportNotificationRules :one
SELECT jsonb_build_object(
    'rules', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', r.name, 'enabled', r.enabled,
        'createdAt', r.created_at, 'definition', r.definition) ORDER BY r.created_at, r.id)
        FROM notification_rules r WHERE r.owner_account_id = sqlc.arg(subject_account)::uuid), '[]'::jsonb),
    'channelChoices', COALESCE((SELECT jsonb_agg(jsonb_build_object('rule', r.name, 'inApp', p.in_app,
        'email', p.email, 'push', p.push) ORDER BY r.name, r.id)
        FROM notification_rule_preferences p JOIN notification_rules r ON r.id = p.rule_id
        WHERE p.account_id = sqlc.arg(subject_account)::uuid), '[]'::jsonb)
)::jsonb AS document;

-- name: CountNotificationRules :one
SELECT ((SELECT count(*) FROM notification_rules WHERE owner_account_id = sqlc.arg(subject_account)::uuid)
    + (SELECT count(*) FROM notification_rule_preferences WHERE account_id = sqlc.arg(subject_account)::uuid))::bigint;

-- name: ExportNotificationDeliveries :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('rule', f.rule_name, 'firedAt', f.created_at, 'channel', r.channel,
    'status', r.status, 'sentAt', r.sent_at) ORDER BY r.sent_at, r.id), '[]'::jsonb)::jsonb AS document
FROM notification_firing_recipients r JOIN notification_firings f ON f.id = r.firing_id
WHERE r.person_id = sqlc.arg(subject_person)::uuid;

-- name: CountNotificationDeliveries :one
SELECT count(*)::bigint FROM notification_firing_recipients WHERE person_id = sqlc.arg(subject_person)::uuid;

-- name: ExportActorReferences :one
-- Counts of records that name the account as the acting staff member (no content, the records belong to others).
SELECT jsonb_build_object(
    'visitsCheckedIn', (SELECT count(*) FROM visits v WHERE v.checked_in_by_account_id = sqlc.arg(subject_account)::uuid OR v.checked_out_by_account_id = sqlc.arg(subject_account)::uuid),
    'trainingRecordsRecorded', (SELECT count(*) FROM training_records tr WHERE tr.recorded_by_account_id = sqlc.arg(subject_account)::uuid),
    'labRulesConfirmed', (SELECT count(*) FROM laborordnung_confirmations lr WHERE lr.confirmed_by_account_id = sqlc.arg(subject_account)::uuid),
    'ordersCreated', (SELECT count(*) FROM orders o WHERE o.created_by_account_id = sqlc.arg(subject_account)::uuid),
    'paymentsRecorded', (SELECT count(*) FROM payments p WHERE p.actor_account_id = sqlc.arg(subject_account)::uuid),
    'eventsCreated', (SELECT count(*) FROM events e WHERE e.created_by_account_id = sqlc.arg(subject_account)::uuid),
    'eventAssignmentsCreated', (SELECT count(*) FROM event_shift_assignments esa WHERE esa.created_by_account_id = sqlc.arg(subject_account)::uuid),
    'rolesAssigned', (SELECT count(*) FROM person_roles pr WHERE pr.assigned_by_account_id = sqlc.arg(subject_account)::uuid),
    'filesCreated', (SELECT count(*) FROM files f WHERE f.created_by_account_id = sqlc.arg(subject_account)::uuid),
    'notificationsSent', (SELECT count(*) FROM inbox_notifications notif WHERE notif.created_by_account_id = sqlc.arg(subject_account)::uuid)
)::jsonb AS document;

-- name: ExportPrivacyRecords :one
SELECT jsonb_build_object(
    'holds', (SELECT COALESCE(jsonb_agg(jsonb_build_object('reason', h.reason, 'createdAt', h.created_at, 'releasedAt', h.released_at) ORDER BY h.created_at), '[]'::jsonb)
        FROM privacy_retention_holds h WHERE h.subject_person_id = sqlc.arg(subject_person)::uuid),
    'requests', (SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', r.kind, 'status', r.status, 'receivedAt', r.received_at, 'completedAt', r.completed_at) ORDER BY r.received_at), '[]'::jsonb)
        FROM privacy_subject_requests r WHERE r.subject_person_id = sqlc.arg(subject_person)::uuid)
)::jsonb AS document;

-- name: CountPrivacyRecords :one
SELECT ((SELECT count(*) FROM privacy_retention_holds prh WHERE prh.subject_person_id = sqlc.arg(subject_person)::uuid)
    + (SELECT count(*) FROM privacy_subject_requests psr WHERE psr.subject_person_id = sqlc.arg(subject_person)::uuid))::bigint AS total;

-- name: ExportPushDevices :one
SELECT COALESCE(jsonb_agg(jsonb_build_object('device', device_label, 'createdAt', created_at, 'lastSeenAt', last_seen_at) ORDER BY created_at), '[]'::jsonb)::jsonb AS document
FROM push_subscriptions WHERE account_id = sqlc.arg(subject_account)::uuid;

-- name: CountPushDevices :one
SELECT count(*)::bigint FROM push_subscriptions WHERE account_id = sqlc.arg(subject_account)::uuid;
