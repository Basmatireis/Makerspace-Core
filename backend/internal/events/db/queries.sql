-- name: CreateEvent :one
INSERT INTO events (
    id, name, internal_description, location, owner_person_id, public_id, created_by_account_id, color
) VALUES (
    sqlc.arg(id), sqlc.arg(name), sqlc.narg(internal_description), sqlc.narg(location),
    sqlc.narg(owner_person_id), sqlc.arg(public_id), sqlc.narg(created_by_account_id), sqlc.narg(color)
) RETURNING *;

-- name: GetEvent :one
SELECT * FROM events WHERE id = sqlc.arg(id);

-- name: GetEventForUpdate :one
SELECT * FROM events WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: GetEventByPublicID :one
SELECT * FROM events WHERE public_id = sqlc.arg(public_id) AND is_public;

-- name: UpdateEvent :one
UPDATE events
SET name = sqlc.arg(name), internal_description = sqlc.narg(internal_description),
    location = sqlc.narg(location), owner_person_id = sqlc.narg(owner_person_id), color = sqlc.narg(color),
    public_title = sqlc.narg(public_title), public_description = sqlc.narg(public_description),
    public_location = sqlc.narg(public_location), public_title_en = sqlc.narg(public_title_en),
    public_description_en = sqlc.narg(public_description_en), public_location_en = sqlc.narg(public_location_en),
    public_signup_enabled = sqlc.arg(public_signup_enabled),
    -- Absent keeps the pin; pinning again keeps the original time.
    pinned_at = CASE
        WHEN sqlc.narg(pinned)::boolean IS NULL THEN pinned_at
        WHEN sqlc.narg(pinned)::boolean THEN coalesce(pinned_at, now())
    END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: TransitionEvent :one
UPDATE events
SET status = sqlc.arg(status), closed_at = sqlc.narg(closed_at),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: SetEventPublication :one
UPDATE events
SET is_public = sqlc.arg(is_public),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: RotateEventPublicID :one
UPDATE events SET public_id = sqlc.arg(public_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: CountEventAssignmentHistory :one
SELECT count(*) FROM event_shift_assignments WHERE event_id = sqlc.arg(event_id);

-- name: DeleteDraftEvent :one
DELETE FROM events
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status = 'draft'
RETURNING id;

-- name: EventPublicationFacts :one
SELECT
    EXISTS (SELECT 1 FROM event_sessions es WHERE es.event_id = sqlc.arg(event_id) AND es.status = 'scheduled') AS has_session,
    EXISTS (SELECT 1 FROM event_shifts esh WHERE esh.event_id = sqlc.arg(event_id) AND esh.status <> 'cancelled') AS has_shift,
    EXISTS (SELECT 1 FROM event_sessions es WHERE es.event_id = sqlc.arg(event_id) AND es.status = 'scheduled' AND es.is_public) AS has_public_session,
    EXISTS (SELECT 1 FROM event_shifts esh WHERE esh.event_id = sqlc.arg(event_id) AND esh.status <> 'cancelled' AND esh.is_public) AS has_public_shift,
    EXISTS (
        SELECT 1 FROM event_shifts sh
        JOIN event_shift_requirements r ON r.shift_id = sh.id
        WHERE sh.event_id = sqlc.arg(event_id) AND sh.status <> 'cancelled' AND sh.is_public
    ) AS has_public_requirement;

-- name: CreateEventSession :one
INSERT INTO event_sessions (
    id, event_id, name, location, description, name_en, location_en, description_en, starts_at, ends_at, is_public, status
)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.narg(name), sqlc.narg(location), sqlc.narg(description),
        sqlc.narg(name_en), sqlc.narg(location_en), sqlc.narg(description_en),
        sqlc.arg(starts_at), sqlc.arg(ends_at), sqlc.arg(is_public), sqlc.arg(status))
RETURNING *;

-- name: ListEventSessions :many
SELECT * FROM event_sessions WHERE event_id = sqlc.arg(event_id) ORDER BY starts_at, id;

-- name: GetEventSession :one
SELECT * FROM event_sessions WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: UpdateEventSession :one
UPDATE event_sessions
SET name = sqlc.narg(name), location = sqlc.narg(location), description = sqlc.narg(description),
    name_en = sqlc.narg(name_en), location_en = sqlc.narg(location_en), description_en = sqlc.narg(description_en),
    starts_at = sqlc.arg(starts_at), ends_at = sqlc.arg(ends_at), is_public = sqlc.arg(is_public),
    status = sqlc.arg(status), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventSession :one
DELETE FROM event_sessions
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: CreateEventTaskList :one
INSERT INTO event_task_lists (id, event_id, name, description, sort_order)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(name), sqlc.narg(description), sqlc.arg(sort_order)) RETURNING *;

-- name: ListEventTaskLists :many
SELECT * FROM event_task_lists WHERE event_id = sqlc.arg(event_id) ORDER BY sort_order, id;

-- name: GetEventTaskList :one
SELECT * FROM event_task_lists WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: UpdateEventTaskList :one
UPDATE event_task_lists
SET name = sqlc.arg(name), description = sqlc.narg(description), sort_order = sqlc.arg(sort_order),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventTaskList :one
DELETE FROM event_task_lists
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: CreateEventTask :one
INSERT INTO event_tasks (
    id, event_id, task_list_id, title, description, status, important, assignee_person_id,
    due_at, completed_at, completed_by_account_id, sort_order, created_by_account_id
) VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.narg(task_list_id), sqlc.arg(title), sqlc.narg(description),
    sqlc.arg(status), sqlc.arg(important), sqlc.narg(assignee_person_id), sqlc.narg(due_at),
    sqlc.narg(completed_at), sqlc.narg(completed_by_account_id), sqlc.arg(sort_order), sqlc.narg(created_by_account_id)
) RETURNING *;

-- name: ListEventTasks :many
SELECT * FROM event_tasks WHERE event_id = sqlc.arg(event_id) ORDER BY task_list_id NULLS FIRST, sort_order, id;

-- name: ListFilteredEventTasks :many
-- assignee_person_id narrows to one assignee, overdue_before to open tasks due before that time.
SELECT * FROM event_tasks
WHERE event_id = sqlc.arg(event_id)
  AND (sqlc.narg(assignee_person_id)::uuid IS NULL OR assignee_person_id = sqlc.narg(assignee_person_id)::uuid)
  AND (sqlc.arg(include_done)::boolean OR status <> 'done')
  AND (sqlc.narg(overdue_before)::timestamptz IS NULL
       OR (status = 'open' AND due_at < sqlc.narg(overdue_before)::timestamptz))
ORDER BY task_list_id NULLS FIRST, sort_order, id;

-- name: GetEventTask :one
SELECT * FROM event_tasks WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: UpdateEventTask :one
UPDATE event_tasks
SET task_list_id = sqlc.narg(task_list_id), title = sqlc.arg(title), description = sqlc.narg(description),
    status = sqlc.arg(status), important = sqlc.arg(important), assignee_person_id = sqlc.narg(assignee_person_id),
    due_at = sqlc.narg(due_at), completed_at = sqlc.narg(completed_at),
    completed_by_account_id = sqlc.narg(completed_by_account_id), sort_order = sqlc.arg(sort_order),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventTask :one
DELETE FROM event_tasks
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: CreateEventShift :one
INSERT INTO event_shifts (
    id, event_id, session_id, name, description, starts_at, ends_at,
    signup_opens_at, signup_closes_at, is_public, status, eligible_only
) VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.narg(session_id), sqlc.arg(name), sqlc.narg(description),
    sqlc.arg(starts_at), sqlc.arg(ends_at), sqlc.narg(signup_opens_at), sqlc.narg(signup_closes_at),
    sqlc.arg(is_public), sqlc.arg(status), sqlc.arg(eligible_only)
) RETURNING *;

