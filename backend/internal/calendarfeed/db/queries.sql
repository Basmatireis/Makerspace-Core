-- name: GetOwnCalendarFeedForUpdate :one
-- Locks the person's feed row so that a concurrent rotation or revocation waits.
SELECT person_id, created_at, last_used_at
FROM calendar_feeds
WHERE person_id = sqlc.arg(person_id)
FOR UPDATE;

-- name: GetOwnCalendarFeed :one
SELECT person_id, created_at, last_used_at
FROM calendar_feeds
WHERE person_id = sqlc.arg(person_id);

-- name: UpsertCalendarFeed :one
-- One feed per person: a new token replaces the old digest, so the previous link stops working at once.
INSERT INTO calendar_feeds (person_id, token_digest, created_at)
VALUES (sqlc.arg(person_id), sqlc.arg(token_digest), sqlc.arg(created_at))
ON CONFLICT (person_id) DO UPDATE
SET token_digest = EXCLUDED.token_digest, created_at = EXCLUDED.created_at, last_used_at = NULL
RETURNING person_id, created_at, last_used_at;

-- name: DeleteCalendarFeed :execrows
DELETE FROM calendar_feeds WHERE person_id = sqlc.arg(person_id);

-- name: GetCalendarFeedOwnerByDigest :one
-- Resolves a token digest to its owner. A person whose account is not enabled has no feed.
SELECT f.person_id
FROM calendar_feeds f
WHERE f.token_digest = sqlc.arg(token_digest)
  AND EXISTS (SELECT 1 FROM accounts a WHERE a.person_id = f.person_id AND a.status = 'enabled');

-- name: TouchCalendarFeed :exec
-- Coarse usage time: written at most once per interval.
UPDATE calendar_feeds
SET last_used_at = sqlc.arg(used_at)::timestamptz
WHERE person_id = sqlc.arg(person_id)
  AND (last_used_at IS NULL OR last_used_at < sqlc.arg(stale_before)::timestamptz);

-- name: ListCalendarFeedOpenDays :many
-- The person's open-day timeslots that ended no earlier than since, with the kind of place held.
SELECT t.id AS timeslot_id, t.starts_at, t.ends_at, d.status, d.version, d.updated_at, r.kind
FROM open_day_assignments a
JOIN open_day_timeslots t ON t.id = a.timeslot_id
JOIN open_days d ON d.id = a.open_day_id
JOIN open_day_staff_requirements r ON r.id = a.requirement_id
WHERE a.person_id = sqlc.arg(person_id) AND t.ends_at >= sqlc.arg(since)
ORDER BY t.starts_at, t.id;

-- name: ListCalendarFeedShifts :many
-- The person's active event shift sign-ups that ended no earlier than since. Draft events are not shown. The location
-- is the session's, else the event's.
SELECT s.id AS shift_id, s.name AS shift_name, s.starts_at, s.ends_at, s.status AS shift_status,
       s.version AS shift_version, s.updated_at AS shift_updated_at,
       e.name AS event_name, e.status AS event_status, e.version AS event_version, e.updated_at AS event_updated_at,
       COALESCE(NULLIF(btrim(es.location), ''), NULLIF(btrim(e.location), ''), '')::text AS location
FROM event_shift_assignments a
JOIN event_shifts s ON s.id = a.shift_id
JOIN events e ON e.id = s.event_id
LEFT JOIN event_sessions es ON es.id = s.session_id
WHERE a.person_id = sqlc.arg(person_id)::uuid
  AND a.status = 'active'
  AND e.status <> 'draft'
  AND s.ends_at >= sqlc.arg(since)
ORDER BY s.starts_at, s.id;

-- name: ListCalendarFeedRegistrations :many
-- What the person attends, by an active registration, and that ended no earlier than since: the programme item or shift
-- it is for, or every programme item of the event. Each appears once, also with registrations for the event and for one
-- of its items. Draft events are not shown, nor are shifts the person helps in, which ListCalendarFeedShifts has.
WITH own AS (
    SELECT ea.event_id, at.session_id, at.shift_id
    FROM event_attendees ea
    JOIN event_attendance at ON at.id = ea.attendance_id
    WHERE ea.person_id = sqlc.arg(person_id)::uuid AND ea.status = 'active'
), items AS (
    SELECT es.id, es.event_id, es.name, es.location, es.starts_at, es.ends_at, es.status, es.version, es.updated_at
    FROM event_sessions es
    WHERE EXISTS (
        SELECT 1 FROM own
        WHERE own.event_id = es.event_id AND own.shift_id IS NULL
          AND (own.session_id IS NULL OR own.session_id = es.id))
    UNION ALL
    SELECT s.id, s.event_id, s.name, se.location, s.starts_at, s.ends_at, s.status, s.version, s.updated_at
    FROM event_shifts s
    LEFT JOIN event_sessions se ON se.id = s.session_id
    WHERE s.id IN (SELECT shift_id FROM own)
      AND NOT EXISTS (
          SELECT 1 FROM event_shift_assignments a
          WHERE a.shift_id = s.id AND a.person_id = sqlc.arg(person_id)::uuid AND a.status = 'active')
)
SELECT i.id, COALESCE(i.name, '')::text AS item_name, i.starts_at::timestamptz AS starts_at,
       i.ends_at::timestamptz AS ends_at, i.status::text AS item_status, i.version::bigint AS item_version,
       i.updated_at::timestamptz AS item_updated_at,
       e.name AS event_name, e.status AS event_status, e.version AS event_version, e.updated_at AS event_updated_at,
       COALESCE(NULLIF(btrim(i.location), ''), NULLIF(btrim(e.location), ''), '')::text AS location
FROM items i
JOIN events e ON e.id = i.event_id
WHERE e.status <> 'draft' AND i.ends_at >= sqlc.arg(since)::timestamptz
ORDER BY i.starts_at, i.id;
