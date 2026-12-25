-- name: ListWorkingGroups :many
SELECT g.id, g.name, g.description,
       lead.person_id AS lead_person_id,
       COALESCE(btrim(lead_person.first_name || ' ' || lead_person.last_name), '')::text AS lead_display_name,
       (SELECT count(*) FROM working_group_members m WHERE m.group_id = g.id)::bigint AS member_count,
       (SELECT count(*) FROM working_group_machines wm WHERE wm.group_id = g.id)::bigint AS machine_count,
       EXISTS (
           SELECT 1 FROM working_group_members me WHERE me.group_id = g.id AND me.person_id = sqlc.arg(caller_person_id)
       ) AS is_member,
       EXISTS (
           SELECT 1 FROM working_group_members me
           WHERE me.group_id = g.id AND me.person_id = sqlc.arg(caller_person_id) AND me.is_lead
       ) AS is_lead,
       (SELECT count(*) FROM working_group_tickets t WHERE t.group_id = g.id AND t.status IN ('new', 'planned'))::bigint AS open_ticket_count,
       (SELECT count(*) FROM working_group_todos d WHERE d.group_id = g.id AND d.done_at IS NULL)::bigint AS open_todo_count
FROM working_groups g
LEFT JOIN working_group_members lead ON lead.group_id = g.id AND lead.is_lead
LEFT JOIN people lead_person ON lead_person.id = lead.person_id
ORDER BY lower(g.name), g.id;

-- name: GetWorkingGroup :one
SELECT g.id, g.name, g.description, g.chat_url, g.version,
       lead.person_id AS lead_person_id,
       COALESCE(btrim(lead_person.first_name || ' ' || lead_person.last_name), '')::text AS lead_display_name,
       (SELECT count(*) FROM working_group_members m WHERE m.group_id = g.id)::bigint AS member_count,
       (SELECT count(*) FROM working_group_machines wm WHERE wm.group_id = g.id)::bigint AS machine_count,
       EXISTS (
           SELECT 1 FROM working_group_members me WHERE me.group_id = g.id AND me.person_id = sqlc.arg(caller_person_id)
       ) AS is_member,
       EXISTS (
           SELECT 1 FROM working_group_members me
           WHERE me.group_id = g.id AND me.person_id = sqlc.arg(caller_person_id) AND me.is_lead
       ) AS is_lead,
       (SELECT count(*) FROM working_group_tickets t WHERE t.group_id = g.id AND t.status IN ('new', 'planned'))::bigint AS open_ticket_count,
       (SELECT count(*) FROM working_group_todos d WHERE d.group_id = g.id AND d.done_at IS NULL)::bigint AS open_todo_count
FROM working_groups g
LEFT JOIN working_group_members lead ON lead.group_id = g.id AND lead.is_lead
LEFT JOIN people lead_person ON lead_person.id = lead.person_id
WHERE g.id = sqlc.arg(id);

-- name: LockWorkingGroup :one
-- Locks the group row; every mutation takes it first so lead and membership changes of one group are serialized.
SELECT id, name, description, chat_url, version FROM working_groups WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWorkingGroup :exec
INSERT INTO working_groups (id, name, description) VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(description));

-- name: UpdateWorkingGroup :execrows
UPDATE working_groups
SET name = COALESCE(sqlc.narg(name)::text, name),
    description = COALESCE(sqlc.narg(description)::text, description),
    chat_url = CASE WHEN sqlc.arg(set_chat_url)::boolean THEN sqlc.narg(chat_url)::text ELSE chat_url END,
    version = version + 1,
    updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: DeleteWorkingGroup :execrows
DELETE FROM working_groups WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupMembers :many
SELECT m.person_id, btrim(p.first_name || ' ' || p.last_name)::text AS display_name, m.is_lead, m.joined_at
FROM working_group_members m
JOIN people p ON p.id = m.person_id
WHERE m.group_id = sqlc.arg(group_id)
ORDER BY m.is_lead DESC, lower(p.last_name), lower(p.first_name), m.person_id;

-- name: ListWorkingGroupMachines :many
SELECT mc.id, mc.name, mc.condition AS status, mc.condition_note AS status_note, mc.condition_until AS status_until,
       mc.condition_changed_at AS status_changed_at, mc.condition_changed_by AS changed_by_person_id,
       COALESCE(btrim(cp.first_name || ' ' || cp.last_name), '')::text AS changed_by_display_name
FROM working_group_machines wm
JOIN machines mc ON mc.id = wm.machine_id
LEFT JOIN people cp ON cp.id = mc.condition_changed_by
WHERE wm.group_id = sqlc.arg(group_id)
ORDER BY lower(mc.name), mc.id;

-- name: ListWorkingGroupPlaces :many
SELECT pl.id, pl.name, pl.status, pl.status_note, pl.status_until, pl.status_changed_at,
       pl.status_changed_by AS changed_by_person_id,
       COALESCE(btrim(cp.first_name || ' ' || cp.last_name), '')::text AS changed_by_display_name
FROM working_group_places pl
LEFT JOIN people cp ON cp.id = pl.status_changed_by
WHERE pl.group_id = sqlc.arg(group_id)
ORDER BY lower(pl.name), pl.id;

-- name: IsWorkingGroupLead :one
SELECT EXISTS (
    SELECT 1 FROM working_group_members WHERE group_id = sqlc.arg(group_id) AND person_id = sqlc.arg(person_id) AND is_lead
);

-- name: LeadsAnyWorkingGroup :one
SELECT EXISTS (SELECT 1 FROM working_group_members WHERE person_id = sqlc.arg(person_id) AND is_lead);

-- name: PersonExists :one
SELECT EXISTS (SELECT 1 FROM people WHERE id = sqlc.arg(id));

-- name: GetWorkingGroupMember :one
SELECT person_id, is_lead FROM working_group_members
WHERE group_id = sqlc.arg(group_id) AND person_id = sqlc.arg(person_id);

-- name: AddWorkingGroupMember :exec
INSERT INTO working_group_members (group_id, person_id, is_lead, joined_at)
VALUES (sqlc.arg(group_id), sqlc.arg(person_id), sqlc.arg(is_lead), sqlc.arg(joined_at));

-- name: DeleteWorkingGroupMember :execrows
DELETE FROM working_group_members WHERE group_id = sqlc.arg(group_id) AND person_id = sqlc.arg(person_id);

-- name: ClearWorkingGroupLead :exec
UPDATE working_group_members SET is_lead = false WHERE group_id = sqlc.arg(group_id) AND is_lead;

-- name: MarkWorkingGroupLead :exec
UPDATE working_group_members SET is_lead = true WHERE group_id = sqlc.arg(group_id) AND person_id = sqlc.arg(person_id);

-- name: FindWorkingGroupPeople :many
SELECT p.id, btrim(p.first_name || ' ' || p.last_name)::text AS display_name
FROM people p
WHERE (sqlc.arg(search)::text = ''
       OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND NOT EXISTS (
      SELECT 1 FROM person_roles pr JOIN roles r ON r.id = pr.role_id
      WHERE pr.person_id = p.id AND r.system_key = 'visitor'
  )
ORDER BY p.last_name, p.first_name, p.id
LIMIT sqlc.arg(page_limit);

-- name: IsVisitorPerson :one
SELECT EXISTS (
    SELECT 1 FROM person_roles pr JOIN roles r ON r.id = pr.role_id
    WHERE pr.person_id = sqlc.arg(person_id) AND r.system_key = 'visitor'
);

-- name: AddWorkingGroupPlace :exec
INSERT INTO working_group_places (id, group_id, name) VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(name));

-- name: DeleteWorkingGroupPlace :execrows
DELETE FROM working_group_places WHERE id = sqlc.arg(id) AND group_id = sqlc.arg(group_id);

-- name: IsWorkingGroupMember :one
SELECT EXISTS (
    SELECT 1 FROM working_group_members WHERE group_id = sqlc.arg(group_id) AND person_id = sqlc.arg(person_id)
);

-- name: MachineBelongsToWorkingGroup :one
SELECT EXISTS (
    SELECT 1 FROM working_group_machines WHERE group_id = sqlc.arg(group_id) AND machine_id = sqlc.arg(machine_id)
);

-- name: ClearWorkingGroupTicketAssignments :exec
-- A person who leaves a group no longer carries its tickets and to-dos.
UPDATE working_group_tickets SET assignee_person_id = NULL, version = version + 1, updated_at = now()
WHERE group_id = sqlc.arg(group_id) AND assignee_person_id = sqlc.arg(person_id);

-- name: ClearWorkingGroupTodoAssignments :exec
UPDATE working_group_todos SET assignee_person_id = NULL, version = version + 1, updated_at = now()
WHERE group_id = sqlc.arg(group_id) AND assignee_person_id = sqlc.arg(person_id);

-- name: ListWorkingGroupColumns :many
SELECT id, name FROM working_group_columns WHERE group_id = sqlc.arg(group_id) ORDER BY position, id;

-- name: InsertWorkingGroupColumn :exec
INSERT INTO working_group_columns (id, group_id, name, position)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(name), sqlc.arg(position));

-- name: ParkWorkingGroupColumnName :exec
-- Gives a column a name nobody else can want, so renames and swaps never meet the unique name index halfway.
UPDATE working_group_columns SET name = id::text WHERE id = sqlc.arg(id) AND group_id = sqlc.arg(group_id);

-- name: UpdateWorkingGroupColumn :exec
UPDATE working_group_columns SET name = sqlc.arg(name), position = sqlc.arg(position)
WHERE id = sqlc.arg(id) AND group_id = sqlc.arg(group_id);

-- name: MoveWorkingGroupTicketsToColumn :exec
UPDATE working_group_tickets SET column_id = sqlc.arg(to_column_id), version = version + 1, updated_at = now()
WHERE group_id = sqlc.arg(group_id) AND column_id = sqlc.arg(from_column_id);

-- name: MoveWorkingGroupTodosToColumn :exec
UPDATE working_group_todos SET column_id = sqlc.arg(to_column_id), version = version + 1, updated_at = now()
WHERE group_id = sqlc.arg(group_id) AND column_id = sqlc.arg(from_column_id);

-- name: DeleteWorkingGroupColumn :exec
DELETE FROM working_group_columns WHERE id = sqlc.arg(id) AND group_id = sqlc.arg(group_id);

-- name: GetWorkingGroupTicketCore :one
SELECT id, group_id, machine_id, place_id, status, author_person_id, assignee_person_id, due_on, column_id, version,
       subject, purchase_id, project_id
FROM working_group_tickets WHERE id = sqlc.arg(id);

-- name: LockWorkingGroupTicket :exec
-- Serializes changes of one ticket; a ticket without a group has no group lock.
SELECT id FROM working_group_tickets WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWorkingGroupTicket :exec
INSERT INTO working_group_tickets (id, group_id, machine_id, place_id, kind, subject, body, use_status, author_person_id)
VALUES (sqlc.arg(id), sqlc.narg(group_id), sqlc.narg(machine_id), sqlc.narg(place_id), sqlc.arg(kind), sqlc.arg(subject), sqlc.arg(body),
        sqlc.narg(use_status), sqlc.arg(author_person_id));