-- name: ListEventShifts :many
SELECT sh.*, s.status AS session_status
FROM event_shifts sh
LEFT JOIN event_sessions s ON s.id = sh.session_id
WHERE sh.event_id = sqlc.arg(event_id)
ORDER BY sh.starts_at, sh.id;

-- name: GetEventShift :one
SELECT sh.*, s.status AS session_status
FROM event_shifts sh
LEFT JOIN event_sessions s ON s.id = sh.session_id
WHERE sh.id = sqlc.arg(id) AND sh.event_id = sqlc.arg(event_id);

-- name: UpdateEventShift :one
UPDATE event_shifts
SET session_id = sqlc.narg(session_id), name = sqlc.arg(name), description = sqlc.narg(description),
    starts_at = sqlc.arg(starts_at), ends_at = sqlc.arg(ends_at),
    signup_opens_at = sqlc.narg(signup_opens_at), signup_closes_at = sqlc.narg(signup_closes_at),
    is_public = sqlc.arg(is_public), status = sqlc.arg(status), eligible_only = sqlc.arg(eligible_only),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventShift :one
DELETE FROM event_shifts
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: CreateEventRequirement :one
INSERT INTO event_shift_requirements (
    id, event_id, shift_id, name, description, required_count, eligibility_mode, public_signup, is_public
)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(shift_id), sqlc.arg(name), sqlc.narg(description),
        sqlc.arg(required_count), sqlc.arg(eligibility_mode), sqlc.arg(public_signup), sqlc.arg(is_public))
RETURNING *;

-- name: ListEventRequirements :many
SELECT r.*,
       count(a.id) FILTER (WHERE a.status = 'active')::bigint AS filled_count
FROM event_shift_requirements r
LEFT JOIN event_shift_assignments a ON a.requirement_id = r.id
WHERE r.event_id = sqlc.arg(event_id)
GROUP BY r.id
ORDER BY r.shift_id, lower(r.name), r.id;

-- name: GetEventRequirement :one
SELECT * FROM event_shift_requirements
WHERE id = sqlc.arg(id) AND shift_id = sqlc.arg(shift_id) AND event_id = sqlc.arg(event_id);

-- name: GetEventRequirementForUpdate :one
SELECT * FROM event_shift_requirements
WHERE id = sqlc.arg(id) AND shift_id = sqlc.arg(shift_id) AND event_id = sqlc.arg(event_id)
FOR UPDATE;

-- name: UpdateEventRequirement :one
UPDATE event_shift_requirements
SET name = sqlc.arg(name), description = sqlc.narg(description), required_count = sqlc.arg(required_count),
    eligibility_mode = sqlc.arg(eligibility_mode), public_signup = sqlc.arg(public_signup),
    is_public = sqlc.arg(is_public), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND shift_id = sqlc.arg(shift_id) AND event_id = sqlc.arg(event_id)
  AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventRequirement :one
DELETE FROM event_shift_requirements
WHERE id = sqlc.arg(id) AND shift_id = sqlc.arg(shift_id) AND event_id = sqlc.arg(event_id)
  AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: ReplaceEventRequirementRoles :exec
DELETE FROM event_shift_requirement_roles WHERE requirement_id = sqlc.arg(requirement_id);

-- name: AddEventRequirementRole :exec
INSERT INTO event_shift_requirement_roles (requirement_id, role_id)
VALUES (sqlc.arg(requirement_id), sqlc.arg(role_id));

-- name: ListEventRequirementRoleIDs :many
SELECT role_id FROM event_shift_requirement_roles WHERE requirement_id = sqlc.arg(requirement_id) ORDER BY role_id;

-- name: CountActiveEventRequirementAssignments :one
SELECT count(*) FROM event_shift_assignments WHERE requirement_id = sqlc.arg(requirement_id) AND status = 'active';

-- name: PersonEligibleForEventRequirement :one
SELECT r.eligibility_mode = 'anyone' OR EXISTS (
    SELECT 1 FROM event_shift_requirement_roles rr
    JOIN person_roles pr ON pr.role_id = rr.role_id
    WHERE rr.requirement_id = r.id AND pr.person_id = sqlc.arg(person_id)
) AS eligible
FROM event_shift_requirements r WHERE r.id = sqlc.arg(requirement_id);

-- name: CountEventRequirementRoles :one
SELECT count(*) FROM event_shift_requirement_roles WHERE requirement_id = sqlc.arg(requirement_id);

-- name: CreateEventAssignment :one
INSERT INTO event_shift_assignments (
    id, event_id, shift_id, requirement_id, person_id,
    first_name_snapshot, last_name_snapshot, email_snapshot, email_normalized,
    source, created_by_account_id, management_token_digest, conflict_overridden_by_account_id
) VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(shift_id), sqlc.arg(requirement_id), sqlc.narg(person_id),
    sqlc.arg(first_name_snapshot), sqlc.arg(last_name_snapshot), sqlc.narg(email_snapshot), sqlc.narg(email_normalized),
    sqlc.arg(source), sqlc.narg(created_by_account_id),
    sqlc.narg(management_token_digest), sqlc.narg(conflict_overridden_by_account_id)
) RETURNING *;

-- name: ListEventAssignments :many
SELECT a.*, p.first_name AS person_first_name, p.last_name AS person_last_name
FROM event_shift_assignments a
LEFT JOIN people p ON p.id = a.person_id
WHERE a.event_id = sqlc.arg(event_id)
ORDER BY a.created_at, a.id;

-- name: ListOwnEventAssignments :many
SELECT a.* FROM event_shift_assignments a
JOIN events e ON e.id = a.event_id
WHERE e.public_id = sqlc.arg(public_id) AND e.is_public AND a.person_id = sqlc.arg(person_id)
ORDER BY a.created_at, a.id;

-- name: GetEventAssignment :one
SELECT * FROM event_shift_assignments WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: GetEventAssignmentForUpdate :one
SELECT * FROM event_shift_assignments WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) FOR UPDATE;

-- name: GetEventAssignmentByTokenDigest :one
SELECT * FROM event_shift_assignments WHERE management_token_digest = sqlc.arg(management_token_digest);

-- name: GetEventAssignmentByTokenDigestForUpdate :one
SELECT * FROM event_shift_assignments WHERE management_token_digest = sqlc.arg(management_token_digest) FOR UPDATE;

-- name: UpdateEventAssignmentContact :one
UPDATE event_shift_assignments
SET first_name_snapshot = sqlc.arg(first_name_snapshot), last_name_snapshot = sqlc.arg(last_name_snapshot),
    email_snapshot = sqlc.narg(email_snapshot), email_normalized = sqlc.narg(email_normalized),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status = 'active' AND personal_data_erased_at IS NULL
RETURNING *;

