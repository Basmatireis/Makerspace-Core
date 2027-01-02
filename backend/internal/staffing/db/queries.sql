-- name: GetStaffingRules :one
SELECT * FROM staffing_rules WHERE singleton = true;

-- name: GetStaffingRulesForUpdate :one
SELECT * FROM staffing_rules WHERE singleton = true FOR UPDATE;

-- name: UpdateStaffingRules :one
UPDATE staffing_rules SET
    supervisor_minimum = sqlc.arg(supervisor_minimum),
    trainee_minimum = sqlc.arg(trainee_minimum),
    trainee_ready_after = sqlc.arg(trainee_ready_after),
    warning_window_days = sqlc.arg(warning_window_days),
    count_by = sqlc.arg(count_by),
    default_deadline = sqlc.arg(default_deadline),
    room_access_trainees = sqlc.arg(room_access_trainees),
    room_access_open_days = sqlc.arg(room_access_open_days),
    room_access_lab_rules = sqlc.arg(room_access_lab_rules),
    room_access_profile_photo = sqlc.arg(room_access_profile_photo),
    version = version + 1,
    updated_by_account_id = sqlc.narg(updated_by_account_id),
    updated_at = now()
WHERE singleton = true AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: ListStaffingRuleExceptions :many
SELECT e.role_id, r.name AS role_name, e.minimum
FROM staffing_rule_exceptions e
JOIN roles r ON r.id = e.role_id
ORDER BY lower(r.name), r.id;

-- name: DeleteStaffingRuleExceptions :exec
DELETE FROM staffing_rule_exceptions;

-- name: InsertStaffingRuleException :exec
INSERT INTO staffing_rule_exceptions (role_id, minimum) VALUES (sqlc.arg(role_id), sqlc.arg(minimum));

-- name: GetRoleSystemKeyForShare :one
-- Locks the role so it cannot be deleted while the rules gain an exception for it.
SELECT system_key FROM roles WHERE id = sqlc.arg(id) FOR SHARE;

-- name: ListSemesterCandidates :many
-- Periods a semester can be resolved from: neither draft nor archived.
SELECT id, name, status, starts_on, ends_on, sign_up_deadline
FROM open_day_periods
WHERE status IN ('staffing', 'published')
ORDER BY starts_on, id;

-- name: GetSemesterPeriod :one
SELECT id, name, status, starts_on, ends_on, sign_up_deadline FROM open_day_periods WHERE id = sqlc.arg(id);

-- name: GetPeriodForShare :one
-- Locks the period so it cannot be deleted while an excusal for it is written.
SELECT id FROM open_day_periods WHERE id = sqlc.arg(id) FOR SHARE;

-- name: GetPersonForShare :one
-- Locks the person so they cannot be deleted while an excusal for them is written.
SELECT id FROM people WHERE id = sqlc.arg(id) FOR SHARE;

-- name: GetPersonMembership :one
SELECT r.system_key::text AS membership
FROM person_roles pr
JOIN roles r ON r.id = pr.role_id
WHERE pr.person_id = sqlc.arg(person_id) AND r.system_key IN ('supervisor', 'trainee', 'visitor')
ORDER BY CASE r.system_key WHEN 'supervisor' THEN 0 WHEN 'trainee' THEN 1 ELSE 2 END
LIMIT 1;

-- name: ListPersonExceptions :many
-- The exceptions of each person's extra roles; only_person_id narrows it to one person.
SELECT pr.person_id, e.role_id, r.name AS role_name, e.minimum
FROM person_roles pr
JOIN staffing_rule_exceptions e ON e.role_id = pr.role_id
JOIN roles r ON r.id = e.role_id
WHERE sqlc.narg(only_person_id)::uuid IS NULL OR pr.person_id = sqlc.narg(only_person_id)
ORDER BY pr.person_id, e.minimum, lower(r.name), r.id;

-- name: ListExcusals :many
SELECT period_id, person_id, reason, created_at
FROM staffing_excusals
WHERE period_id = sqlc.arg(period_id)
  AND (sqlc.narg(only_person_id)::uuid IS NULL OR person_id = sqlc.narg(only_person_id));

-- name: UpsertExcusal :one
INSERT INTO staffing_excusals (period_id, person_id, reason, created_by_account_id)
VALUES (sqlc.arg(period_id), sqlc.arg(person_id), sqlc.arg(reason), sqlc.narg(created_by_account_id))
ON CONFLICT (period_id, person_id) DO UPDATE
SET reason = EXCLUDED.reason, created_by_account_id = EXCLUDED.created_by_account_id, created_at = now()
RETURNING period_id, person_id, reason, created_at;

-- name: DeleteExcusal :execrows
DELETE FROM staffing_excusals WHERE period_id = sqlc.arg(period_id) AND person_id = sqlc.arg(person_id);

-- name: ListStaffingCounts :many
-- Staffing per person in one period: ended (staffed), upcoming (booked) and ended as trainee. count_by 'timeslot'
-- counts every timeslot held; 'open_day' counts every day with at least one, which has ended when the person's last
-- timeslot of it has and counts as trainee when they held a trainee place in it. Cancelled open days do not count.
-- person_id narrows the result to one person.
SELECT u.person_id,
    sum(CASE WHEN u.unit_ends_at <= sqlc.arg(now)::timestamptz THEN 1 ELSE 0 END)::bigint AS staffed,
    sum(CASE WHEN u.unit_ends_at > sqlc.arg(now)::timestamptz THEN 1 ELSE 0 END)::bigint AS booked,
    sum(CASE WHEN u.unit_ends_at <= sqlc.arg(now)::timestamptz AND u.unit_as_trainee THEN 1 ELSE 0 END)::bigint
        AS staffed_as_trainee