-- name: SetWorkingGroupTicketState :execrows
UPDATE working_group_tickets
SET status = sqlc.arg(status),
    assignee_person_id = sqlc.narg(assignee_person_id),
    due_on = sqlc.narg(due_on)::date,
    column_id = sqlc.narg(column_id),
    closed_at = CASE WHEN sqlc.arg(status)::text IN ('done', 'declined') THEN now() ELSE NULL END,
    planned_at = CASE WHEN sqlc.arg(status)::text = 'planned' THEN COALESCE(planned_at, now()) ELSE NULL END,
    version = version + 1,
    updated_at = now()
WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupTickets :many
-- One query for the list and the single ticket: id, group and status are optional filters.
SELECT t.id, t.group_id, COALESCE(g.name, '')::text AS group_name, t.machine_id, mc.name AS machine_name,
       t.place_id, pl.name AS place_name, t.kind, t.subject, t.body, t.use_status, t.status,
       t.author_person_id, COALESCE(btrim(author.first_name || ' ' || author.last_name), '')::text AS author_name,
       t.assignee_person_id, COALESCE(btrim(assignee.first_name || ' ' || assignee.last_name), '')::text AS assignee_name,
       t.due_on, t.column_id,
       (SELECT count(*) FROM working_group_ticket_followers f WHERE f.ticket_id = t.id)::bigint AS follower_count,
       EXISTS (
           SELECT 1 FROM working_group_ticket_followers f
           WHERE f.ticket_id = t.id AND f.person_id = sqlc.arg(caller_person_id)
       ) AS is_following,
       COALESCE(t.author_person_id = sqlc.arg(caller_person_id) OR t.assignee_person_id = sqlc.arg(caller_person_id), false)::boolean AS is_mine,
       (SELECT count(*) FROM working_group_comments c
        WHERE c.ticket_id = t.id AND (NOT c.internal OR sqlc.arg(caller_manage)::boolean OR EXISTS (
            SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
        )))::bigint AS comment_count,
       (sqlc.arg(caller_manage)::boolean OR EXISTS (
           SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
       ))::boolean AS inside,
       t.version, t.created_at, t.updated_at, t.closed_at,
       (CASE WHEN lv.ok AND t.purchase_id IS NOT NULL THEN 'purchase' WHEN lv.ok AND t.project_id IS NOT NULL THEN 'project' ELSE '' END)::text AS link_kind,
       (CASE WHEN lv.ok THEN COALESCE(t.purchase_id, t.project_id) END)::uuid AS link_id,
       (CASE WHEN lv.ok THEN COALESCE(lpu.item, lpr.title, '') ELSE '' END)::text AS link_title,
       (CASE WHEN lv.ok THEN COALESCE(lpu.status, lpr.status, '') ELSE '' END)::text AS link_status
FROM working_group_tickets t
LEFT JOIN working_groups g ON g.id = t.group_id
CROSS JOIN LATERAL (SELECT (sqlc.arg(caller_finance)::boolean OR EXISTS (
    SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
)) AS ok) lv
LEFT JOIN working_group_purchases lpu ON lpu.id = t.purchase_id
LEFT JOIN working_group_projects lpr ON lpr.id = t.project_id
LEFT JOIN machines mc ON mc.id = t.machine_id
LEFT JOIN working_group_places pl ON pl.id = t.place_id
LEFT JOIN people author ON author.id = t.author_person_id
LEFT JOIN people assignee ON assignee.id = t.assignee_person_id
WHERE (sqlc.narg(id)::uuid IS NULL OR t.id = sqlc.narg(id)::uuid)
  AND (sqlc.narg(group_id)::uuid IS NULL OR t.group_id = sqlc.narg(group_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR t.status = sqlc.narg(status)::text)
ORDER BY (t.status IN ('done', 'declined')), t.created_at DESC, t.id DESC
LIMIT sqlc.arg(row_limit);

-- name: DeleteWorkingGroupTicket :execrows
DELETE FROM working_group_tickets WHERE id = sqlc.arg(id);

-- name: ClearTicketStatusNotes :exec
-- A report that set the status left its subject there as the reason; it goes with the ticket.
WITH changes AS (
    UPDATE working_group_status_changes c SET note = NULL
    WHERE c.note = sqlc.arg(subject)::text AND (c.machine_id = sqlc.narg(machine_id) OR c.place_id = sqlc.narg(place_id)) RETURNING 1
), held AS (
    UPDATE machine_maintenance_plans p SET held_condition_note = NULL
    WHERE p.machine_id = sqlc.narg(machine_id) AND p.held_condition_note = sqlc.arg(subject)::text RETURNING 1
), places AS (
    UPDATE working_group_places w SET status_note = NULL
    WHERE w.id = sqlc.narg(place_id) AND w.status_note = sqlc.arg(subject)::text RETURNING 1
)
UPDATE machines m SET condition_note = NULL WHERE m.id = sqlc.narg(machine_id) AND m.condition_note = sqlc.arg(subject)::text;

-- name: DeleteWorkingGroupTicketComment :execrows
DELETE FROM working_group_comments WHERE id = sqlc.arg(id) AND ticket_id = sqlc.arg(ticket_id);

-- name: DeleteWorkingGroupTodoComment :execrows
DELETE FROM working_group_comments WHERE id = sqlc.arg(id) AND todo_id = sqlc.arg(todo_id);

-- name: OpenWorkingGroupTodoSuccessorExists :one
-- Whether an open to-do with the same group, title, machine and interval exists besides the one just done.
SELECT EXISTS (
    SELECT 1 FROM working_group_todos
    WHERE group_id = sqlc.arg(group_id) AND title = sqlc.arg(title)
      AND repeat_every_days IS NOT DISTINCT FROM sqlc.narg(repeat_every_days)::integer
      AND machine_id IS NOT DISTINCT FROM sqlc.narg(machine_id)::uuid
      AND done_at IS NULL AND id <> sqlc.arg(id)
);

-- name: ListWorkingGroupTicketFollowers :many
SELECT f.person_id, COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS display_name
FROM working_group_ticket_followers f
JOIN people p ON p.id = f.person_id
WHERE f.ticket_id = sqlc.arg(ticket_id)
ORDER BY f.created_at, f.person_id;

-- name: AddWorkingGroupTicketFollower :execrows
INSERT INTO working_group_ticket_followers (ticket_id, person_id) VALUES (sqlc.arg(ticket_id), sqlc.arg(person_id))
ON CONFLICT DO NOTHING;

-- name: DeleteWorkingGroupTicketFollower :execrows
DELETE FROM working_group_ticket_followers WHERE ticket_id = sqlc.arg(ticket_id) AND person_id = sqlc.arg(person_id);

-- name: AddWorkingGroupComment :exec
INSERT INTO working_group_comments (id, ticket_id, todo_id, author_person_id, text, internal)
VALUES (sqlc.arg(id), sqlc.narg(ticket_id), sqlc.narg(todo_id), sqlc.arg(author_person_id), sqlc.arg(text), sqlc.arg(internal));

-- name: ListWorkingGroupLatestComments :many
-- The newest three comments of each listed ticket and to-do, with the visibility of the detail: internal ticket comments
-- only for people inside the group; the to-do list only exists for people inside. One query for the whole list.
SELECT id, ticket_id, todo_id, author_person_id, author_name, text, internal, created_at FROM (
    SELECT c.id, c.ticket_id, c.todo_id, c.author_person_id,
           COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS author_name, c.text, c.internal, c.created_at,
           row_number() OVER (PARTITION BY COALESCE(c.ticket_id, c.todo_id) ORDER BY c.created_at DESC, c.id DESC) AS rn
    FROM working_group_comments c
    LEFT JOIN people p ON p.id = c.author_person_id
    LEFT JOIN working_group_tickets t ON t.id = c.ticket_id
    WHERE (c.ticket_id = ANY(sqlc.arg(ticket_ids)::uuid[]) AND (NOT c.internal OR sqlc.arg(caller_manage)::boolean OR EXISTS (
              SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
          )))
       OR c.todo_id = ANY(sqlc.arg(todo_ids)::uuid[])
) latest
WHERE rn <= 3
ORDER BY created_at DESC, id DESC;

-- name: ListWorkingGroupTicketComments :many
SELECT c.id, c.author_person_id, COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS author_name, c.text, c.internal, c.created_at
FROM working_group_comments c
LEFT JOIN people p ON p.id = c.author_person_id
WHERE c.ticket_id = sqlc.arg(ticket_id) AND (NOT c.internal OR sqlc.arg(include_internal)::boolean)
ORDER BY c.created_at, c.id;

-- name: ListWorkingGroupTodoComments :many
SELECT c.id, c.author_person_id, COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS author_name, c.text, c.internal, c.created_at
FROM working_group_comments c
LEFT JOIN people p ON p.id = c.author_person_id
WHERE c.todo_id = sqlc.arg(todo_id)
ORDER BY c.created_at, c.id;

-- name: GetWorkingGroupTodoCore :one
SELECT id, group_id, title, assignee_person_id, due_on, column_id, repeat_every_days, done_at, version,
       purchase_id, project_id, machine_id
FROM working_group_todos WHERE id = sqlc.arg(id);

-- name: CreateWorkingGroupTodo :exec
INSERT INTO working_group_todos (id, group_id, title, assignee_person_id, due_on, column_id, repeat_every_days, created_by_person_id,
                                 machine_id)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(title), sqlc.narg(assignee_person_id), sqlc.arg(due_on)::date,
        sqlc.arg(column_id), sqlc.narg(repeat_every_days)::integer, sqlc.narg(created_by_person_id),
        sqlc.narg(machine_id)::uuid);

-- name: UpdateWorkingGroupTodo :execrows
UPDATE working_group_todos
SET title = sqlc.arg(title),
    assignee_person_id = sqlc.narg(assignee_person_id),
    due_on = sqlc.arg(due_on)::date,
    column_id = sqlc.arg(column_id),
    repeat_every_days = sqlc.narg(repeat_every_days)::integer,
    machine_id = sqlc.narg(machine_id)::uuid,
    version = version + 1,
    updated_at = now()
WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupTodoDone :execrows
UPDATE working_group_todos
SET done_at = CASE WHEN sqlc.arg(done)::boolean THEN now() ELSE NULL END, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupTodo :execrows
DELETE FROM working_group_todos WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupTodos :many
-- To-dos exist only for people inside the group (a member or working_groups.manage); everybody else gets no rows.
SELECT t.id, t.group_id, g.name AS group_name, t.title,
       t.assignee_person_id, COALESCE(btrim(assignee.first_name || ' ' || assignee.last_name), '')::text AS assignee_name,
       t.created_by_person_id, COALESCE(btrim(creator.first_name || ' ' || creator.last_name), '')::text AS creator_name,
       t.due_on, t.column_id, t.repeat_every_days, t.done_at,
       t.machine_id, COALESCE(m.name, '')::text AS machine_name,
       COALESCE(t.assignee_person_id = sqlc.arg(caller_person_id), false)::boolean AS is_mine,
       (SELECT count(*) FROM working_group_comments c WHERE c.todo_id = t.id)::bigint AS comment_count,
       t.version, t.created_at, t.updated_at,
       (CASE WHEN lv.ok AND t.purchase_id IS NOT NULL THEN 'purchase' WHEN lv.ok AND t.project_id IS NOT NULL THEN 'project' ELSE '' END)::text AS link_kind,
       (CASE WHEN lv.ok THEN COALESCE(t.purchase_id, t.project_id) END)::uuid AS link_id,
       (CASE WHEN lv.ok THEN COALESCE(lpu.item, lpr.title, '') ELSE '' END)::text AS link_title,
       (CASE WHEN lv.ok THEN COALESCE(lpu.status, lpr.status, '') ELSE '' END)::text AS link_status
