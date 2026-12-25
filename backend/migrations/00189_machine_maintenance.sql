-- +goose Up
-- Maintenance belongs to the machine. Until now it lived in the working groups as repeating to-dos about a machine,
-- without steps and without a history of the machine. A plan says what has to be done how often (days, operating hours,
-- runs; whichever comes first), a record says what was done, and a reading sets the operating hours of a machine to
-- what its own counter shows.
--
-- People are referenced with ON DELETE SET NULL: the history of a machine stays when a person is deleted.

-- What the makerspace knows about a machine itself.
ALTER TABLE machines
    ADD COLUMN serial_number text CHECK (serial_number IS NULL OR (serial_number = btrim(serial_number) AND serial_number <> '' AND length(serial_number) <= 100)),
    ADD COLUMN inventory_number text CHECK (inventory_number IS NULL OR (inventory_number = btrim(inventory_number) AND inventory_number <> '' AND length(inventory_number) <= 100)),
    ADD COLUMN bought_on date,
    ADD COLUMN warranty_until date;

-- Operating seconds of a machine since a moment; a run that started before counts from then on. Replaced and deleted
-- runs and cancelled manual runs never happened on the machine. A running recorded run counts up to 15 minutes after
-- the printer was last heard of, so a lost connector does not add hours.
-- +goose StatementBegin
CREATE FUNCTION machine_run_seconds(counted_machine uuid, since timestamptz) RETURNS bigint
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (
               LEAST(now(), CASE WHEN r.source = 'manual' THEN r.ended_at
                                 ELSE COALESCE(r.ended_at, CASE WHEN r.state = 'running' THEN LEAST(now(), r.last_observed_at + interval '15 minutes') ELSE r.last_observed_at END) END)
               - GREATEST(COALESCE(r.started_at, r.first_observed_at), since)
           )))), 0)::bigint
    FROM machine_runs r
    WHERE r.machine_id = counted_machine AND r.deleted_at IS NULL
      AND r.state IS DISTINCT FROM 'replaced' AND NOT (r.source = 'manual' AND r.state IS NOT DISTINCT FROM 'cancelled')
      AND COALESCE(r.started_at, r.first_observed_at) >= since - interval '30 days'
      AND COALESCE(r.started_at, r.first_observed_at) <= now()
$$;
-- +goose StatementEnd

-- Runs of a machine that started since a moment, counted like machine_run_seconds.
-- +goose StatementBegin
CREATE FUNCTION machine_run_count(counted_machine uuid, since timestamptz) RETURNS bigint
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT count(*)
    FROM machine_runs r
    WHERE r.machine_id = counted_machine AND r.deleted_at IS NULL
      AND r.state IS DISTINCT FROM 'replaced' AND NOT (r.source = 'manual' AND r.state IS NOT DISTINCT FROM 'cancelled')
      AND COALESCE(r.started_at, r.first_observed_at) >= since
      AND COALESCE(r.started_at, r.first_observed_at) <= now()
$$;
-- +goose StatementEnd

CREATE TABLE machine_maintenance_plans (
    id uuid PRIMARY KEY,
    machine_id uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    task text NOT NULL CHECK (task = btrim(task) AND task <> '' AND length(task) <= 160),
    every_days integer CHECK (every_days IS NULL OR every_days BETWEEN 1 AND 3650),
    every_run_hours integer CHECK (every_run_hours IS NULL OR every_run_hours BETWEEN 1 AND 100000),
    every_runs integer CHECK (every_runs IS NULL OR every_runs BETWEEN 1 AND 100000),
    steps text[] NOT NULL DEFAULT '{}' CHECK (cardinality(steps) <= 50),
    minutes integer CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 10000),
    part text CHECK (part IS NULL OR (part = btrim(part) AND part <> '' AND length(part) <= 160)),
    -- The machine is in maintenance while somebody works on it.
    blocks_use boolean NOT NULL DEFAULT false,
    ahead_days integer NOT NULL DEFAULT 7 CHECK (ahead_days BETWEEN 0 AND 365),
    -- Nobody: whoever has time.
    assignee_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    -- Hours and runs count from here; the due date exists only with an interval in days.
    counting_since timestamptz NOT NULL,
    due_on date,
    working_since timestamptz,
    working_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    -- The status the machine had before the work took it out of use; it comes back when the work ends.
    held_condition text CHECK (held_condition IN ('ok', 'limited', 'maintenance', 'out_of_order')),
    held_condition_note text,
    held_condition_until date,
    created_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(every_days, every_run_hours, every_runs) > 0),
    CHECK ((every_days IS NULL) = (due_on IS NULL)),
    CHECK (working_since IS NOT NULL OR held_condition IS NULL)
);