-- name: MoveEventAssignment :one
UPDATE event_shift_assignments
SET shift_id = sqlc.arg(shift_id), requirement_id = sqlc.arg(requirement_id),
    conflict_overridden_by_account_id = sqlc.narg(conflict_overridden_by_account_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status = 'active' AND personal_data_erased_at IS NULL
RETURNING *;

-- name: CancelEventAssignment :one
UPDATE event_shift_assignments
SET status = 'cancelled', cancelled_at = now(), cancelled_by_account_id = sqlc.narg(cancelled_by_account_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status = 'active'
RETURNING *;

-- name: LinkEventAssignmentPerson :one
UPDATE event_shift_assignments
SET person_id = sqlc.arg(person_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND status = 'active' AND personal_data_erased_at IS NULL
RETURNING *;

-- name: LockPersonForEventAssignment :one
SELECT id FROM people WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: LockEventRequirement :one
SELECT * FROM event_shift_requirements
WHERE id = sqlc.arg(id)
FOR UPDATE;

-- name: FindPersonEventShiftConflicts :many
SELECT a.id, sh.starts_at, sh.ends_at
FROM event_shift_assignments a
JOIN event_shifts sh ON sh.id = a.shift_id
WHERE a.person_id = sqlc.arg(person_id) AND a.status = 'active'
  AND a.id <> sqlc.arg(exclude_assignment_id)
  AND sh.status <> 'cancelled'
  AND sh.starts_at < sqlc.arg(ends_at) AND sh.ends_at > sqlc.arg(starts_at)
ORDER BY sh.starts_at, a.id;

-- name: FindContactEventShiftConflicts :many
SELECT a.id, sh.starts_at, sh.ends_at
FROM event_shift_assignments a
JOIN event_shifts sh ON sh.id = a.shift_id
WHERE a.status = 'active' AND a.id <> sqlc.arg(exclude_assignment_id)
  AND sh.status <> 'cancelled'
  AND sqlc.narg(email_normalized)::text IS NOT NULL AND a.email_normalized = sqlc.narg(email_normalized)
  AND sh.starts_at < sqlc.arg(ends_at) AND sh.ends_at > sqlc.arg(starts_at)
ORDER BY sh.starts_at, a.id;

-- name: AdvisoryLockEventContact :exec
SELECT pg_advisory_xact_lock(sqlc.arg(lock_key));

-- name: ListEventEligibilityRoles :many
SELECT id, name FROM roles ORDER BY system_key DESC NULLS LAST, lower(name), id;

-- name: FindEventPeople :many
SELECT p.id, p.first_name, p.last_name, p.email
FROM people p
WHERE (sqlc.arg(search)::text = ''
       OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(btrim(p.email)) = lower(sqlc.arg(search)::text)
       OR (sqlc.arg(match_email_part)::boolean
           AND strpos(lower(p.email), lower(sqlc.arg(search)::text)) > 0))
  AND (NOT sqlc.arg(checked_in)::boolean
       OR EXISTS (SELECT 1 FROM visits v WHERE v.person_id = p.id AND v.status = 'checked_in'))
ORDER BY strpos(' ' || lower(p.first_name || ' ' || p.last_name) || ' ', ' ' || lower(sqlc.arg(search)::text) || ' ') > 0 DESC,
         p.last_name, p.first_name, p.id
LIMIT sqlc.arg(page_limit);

-- name: GetEventPerson :one
SELECT id, first_name, last_name, email FROM people WHERE id = sqlc.arg(id);

-- name: FindEventPeopleByExactContact :many
SELECT p.id, p.first_name, p.last_name, p.email
FROM people p
WHERE lower(btrim(p.email)) = sqlc.arg(email_normalized)::text
ORDER BY p.last_name, p.first_name, p.id
LIMIT 20;

-- name: CreateEventFile :one
INSERT INTO event_files (id, event_id, file_id, description, visibility, is_banner)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(file_id), sqlc.narg(description), sqlc.arg(visibility), sqlc.arg(is_banner))
RETURNING *;

-- name: ListEventFiles :many
SELECT ef.*, f.original_filename, f.content_type, f.size_bytes, f.created_at AS file_created_at
FROM event_files ef JOIN files f ON f.id = ef.file_id
WHERE ef.event_id = sqlc.arg(event_id)
ORDER BY ef.created_at, ef.id;

-- name: GetEventFile :one
SELECT ef.*, f.original_filename, f.content_type, f.size_bytes, f.storage_key
FROM event_files ef JOIN files f ON f.id = ef.file_id
WHERE ef.id = sqlc.arg(id) AND ef.event_id = sqlc.arg(event_id);

-- name: GetPublicEventFile :one
SELECT ef.*, f.original_filename, f.content_type, f.size_bytes, f.storage_key
FROM event_files ef JOIN files f ON f.id = ef.file_id JOIN events e ON e.id = ef.event_id
WHERE ef.id = sqlc.arg(id) AND e.public_id = sqlc.arg(public_id) AND e.is_public AND ef.visibility = 'public';

-- name: EventBannerExists :one
SELECT EXISTS (
    SELECT 1 FROM event_files WHERE event_id = sqlc.arg(event_id) AND is_banner
);

-- name: ClearOtherEventBanners :exec
UPDATE event_files
SET is_banner = false, banner_text_color = NULL, banner_background_color = NULL, version = version + 1, updated_at = now()
WHERE event_id = sqlc.arg(event_id) AND is_banner AND id <> sqlc.arg(excluded_id);

-- name: SetEventDrawings :one
UPDATE events
SET overview_drawing = sqlc.narg(overview_drawing), page_drawing = sqlc.narg(page_drawing),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- An image that is used nowhere any more becomes internal, or visitors would find it among the downloads.
-- name: ReleaseEventBanner :exec
UPDATE event_files
SET is_banner = is_banner AND NOT sqlc.arg(of_page)::boolean,
    is_overview_banner = is_overview_banner AND sqlc.arg(of_page)::boolean,
    banner_text_color = CASE WHEN sqlc.arg(of_page)::boolean THEN NULL ELSE banner_text_color END,
    banner_background_color = CASE WHEN sqlc.arg(of_page)::boolean THEN NULL ELSE banner_background_color END,
    visibility = CASE WHEN is_banner AND is_overview_banner THEN visibility ELSE 'internal' END,
    version = version + 1, updated_at = now()
WHERE event_id = sqlc.arg(event_id) AND id <> sqlc.arg(excluded_id)
  AND CASE WHEN sqlc.arg(of_page)::boolean THEN is_banner ELSE is_overview_banner END;

-- name: UseEventFileAsBanner :exec
UPDATE event_files
SET is_banner = is_banner OR sqlc.arg(of_page)::boolean,
    is_overview_banner = is_overview_banner OR NOT sqlc.arg(of_page)::boolean,
    banner_text_color = CASE WHEN sqlc.arg(of_page)::boolean THEN sqlc.narg(text_color) ELSE banner_text_color END,
    banner_background_color = CASE WHEN sqlc.arg(of_page)::boolean THEN sqlc.narg(background_color)
                                   ELSE banner_background_color END,
    visibility = 'public', version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: EventOverviewBannerExists :one
SELECT EXISTS (
    SELECT 1 FROM event_files
    WHERE event_id = sqlc.arg(event_id) AND is_overview_banner AND visibility = 'public'
);

-- The page of an event for which nothing was chosen shows the image of the overview.
-- name: GetEventBanner :one
SELECT ef.*, f.original_filename, f.content_type, f.size_bytes, f.storage_key
FROM event_files ef JOIN files f ON f.id = ef.file_id JOIN events e ON e.id = ef.event_id
WHERE ef.event_id = sqlc.arg(event_id)
  AND CASE WHEN sqlc.arg(of_page)::boolean THEN ef.is_banner OR (ef.is_overview_banner AND e.page_drawing IS NULL)
           ELSE ef.is_overview_banner END
ORDER BY ef.is_banner = sqlc.arg(of_page)::boolean DESC
LIMIT 1;

-- name: GetPublicEventBanner :one
SELECT ef.*, f.original_filename, f.content_type, f.size_bytes, f.storage_key
FROM event_files ef JOIN files f ON f.id = ef.file_id JOIN events e ON e.id = ef.event_id
WHERE e.public_id = sqlc.arg(public_id) AND e.is_public AND ef.visibility = 'public'
  AND CASE WHEN sqlc.arg(of_page)::boolean THEN ef.is_banner OR (ef.is_overview_banner AND e.page_drawing IS NULL)
           ELSE ef.is_overview_banner END
ORDER BY ef.is_banner = sqlc.arg(of_page)::boolean DESC
LIMIT 1;

-- name: UpdateEventFile :one
UPDATE event_files
SET description = sqlc.narg(description), visibility = sqlc.arg(visibility), is_banner = sqlc.arg(is_banner),
    is_overview_banner = is_overview_banner AND sqlc.arg(visibility) = 'public',
    banner_text_color = CASE WHEN sqlc.arg(is_banner) THEN banner_text_color END,
    banner_background_color = CASE WHEN sqlc.arg(is_banner) THEN banner_background_color END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventFile :one
DELETE FROM event_files
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING file_id;

-- name: ListEventFileIDsForDelete :many
SELECT file_id FROM event_files WHERE event_id = sqlc.arg(event_id) ORDER BY id;

-- name: ScrubEventAssignmentsForPerson :many
UPDATE event_shift_assignments
SET person_id = NULL, first_name_snapshot = NULL, last_name_snapshot = NULL,
    email_snapshot = NULL, email_normalized = NULL,
    management_token_digest = NULL, personal_data_erased_at = COALESCE(personal_data_erased_at, now()),
    version = version + 1, updated_at = now()
WHERE person_id = sqlc.arg(person_id)
RETURNING id, event_id;

-- name: ListExpiredEventAssignmentsForUpdate :many
SELECT a.id, a.event_id
FROM event_shift_assignments a
JOIN events e ON e.id = a.event_id
WHERE e.closed_at IS NOT NULL AND e.closed_at < sqlc.arg(cutoff)
  AND a.personal_data_erased_at IS NULL AND NOT a.is_anonymous
ORDER BY a.id
FOR UPDATE OF a;

-- name: EraseEventAssignmentPersonalData :one
UPDATE event_shift_assignments
SET first_name_snapshot = NULL, last_name_snapshot = NULL,
    email_snapshot = NULL, email_normalized = NULL,
    management_token_digest = NULL, personal_data_erased_at = now(),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND personal_data_erased_at IS NULL
RETURNING *;

-- name: ListUpcomingPublicEventSessions :many
-- One row per event: its next public scheduled session. Only already publicly visible events
-- (published, with a public title) that are still draft or confirmed; returns nothing internal.
SELECT title, starts_at, ends_at, location FROM (
    SELECT DISTINCT ON (e.id) e.public_title::text AS title, es.starts_at, es.ends_at,
           COALESCE(NULLIF(btrim(es.location), ''), e.public_location, '')::text AS location
    FROM events e JOIN event_sessions es ON es.event_id = e.id
    WHERE e.is_public AND e.public_title IS NOT NULL AND e.status IN ('draft', 'confirmed')
      AND es.is_public AND es.status = 'scheduled' AND es.ends_at > sqlc.arg(now)::timestamptz
    ORDER BY e.id, es.starts_at
) upcoming
ORDER BY starts_at, title
LIMIT sqlc.arg(row_limit)::int;

-- name: ListPublicEventSessionsBetween :many
-- Every public scheduled session of a publicly visible event that overlaps [range_start, range_end), past ones
-- included; for calendar views. The caller uses the event's id only to derive a missing colour. The English location
-- belongs to the place that is shown, so a session with its own place never gets the event's.
SELECT e.id, e.public_id, e.color, e.public_title::text AS title, e.public_title_en AS title_en, es.starts_at, es.ends_at,
       COALESCE(NULLIF(btrim(es.location), ''), e.public_location, '')::text AS location,
       COALESCE(CASE WHEN NULLIF(btrim(es.location), '') IS NULL THEN e.public_location_en ELSE es.location_en END, '')::text
           AS location_en
FROM events e JOIN event_sessions es ON es.event_id = e.id
WHERE e.is_public AND e.public_title IS NOT NULL AND e.status IN ('draft', 'confirmed', 'completed')
  AND es.is_public AND es.status = 'scheduled'
  AND es.starts_at < sqlc.arg(range_end)::timestamptz AND es.ends_at > sqlc.arg(range_start)::timestamptz
ORDER BY es.starts_at, e.public_title, es.id
LIMIT sqlc.arg(row_limit)::int;

-- name: ListPublicEventPage :many
-- Published events with the time of their public programme, else of their public shifts; an event that shows neither is
-- left out. Past are completed events and confirmed ones that have ended, latest first; otherwise everything that has
-- not ended yet, cancelled events included, earliest first.
WITH dated AS (
    SELECT e.id, e.status, COALESCE(programme.starts_at, helping.starts_at) AS starts_at,
           COALESCE(programme.ends_at, helping.ends_at) AS ends_at
    FROM events e
    LEFT JOIN LATERAL (
        SELECT min(es.starts_at) AS starts_at, max(es.ends_at) AS ends_at FROM event_sessions es
        WHERE es.event_id = e.id AND es.is_public AND es.status = 'scheduled'
    ) programme ON true
    LEFT JOIN LATERAL (
        SELECT min(sh.starts_at) AS starts_at, max(sh.ends_at) AS ends_at FROM event_shifts sh
        WHERE sh.event_id = e.id AND sh.is_public AND sh.status <> 'cancelled'
    ) helping ON true
    WHERE e.is_public AND e.public_title IS NOT NULL
)
SELECT sqlc.embed(events), d.starts_at::timestamptz AS starts_at, d.ends_at::timestamptz AS ends_at
FROM dated d JOIN events ON events.id = d.id
WHERE d.starts_at IS NOT NULL
  AND CASE WHEN sqlc.arg(past)::boolean
        THEN d.status = 'completed' OR (d.status = 'confirmed' AND d.ends_at <= sqlc.arg(now)::timestamptz)
        ELSE d.status <> 'completed' AND d.ends_at > sqlc.arg(now)::timestamptz
      END
ORDER BY CASE WHEN sqlc.arg(past)::boolean THEN d.starts_at END DESC, d.starts_at, d.id
LIMIT sqlc.arg(page_limit)::int OFFSET sqlc.arg(page_offset)::int;

-- name: ListOwnComingUpShifts :many
-- Active shift assignments of the person on shifts that have not ended, across confirmed and completed events (drafts
-- are invisible to helpers, cancelled events do not take place). public_id is returned only for public events.
SELECT a.id AS assignment_id, a.version, e.id AS event_id, e.status AS event_status,
       COALESCE(CASE WHEN e.is_public THEN e.public_id END, '')::text AS public_id,
       COALESCE(e.public_title, e.name)::text AS event_title, s.name AS shift_name,
       COALESCE(r.name, '')::text AS position_name, s.starts_at, s.ends_at
FROM event_shift_assignments a
JOIN event_shifts s ON s.id = a.shift_id AND s.status <> 'cancelled'
LEFT JOIN event_shift_requirements r ON r.id = a.requirement_id
JOIN events e ON e.id = a.event_id AND e.status IN ('confirmed', 'completed')
WHERE a.person_id = sqlc.arg(person_id) AND a.status = 'active' AND s.ends_at > sqlc.arg(now)
ORDER BY s.starts_at, a.id;

-- name: ListOwnComingUpRegistrations :many
-- Active registrations of the person as an attendee that have not ended, across confirmed and completed events, however
-- they came about (own sign-up, accepted invitation, entered by staff). A registration for a programme item or shift has
-- its times; one for the whole event those of the next scheduled programme item. item_name is empty for the whole event.
SELECT ea.id AS attendee_id, e.id AS event_id, e.status AS event_status,
       COALESCE(CASE WHEN e.is_public THEN e.public_id END, '')::text AS public_id,
       COALESCE(e.public_title, e.name)::text AS event_title,
       CASE WHEN at.session_id IS NULL AND at.shift_id IS NULL THEN '' ELSE COALESCE(item.name, '') END::text AS item_name,
       item.starts_at::timestamptz AS starts_at, item.ends_at::timestamptz AS ends_at
FROM event_attendees ea
JOIN event_attendance at ON at.id = ea.attendance_id
JOIN events e ON e.id = ea.event_id AND e.status IN ('confirmed', 'completed')
JOIN LATERAL (
    SELECT es.name, es.starts_at, es.ends_at FROM event_sessions es
    WHERE es.event_id = e.id AND es.status <> 'cancelled' AND at.shift_id IS NULL
      AND (at.session_id IS NULL OR es.id = at.session_id) AND es.ends_at > sqlc.arg(now)::timestamptz
    UNION ALL
    SELECT s.name, s.starts_at, s.ends_at FROM event_shifts s
    WHERE s.id = at.shift_id AND s.status <> 'cancelled' AND s.ends_at > sqlc.arg(now)::timestamptz
    ORDER BY starts_at
    LIMIT 1
) item ON true
WHERE ea.person_id = sqlc.arg(person_id)::uuid AND ea.status = 'active'
ORDER BY item.starts_at, ea.id;

-- name: ListOwnEventSignups :many
-- What the person signed up for, as an attendee or helper, latest first; one of them with signup_id. Drafts count only
-- while their public page is on. The times are those of the shift or programme item, else of the public programme, else
-- of the public shifts; without has_times there are none and starts_at and ends_at mean nothing.
WITH own AS (
    SELECT ea.id, ea.event_id, ea.attendance_id, eat.shift_id, NULL::uuid AS requirement_id
    FROM event_attendees ea JOIN event_attendance eat ON eat.id = ea.attendance_id
    WHERE ea.person_id = sqlc.arg(person_id)::uuid AND ea.status = 'active'
    UNION ALL
    SELECT a.id, a.event_id, NULL::uuid, a.shift_id, a.requirement_id
    FROM event_shift_assignments a
    WHERE a.person_id = sqlc.arg(person_id)::uuid AND a.status = 'active'
)
SELECT own.id::uuid AS id, at.id AS attendance_id, own.shift_id, own.requirement_id, sqlc.embed(e),
       COALESCE(es.name, sh.name, '')::text AS item_name, COALESCE(es.name_en, '')::text AS item_name_en,
       COALESCE(es.location, '')::text AS item_location, COALESCE(es.location_en, '')::text AS item_location_en,
       COALESCE(r.name, '')::text AS position_name,
       COALESCE(es.status = 'cancelled' OR sh.status = 'cancelled', false)::boolean AS item_cancelled,
       COALESCE(es.starts_at, sh.starts_at, programme.starts_at, helping.starts_at, e.created_at)::timestamptz AS starts_at,
       COALESCE(es.ends_at, sh.ends_at, programme.ends_at, helping.ends_at, e.created_at)::timestamptz AS ends_at,
       (COALESCE(es.ends_at, sh.ends_at, programme.ends_at, helping.ends_at) IS NOT NULL)::boolean AS has_times
FROM own
JOIN events e ON e.id = own.event_id AND (e.status <> 'draft' OR e.is_public)
LEFT JOIN event_attendance at ON at.id = own.attendance_id
LEFT JOIN event_sessions es ON es.id = at.session_id
LEFT JOIN event_shifts sh ON sh.id = own.shift_id
LEFT JOIN event_shift_requirements r ON r.id = own.requirement_id
LEFT JOIN LATERAL (
    SELECT COALESCE(min(p.starts_at) FILTER (WHERE p.status = 'scheduled'), min(p.starts_at)) AS starts_at,
           COALESCE(max(p.ends_at) FILTER (WHERE p.status = 'scheduled'), max(p.ends_at)) AS ends_at
    FROM event_sessions p WHERE p.event_id = e.id AND p.is_public
) programme ON true
LEFT JOIN LATERAL (
    SELECT min(p.starts_at) AS starts_at, max(p.ends_at) AS ends_at
    FROM event_shifts p WHERE p.event_id = e.id AND p.is_public AND p.status <> 'cancelled'
) helping ON true
WHERE sqlc.narg(signup_id)::uuid IS NULL OR own.id = sqlc.narg(signup_id)
ORDER BY COALESCE(es.starts_at, sh.starts_at, programme.starts_at, helping.starts_at) DESC NULLS FIRST, own.id
LIMIT 200;

-- name: GetOwnShiftStatistics :one
-- Ended shifts the person was actively assigned to, all time, with their scheduled duration in seconds.
SELECT count(*)::bigint AS shifts,
       COALESCE(sum(extract(epoch FROM s.ends_at - s.starts_at)), 0)::float8 AS scheduled_seconds,
       max(s.starts_at) AS last_started_at
FROM event_shift_assignments a
JOIN event_shifts s ON s.id = a.shift_id AND s.status <> 'cancelled'
WHERE a.person_id = sqlc.arg(person_id) AND a.status = 'active' AND s.ends_at <= sqlc.arg(now);

-- name: ListEventPage :many
-- Events of one list scope with their date range, filtered, sorted by start and paged. The range spans scheduled
-- sessions and shifts that are not cancelled, or the whole programme when all of it was cancelled. Without
-- organizer rights (helper_person_id set) drafts never match and past events need an active assignment of the person.
-- "planned" is upcoming followed by drafts, for the organizers' events table.
WITH ranged AS (
    SELECT e.id, e.name, e.status, e.owner_person_id, e.public_title, e.location,
           COALESCE(live.starts_at, total.starts_at) AS range_starts_at,
           COALESCE(live.ends_at, total.ends_at) AS range_ends_at
    FROM events e
    LEFT JOIN LATERAL (
        SELECT min(p.starts_at) AS starts_at, max(p.ends_at) AS ends_at FROM (
            SELECT es.starts_at, es.ends_at FROM event_sessions es WHERE es.event_id = e.id AND es.status = 'scheduled'
            UNION ALL
            SELECT sh.starts_at, sh.ends_at FROM event_shifts sh WHERE sh.event_id = e.id AND sh.status <> 'cancelled'
        ) p
    ) live ON true
    LEFT JOIN LATERAL (
        SELECT min(p.starts_at) AS starts_at, max(p.ends_at) AS ends_at FROM (
            SELECT es.starts_at, es.ends_at FROM event_sessions es WHERE es.event_id = e.id
            UNION ALL
            SELECT sh.starts_at, sh.ends_at FROM event_shifts sh WHERE sh.event_id = e.id
        ) p
    ) total ON true
)
SELECT r.id, count(*) OVER ()::bigint AS total
FROM ranged r
WHERE CASE sqlc.arg(scope)::text
        WHEN 'drafts' THEN r.status = 'draft' AND sqlc.narg(helper_person_id)::uuid IS NULL
        WHEN 'planned' THEN (r.status = 'draft' AND sqlc.narg(helper_person_id)::uuid IS NULL)
                            OR (r.status = 'confirmed'
                                AND (r.range_ends_at IS NULL OR r.range_ends_at >= sqlc.arg(now)::timestamptz))
        WHEN 'past' THEN (r.status IN ('completed', 'cancelled')
                          OR (r.status = 'confirmed' AND r.range_ends_at < sqlc.arg(now)::timestamptz))
                         AND (sqlc.narg(helper_person_id)::uuid IS NULL OR EXISTS (
                             SELECT 1 FROM event_shift_assignments a
                             WHERE a.event_id = r.id AND a.person_id = sqlc.narg(helper_person_id)::uuid
                               AND a.status = 'active'))
        ELSE r.status = 'confirmed' AND (r.range_ends_at IS NULL OR r.range_ends_at >= sqlc.arg(now)::timestamptz)
      END
  AND (sqlc.narg(owner_person_id)::uuid IS NULL OR r.owner_person_id = sqlc.narg(owner_person_id)::uuid)
  AND (sqlc.narg(statuses)::text[] IS NULL OR r.status = ANY(sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(ends_from)::timestamptz IS NULL OR r.range_ends_at >= sqlc.narg(ends_from)::timestamptz)
  AND (sqlc.narg(starts_before)::timestamptz IS NULL OR r.range_starts_at < sqlc.narg(starts_before)::timestamptz)
  AND (NOT sqlc.arg(helpers_missing)::boolean OR EXISTS (
      SELECT 1 FROM event_shift_requirements rq
      JOIN event_shifts sh ON sh.id = rq.shift_id AND sh.status <> 'cancelled'
      WHERE rq.event_id = r.id
        AND rq.required_count > (SELECT count(*) FROM event_shift_assignments a
                                 WHERE a.requirement_id = rq.id AND a.status = 'active')))
  AND (sqlc.arg(search)::text = ''
       OR lower(r.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(r.public_title, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(r.location, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR EXISTS (SELECT 1 FROM people op WHERE op.id = r.owner_person_id
                  AND lower(op.first_name || ' ' || op.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'))
ORDER BY CASE WHEN sqlc.arg(scope)::text = 'planned' THEN r.status = 'draft' END ASC,
         CASE WHEN sqlc.arg(scope)::text = 'past' THEN r.range_starts_at END DESC NULLS LAST,
         CASE WHEN sqlc.arg(scope)::text <> 'past' THEN r.range_starts_at END ASC NULLS LAST,
         lower(r.name), r.id
LIMIT sqlc.arg(page_limit)::int OFFSET sqlc.arg(page_offset)::int;

-- name: ListOwnEventShiftAssignments :many
SELECT a.id, a.shift_id, a.requirement_id, a.version, sh.name AS shift_name, r.name AS requirement_name,
       sh.starts_at, sh.ends_at, sh.status AS shift_status
FROM event_shift_assignments a
JOIN event_shifts sh ON sh.id = a.shift_id
JOIN event_shift_requirements r ON r.id = a.requirement_id
WHERE a.event_id = sqlc.arg(event_id) AND a.person_id = sqlc.arg(person_id) AND a.status = 'active'
ORDER BY sh.starts_at, a.id;

-- name: ListEventRequirementRoles :many
-- Eligibility roles of the event's positions and whether the person holds each of them.
SELECT rr.requirement_id, ro.name,
       EXISTS (SELECT 1 FROM person_roles pr WHERE pr.role_id = ro.id AND pr.person_id = sqlc.arg(person_id)) AS held
FROM event_shift_requirement_roles rr
JOIN event_shift_requirements r ON r.id = rr.requirement_id
JOIN roles ro ON ro.id = rr.role_id
WHERE r.event_id = sqlc.arg(event_id)
ORDER BY lower(ro.name), ro.id;

-- name: PersonHasActiveShiftAssignment :one
SELECT EXISTS (
    SELECT 1 FROM event_shift_assignments
    WHERE shift_id = sqlc.arg(shift_id) AND person_id = sqlc.arg(person_id) AND status = 'active'
);

-- name: ListEventShiftRequirementsForUpdate :many
SELECT * FROM event_shift_requirements
WHERE shift_id = sqlc.arg(shift_id) AND event_id = sqlc.arg(event_id)
ORDER BY id
FOR UPDATE;

-- name: CountEventRequirementAssignmentHistory :one
SELECT count(*) FROM event_shift_assignments WHERE requirement_id = sqlc.arg(requirement_id);

-- name: DeleteEventRequirementTrainings :exec
DELETE FROM event_shift_requirement_trainings WHERE requirement_id = sqlc.arg(requirement_id);

-- name: AddEventRequirementTraining :exec
INSERT INTO event_shift_requirement_trainings (requirement_id, training_id)
VALUES (sqlc.arg(requirement_id), sqlc.arg(training_id));

-- name: ListEventRequirementTrainingIDs :many
SELECT training_id FROM event_shift_requirement_trainings
WHERE requirement_id = sqlc.arg(requirement_id)
ORDER BY training_id;

-- name: ListEventRequirementTrainings :many
-- Required trainings of the event's positions and whether the person holds each of them (a training record, trained
-- or trainer).
SELECT rt.requirement_id, t.id AS training_id, t.name,
       EXISTS (
           SELECT 1 FROM training_records tr WHERE tr.training_id = t.id AND tr.person_id = sqlc.arg(person_id)
       ) AS held
FROM event_shift_requirement_trainings rt
JOIN event_shift_requirements r ON r.id = rt.requirement_id
JOIN trainings t ON t.id = rt.training_id
WHERE r.event_id = sqlc.arg(event_id)
ORDER BY lower(t.name), t.id;

-- name: CountMissingEventRequirementTrainings :one
SELECT count(*) FROM event_shift_requirement_trainings rt
WHERE rt.requirement_id = sqlc.arg(requirement_id)
  AND NOT EXISTS (
      SELECT 1 FROM training_records tr WHERE tr.training_id = rt.training_id AND tr.person_id = sqlc.arg(person_id)
  );

-- name: CountExistingTrainings :one
SELECT count(*) FROM trainings WHERE id = ANY(sqlc.arg(ids)::text[]::uuid[]);

-- name: SyncEventShiftPublic :exec
-- A shift is on the public page when it was marked public or any of its positions is listed.
UPDATE event_shifts s
SET is_public = s.is_public OR EXISTS (SELECT 1 FROM event_shift_requirements r WHERE r.shift_id = s.id AND r.is_public)
WHERE s.id = sqlc.arg(id);

-- name: CreateAnonymousEventAssignment :one
INSERT INTO event_shift_assignments (id, event_id, shift_id, requirement_id, source, is_anonymous)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(shift_id), sqlc.arg(requirement_id), 'public_signup', true)
RETURNING *;

-- name: DeleteStaleEventEmailCodes :exec
DELETE FROM event_email_codes WHERE expires_at < now() - interval '1 day';

-- name: CreateEventEmailCode :exec
INSERT INTO event_email_codes (id, event_id, email_normalized, code_digest, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(email_normalized), sqlc.arg(code_digest), sqlc.arg(expires_at));

-- name: GetLatestEventEmailCodeForUpdate :one
SELECT * FROM event_email_codes
WHERE event_id = sqlc.arg(event_id) AND email_normalized = sqlc.arg(email_normalized)
  AND consumed_at IS NULL AND expires_at > now()
ORDER BY created_at DESC, id DESC
LIMIT 1
FOR UPDATE;

-- name: IncrementEventEmailCodeAttempts :exec
UPDATE event_email_codes SET attempts = attempts + 1 WHERE id = sqlc.arg(id);

-- name: ConsumeEventEmailCode :exec
UPDATE event_email_codes SET consumed_at = now() WHERE id = sqlc.arg(id) AND consumed_at IS NULL;

-- name: ReleaseEventEmailCode :exec
UPDATE event_email_codes SET consumed_at = NULL WHERE id = sqlc.arg(id) AND expires_at > now();

-- name: LinkEventAttendeesToPerson :many
-- Registrations made with a confirmed address become those of the person who has it, like a member's without a copy of
-- the address. Not where the person is registered already.
UPDATE event_attendees ea
SET person_id = sqlc.arg(person_id)::uuid, email_snapshot = NULL, email_normalized = NULL,
    version = ea.version + 1, updated_at = now()
WHERE ea.event_id = sqlc.arg(event_id) AND ea.email_normalized = sqlc.arg(email_normalized)::text
  AND ea.person_id IS NULL AND ea.status = 'active' AND ea.source = 'public'
  AND NOT EXISTS (
      SELECT 1 FROM event_attendees own
      WHERE own.attendance_id = ea.attendance_id AND own.person_id = sqlc.arg(person_id)::uuid AND own.status = 'active'
  )
RETURNING ea.id;

-- name: LinkEventAssignmentsToPerson :many
-- LinkEventAttendeesToPerson for helpers. Only places nobody changed since the signup (version 1): the private link can
-- put in another address, which no code confirmed. Not where the person already helps at the same time.
UPDATE event_shift_assignments a
SET person_id = sqlc.arg(person_id)::uuid, version = a.version + 1, updated_at = now()
WHERE a.event_id = sqlc.arg(event_id) AND a.email_normalized = sqlc.arg(email_normalized)::text
  AND a.person_id IS NULL AND a.status = 'active' AND a.source = 'public_signup' AND a.version = 1
  AND NOT EXISTS (
      SELECT 1 FROM event_shift_assignments own
      JOIN event_shifts own_shift ON own_shift.id = own.shift_id
      JOIN event_shifts shift ON shift.id = a.shift_id
      WHERE own.person_id = sqlc.arg(person_id)::uuid AND own.status = 'active'
        AND own_shift.status <> 'cancelled' AND own_shift.starts_at < shift.ends_at AND own_shift.ends_at > shift.starts_at
  )
RETURNING a.id;

-- name: ListEventAttendance :many
SELECT at.*,
       (SELECT count(*) FROM event_attendees ea WHERE ea.attendance_id = at.id AND ea.status = 'active')::bigint
           AS attendee_count
FROM event_attendance at
WHERE at.event_id = sqlc.arg(event_id)
ORDER BY at.session_id NULLS FIRST, at.shift_id NULLS FIRST, at.id;

-- name: GetEventAttendance :one
SELECT * FROM event_attendance WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: GetEventAttendanceForUpdate :one
SELECT * FROM event_attendance WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) FOR UPDATE;

-- name: FindEventAttendanceForTarget :one
SELECT * FROM event_attendance
WHERE event_id = sqlc.arg(event_id)
  AND session_id IS NOT DISTINCT FROM sqlc.narg(session_id)::uuid
  AND shift_id IS NOT DISTINCT FROM sqlc.narg(shift_id)::uuid
FOR UPDATE;

-- name: CreateEventAttendance :one
INSERT INTO event_attendance (
    id, event_id, session_id, shift_id, capacity, eligibility_mode, public_signup, is_public
) VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.narg(session_id), sqlc.narg(shift_id), sqlc.narg(capacity),
    sqlc.arg(eligibility_mode), sqlc.arg(public_signup), sqlc.arg(is_public)
) RETURNING *;

-- name: UpdateEventAttendance :one
UPDATE event_attendance
SET capacity = sqlc.narg(capacity), eligibility_mode = sqlc.arg(eligibility_mode),
    public_signup = sqlc.arg(public_signup), is_public = sqlc.arg(is_public),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteEventAttendance :one
DELETE FROM event_attendance
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND version = sqlc.arg(expected_version)
RETURNING id;

-- name: DeleteEventAttendanceRoles :exec
DELETE FROM event_attendance_roles WHERE attendance_id = sqlc.arg(attendance_id);

-- name: AddEventAttendanceRole :exec
INSERT INTO event_attendance_roles (attendance_id, role_id) VALUES (sqlc.arg(attendance_id), sqlc.arg(role_id));

-- name: DeleteEventAttendanceTrainings :exec
DELETE FROM event_attendance_trainings WHERE attendance_id = sqlc.arg(attendance_id);

-- name: AddEventAttendanceTraining :exec
INSERT INTO event_attendance_trainings (attendance_id, training_id)
VALUES (sqlc.arg(attendance_id), sqlc.arg(training_id));

-- name: ListEventAttendanceRoles :many
-- Roles of the event's registrations and whether the person holds each of them.
SELECT ar.attendance_id, ro.id AS role_id, ro.name,
       EXISTS (SELECT 1 FROM person_roles pr WHERE pr.role_id = ro.id AND pr.person_id = sqlc.arg(person_id)) AS held
FROM event_attendance_roles ar
JOIN event_attendance at ON at.id = ar.attendance_id
JOIN roles ro ON ro.id = ar.role_id
WHERE at.event_id = sqlc.arg(event_id)
ORDER BY lower(ro.name), ro.id;

-- name: ListEventAttendanceTrainings :many
SELECT atr.attendance_id, t.id AS training_id, t.name,
       EXISTS (
           SELECT 1 FROM training_records tr WHERE tr.training_id = t.id AND tr.person_id = sqlc.arg(person_id)
       ) AS held
FROM event_attendance_trainings atr
JOIN event_attendance at ON at.id = atr.attendance_id
JOIN trainings t ON t.id = atr.training_id
WHERE at.event_id = sqlc.arg(event_id)
ORDER BY lower(t.name), t.id;

-- name: ListEventAttendees :many
SELECT ea.*, p.first_name AS person_first_name, p.last_name AS person_last_name, p.email AS person_email
FROM event_attendees ea
LEFT JOIN people p ON p.id = ea.person_id
WHERE ea.event_id = sqlc.arg(event_id) AND ea.status = 'active'
ORDER BY ea.created_at, ea.id;

-- name: CountActiveEventAttendees :one
SELECT count(*) FROM event_attendees WHERE attendance_id = sqlc.arg(attendance_id) AND status = 'active';

-- name: PersonHasActiveAttendee :one
SELECT EXISTS (
    SELECT 1 FROM event_attendees
    WHERE attendance_id = sqlc.arg(attendance_id) AND person_id = sqlc.arg(person_id) AND status = 'active'
);

-- name: EmailHasActiveAttendee :one
SELECT EXISTS (
    SELECT 1 FROM event_attendees
    WHERE attendance_id = sqlc.arg(attendance_id) AND email_normalized = sqlc.arg(email_normalized)
      AND status = 'active'
);

-- name: CountMissingAttendanceRoles :one
-- Zero when the registration is open to any member or the person holds one of its roles.
SELECT CASE
    WHEN at.eligibility_mode = 'anyone' THEN 0
    WHEN EXISTS (
        SELECT 1 FROM event_attendance_roles ar JOIN person_roles pr ON pr.role_id = ar.role_id
        WHERE ar.attendance_id = at.id AND pr.person_id = sqlc.arg(person_id)
    ) THEN 0
    ELSE 1
END::bigint AS missing
FROM event_attendance at WHERE at.id = sqlc.arg(attendance_id);

-- name: CountMissingAttendanceTrainings :one
SELECT count(*) FROM event_attendance_trainings atr
WHERE atr.attendance_id = sqlc.arg(attendance_id)
  AND NOT EXISTS (
      SELECT 1 FROM training_records tr WHERE tr.training_id = atr.training_id AND tr.person_id = sqlc.arg(person_id)
  );

-- name: CreateEventAttendee :one
INSERT INTO event_attendees (
    id, event_id, attendance_id, person_id, first_name_snapshot, last_name_snapshot, email_snapshot, email_normalized,
    is_anonymous, source, management_token_digest, created_by_account_id
) VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(attendance_id), sqlc.narg(person_id), sqlc.narg(first_name_snapshot),
    sqlc.narg(last_name_snapshot), sqlc.narg(email_snapshot), sqlc.narg(email_normalized), sqlc.arg(is_anonymous),
    sqlc.arg(source), sqlc.narg(management_token_digest), sqlc.narg(created_by_account_id)
) RETURNING *;

-- name: GetEventAttendeeForUpdate :one
SELECT * FROM event_attendees WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) FOR UPDATE;

-- name: GetEventAttendeeByTokenForUpdate :one
SELECT ea.*, e.public_id
FROM event_attendees ea
JOIN events e ON e.id = ea.event_id
WHERE ea.management_token_digest = sqlc.arg(token_digest) AND ea.status = 'active'
FOR UPDATE OF ea;

-- name: CancelEventAttendee :one
UPDATE event_attendees
SET status = 'cancelled', cancelled_at = now(), cancelled_by_account_id = sqlc.narg(cancelled_by_account_id),
    management_token_digest = NULL, version = version + 1, updated_at = now(),
    -- Without an account nothing links back to the person, so a cancelled registration keeps no personal data.
    personal_data_erased_at = CASE WHEN person_id IS NULL AND NOT is_anonymous THEN now() END,
    first_name_snapshot = CASE WHEN person_id IS NULL THEN NULL ELSE first_name_snapshot END,
    last_name_snapshot = CASE WHEN person_id IS NULL THEN NULL ELSE last_name_snapshot END,
    email_snapshot = CASE WHEN person_id IS NULL THEN NULL ELSE email_snapshot END,
    email_normalized = NULL
WHERE id = sqlc.arg(id) AND status = 'active'
RETURNING *;

-- name: GetEventSessionTiming :one
SELECT id, status, starts_at, ends_at FROM event_sessions WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: GetEventShiftTiming :one
SELECT id, status, starts_at, ends_at FROM event_shifts WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: ListEventTrainings :many
SELECT id, name FROM trainings WHERE active ORDER BY sort_order, lower(name), id;

-- name: ListExpiredEventAttendeesForUpdate :many
SELECT ea.id, ea.event_id
FROM event_attendees ea
JOIN events e ON e.id = ea.event_id
WHERE e.closed_at IS NOT NULL AND e.closed_at < sqlc.arg(cutoff)
  AND ea.personal_data_erased_at IS NULL AND NOT ea.is_anonymous
ORDER BY ea.id
FOR UPDATE OF ea;

-- name: EraseEventAttendeePersonalData :one
UPDATE event_attendees
SET first_name_snapshot = NULL, last_name_snapshot = NULL, email_snapshot = NULL, email_normalized = NULL,
    management_token_digest = NULL, personal_data_erased_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND personal_data_erased_at IS NULL AND NOT is_anonymous
RETURNING id, event_id;

-- name: ScrubEventAttendeesForPerson :many
UPDATE event_attendees
SET person_id = NULL, first_name_snapshot = NULL, last_name_snapshot = NULL, email_snapshot = NULL,
    email_normalized = NULL, management_token_digest = NULL,
    personal_data_erased_at = COALESCE(personal_data_erased_at, now()), version = version + 1, updated_at = now()
WHERE person_id = sqlc.arg(person_id)
RETURNING id, event_id;

-- name: DeleteExpiredEventEmailCodes :execrows
DELETE FROM event_email_codes WHERE expires_at < sqlc.arg(cutoff);

-- name: ListEventShiftNames :many
SELECT name FROM event_shifts WHERE event_id = sqlc.arg(event_id);

-- name: OpenDraftEventShifts :many
-- Confirming an event opens its draft shifts for signup.
UPDATE event_shifts SET status = 'open', version = version + 1, updated_at = now()
WHERE event_id = sqlc.arg(event_id) AND status = 'draft'
RETURNING id;

-- name: CloseOpenEventShifts :many
-- Completing or cancelling an event closes signup on its open shifts.
UPDATE event_shifts SET status = 'closed', version = version + 1, updated_at = now()
WHERE event_id = sqlc.arg(event_id) AND status = 'open'
RETURNING id;

-- name: ListEventInvitations :many
-- Each invitation with its answer: accepted while the person holds an active registration for it, declined when they
-- refused (or cancelled), otherwise no answer yet.
SELECT ei.id, ei.event_id, ei.attendance_id, ei.person_id, ei.role_id, ei.declined_at, ei.created_at,
       p.first_name, p.last_name, r.name AS role_name, accepted.created_at AS accepted_at
FROM event_invitations ei
JOIN people p ON p.id = ei.person_id
LEFT JOIN roles r ON r.id = ei.role_id
LEFT JOIN event_attendees accepted ON accepted.attendance_id = ei.attendance_id AND accepted.person_id = ei.person_id
    AND accepted.status = 'active'
WHERE ei.event_id = sqlc.arg(event_id)
ORDER BY lower(p.last_name), lower(p.first_name), ei.id;

-- name: InsertEventInvitation :one
-- Returns nothing (no rows) when the person is already invited to the registration.
INSERT INTO event_invitations (id, event_id, attendance_id, person_id, role_id, invited_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(attendance_id), sqlc.arg(person_id), sqlc.narg(role_id),
        sqlc.narg(invited_by_account_id))
ON CONFLICT (attendance_id, person_id) DO NOTHING
RETURNING id;

-- name: ListInvitablePeopleByIDs :many
-- Of the given people, those with an enabled account that may read events (master reads everything): only they can
-- open an invitation.
SELECT DISTINCT a.person_id
FROM accounts a
JOIN person_roles pr ON pr.person_id = a.person_id
JOIN roles r ON r.id = pr.role_id
WHERE a.person_id = ANY(sqlc.arg(ids)::text[]::uuid[]) AND a.status = 'enabled'
  AND (r.system_key = 'master' OR EXISTS (
      SELECT 1 FROM role_permission_grants g WHERE g.role_id = r.id AND g.permission_id = 'events.read'));

-- name: ListPeopleWithRoles :many
-- People holding any of the roles, each with one of their matching roles, who have an enabled account that may read
-- events.
SELECT DISTINCT ON (pr.person_id) pr.person_id, pr.role_id
FROM person_roles pr
JOIN accounts a ON a.person_id = pr.person_id AND a.status = 'enabled'
WHERE pr.role_id = ANY(sqlc.arg(role_ids)::text[]::uuid[])
  AND EXISTS (
      SELECT 1 FROM person_roles held JOIN roles r ON r.id = held.role_id
      WHERE held.person_id = pr.person_id AND (r.system_key = 'master' OR EXISTS (
          SELECT 1 FROM role_permission_grants g WHERE g.role_id = r.id AND g.permission_id = 'events.read')))
ORDER BY pr.person_id, pr.role_id;

-- name: CountPeopleWithRoles :one
SELECT count(DISTINCT person_id) FROM person_roles WHERE role_id = ANY(sqlc.arg(role_ids)::text[]::uuid[]);

-- name: CountInvitableRolesByIDs :one
-- The master role is left out: inviting through it would show who holds it.
SELECT count(*) FROM roles WHERE id = ANY(sqlc.arg(ids)::text[]::uuid[]) AND system_key IS DISTINCT FROM 'master';

-- name: ListUninvitedPeople :many
-- Of the given people, those not invited to the registration yet, by name.
SELECT p.id, p.first_name, p.last_name FROM people p
WHERE p.id = ANY(sqlc.arg(ids)::text[]::uuid[]) AND NOT EXISTS (
    SELECT 1 FROM event_invitations ei
    WHERE ei.attendance_id = sqlc.arg(attendance_id) AND ei.person_id = p.id)
ORDER BY lower(p.last_name), lower(p.first_name), p.id;

-- name: DeleteEventInvitation :one
DELETE FROM event_invitations WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) RETURNING person_id;

-- name: ListPersonEventInvitations :many
-- The caller's invitations to the registrations of an event.
SELECT attendance_id, declined_at FROM event_invitations
WHERE event_id = sqlc.arg(event_id) AND person_id = sqlc.arg(person_id);

-- name: PersonInvitedToAttendance :one
SELECT EXISTS (
    SELECT 1 FROM event_invitations
    WHERE attendance_id = sqlc.arg(attendance_id) AND person_id = sqlc.arg(person_id)
);

-- name: SetEventInvitationDeclined :execrows
-- declined = true records a refusal, false clears it when the person registers after all.
UPDATE event_invitations
SET declined_at = CASE WHEN sqlc.arg(declined)::boolean THEN coalesce(declined_at, now()) END
WHERE attendance_id = sqlc.arg(attendance_id) AND person_id = sqlc.arg(person_id);

-- name: EventFirstStart :one
-- The first programme item or shift of the event that is not cancelled, for invitation messages.
SELECT items.starts_at, items.ends_at FROM (
    SELECT es.starts_at, es.ends_at FROM event_sessions es
    WHERE es.event_id = sqlc.arg(event_id)::uuid AND es.status <> 'cancelled'
    UNION ALL
    SELECT sh.starts_at, sh.ends_at FROM event_shifts sh
    WHERE sh.event_id = sqlc.arg(event_id)::uuid AND sh.status <> 'cancelled'
) items
ORDER BY items.starts_at
LIMIT 1;

-- name: GetAttendanceTarget :one
-- The programme item or shift a registration belongs to, for invitation messages; all null for the whole event.
SELECT se.name AS session_name, se.starts_at AS session_starts_at, se.ends_at AS session_ends_at,
       sh.name AS shift_name, sh.starts_at AS shift_starts_at, sh.ends_at AS shift_ends_at
FROM event_attendance at
LEFT JOIN event_sessions se ON se.id = at.session_id
LEFT JOIN event_shifts sh ON sh.id = at.shift_id
WHERE at.id = sqlc.arg(id) AND at.event_id = sqlc.arg(event_id);