FROM working_group_todos t
JOIN working_groups g ON g.id = t.group_id
CROSS JOIN LATERAL (SELECT (sqlc.arg(caller_finance)::boolean OR EXISTS (
    SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
)) AS ok) lv
LEFT JOIN working_group_purchases lpu ON lpu.id = t.purchase_id
LEFT JOIN working_group_projects lpr ON lpr.id = t.project_id
LEFT JOIN people assignee ON assignee.id = t.assignee_person_id
LEFT JOIN people creator ON creator.id = t.created_by_person_id
LEFT JOIN machines m ON m.id = t.machine_id
WHERE (sqlc.arg(caller_manage)::boolean OR EXISTS (
          SELECT 1 FROM working_group_members me WHERE me.group_id = t.group_id AND me.person_id = sqlc.arg(caller_person_id)
      ))
  AND (sqlc.narg(id)::uuid IS NULL OR t.id = sqlc.narg(id)::uuid)
  AND (sqlc.narg(group_id)::uuid IS NULL OR t.group_id = sqlc.narg(group_id)::uuid)
ORDER BY (t.done_at IS NOT NULL), t.due_on, t.created_at, t.id
LIMIT sqlc.arg(row_limit);

-- name: ListWorkingGroupNotes :many
SELECT n.id, n.group_id, COALESCE(g.name, '')::text AS group_name, n.is_public, n.text, n.created_at,
       n.author_person_id, COALESCE(btrim(ap.first_name || ' ' || ap.last_name), '')::text AS author_display_name,
       (COALESCE(n.author_person_id = sqlc.arg(caller_person_id)::uuid, false)
           OR sqlc.arg(caller_manage)::boolean
           OR EXISTS (SELECT 1 FROM working_group_members le
                      WHERE le.group_id = n.group_id AND le.person_id = sqlc.arg(caller_person_id)::uuid AND le.is_lead)) AS can_delete
FROM working_group_notes n
LEFT JOIN working_groups g ON g.id = n.group_id
LEFT JOIN people ap ON ap.id = n.author_person_id
WHERE (n.group_id IS NULL OR n.is_public OR sqlc.arg(caller_manage)::boolean
       OR EXISTS (SELECT 1 FROM working_group_members me WHERE me.group_id = n.group_id AND me.person_id = sqlc.arg(caller_person_id)::uuid))
  AND (sqlc.narg(group_id)::uuid IS NULL OR n.group_id = sqlc.narg(group_id)::uuid)
ORDER BY n.created_at DESC, n.id DESC
LIMIT sqlc.arg(row_limit);

-- name: GetWorkingGroupNote :one
SELECT n.id, n.group_id, COALESCE(g.name, '')::text AS group_name, n.is_public, n.text, n.created_at,
       n.author_person_id, COALESCE(btrim(ap.first_name || ' ' || ap.last_name), '')::text AS author_display_name,
       (COALESCE(n.author_person_id = sqlc.arg(caller_person_id)::uuid, false)
           OR sqlc.arg(caller_manage)::boolean
           OR EXISTS (SELECT 1 FROM working_group_members le
                      WHERE le.group_id = n.group_id AND le.person_id = sqlc.arg(caller_person_id)::uuid AND le.is_lead)) AS can_delete
FROM working_group_notes n
LEFT JOIN working_groups g ON g.id = n.group_id
LEFT JOIN people ap ON ap.id = n.author_person_id
WHERE n.id = sqlc.arg(id);

-- name: GetWorkingGroupNoteCore :one
SELECT group_id, is_public, author_person_id FROM working_group_notes WHERE id = sqlc.arg(id);

-- name: CreateWorkingGroupNote :exec
INSERT INTO working_group_notes (id, group_id, is_public, text, author_person_id)
VALUES (sqlc.arg(id), sqlc.narg(group_id), sqlc.arg(is_public), sqlc.arg(text), sqlc.arg(author_person_id));

-- name: DeleteWorkingGroupNote :execrows
DELETE FROM working_group_notes WHERE id = sqlc.arg(id);

-- name: LockMachineCondition :one
-- The condition of a machine and the working group that looks after it, if any.
SELECT mc.condition AS status, mc.condition_note AS status_note, mc.condition_until AS status_until, mc.status AS machine_status,
       wm.group_id
FROM machines mc
LEFT JOIN working_group_machines wm ON wm.machine_id = mc.id
WHERE mc.id = sqlc.arg(machine_id)
-- NO KEY: the group's machine set (a foreign key to the machine) may be written while the row is held.
FOR NO KEY UPDATE OF mc;

-- name: GetWorkingGroupPlaceStatus :one
SELECT status, status_note, status_until FROM working_group_places
WHERE group_id = sqlc.arg(group_id) AND id = sqlc.arg(place_id);

-- name: SetMachineCondition :execrows
UPDATE machines
SET condition = sqlc.arg(status), condition_note = sqlc.narg(status_note), condition_until = sqlc.narg(status_until),
    condition_changed_at = sqlc.arg(changed_at), condition_changed_by = sqlc.arg(changed_by)
WHERE id = sqlc.arg(machine_id);

-- name: SetWorkingGroupPlaceStatus :execrows
UPDATE working_group_places
SET status = sqlc.arg(status), status_note = sqlc.narg(status_note), status_until = sqlc.narg(status_until),
    status_changed_at = sqlc.arg(changed_at), status_changed_by = sqlc.arg(changed_by)
WHERE group_id = sqlc.arg(group_id) AND id = sqlc.arg(place_id);

-- name: InsertWorkingGroupStatusChange :exec
INSERT INTO working_group_status_changes (id, group_id, machine_id, place_id, status, changed_at, note, changed_by_person_id)
VALUES (sqlc.arg(id), sqlc.narg(group_id), sqlc.narg(machine_id), sqlc.narg(place_id), sqlc.arg(status), sqlc.arg(changed_at),
        sqlc.narg(note), sqlc.narg(changed_by_person_id));

-- name: ListWorkingGroupItemStatuses :many
-- Every machine that is not retired, with or without a working group, and every place. caller_is_member says whether
-- the caller is a member of the item's group.
SELECT 'machine'::text AS kind, mc.id AS item_id, mc.name AS item_name, g.id AS group_id,
       COALESCE(g.name, '')::text AS group_name,
       mc.condition AS status, mc.condition_note AS status_note, mc.condition_until AS status_until,
       mc.condition_changed_at AS status_changed_at, mc.condition_changed_by AS changed_by_person_id,
       COALESCE(btrim(cp.first_name || ' ' || cp.last_name), '')::text AS changed_by_display_name,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = g.id AND m.person_id = sqlc.arg(caller_person_id)) AS caller_is_member
FROM machines mc
LEFT JOIN working_group_machines wm ON wm.machine_id = mc.id
LEFT JOIN working_groups g ON g.id = wm.group_id
LEFT JOIN people cp ON cp.id = mc.condition_changed_by
WHERE mc.status <> 'retired'
UNION ALL
SELECT 'place'::text, pl.id, pl.name, g.id, g.name,
       pl.status, pl.status_note, pl.status_until, pl.status_changed_at,
       pl.status_changed_by,
       COALESCE(btrim(cp.first_name || ' ' || cp.last_name), '')::text,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = g.id AND m.person_id = sqlc.arg(caller_person_id))
FROM working_group_places pl
JOIN working_groups g ON g.id = pl.group_id
LEFT JOIN people cp ON cp.id = pl.status_changed_by;

-- name: ListWorkingGroupStatusChangesSince :many
SELECT COALESCE(machine_id, place_id)::uuid AS item_id, status, changed_at
FROM working_group_status_changes
WHERE changed_at >= sqlc.arg(window_start)::timestamptz
ORDER BY changed_at, id;

-- name: ListWorkingGroupStatusBaselines :many
-- The last change before the window of every item: the status the window starts with.
SELECT DISTINCT ON (COALESCE(machine_id, place_id)) COALESCE(machine_id, place_id)::uuid AS item_id, status, changed_at
FROM working_group_status_changes
WHERE changed_at < sqlc.arg(window_start)::timestamptz
ORDER BY COALESCE(machine_id, place_id), changed_at DESC, id DESC;

-- Budget and purchases. Money is carried as exact decimal text between the database and the application:
-- parameters are cast from text, numeric columns are read as text.

-- name: IsMemberOfAnyWorkingGroup :one
SELECT EXISTS (SELECT 1 FROM working_group_members WHERE person_id = sqlc.arg(person_id));

-- name: ListWorkingGroupBudgetPeriods :many
SELECT id, name, starts_on, ends_on, total_amount::text AS total_amount, closed_at, version, created_at
FROM working_group_budget_periods
ORDER BY starts_on DESC, id DESC;

-- name: GetWorkingGroupBudgetPeriod :one
SELECT id, name, starts_on, ends_on, total_amount::text AS total_amount, closed_at, version, created_at
FROM working_group_budget_periods WHERE id = sqlc.arg(id);

-- name: LockWorkingGroupBudgetPeriod :one
-- Exclusive lock for changes of the period itself (edit, close, shares).
SELECT id, closed_at, version FROM working_group_budget_periods WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: ShareLockWorkingGroupBudgetPeriod :one
-- Shared lock for everything that books into the period, so a period cannot be closed under a running change.
SELECT id, closed_at FROM working_group_budget_periods WHERE id = sqlc.arg(id) FOR SHARE;

-- name: CurrentWorkingGroupBudgetPeriod :one
-- The open period that contains today; the one that started last when several do.
SELECT id FROM working_group_budget_periods
WHERE closed_at IS NULL AND starts_on <= sqlc.arg(today)::date AND ends_on >= sqlc.arg(today)::date
ORDER BY starts_on DESC, id DESC
LIMIT 1
FOR SHARE;

-- name: CreateWorkingGroupBudgetPeriod :exec
INSERT INTO working_group_budget_periods (id, name, starts_on, ends_on, total_amount)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(starts_on), sqlc.arg(ends_on), sqlc.arg(total_amount)::text::numeric);

-- name: UpdateWorkingGroupBudgetPeriod :execrows
UPDATE working_group_budget_periods
SET name = sqlc.arg(name), starts_on = sqlc.arg(starts_on), ends_on = sqlc.arg(ends_on),
    total_amount = sqlc.arg(total_amount)::text::numeric, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: CloseWorkingGroupBudgetPeriod :execrows
UPDATE working_group_budget_periods SET closed_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND closed_at IS NULL;

-- name: CopyWorkingGroupBudgetShares :exec
INSERT INTO working_group_budget_shares (period_id, group_id, amount)
SELECT sqlc.arg(period_id), s.group_id, s.amount FROM working_group_budget_shares s WHERE s.period_id = sqlc.arg(source_period_id);