CREATE INDEX machine_maintenance_plans_machine_idx ON machine_maintenance_plans (machine_id);
CREATE INDEX machine_maintenance_plans_assignee_idx ON machine_maintenance_plans (assignee_person_id) WHERE assignee_person_id IS NOT NULL;
CREATE INDEX machine_maintenance_plans_working_by_idx ON machine_maintenance_plans (working_by_person_id) WHERE working_by_person_id IS NOT NULL;
CREATE INDEX machine_maintenance_plans_created_by_idx ON machine_maintenance_plans (created_by_person_id) WHERE created_by_person_id IS NOT NULL;
-- One piece of work at a time takes a machine out of use, so the status to restore is unambiguous.
CREATE UNIQUE INDEX machine_maintenance_plans_holding_idx ON machine_maintenance_plans (machine_id) WHERE held_condition IS NOT NULL;

CREATE TABLE machine_maintenance_records (
    id uuid PRIMARY KEY,
    machine_id uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    plan_id uuid REFERENCES machine_maintenance_plans(id) ON DELETE SET NULL,
    -- maintenance: a plan was done; repair: something done without a plan; note: a comment on a plan.
    kind text NOT NULL CHECK (kind IN ('maintenance', 'repair', 'note')),
    task text NOT NULL CHECK (task <> '' AND length(task) <= 160),
    note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
    done_at timestamptz NOT NULL,
    done_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    -- What the machine had run by then, where it is known.
    machine_hours numeric(12, 1) CHECK (machine_hours IS NULL OR machine_hours >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX machine_maintenance_records_machine_idx ON machine_maintenance_records (machine_id, done_at DESC);
CREATE INDEX machine_maintenance_records_plan_idx ON machine_maintenance_records (plan_id, done_at DESC) WHERE plan_id IS NOT NULL;
CREATE INDEX machine_maintenance_records_done_by_idx ON machine_maintenance_records (done_by_person_id) WHERE done_by_person_id IS NOT NULL;

CREATE TABLE machine_hour_readings (
    id uuid PRIMARY KEY,
    machine_id uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    hours numeric(12, 1) NOT NULL CHECK (hours >= 0),
    -- What the application had counted too little (positive) or too much (negative) by then.
    correction numeric(12, 1) NOT NULL,
    read_at timestamptz NOT NULL,
    read_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL
);

CREATE INDEX machine_hour_readings_machine_idx ON machine_hour_readings (machine_id, read_at DESC);
CREATE INDEX machine_hour_readings_read_by_idx ON machine_hour_readings (read_by_person_id) WHERE read_by_person_id IS NOT NULL;

-- The history of a machine also says why the status changed and who changed it. Only the last change of an item is
-- known so far.
ALTER TABLE working_group_status_changes
    ADD COLUMN note text CHECK (note IS NULL OR length(note) <= 200),
    ADD COLUMN changed_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL;
CREATE INDEX working_group_status_changes_changed_by_idx ON working_group_status_changes (changed_by_person_id) WHERE changed_by_person_id IS NOT NULL;

UPDATE working_group_status_changes c SET note = m.condition_note, changed_by_person_id = m.condition_changed_by
FROM machines m
WHERE c.machine_id = m.id AND c.changed_at = m.condition_changed_at AND c.status = m.condition;
UPDATE working_group_status_changes c SET note = p.status_note, changed_by_person_id = p.status_changed_by
FROM working_group_places p
WHERE c.place_id = p.id AND c.changed_at = p.status_changed_at AND c.status = p.status;

-- A ticket can be about a place, and about a machine nobody looks after: that one is management's and has no group and
-- no column. It says how the machine or place can still be used instead of only whether it cannot.
ALTER TABLE working_group_tickets
    ALTER COLUMN group_id DROP NOT NULL,
    ADD COLUMN place_id uuid REFERENCES working_group_places(id) ON DELETE SET NULL,
    ADD COLUMN use_status text CHECK (use_status IN ('limited', 'out_of_order')),
    ADD CONSTRAINT working_group_tickets_one_item CHECK (machine_id IS NULL OR place_id IS NULL);
CREATE INDEX working_group_tickets_place_idx ON working_group_tickets (place_id) WHERE place_id IS NOT NULL;
UPDATE working_group_tickets SET use_status = 'out_of_order' WHERE blocks_use;
-- The value was copied into use_status above; the Down section copies it back.
-- squawk-ignore ban-drop-column
ALTER TABLE working_group_tickets DROP COLUMN blocks_use;
ALTER TABLE working_group_tickets DROP CONSTRAINT working_group_tickets_check;
ALTER TABLE working_group_tickets
    ADD CONSTRAINT working_group_tickets_column_check CHECK (group_id IS NULL AND column_id IS NULL OR group_id IS NOT NULL AND (status = 'planned') = (column_id IS NOT NULL));

-- Open repeating to-dos about a machine become plans with the interval, the assignee, the date and what was counted so
-- far. The id stays, so the comments find their plan; the done to-dos of a series find it by machine, title and
-- interval. Somebody who is not in the group that looks after the machine now does not stay assigned.
--
-- Two things have no place on a plan and end here: the link of such a to-do to a purchase or project, and the due date of
-- one that repeats only by hours or runs (it was an estimate).
INSERT INTO machine_maintenance_plans (id, machine_id, task, every_days, every_run_hours, every_runs, assignee_person_id,
                                       counting_since, due_on, created_by_person_id, created_at, updated_at)
SELECT t.id, t.machine_id, t.title, t.repeat_every_days, t.repeat_every_run_hours, t.repeat_every_runs,
       (SELECT mb.person_id FROM working_group_machines wm JOIN working_group_members mb ON mb.group_id = wm.group_id
        WHERE wm.machine_id = t.machine_id AND mb.person_id = t.assignee_person_id),
       COALESCE(t.usage_since, t.created_at), CASE WHEN t.repeat_every_days IS NOT NULL THEN t.due_on END,
       t.created_by_person_id, t.created_at, t.updated_at
FROM working_group_todos t
WHERE t.machine_id IS NOT NULL AND t.done_at IS NULL
  AND num_nonnulls(t.repeat_every_days, t.repeat_every_run_hours, t.repeat_every_runs) > 0;

-- The done ones become the history of the machine. Who did them was never recorded.
INSERT INTO machine_maintenance_records (id, machine_id, plan_id, kind, task, done_at, created_at)
SELECT t.id, t.machine_id,
       (SELECT p.id FROM machine_maintenance_plans p WHERE p.machine_id = t.machine_id AND p.task = t.title
        ORDER BY (p.every_days IS NOT DISTINCT FROM t.repeat_every_days AND p.every_run_hours IS NOT DISTINCT FROM t.repeat_every_run_hours
                  AND p.every_runs IS NOT DISTINCT FROM t.repeat_every_runs) DESC, p.created_at DESC, p.id DESC LIMIT 1),
       'maintenance', t.title, t.done_at, t.done_at
FROM working_group_todos t
WHERE t.machine_id IS NOT NULL AND t.done_at IS NOT NULL
  AND num_nonnulls(t.repeat_every_days, t.repeat_every_run_hours, t.repeat_every_runs) > 0;

-- Their comments stay with their author and time.
INSERT INTO machine_maintenance_records (id, machine_id, plan_id, kind, task, note, done_at, done_by_person_id, created_at)
SELECT c.id, t.machine_id,
       (SELECT p.id FROM machine_maintenance_plans p WHERE p.machine_id = t.machine_id AND p.task = t.title
        ORDER BY (p.id = t.id) DESC, (p.every_days IS NOT DISTINCT FROM t.repeat_every_days AND p.every_run_hours IS NOT DISTINCT FROM t.repeat_every_run_hours
                  AND p.every_runs IS NOT DISTINCT FROM t.repeat_every_runs) DESC, p.created_at DESC, p.id DESC LIMIT 1),
       'note', t.title, c.text, c.created_at, c.author_person_id, c.created_at
FROM working_group_comments c
JOIN working_group_todos t ON t.id = c.todo_id
WHERE t.machine_id IS NOT NULL AND num_nonnulls(t.repeat_every_days, t.repeat_every_run_hours, t.repeat_every_runs) > 0;

DELETE FROM working_group_todos t
WHERE t.machine_id IS NOT NULL AND num_nonnulls(t.repeat_every_days, t.repeat_every_run_hours, t.repeat_every_runs) > 0;

-- A to-do can still name a machine, but it no longer counts its use. What is left with a threshold lost its machine and
-- had stopped counting.
ALTER TABLE working_group_todos DROP CONSTRAINT working_group_todos_usage_since_check;
-- squawk-ignore ban-drop-column
ALTER TABLE working_group_todos DROP COLUMN usage_reached, DROP COLUMN usage_since, DROP COLUMN repeat_every_runs, DROP COLUMN repeat_every_run_hours;

-- +goose Down
-- Lossy: plans of machines with a group go back to being to-dos in the group's first column, without steps, part and
-- length; plans of machines without a group, the history of maintenance, hour readings, notes and people of status
-- changes, the details of machines and the link of tickets to places are dropped. Tickets without a group are deleted.
ALTER TABLE working_group_todos
    ADD COLUMN repeat_every_run_hours integer
        CHECK (repeat_every_run_hours IS NULL OR repeat_every_run_hours BETWEEN 1 AND 100000),
    ADD COLUMN repeat_every_runs integer CHECK (repeat_every_runs IS NULL OR repeat_every_runs BETWEEN 1 AND 100000),
    ADD COLUMN usage_since timestamptz,
    ADD COLUMN usage_reached text CHECK (usage_reached IS NULL OR usage_reached IN ('run_hours', 'runs')),
    ADD CONSTRAINT working_group_todos_usage_since_check
        CHECK ((repeat_every_run_hours IS NULL AND repeat_every_runs IS NULL) OR usage_since IS NOT NULL);

INSERT INTO working_group_todos (id, group_id, title, assignee_person_id, due_on, column_id, repeat_every_days, created_by_person_id,
                                 machine_id, repeat_every_run_hours, repeat_every_runs, usage_since, created_at, updated_at)
SELECT p.id, wm.group_id, p.task, p.assignee_person_id, COALESCE(p.due_on, current_date + 365),
       (SELECT c.id FROM working_group_columns c WHERE c.group_id = wm.group_id ORDER BY c.position, c.id LIMIT 1),
       CASE WHEN p.every_days IS NOT NULL THEN LEAST(p.every_days, 730) END, p.created_by_person_id, p.machine_id, p.every_run_hours, p.every_runs, p.counting_since, p.created_at, p.updated_at
FROM machine_maintenance_plans p JOIN working_group_machines wm ON wm.machine_id = p.machine_id;

INSERT INTO working_group_comments (id, todo_id, author_person_id, text, internal, created_at)
SELECT r.id, r.plan_id, r.done_by_person_id, r.note, true, r.done_at
FROM machine_maintenance_records r JOIN working_group_todos t ON t.id = r.plan_id
WHERE r.kind = 'note' AND r.note <> '';

DELETE FROM working_group_tickets WHERE group_id IS NULL;
ALTER TABLE working_group_tickets DROP CONSTRAINT working_group_tickets_column_check;
ALTER TABLE working_group_tickets ADD COLUMN blocks_use boolean NOT NULL DEFAULT false;
UPDATE working_group_tickets SET blocks_use = true WHERE use_status = 'out_of_order';
DROP INDEX working_group_tickets_place_idx;
ALTER TABLE working_group_tickets
    DROP CONSTRAINT working_group_tickets_one_item,
    DROP COLUMN use_status,
    DROP COLUMN place_id,
    ALTER COLUMN group_id SET NOT NULL,
    ADD CONSTRAINT working_group_tickets_check CHECK ((status = 'planned') = (column_id IS NOT NULL));

DROP INDEX working_group_status_changes_changed_by_idx;
ALTER TABLE working_group_status_changes DROP COLUMN changed_by_person_id, DROP COLUMN note;

-- Work in progress gives the machine its status back.
UPDATE machines m SET condition = p.held_condition, condition_note = p.held_condition_note, condition_until = p.held_condition_until,
    condition_changed_at = now()
FROM machine_maintenance_plans p
WHERE p.machine_id = m.id AND p.held_condition IS NOT NULL AND m.condition = 'maintenance'
  AND m.condition_note IS NOT DISTINCT FROM p.task;

DROP TABLE machine_hour_readings;
DROP TABLE machine_maintenance_records;
DROP TABLE machine_maintenance_plans;
DROP FUNCTION machine_run_count(uuid, timestamptz);
DROP FUNCTION machine_run_seconds(uuid, timestamptz);
ALTER TABLE machines
    DROP COLUMN warranty_until,
    DROP COLUMN bought_on,
    DROP COLUMN inventory_number,
    DROP COLUMN serial_number;