FROM (
    SELECT a.person_id,
        CASE WHEN sqlc.arg(count_by)::text = 'open_day' THEN a.open_day_id ELSE a.timeslot_id END AS unit_id,
        max(t.ends_at) AS unit_ends_at,
        bool_or(r.kind = 'trainee') AS unit_as_trainee
    FROM open_day_assignments a
    JOIN open_days d ON d.id = a.open_day_id AND d.status = 'scheduled' AND d.period_id = sqlc.narg(period_id)
    JOIN open_day_timeslots t ON t.id = a.timeslot_id
    JOIN open_day_staff_requirements r ON r.id = a.requirement_id
    WHERE sqlc.narg(only_person_id)::uuid IS NULL OR a.person_id = sqlc.narg(only_person_id)
    GROUP BY 1, 2
) u
GROUP BY u.person_id;

-- name: ListCountedDays :many
-- What ListStaffingCounts counts for one person in one period, one row each in the order they start.
SELECT d.id AS open_day_id,
    min(t.starts_at)::timestamptz AS starts_at,
    (max(t.ends_at) <= sqlc.arg(now)::timestamptz)::boolean AS ended,
    bool_or(r.kind = 'trainee')::boolean AS as_trainee
FROM open_day_assignments a
JOIN open_days d ON d.id = a.open_day_id AND d.status = 'scheduled' AND d.period_id = sqlc.arg(period_id)
JOIN open_day_timeslots t ON t.id = a.timeslot_id
JOIN open_day_staff_requirements r ON r.id = a.requirement_id
WHERE a.person_id = sqlc.arg(person_id)
GROUP BY d.id, CASE WHEN sqlc.arg(count_by)::text = 'open_day' THEN a.open_day_id ELSE a.timeslot_id END
ORDER BY min(t.starts_at), d.id;

-- name: ListLastStaffed :many
-- Start of the last ended timeslot each person staffed in any semester.
SELECT DISTINCT ON (a.person_id) a.person_id, t.starts_at
FROM open_day_assignments a
JOIN open_days d ON d.id = a.open_day_id AND d.status = 'scheduled'
JOIN open_day_timeslots t ON t.id = a.timeslot_id
WHERE t.ends_at <= sqlc.arg(now)
  AND (sqlc.narg(only_person_id)::uuid IS NULL OR a.person_id = sqlc.narg(only_person_id))
ORDER BY a.person_id, t.starts_at DESC, d.id;

-- name: ListNextAssignments :many
-- The next upcoming timeslot each person is assigned to, in any semester that is not a draft.
SELECT DISTINCT ON (a.person_id) a.person_id, d.id AS open_day_id, t.starts_at, t.ends_at
FROM open_day_assignments a
JOIN open_days d ON d.id = a.open_day_id AND d.status = 'scheduled'
JOIN open_day_timeslots t ON t.id = a.timeslot_id
JOIN open_day_periods p ON p.id = d.period_id AND p.status <> 'draft'
WHERE t.ends_at > sqlc.arg(now)
  AND (sqlc.narg(only_person_id)::uuid IS NULL OR a.person_id = sqlc.narg(only_person_id))
ORDER BY a.person_id, t.starts_at, d.id;

-- name: ListEndedPeriods :many
-- The latest ended semesters before a date, newest first; drafts never were a semester.
SELECT id, name, status, starts_on, ends_on, sign_up_deadline
FROM open_day_periods
WHERE status <> 'draft' AND ends_on < sqlc.arg(before)::date
ORDER BY ends_on DESC, id DESC
LIMIT sqlc.arg(max_rows);

-- name: ListLatestRoomAccess :many
-- The state each person has right now: their latest entry. People without an entry are absent.
SELECT DISTINCT ON (person_id) person_id, id, has_access, recorded_at
FROM room_access_entries
WHERE sqlc.narg(person_ids)::uuid[] IS NULL OR person_id = ANY(sqlc.narg(person_ids)::uuid[])
ORDER BY person_id, recorded_at DESC, id DESC;

-- name: ListRoomAccessHistory :many
SELECT e.id, e.has_access, e.note, e.recorded_at,
    btrim(COALESCE(p.first_name || ' ' || p.last_name, ''))::text AS recorded_by
FROM room_access_entries e
LEFT JOIN accounts a ON a.id = e.recorded_by_account_id
LEFT JOIN people p ON p.id = a.person_id
WHERE e.person_id = sqlc.arg(person_id)
ORDER BY e.recorded_at DESC, e.id DESC;

-- name: LockPeopleForRoomAccess :many
-- Serializes changes of the same people's room access, so the latest entry cannot change while one is written.
SELECT id FROM people WHERE id = ANY(sqlc.arg(person_ids)::uuid[]) ORDER BY id FOR NO KEY UPDATE;

-- name: InsertRoomAccessEntry :exec
-- clock_timestamp() instead of now(): a transaction that waited for the lock must sort after the one it waited for.
INSERT INTO room_access_entries (id, person_id, has_access, note, recorded_by_account_id, recorded_at)
VALUES (sqlc.arg(id), sqlc.arg(person_id), sqlc.arg(has_access), sqlc.arg(note), sqlc.arg(recorded_by_account_id),
    clock_timestamp());

-- name: ListRoomAccessEntryPeople :many
SELECT id, person_id FROM room_access_entries WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: DeleteRoomAccessEntry :execrows
DELETE FROM room_access_entries WHERE id = sqlc.arg(id);