-- name: UpsertWorkingGroupBudgetShare :exec
INSERT INTO working_group_budget_shares (period_id, group_id, amount)
VALUES (sqlc.arg(period_id), sqlc.arg(group_id), sqlc.arg(amount)::text::numeric)
ON CONFLICT (period_id, group_id) DO UPDATE SET amount = EXCLUDED.amount, updated_at = now();

-- name: ListWorkingGroupBudgetFigures :many
-- The figures of every group (all_groups) or of the groups the caller is a member of, optionally of one group.
-- Purchases of a project paid from an external source never count against the group budget.
SELECT g.id AS group_id, g.name AS group_name,
       COALESCE(s.amount, 0)::text AS given,
       (COALESCE((SELECT sum(COALESCE(p.receipt_amount, p.quantity * p.unit_price)) FROM working_group_purchases p
                  WHERE p.group_id = g.id AND p.period_id = sqlc.arg(period_id) AND p.status IN ('ordered', 'bought', 'received', 'refunded')
                    AND NOT EXISTS (SELECT 1 FROM working_group_projects xp WHERE xp.id = p.project_id AND xp.paid_from = 'external')), 0)
        + COALESCE((SELECT sum(b.amount) FROM working_group_bookings b WHERE b.group_id = g.id AND b.period_id = sqlc.arg(period_id)), 0))::text AS spent,
       (COALESCE((SELECT sum(p.quantity * p.unit_price) FROM working_group_purchases p
                  WHERE p.group_id = g.id AND p.period_id = sqlc.arg(period_id) AND p.status = 'approved'
                    AND NOT EXISTS (SELECT 1 FROM working_group_projects xp WHERE xp.id = p.project_id AND xp.paid_from = 'external')), 0)
        -- A running project paid from the group budget reserves what is still planned beyond its purchases; it counts
        -- in the period that is open today.
        + CASE WHEN EXISTS (SELECT 1 FROM working_group_budget_periods bp WHERE bp.id = sqlc.arg(period_id) AND bp.closed_at IS NULL
                            AND sqlc.arg(today)::date BETWEEN bp.starts_on AND bp.ends_on)
               THEN COALESCE((SELECT sum(GREATEST(0,
                        (SELECT COALESCE(sum(i.planned_amount), 0) FROM working_group_project_items i WHERE i.project_id = pr.id)
                        - (SELECT COALESCE(sum(COALESCE(pu.receipt_amount, pu.quantity * pu.unit_price)), 0) FROM working_group_purchases pu
                           WHERE pu.project_id = pr.id AND pu.status IN ('approved', 'ordered', 'received', 'bought', 'refunded'))))
                      FROM working_group_projects pr WHERE pr.group_id = g.id AND pr.status = 'running' AND pr.paid_from = 'group'), 0)
               ELSE 0 END)::text AS reserved
FROM working_groups g
LEFT JOIN working_group_budget_shares s ON s.group_id = g.id AND s.period_id = sqlc.arg(period_id)
WHERE (sqlc.arg(all_groups)::boolean
       OR EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = g.id AND m.person_id = sqlc.arg(caller_person_id)))
  AND (sqlc.narg(group_id)::uuid IS NULL OR g.id = sqlc.narg(group_id))
ORDER BY lower(g.name), g.id;

-- name: GetWorkingGroupFinanceRules :one
SELECT project_threshold::text AS project_threshold, offers_threshold::text AS offers_threshold, version
FROM working_group_finance_rules WHERE singleton;

-- name: LockWorkingGroupFinanceRules :one
SELECT version FROM working_group_finance_rules WHERE singleton FOR UPDATE;

-- name: UpdateWorkingGroupFinanceRules :execrows
UPDATE working_group_finance_rules
SET project_threshold = sqlc.arg(project_threshold)::text::numeric, offers_threshold = sqlc.arg(offers_threshold)::text::numeric,
    version = version + 1, updated_at = now()
WHERE singleton;

-- name: ListWorkingGroupProjectRequests :many
SELECT id, number, label FROM working_group_project_requests ORDER BY lower(number), id;

-- name: GetWorkingGroupProjectRequest :one
SELECT id, number, label FROM working_group_project_requests WHERE id = sqlc.arg(id);

-- name: CreateWorkingGroupProjectRequest :exec
INSERT INTO working_group_project_requests (id, number, label) VALUES (sqlc.arg(id), sqlc.arg(number), sqlc.arg(label));

-- name: UpdateWorkingGroupProjectRequest :execrows
UPDATE working_group_project_requests SET number = sqlc.arg(number), label = sqlc.arg(label) WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupProjectRequest :execrows
DELETE FROM working_group_project_requests WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupPurchases :many
-- Purchases the caller may see: every one for a finance manager or management (caller_finance), otherwise those of the caller's groups.
SELECT p.id, p.group_id, g.name AS group_name, p.period_id, per.name AS period_name,
       (per.closed_at IS NOT NULL)::boolean AS period_closed,
       p.item, p.link, p.quantity, p.unit_price::text AS unit_price, (p.quantity * p.unit_price)::text AS estimated_total,
       COALESCE(p.receipt_amount::text, '')::text AS receipt_amount, p.how, p.status, p.decline_reason,
       p.requester_person_id, COALESCE(btrim(rp.first_name || ' ' || rp.last_name), '')::text AS requester_display_name,
       (p.attachment_file_id IS NOT NULL)::boolean AS has_attachment, (p.receipt_file_id IS NOT NULL)::boolean AS has_receipt,
       p.order_id, p.created_at, p.approved_at, p.declined_at, p.ordered_at, p.received_at, p.bought_at, p.refunded_at, p.version,
       p.project_id, p.project_item_id,
       COALESCE((SELECT pr.status FROM working_group_projects pr WHERE pr.id = p.project_id), '')::text AS project_status,
       COALESCE((SELECT pr.status = 'running' FROM working_group_projects pr WHERE pr.id = p.project_id), false)::boolean AS project_running,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = p.group_id AND m.person_id = sqlc.arg(caller_person_id)) AS caller_is_member,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = p.group_id AND m.person_id = sqlc.arg(caller_person_id) AND m.is_lead) AS caller_is_lead
FROM working_group_purchases p
JOIN working_groups g ON g.id = p.group_id
JOIN working_group_budget_periods per ON per.id = p.period_id
LEFT JOIN people rp ON rp.id = p.requester_person_id
WHERE (sqlc.arg(caller_finance)::boolean
       OR EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = p.group_id AND m.person_id = sqlc.arg(caller_person_id)))
  AND (sqlc.narg(purchase_id)::uuid IS NULL OR p.id = sqlc.narg(purchase_id))
  AND (sqlc.narg(group_id)::uuid IS NULL OR p.group_id = sqlc.narg(group_id))
  AND (sqlc.narg(period_id)::uuid IS NULL OR p.period_id = sqlc.narg(period_id))
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
ORDER BY p.created_at DESC, p.id DESC
LIMIT sqlc.arg(row_limit);

-- name: GetWorkingGroupPurchaseGroup :one
SELECT group_id FROM working_group_purchases WHERE id = sqlc.arg(id);

-- name: LockWorkingGroupPurchase :one
SELECT id, group_id, period_id, how, status, requester_person_id, version, (quantity * unit_price)::text AS estimated_total,
       attachment_file_id, receipt_file_id, order_id, project_id,
       COALESCE((SELECT pr.status = 'running' FROM working_group_projects pr WHERE pr.id = lp.project_id), false)::boolean AS project_running,
       COALESCE((SELECT pr.status FROM working_group_projects pr WHERE pr.id = lp.project_id), '')::text AS project_status
FROM working_group_purchases lp WHERE lp.id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWorkingGroupPurchase :exec
INSERT INTO working_group_purchases (id, group_id, period_id, item, link, quantity, unit_price, how, requester_person_id)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(period_id), sqlc.arg(item), sqlc.narg(link), sqlc.arg(quantity),
        sqlc.arg(unit_price)::text::numeric, sqlc.arg(how), sqlc.arg(requester_person_id));

-- name: ApproveWorkingGroupPurchase :exec
UPDATE working_group_purchases SET status = 'approved', approved_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: DeclineWorkingGroupPurchase :exec
UPDATE working_group_purchases
SET status = 'declined', declined_at = now(), decline_reason = sqlc.narg(reason), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: ReceiveWorkingGroupPurchase :exec
UPDATE working_group_purchases SET status = 'received', received_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: RefundWorkingGroupPurchase :exec
UPDATE working_group_purchases SET status = 'refunded', refunded_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: HandInWorkingGroupPurchaseReceipt :exec
UPDATE working_group_purchases
SET status = 'bought', bought_at = now(), receipt_amount = sqlc.arg(amount)::text::numeric, receipt_file_id = sqlc.arg(file_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupPurchaseAttachment :exec
UPDATE working_group_purchases SET attachment_file_id = sqlc.arg(file_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupPurchase :one
DELETE FROM working_group_purchases WHERE id = sqlc.arg(id) RETURNING attachment_file_id, receipt_file_id;

-- name: ListWorkingGroupFileIDs :many
-- Every stored file of the purchases of a group, collected before the group is deleted.
SELECT attachment_file_id::uuid AS file_id FROM working_group_purchases WHERE group_id = sqlc.arg(target_group)::uuid AND attachment_file_id IS NOT NULL
UNION
SELECT receipt_file_id::uuid FROM working_group_purchases WHERE group_id = sqlc.arg(target_group)::uuid AND receipt_file_id IS NOT NULL
UNION
SELECT o.file_id::uuid FROM working_group_project_offers o JOIN working_group_project_items i ON i.id = o.item_id
JOIN working_group_projects pr ON pr.id = i.project_id WHERE pr.group_id = sqlc.arg(target_group)::uuid AND o.file_id IS NOT NULL
UNION
SELECT request_pdf_file_id::uuid FROM working_group_projects WHERE group_id = sqlc.arg(target_group)::uuid AND request_pdf_file_id IS NOT NULL
UNION
SELECT request_signature_file_id::uuid FROM working_group_projects WHERE group_id = sqlc.arg(target_group)::uuid AND request_signature_file_id IS NOT NULL;

-- name: LockWorkingGroupPurchasesForOrder :many
SELECT id, group_id, period_id, how, status, (quantity * unit_price)::text AS estimated_total
FROM working_group_purchases WHERE id = ANY((sqlc.arg(ids)::text[])::uuid[]) ORDER BY id FOR UPDATE;

-- name: CreateWorkingGroupPurchaseOrder :exec
INSERT INTO working_group_purchase_orders (id, period_id, shop, total_amount, project_request_id, project_number)
VALUES (sqlc.arg(id), sqlc.arg(period_id), sqlc.arg(shop), sqlc.arg(total_amount)::text::numeric,
        sqlc.narg(project_request_id), sqlc.narg(project_number));

-- name: MarkWorkingGroupPurchasesOrdered :execrows
UPDATE working_group_purchases
SET status = 'ordered', order_id = sqlc.arg(order_id), ordered_at = now(), version = version + 1, updated_at = now()
WHERE id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- name: ListWorkingGroupPurchaseOrders :many
SELECT o.id, o.period_id, o.shop, o.total_amount::text AS total_amount, o.status, o.project_request_id, o.project_number,
       (o.invoice_file_id IS NOT NULL)::boolean AS has_invoice, o.arrived_at, o.version, o.created_at
FROM working_group_purchase_orders o
WHERE (sqlc.narg(order_id)::uuid IS NULL OR o.id = sqlc.narg(order_id))
ORDER BY o.created_at DESC, o.id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListWorkingGroupOrderPurchaseIDs :many
SELECT order_id::uuid AS order_id, id FROM working_group_purchases
WHERE order_id = ANY((sqlc.arg(order_ids)::text[])::uuid[]) ORDER BY created_at, id;

-- name: LockWorkingGroupPurchaseOrder :one
SELECT id, period_id, status, version, invoice_file_id FROM working_group_purchase_orders WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: MarkWorkingGroupPurchaseOrderArrived :exec
UPDATE working_group_purchase_orders SET status = 'arrived', arrived_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: ReceiveWorkingGroupOrderPurchases :many
UPDATE working_group_purchases SET status = 'received', received_at = now(), version = version + 1, updated_at = now()
WHERE order_id = sqlc.arg(order_id) AND status = 'ordered'
RETURNING id;

-- name: SetWorkingGroupPurchaseOrderInvoice :exec
UPDATE working_group_purchase_orders SET invoice_file_id = sqlc.arg(file_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: CreateWorkingGroupBooking :exec
INSERT INTO working_group_bookings (id, group_id, period_id, text, amount, booked_on)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(period_id), sqlc.arg(text), sqlc.arg(amount)::text::numeric, sqlc.arg(booked_on));

-- name: ListWorkingGroupBookings :many
SELECT b.id, b.group_id, g.name AS group_name, b.period_id, b.text, b.amount::text AS amount, b.booked_on, b.created_at
FROM working_group_bookings b
JOIN working_groups g ON g.id = b.group_id
WHERE (sqlc.arg(caller_finance)::boolean
       OR EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = b.group_id AND m.person_id = sqlc.arg(caller_person_id)))
  AND (sqlc.narg(booking_id)::uuid IS NULL OR b.id = sqlc.narg(booking_id))
  AND (sqlc.narg(group_id)::uuid IS NULL OR b.group_id = sqlc.narg(group_id))
  AND (sqlc.narg(period_id)::uuid IS NULL OR b.period_id = sqlc.narg(period_id))
ORDER BY b.created_at DESC, b.id DESC
LIMIT sqlc.arg(row_limit);

-- name: GetWorkingGroupBookingPeriod :one
SELECT period_id FROM working_group_bookings WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupBooking :execrows
DELETE FROM working_group_bookings WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupPurchaseFiles :one
SELECT attachment_file_id, receipt_file_id FROM working_group_purchases WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupPurchaseOrderInvoice :one
SELECT invoice_file_id FROM working_group_purchase_orders WHERE id = sqlc.arg(id);

-- name: CountWorkingGroupFinanceRecords :one
-- Purchases, bookings and shares of a group, and how many of them lie in a closed period.
SELECT ((SELECT count(*) FROM working_group_purchases WHERE group_id = sqlc.arg(target_group)::uuid)
      + (SELECT count(*) FROM working_group_bookings WHERE group_id = sqlc.arg(target_group)::uuid)
      + (SELECT count(*) FROM working_group_budget_shares WHERE group_id = sqlc.arg(target_group)::uuid)
      + (SELECT count(*) FROM working_group_projects WHERE group_id = sqlc.arg(target_group)::uuid AND status IN ('wiref', 'running', 'completed')))::bigint AS total,
     ((SELECT count(*) FROM working_group_purchases x JOIN working_group_budget_periods per ON per.id = x.period_id
        WHERE x.group_id = sqlc.arg(target_group)::uuid AND per.closed_at IS NOT NULL)
      + (SELECT count(*) FROM working_group_bookings x JOIN working_group_budget_periods per ON per.id = x.period_id
        WHERE x.group_id = sqlc.arg(target_group)::uuid AND per.closed_at IS NOT NULL)
      + (SELECT count(*) FROM working_group_budget_shares x JOIN working_group_budget_periods per ON per.id = x.period_id
        WHERE x.group_id = sqlc.arg(target_group)::uuid AND per.closed_at IS NOT NULL))::bigint AS in_closed;

-- name: CurrentWorkingGroupBudgetPeriodRead :one
-- Like CurrentWorkingGroupBudgetPeriod, without the lock, for reads.
SELECT id FROM working_group_budget_periods
WHERE closed_at IS NULL AND starts_on <= sqlc.arg(today)::date AND ends_on >= sqlc.arg(today)::date
ORDER BY starts_on DESC, id DESC
LIMIT 1;

-- name: RedactWorkingGroupPurchase :exec
UPDATE working_group_purchases SET
    item = CASE WHEN sqlc.arg(redact_text)::boolean THEN 'Removed' ELSE item END,
    link = CASE WHEN sqlc.arg(redact_text)::boolean THEN NULL ELSE link END,
    decline_reason = CASE WHEN sqlc.arg(redact_text)::boolean THEN NULL ELSE decline_reason END,
    attachment_file_id = CASE WHEN sqlc.arg(redact_files)::boolean THEN NULL ELSE attachment_file_id END,
    receipt_file_id = CASE WHEN sqlc.arg(redact_files)::boolean THEN NULL ELSE receipt_file_id END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: RedactWorkingGroupBooking :execrows
UPDATE working_group_bookings SET text = 'Removed' WHERE id = sqlc.arg(id);


-- name: GetWorkingGroupRequestDefaults :one
SELECT r.request_unit_kind, r.request_unit_name, r.request_add_group_name, r.request_responsible_person_id,
       COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS responsible_display_name,
       COALESCE(p.first_name, '')::text AS responsible_first_name, COALESCE(p.last_name, '')::text AS responsible_last_name,
       r.request_place
FROM working_group_finance_rules r LEFT JOIN people p ON p.id = r.request_responsible_person_id WHERE r.singleton;

-- name: UpdateWorkingGroupRequestDefaults :exec
UPDATE working_group_finance_rules
SET request_unit_kind = sqlc.arg(unit_kind), request_unit_name = sqlc.arg(unit_name), request_add_group_name = sqlc.arg(add_group_name),
    request_responsible_person_id = sqlc.narg(responsible_person_id), request_place = sqlc.arg(place)
WHERE singleton;

-- name: PersonHoldsPermission :one
-- Whether the person holds the permission through a role (master holds every permission).
SELECT EXISTS (
    SELECT 1 FROM person_roles pr JOIN roles r ON r.id = pr.role_id
    LEFT JOIN role_permission_grants rp ON rp.role_id = r.id AND rp.permission_id = sqlc.arg(permission)
    WHERE pr.person_id = sqlc.arg(person_id) AND (r.system_key = 'master' OR rp.role_id IS NOT NULL)
);

-- name: GetWorkingGroupName :one
SELECT name FROM working_groups WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupProjects :many
-- Projects the caller may see: every one for a finance manager or management (caller_finance), otherwise those of the caller's groups.
SELECT pr.id, pr.group_id, g.name AS group_name, pr.title, pr.goal, pr.benefit, pr.starts_on, pr.ends_on, pr.people,
       pr.planned_income::text AS planned_income, pr.alcohol, pr.advance_requested, COALESCE(pr.advance_amount::text, '')::text AS advance_amount,
       COALESCE(pr.advance_status, '')::text AS advance_status, COALESCE(pr.paid_from, '')::text AS paid_from,
       COALESCE(pr.wiref_number, '')::text AS wiref_number, pr.status, pr.requester_person_id,
       COALESCE(btrim(rp.first_name || ' ' || rp.last_name), '')::text AS requester_display_name,
       pr.wiref_request_sent_at, COALESCE(pr.completion_report, '')::text AS completion_report,
       (pr.request_pdf_file_id IS NOT NULL)::boolean AS has_request_pdf, (pr.request_signature_file_id IS NOT NULL)::boolean AS has_request_signature, COALESCE(pr.request_form::text, '')::text AS request_form,
       (SELECT COALESCE(sum(i.planned_amount), 0) FROM working_group_project_items i WHERE i.project_id = pr.id)::text AS planned_total,
       (SELECT COALESCE(sum(pu.quantity * pu.unit_price), 0) FROM working_group_purchases pu
        WHERE pu.project_id = pr.id AND pu.status <> 'declined')::text AS in_purchases,
       (SELECT COALESCE(sum(COALESCE(pu.receipt_amount, pu.quantity * pu.unit_price)), 0) FROM working_group_purchases pu
        WHERE pu.project_id = pr.id AND pu.status IN ('ordered', 'received', 'bought', 'refunded'))::text AS spent,
       (SELECT COALESCE(sum(COALESCE(pu.receipt_amount, pu.quantity * pu.unit_price)), 0) FROM working_group_purchases pu
        WHERE pu.project_id = pr.id AND pu.status IN ('approved', 'ordered', 'received', 'bought', 'refunded'))::text AS counted,
       pr.version, pr.created_at, pr.updated_at,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = pr.group_id AND m.person_id = sqlc.arg(caller_person_id)) AS caller_is_member,
       EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = pr.group_id AND m.person_id = sqlc.arg(caller_person_id) AND m.is_lead) AS caller_is_lead
FROM working_group_projects pr
JOIN working_groups g ON g.id = pr.group_id
LEFT JOIN people rp ON rp.id = pr.requester_person_id
WHERE (sqlc.arg(caller_finance)::boolean
       OR EXISTS (SELECT 1 FROM working_group_members m WHERE m.group_id = pr.group_id AND m.person_id = sqlc.arg(caller_person_id)))
  AND (sqlc.narg(project_id)::uuid IS NULL OR pr.id = sqlc.narg(project_id))
  AND (sqlc.narg(group_id)::uuid IS NULL OR pr.group_id = sqlc.narg(group_id))
  AND (sqlc.narg(status)::text IS NULL OR pr.status = sqlc.narg(status))
ORDER BY pr.created_at DESC, pr.id DESC
LIMIT sqlc.arg(row_limit);

-- name: WorkingGroupProjectHasPurchasesInClosedPeriod :one
-- Whether a project has a purchase that counts in a closed period's figures; who pays may then no longer change.
SELECT EXISTS (
    SELECT 1 FROM working_group_purchases pu JOIN working_group_budget_periods per ON per.id = pu.period_id
    WHERE pu.project_id = sqlc.arg(project_id) AND per.closed_at IS NOT NULL
      AND pu.status IN ('approved', 'ordered', 'received', 'bought', 'refunded')
);

-- name: GetWorkingGroupProjectGroup :one
SELECT group_id FROM working_group_projects WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupProjectItemProject :one
SELECT project_id FROM working_group_project_items WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupProjectOfferProject :one
SELECT i.project_id, o.item_id FROM working_group_project_offers o JOIN working_group_project_items i ON i.id = o.item_id WHERE o.id = sqlc.arg(id);

-- name: LockWorkingGroupProject :one
SELECT lp.id, lp.group_id, lp.status, lp.requester_person_id, lp.version, COALESCE(lp.paid_from, '')::text AS paid_from,
       lp.advance_requested, COALESCE(lp.advance_amount::text, '')::text AS advance_amount, COALESCE(lp.advance_status, '')::text AS advance_status,
       lp.wiref_request_sent_at, lp.request_signature_file_id, lp.request_pdf_file_id,
       (SELECT COALESCE(sum(i.planned_amount), 0) FROM working_group_project_items i WHERE i.project_id = lp.id)::text AS planned_total
FROM working_group_projects lp WHERE lp.id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWorkingGroupProject :exec
INSERT INTO working_group_projects (id, group_id, title, goal, benefit, starts_on, ends_on, people, planned_income, alcohol,
                                    advance_requested, advance_amount, requester_person_id)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(title), sqlc.arg(goal), sqlc.arg(benefit), sqlc.narg(starts_on), sqlc.narg(ends_on),
        sqlc.arg(people), sqlc.arg(planned_income)::text::numeric, sqlc.arg(alcohol), sqlc.arg(advance_requested),
        sqlc.narg(advance_amount)::text::numeric, sqlc.narg(requester_person_id));

-- name: UpdateWorkingGroupProject :exec
UPDATE working_group_projects
SET title = sqlc.arg(title), goal = sqlc.arg(goal), benefit = sqlc.arg(benefit), starts_on = sqlc.narg(starts_on), ends_on = sqlc.narg(ends_on),
    people = sqlc.arg(people), planned_income = sqlc.arg(planned_income)::text::numeric, alcohol = sqlc.arg(alcohol),
    advance_requested = sqlc.arg(advance_requested), advance_amount = sqlc.narg(advance_amount)::text::numeric,
    advance_status = CASE WHEN sqlc.arg(advance_requested) THEN advance_status ELSE NULL END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupProject :exec
DELETE FROM working_group_projects WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectStatus :exec
UPDATE working_group_projects SET status = sqlc.arg(status), version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectPaidFrom :exec
UPDATE working_group_projects SET paid_from = sqlc.arg(paid_from), version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectWiRef :exec
UPDATE working_group_projects SET wiref_number = sqlc.arg(number), status = 'running', version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectRequest :exec
UPDATE working_group_projects
SET request_form = sqlc.arg(form)::text::jsonb, request_signature_file_id = COALESCE(sqlc.narg(signature_file_id), request_signature_file_id),
    request_signed_by = CASE WHEN sqlc.narg(signature_file_id) IS NOT NULL THEN sqlc.narg(signed_by) ELSE request_signed_by END,
    paid_from = COALESCE(NULLIF(sqlc.arg(paid_from)::text, ''), paid_from),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectRequestPDF :execrows
-- Records the delivery once: a project that already has a send time is left alone.
UPDATE working_group_projects SET request_pdf_file_id = sqlc.narg(pdf_file_id), wiref_request_sent_at = now(), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND wiref_request_sent_at IS NULL;

-- name: SetWorkingGroupProjectAdvance :exec
UPDATE working_group_projects SET advance_status = sqlc.arg(advance_status), version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectAdvanceAsked :exec
UPDATE working_group_projects SET advance_status = 'asked', version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND advance_requested AND advance_status IS NULL;

-- name: CompleteWorkingGroupProject :exec
UPDATE working_group_projects SET status = 'completed', completion_report = sqlc.narg(report), version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: TouchWorkingGroupProject :exec
UPDATE working_group_projects SET version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: AddWorkingGroupProjectHistory :exec
INSERT INTO working_group_project_history (id, project_id, status, actor_person_id, reason)
VALUES (sqlc.arg(id), sqlc.arg(project_id), sqlc.arg(status), sqlc.narg(actor_person_id), sqlc.narg(reason));

-- name: ListWorkingGroupProjectHistory :many
SELECT h.status, h.actor_person_id, COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS actor_display_name,
       COALESCE(h.reason, '')::text AS reason, h.created_at
FROM working_group_project_history h LEFT JOIN people p ON p.id = h.actor_person_id
WHERE h.project_id = sqlc.arg(project_id) ORDER BY h.created_at, h.id;

-- name: ListWorkingGroupProjectItems :many
SELECT id, position, text, planned_amount::text AS planned_amount, COALESCE(link, '')::text AS link, COALESCE(note, '')::text AS note, chosen_offer_id, offers_waived
FROM working_group_project_items WHERE project_id = sqlc.arg(project_id) ORDER BY position, id;

-- name: ListWorkingGroupProjectOffers :many
SELECT o.id, o.item_id, o.shop, o.price::text AS price, (o.file_id IS NOT NULL)::boolean AS has_file
FROM working_group_project_offers o JOIN working_group_project_items i ON i.id = o.item_id
WHERE i.project_id = sqlc.arg(project_id) ORDER BY o.created_at, o.id;

-- name: ListWorkingGroupProjectOfferFiles :many
SELECT o.id, o.item_id, o.shop, o.price::text AS price, o.file_id
FROM working_group_project_offers o JOIN working_group_project_items i ON i.id = o.item_id
WHERE i.project_id = sqlc.arg(project_id) ORDER BY i.position, o.created_at, o.id;

-- name: ListWorkingGroupProjectPurchases :many
SELECT id, project_item_id, item, COALESCE(link, '')::text AS link, quantity, unit_price::text AS unit_price, status,
       (attachment_file_id IS NOT NULL)::boolean AS has_attachment, attachment_file_id
FROM working_group_purchases WHERE project_id = sqlc.arg(project_id) ORDER BY created_at, id;

-- name: LockWorkingGroupProjectItem :one
SELECT id, project_id, position, text, planned_amount::text AS planned_amount, chosen_offer_id, offers_waived
FROM working_group_project_items WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CountWorkingGroupProjectItems :one
SELECT count(*)::bigint FROM working_group_project_items WHERE project_id = sqlc.arg(project_id);

-- name: CreateWorkingGroupProjectItem :exec
INSERT INTO working_group_project_items (id, project_id, position, text, planned_amount, link, note)
VALUES (sqlc.arg(id), sqlc.arg(project_id), (SELECT COALESCE(max(position) + 1, 0) FROM working_group_project_items WHERE project_id = sqlc.arg(project_id)),
        sqlc.arg(text), sqlc.arg(planned_amount)::text::numeric, sqlc.narg(link), sqlc.narg(note));

-- name: UpdateWorkingGroupProjectItem :exec
UPDATE working_group_project_items SET text = sqlc.arg(text), planned_amount = sqlc.arg(planned_amount)::text::numeric,
    link = sqlc.narg(link), note = sqlc.narg(note) WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectItemOffersWaived :exec
UPDATE working_group_project_items SET offers_waived = sqlc.arg(offers_waived) WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectItemPosition :exec
UPDATE working_group_project_items SET position = sqlc.arg(position) WHERE id = sqlc.arg(id) AND project_id = sqlc.arg(project_id);

-- name: DeleteWorkingGroupProjectItem :exec
DELETE FROM working_group_project_items WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupProjectItemFileIDs :many
SELECT o.file_id FROM working_group_project_offers o WHERE o.item_id = sqlc.arg(item_id) AND o.file_id IS NOT NULL;

-- name: CountWorkingGroupProjectOffers :one
SELECT count(*)::bigint FROM working_group_project_offers WHERE item_id = sqlc.arg(item_id);

-- name: CreateWorkingGroupProjectOffer :exec
INSERT INTO working_group_project_offers (id, item_id, shop, price) VALUES (sqlc.arg(id), sqlc.arg(item_id), sqlc.arg(shop), sqlc.arg(price)::text::numeric);

-- name: GetWorkingGroupProjectOffer :one
SELECT id, item_id, shop, price::text AS price, file_id FROM working_group_project_offers WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupProjectOfferFile :exec
UPDATE working_group_project_offers SET file_id = sqlc.narg(file_id) WHERE id = sqlc.arg(id);

-- name: DeleteWorkingGroupProjectOffer :exec
DELETE FROM working_group_project_offers WHERE id = sqlc.arg(id);

-- name: ChooseWorkingGroupProjectOffer :exec
UPDATE working_group_project_items AS it SET chosen_offer_id = sqlc.arg(offer_id),
    planned_amount = (SELECT o.price FROM working_group_project_offers o WHERE o.id = sqlc.arg(offer_id))
WHERE it.id = sqlc.arg(item_id);

-- name: ListWorkingGroupProjectPurchaseFileIDs :many
SELECT attachment_file_id FROM working_group_purchases WHERE project_id = sqlc.arg(project_id) AND attachment_file_id IS NOT NULL;

-- name: ListWorkingGroupProjectOfferFileIDs :many
SELECT o.file_id FROM working_group_project_offers o JOIN working_group_project_items i ON i.id = o.item_id
WHERE i.project_id = sqlc.arg(project_id) AND o.file_id IS NOT NULL;

-- name: DeleteWorkingGroupProjectPlannedPurchases :exec
DELETE FROM working_group_purchases WHERE project_id = sqlc.arg(project_id) AND status = 'planned';

-- name: StartWorkingGroupProjectPurchases :exec
-- A project that starts running turns its planned purchases into approved ones, in the period open today.
UPDATE working_group_purchases SET status = 'approved', approved_at = now(), period_id = sqlc.arg(period_id), version = version + 1, updated_at = now()
WHERE project_id = sqlc.arg(project_id) AND status = 'planned';

-- name: CreateWorkingGroupPlannedPurchase :exec
INSERT INTO working_group_purchases (id, group_id, period_id, item, link, quantity, unit_price, how, requester_person_id, status, project_id, project_item_id)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(period_id), sqlc.arg(item), sqlc.narg(link), sqlc.arg(quantity),
        sqlc.arg(unit_price)::text::numeric, sqlc.arg(how), sqlc.arg(requester_person_id), 'planned', sqlc.arg(project_id), sqlc.narg(project_item_id));

-- name: LinkWorkingGroupPurchaseToProject :exec
UPDATE working_group_purchases SET status = 'planned', project_id = sqlc.arg(project_id), project_item_id = sqlc.arg(project_item_id),
    version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupPurchasePlanItem :execrows
-- Links a purchase of the project that belongs to no cost plan item yet.
UPDATE working_group_purchases SET project_item_id = sqlc.arg(project_item_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND project_id = sqlc.arg(project_id) AND project_item_id IS NULL AND status <> 'declined';

-- name: GetWorkingGroupPurchaseForProject :one
SELECT id, group_id, item, COALESCE(link, '')::text AS link, quantity, unit_price::text AS unit_price, (quantity * unit_price)::text AS total,
       status, requester_person_id, project_id, (attachment_file_id IS NOT NULL)::boolean AS has_attachment
FROM working_group_purchases WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: GetWorkingGroupFinanceSignature :one
SELECT file_id FROM working_group_finance_signatures WHERE person_id = sqlc.arg(person_id);

-- name: UpsertWorkingGroupFinanceSignature :one
-- Returns the replaced file, if any.
WITH old AS (SELECT s.file_id FROM working_group_finance_signatures s WHERE s.person_id = sqlc.arg(person_id)),
     up AS (
         INSERT INTO working_group_finance_signatures (person_id, file_id) VALUES (sqlc.arg(person_id), sqlc.arg(file_id))
         ON CONFLICT (person_id) DO UPDATE SET file_id = EXCLUDED.file_id, updated_at = now() RETURNING 1)
SELECT (SELECT old.file_id FROM old LIMIT 1)::uuid AS replaced_file_id FROM up;

-- name: DeleteWorkingGroupFinanceSignature :one
DELETE FROM working_group_finance_signatures WHERE person_id = sqlc.arg(person_id) RETURNING file_id;

-- name: LinkWorkingGroupRunningPurchase :exec
-- A purchase added to a running project keeps its status and only records the project.
UPDATE working_group_purchases SET project_id = sqlc.narg(project_id), project_item_id = sqlc.narg(project_item_id) WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupProjectRequestPDF :one
SELECT request_pdf_file_id FROM working_group_projects WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupProjectSignature :one
SELECT request_signature_file_id FROM working_group_projects WHERE id = sqlc.arg(id);

-- name: InsertWorkingGroupIncome :exec
INSERT INTO working_group_income (id, period_id, amount, occurred_on, note, location, cash_movement_id, created_by_person_id)
VALUES (sqlc.arg(id), sqlc.arg(period_id), sqlc.arg(amount)::text::numeric, sqlc.arg(occurred_on)::date, sqlc.arg(note),
        sqlc.arg(location), sqlc.narg(cash_movement_id)::uuid, sqlc.narg(created_by_person_id)::uuid);

-- name: GetWorkingGroupIncome :one
SELECT i.id, i.period_id, i.amount::text AS amount, i.occurred_on, i.note, i.location, i.cash_movement_id,
       btrim(p.first_name || ' ' || p.last_name)::text AS created_by_name, (p.id IS NOT NULL)::boolean AS has_creator, i.created_at
FROM working_group_income i LEFT JOIN people p ON p.id = i.created_by_person_id
WHERE i.id = sqlc.arg(id);

-- name: LockWorkingGroupIncome :one
SELECT id, period_id, amount::text AS amount, occurred_on, note, location, cash_movement_id
FROM working_group_income WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: ListWorkingGroupIncome :many
SELECT i.id, i.period_id, i.amount::text AS amount, i.occurred_on, i.note, i.location, i.cash_movement_id,
       btrim(p.first_name || ' ' || p.last_name)::text AS created_by_name, (p.id IS NOT NULL)::boolean AS has_creator, i.created_at
FROM working_group_income i LEFT JOIN people p ON p.id = i.created_by_person_id
WHERE i.period_id = sqlc.arg(period_id)
ORDER BY i.created_at DESC, i.id DESC;

-- name: DeleteWorkingGroupIncome :execrows
DELETE FROM working_group_income WHERE id = sqlc.arg(id);

-- name: ReduceWorkingGroupIncome :exec
UPDATE working_group_income SET amount = sqlc.arg(amount)::text::numeric WHERE id = sqlc.arg(id);

-- name: MoveWorkingGroupIncomeToBank :exec
UPDATE working_group_income SET location = 'bank', cash_movement_id = sqlc.arg(cash_movement_id)::uuid, occurred_on = sqlc.arg(occurred_on)::date
WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupIncomeFigures :many
SELECT period_id,
       COALESCE(sum(amount) FILTER (WHERE location = 'bank'), 0)::text AS deposited,
       COALESCE(sum(amount) FILTER (WHERE location = 'cash'), 0)::text AS booked_ahead
FROM working_group_income GROUP BY period_id;

-- name: WorkingGroupBookedAheadTotal :one
SELECT COALESCE(sum(amount), 0)::text FROM working_group_income WHERE location = 'cash';

-- name: WorkingGroupMovementsWithIncome :many
SELECT DISTINCT cash_movement_id::uuid AS cash_movement_id FROM working_group_income
WHERE cash_movement_id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- name: WorkingGroupMovementHasIncome :one
SELECT EXISTS (SELECT 1 FROM working_group_income WHERE cash_movement_id = sqlc.arg(cash_movement_id));

-- name: WorkingGroupPeriodHasBookedAhead :one
SELECT EXISTS (SELECT 1 FROM working_group_income WHERE period_id = sqlc.arg(period_id) AND location = 'cash');

-- name: SetWorkingGroupTicketLink :execrows
UPDATE working_group_tickets
SET purchase_id = sqlc.narg(purchase_id), project_id = sqlc.narg(project_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: SetWorkingGroupTodoLink :execrows
UPDATE working_group_todos
SET purchase_id = sqlc.narg(purchase_id), project_id = sqlc.narg(project_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupPurchaseLinkTarget :one
SELECT group_id FROM working_group_purchases WHERE id = sqlc.arg(id);

-- name: GetWorkingGroupProjectLinkTarget :one
SELECT group_id FROM working_group_projects WHERE id = sqlc.arg(id);

-- name: ListWorkingGroupLinkedTasks :many
-- Tickets and to-dos linked to the given purchases and projects, for people inside the group (a member or
-- working_groups.manage) only.
SELECT kind, id, title, purchase_id, project_id FROM (
    SELECT 'ticket'::text AS kind, t.id, t.subject AS title, t.purchase_id, t.project_id, t.group_id, t.created_at
    FROM working_group_tickets t
    UNION ALL
    SELECT 'todo'::text, d.id, d.title, d.purchase_id, d.project_id, d.group_id, d.created_at
    FROM working_group_todos d
) x
WHERE (x.purchase_id = ANY(sqlc.arg(purchase_ids)::uuid[]) OR x.project_id = ANY(sqlc.arg(project_ids)::uuid[]))
  AND (sqlc.arg(caller_manage)::boolean OR EXISTS (
      SELECT 1 FROM working_group_members me WHERE me.group_id = x.group_id AND me.person_id = sqlc.arg(caller_person_id)
  ))
ORDER BY x.created_at, x.id;

-- name: ListWorkingGroupTicketRecipients :many
-- The author and the followers of a ticket, each with whether they are a member of the ticket's group.
SELECT r.person_id, EXISTS (
    SELECT 1 FROM working_group_members me WHERE me.group_id = sqlc.narg(group_id)::uuid AND me.person_id = r.person_id
) AS inside
FROM (
    SELECT t.author_person_id AS person_id FROM working_group_tickets t WHERE t.id = sqlc.arg(ticket_id) AND t.author_person_id IS NOT NULL
    UNION
    SELECT f.person_id FROM working_group_ticket_followers f WHERE f.ticket_id = sqlc.arg(ticket_id)
) r;

-- name: ListWorkingGroupActivity :many
-- The recent events of a group, built from the tables themselves. Tickets are public; everything else is for people
-- inside the group (inside = true); purchases and projects are money matters and need see_money (a member of the group or a finance manager).
SELECT kind, at, actor_person_id, COALESCE(btrim(ap.first_name || ' ' || ap.last_name), '')::text AS actor_display_name,
       title, target_kind, target_id
FROM (
    SELECT 'ticket_created'::text AS kind, t.created_at AS at, t.author_person_id AS actor_person_id, t.subject AS title,
           'ticket'::text AS target_kind, t.id AS target_id
    FROM working_group_tickets t WHERE t.group_id = sqlc.arg(group_id)
    UNION ALL
    SELECT 'ticket_planned', t.planned_at, NULL::uuid, t.subject, 'ticket', t.id
    FROM working_group_tickets t WHERE t.group_id = sqlc.arg(group_id) AND t.planned_at IS NOT NULL
    UNION ALL
    SELECT 'ticket_closed', t.closed_at, NULL::uuid, t.subject, 'ticket', t.id
    FROM working_group_tickets t WHERE t.group_id = sqlc.arg(group_id) AND t.closed_at IS NOT NULL
    UNION ALL
    SELECT 'todo_done', d.done_at, NULL::uuid, d.title, 'todo', d.id
    FROM working_group_todos d WHERE d.group_id = sqlc.arg(group_id) AND d.done_at IS NOT NULL AND sqlc.arg(inside)::boolean
    UNION ALL
    SELECT 'note_pinned', n.created_at, n.author_person_id, n.text, 'note', n.id
    FROM working_group_notes n WHERE n.group_id = sqlc.arg(group_id) AND sqlc.arg(inside)::boolean
    UNION ALL
    SELECT 'purchase_submitted', pu.created_at, pu.requester_person_id, pu.item, 'purchase', pu.id
    FROM working_group_purchases pu WHERE pu.group_id = sqlc.arg(group_id) AND pu.status <> 'planned' AND sqlc.arg(see_money)::boolean
    UNION ALL
    SELECT 'purchase_approved', pu.approved_at, NULL::uuid, pu.item, 'purchase', pu.id
    FROM working_group_purchases pu WHERE pu.group_id = sqlc.arg(group_id) AND pu.approved_at IS NOT NULL AND sqlc.arg(see_money)::boolean
    UNION ALL
    SELECT 'project_submitted', h.created_at, h.actor_person_id, pr.title, 'project', pr.id
    FROM working_group_project_history h JOIN working_group_projects pr ON pr.id = h.project_id
    WHERE pr.group_id = sqlc.arg(group_id) AND h.status = 'submitted' AND sqlc.arg(see_money)::boolean
    UNION ALL
    SELECT 'project_approved', a.created_at, a.actor_person_id, pr.title, 'project', pr.id
    FROM (
        SELECT DISTINCT ON (h.project_id) h.project_id, h.created_at, h.actor_person_id
        FROM working_group_project_history h WHERE h.status IN ('wiref', 'running') ORDER BY h.project_id, h.created_at
    ) a JOIN working_group_projects pr ON pr.id = a.project_id
    WHERE pr.group_id = sqlc.arg(group_id) AND sqlc.arg(see_money)::boolean
) ev
LEFT JOIN people ap ON ap.id = ev.actor_person_id
ORDER BY at DESC, target_id DESC, kind
LIMIT sqlc.arg(row_limit);

-- Machines: the group that looks after them, their maintenance, their operating hours and their history.

-- name: RemoveMachineFromWorkingGroup :execrows
DELETE FROM working_group_machines WHERE machine_id = sqlc.arg(machine_id);

-- name: AddWorkingGroupMachine :exec
INSERT INTO working_group_machines (group_id, machine_id) VALUES (sqlc.arg(group_id), sqlc.arg(machine_id));

-- name: CountWorkingGroupMachines :one
SELECT count(*) FROM working_group_machines WHERE group_id = sqlc.arg(group_id);

-- name: AdoptMachineTickets :exec
-- Problems reported while nobody looked after the machine go to its new group; planned ones into its first column.
UPDATE working_group_tickets t
SET group_id = sqlc.arg(group_id),
    column_id = CASE WHEN t.status = 'planned' THEN (
        SELECT c.id FROM working_group_columns c WHERE c.group_id = sqlc.arg(group_id) ORDER BY c.position, c.id LIMIT 1
    ) END,
    version = t.version + 1, updated_at = now()
WHERE t.machine_id = sqlc.arg(machine_id) AND t.group_id IS NULL;

-- name: ClearMachinePlanAssignees :exec
-- An assignee who is not a member of the machine's (new) group no longer carries its maintenance.
UPDATE machine_maintenance_plans p SET assignee_person_id = NULL, version = version + 1, updated_at = now()
WHERE p.machine_id = sqlc.arg(machine_id) AND p.assignee_person_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM working_group_machines wm JOIN working_group_members m ON m.group_id = wm.group_id
    WHERE wm.machine_id = p.machine_id AND m.person_id = p.assignee_person_id
);

-- name: ClearWorkingGroupPlanAssignments :exec
UPDATE machine_maintenance_plans p SET assignee_person_id = NULL, version = version + 1, updated_at = now()
FROM working_group_machines wm
WHERE wm.machine_id = p.machine_id AND wm.group_id = sqlc.arg(group_id) AND p.assignee_person_id = sqlc.arg(person_id);

-- name: ClearGroupPlanAssignees :exec
-- The group is deleted: nobody of it carries the maintenance of its machines any more.
UPDATE machine_maintenance_plans p SET assignee_person_id = NULL, version = version + 1, updated_at = now()
FROM working_group_machines wm
WHERE wm.machine_id = p.machine_id AND wm.group_id = sqlc.arg(group_id) AND p.assignee_person_id IS NOT NULL;

-- name: LimitHeldCondition :exec
-- A problem reported during maintenance: the machine comes back with limits instead of as working.
UPDATE machine_maintenance_plans
SET held_condition = 'limited', held_condition_note = sqlc.arg(note)::text, held_condition_until = NULL
WHERE machine_id = sqlc.arg(machine_id) AND held_condition = 'ok';

-- name: GetMachineGroupID :one
SELECT wm.group_id FROM machines m LEFT JOIN working_group_machines wm ON wm.machine_id = m.id WHERE m.id = sqlc.arg(machine_id);

-- name: DeleteMachineRecord :execrows
DELETE FROM machine_maintenance_records WHERE id = sqlc.arg(id) AND machine_id = sqlc.arg(machine_id);

-- name: ClearMachineStatusNote :execrows
-- The change itself stays, because the days out of use are counted from it. The note goes from the machine too while the
-- change is its latest one.
WITH latest AS (
    UPDATE machines m SET condition_note = NULL
    FROM working_group_status_changes c
    WHERE c.id = sqlc.arg(id) AND c.machine_id = m.id AND m.id = sqlc.arg(machine_id) AND c.changed_at = m.condition_changed_at
    RETURNING 1
)
UPDATE working_group_status_changes SET note = NULL
WHERE working_group_status_changes.id = sqlc.arg(id) AND working_group_status_changes.machine_id = sqlc.arg(machine_id)::uuid;

-- name: GetMachinePlanMachine :one
SELECT machine_id FROM machine_maintenance_plans WHERE id = sqlc.arg(id);

-- name: GetMachinePlan :one
SELECT * FROM machine_maintenance_plans WHERE id = sqlc.arg(id);

-- name: CreateMachinePlan :exec
INSERT INTO machine_maintenance_plans (id, machine_id, task, every_days, every_run_hours, every_runs, steps, minutes, part, blocks_use,
                                       ahead_days, assignee_person_id, counting_since, due_on, created_by_person_id)
VALUES (sqlc.arg(id), sqlc.arg(machine_id), sqlc.arg(task), sqlc.narg(every_days), sqlc.narg(every_run_hours), sqlc.narg(every_runs),
        sqlc.arg(steps)::text[], sqlc.narg(minutes), sqlc.narg(part), sqlc.arg(blocks_use), sqlc.arg(ahead_days),
        sqlc.narg(assignee_person_id), sqlc.arg(counting_since), sqlc.narg(due_on)::date, sqlc.arg(created_by_person_id));

-- name: UpdateMachinePlan :exec
UPDATE machine_maintenance_plans
SET task = sqlc.arg(task), every_days = sqlc.narg(every_days), every_run_hours = sqlc.narg(every_run_hours), every_runs = sqlc.narg(every_runs),
    steps = sqlc.arg(steps)::text[], minutes = sqlc.narg(minutes), part = sqlc.narg(part), blocks_use = sqlc.arg(blocks_use),
    ahead_days = sqlc.arg(ahead_days), assignee_person_id = sqlc.narg(assignee_person_id), due_on = sqlc.narg(due_on)::date,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: SetMachinePlanWork :exec
UPDATE machine_maintenance_plans
SET working_since = sqlc.narg(working_since), working_by_person_id = sqlc.narg(working_by_person_id),
    held_condition = sqlc.narg(held_condition), held_condition_note = sqlc.narg(held_condition_note),
    held_condition_until = sqlc.narg(held_condition_until)::date, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: MachineHasHoldingWork :one
SELECT EXISTS (
    SELECT 1 FROM machine_maintenance_plans WHERE machine_id = sqlc.arg(machine_id) AND held_condition IS NOT NULL AND id <> sqlc.arg(plan_id)
);

-- name: RestartMachinePlan :exec
-- The plan was done: counting starts again.
UPDATE machine_maintenance_plans
SET counting_since = sqlc.arg(counting_since), due_on = sqlc.narg(due_on)::date, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: DeleteMachinePlan :exec
DELETE FROM machine_maintenance_plans WHERE id = sqlc.arg(id);

-- name: ListMachinePlans :many
-- Every plan, or only those of the machines the caller's groups look after. Corrections from hour readings count towards
-- the hours since the last time.
SELECT p.id, p.machine_id, m.name AS machine_name, wm.group_id, COALESCE(g.name, '')::text AS group_name, p.task,
       p.every_days, p.every_run_hours, p.every_runs, p.steps, p.minutes, p.part, p.blocks_use, p.ahead_days,
       p.assignee_person_id, COALESCE(btrim(ap.first_name || ' ' || ap.last_name), '')::text AS assignee_name,
       p.counting_since, p.due_on, p.working_since, p.working_by_person_id,
       COALESCE(btrim(wp.first_name || ' ' || wp.last_name), '')::text AS working_by_name, p.version,
       (CASE WHEN p.every_run_hours IS NULL THEN 0 ELSE GREATEST(0,
           machine_run_seconds(p.machine_id, p.counting_since) + 3600 * COALESCE((
               SELECT sum(h.correction) FROM machine_hour_readings h WHERE h.machine_id = p.machine_id AND h.read_at > p.counting_since
           ), 0)) END)::bigint AS used_seconds,
       (CASE WHEN p.every_runs IS NULL THEN 0 ELSE machine_run_count(p.machine_id, p.counting_since) END)::bigint AS used_runs,
       EXISTS (SELECT 1 FROM working_group_members me WHERE me.group_id = wm.group_id AND me.person_id = sqlc.arg(caller_person_id)) AS caller_is_member
FROM machine_maintenance_plans p
JOIN machines m ON m.id = p.machine_id
LEFT JOIN working_group_machines wm ON wm.machine_id = p.machine_id
LEFT JOIN working_groups g ON g.id = wm.group_id
LEFT JOIN people ap ON ap.id = p.assignee_person_id
LEFT JOIN people wp ON wp.id = p.working_by_person_id
WHERE (sqlc.narg(id)::uuid IS NULL OR p.id = sqlc.narg(id)::uuid)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR p.id = ANY(sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(machine_id)::uuid IS NULL OR p.machine_id = sqlc.narg(machine_id)::uuid)
  AND (m.status <> 'retired' OR sqlc.narg(machine_id)::uuid IS NOT NULL OR sqlc.narg(id)::uuid IS NOT NULL)
  AND (sqlc.arg(all_plans)::boolean OR EXISTS (
      SELECT 1 FROM working_group_members me WHERE me.group_id = wm.group_id AND me.person_id = sqlc.arg(caller_person_id)
  ))
ORDER BY lower(m.name), lower(p.task), p.id;

-- name: ListMachinePlanRecords :many
-- The newest ten records of each plan.
SELECT id, plan_id, kind, note, done_at, done_by_person_id, done_by_name FROM (
    SELECT r.id, r.plan_id, r.kind, r.note, r.done_at, r.done_by_person_id,
           COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS done_by_name,
           row_number() OVER (PARTITION BY r.plan_id ORDER BY r.done_at DESC, r.id DESC) AS rn
    FROM machine_maintenance_records r
    LEFT JOIN people p ON p.id = r.done_by_person_id
    WHERE r.plan_id = ANY(sqlc.arg(plan_ids)::uuid[])
) newest
WHERE rn <= 10
ORDER BY done_at DESC, id DESC;

-- name: InsertMachineRecord :exec
INSERT INTO machine_maintenance_records (id, machine_id, plan_id, kind, task, note, done_at, done_by_person_id, machine_hours)
VALUES (sqlc.arg(id), sqlc.arg(machine_id), sqlc.narg(plan_id), sqlc.arg(kind), sqlc.arg(task), sqlc.arg(note), sqlc.arg(done_at),
        sqlc.arg(done_by_person_id), sqlc.narg(machine_hours)::float8::numeric);

-- name: GetMachineHours :one
-- The last reading and the operating seconds since then, or of all runs without a reading.
SELECT (r.id IS NOT NULL)::boolean AS has_reading, COALESCE(r.hours, 0)::float8 AS reading_hours, COALESCE(r.read_at, now())::timestamptz AS read_at,
       machine_run_seconds(m.id, COALESCE(r.read_at, '-infinity'::timestamptz))::bigint AS run_seconds
FROM machines m
LEFT JOIN LATERAL (
    SELECT id, hours, read_at FROM machine_hour_readings WHERE machine_id = m.id ORDER BY read_at DESC, id DESC LIMIT 1
) r ON true
WHERE m.id = sqlc.arg(machine_id);

-- name: InsertMachineHourReading :exec
INSERT INTO machine_hour_readings (id, machine_id, hours, correction, read_at, read_by_person_id)
VALUES (sqlc.arg(id), sqlc.arg(machine_id), sqlc.arg(hours)::float8::numeric, sqlc.arg(correction)::float8::numeric, sqlc.arg(read_at), sqlc.arg(read_by_person_id));

-- name: ListMachineHistory :many
-- What has happened to a machine, newest first. Tickets only with include_tickets.
SELECT h.id, h.kind, h.at, h.text, h.note, h.status, h.hours, h.person_id,
       COALESCE(btrim(p.first_name || ' ' || p.last_name), '')::text AS person_name
FROM (
    SELECT c.id, 'status'::text AS kind, c.changed_at AS at, COALESCE(c.note, '')::text AS text, ''::text AS note, c.status,
           NULL::float8 AS hours, c.changed_by_person_id AS person_id
    FROM working_group_status_changes c WHERE c.machine_id = sqlc.arg(machine_id)
    UNION ALL
    SELECT t.id, 'problem', t.created_at, t.subject, t.body, t.status, NULL, t.author_person_id
    FROM working_group_tickets t WHERE t.machine_id = sqlc.arg(machine_id) AND t.kind = 'problem' AND sqlc.arg(include_tickets)::boolean
    UNION ALL
    SELECT r.id, r.kind, r.done_at, r.task, r.note, '', r.machine_hours::float8, r.done_by_person_id
    FROM machine_maintenance_records r WHERE r.machine_id = sqlc.arg(machine_id)
    UNION ALL
    SELECT o.id, 'hours', o.read_at, '', '', '', o.hours::float8, o.read_by_person_id
    FROM machine_hour_readings o WHERE o.machine_id = sqlc.arg(machine_id)
) h
LEFT JOIN people p ON p.id = h.person_id
ORDER BY h.at DESC, h.id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListMachineStatusPoints :many
-- The status changes of one machine since the window started and the last one before it, oldest first.
SELECT status, changed_at FROM working_group_status_changes c
WHERE c.machine_id = sqlc.arg(machine_id) AND c.changed_at >= COALESCE((
    SELECT max(b.changed_at) FROM working_group_status_changes b
    WHERE b.machine_id = sqlc.arg(machine_id) AND b.changed_at < sqlc.arg(window_start)::timestamptz
), '-infinity'::timestamptz)
ORDER BY c.changed_at, c.id;
