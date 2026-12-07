-- +goose Up
-- One status per machine. Until now a machine had two: the machine status (active, maintenance, retired) of the
-- machine logbook and the usability status (ok, limited, maintenance, out_of_order) its working group set on the
-- dashboard. The usability status moves onto the machine as its condition, so it no longer needs a working group and
-- survives a change of group. The machine status keeps only the life cycle: active or retired. A machine that was in
-- logbook maintenance and had no other condition starts in the condition maintenance.
ALTER TABLE machines
    ADD COLUMN condition text NOT NULL DEFAULT 'ok'
        CHECK (condition IN ('ok', 'limited', 'maintenance', 'out_of_order')),
    ADD COLUMN condition_note text
        CHECK (condition_note IS NULL OR (condition_note = btrim(condition_note) AND condition_note <> '' AND length(condition_note) <= 200)),
    ADD COLUMN condition_until date,
    ADD COLUMN condition_changed_at timestamptz,
    ADD COLUMN condition_changed_by uuid REFERENCES people(id) ON DELETE SET NULL,
    ADD CONSTRAINT machines_condition_ok_bare CHECK (condition <> 'ok' OR (condition_note IS NULL AND condition_until IS NULL));

CREATE INDEX machines_condition_changed_by_idx ON machines (condition_changed_by) WHERE condition_changed_by IS NOT NULL;

UPDATE machines m
SET condition = wm.status, condition_note = wm.status_note, condition_until = wm.status_until,
    condition_changed_at = wm.status_changed_at, condition_changed_by = wm.status_changed_by
FROM working_group_machines wm
WHERE wm.machine_id = m.id;

-- The history of a machine's condition belongs to the machine, not to the group it is in.
ALTER TABLE working_group_status_changes ALTER COLUMN group_id DROP NOT NULL;
UPDATE working_group_status_changes SET group_id = NULL WHERE machine_id IS NOT NULL;
ALTER TABLE working_group_status_changes
    ADD CONSTRAINT working_group_status_changes_group_check CHECK ((group_id IS NULL) = (machine_id IS NOT NULL));

INSERT INTO working_group_status_changes (id, machine_id, status, changed_at)
SELECT uuidv7(), id, 'maintenance', now() FROM machines WHERE status = 'maintenance' AND condition = 'ok';
UPDATE machines SET condition = 'maintenance', condition_changed_at = now()
WHERE status = 'maintenance' AND condition = 'ok';
UPDATE machines SET status = 'active', version = version + 1, updated_at = now() WHERE status = 'maintenance';

ALTER TABLE machines DROP CONSTRAINT machines_status_check;
ALTER TABLE machines ADD CONSTRAINT machines_status_check CHECK (status IN ('active', 'retired'));

DROP INDEX working_group_machines_status_changed_by_idx;
-- The values were copied onto the machines above; the Down section copies them back.
ALTER TABLE working_group_machines DROP CONSTRAINT working_group_machines_status_ok_bare;
-- squawk-ignore ban-drop-column
ALTER TABLE working_group_machines DROP COLUMN status_changed_by, DROP COLUMN status_changed_at, DROP COLUMN status_until, DROP COLUMN status_note, DROP COLUMN status;

-- +goose Down
-- Lossy: the condition of a machine without a working group and its history are dropped; the history of a machine
-- in a group is attributed to its current group, also for changes made while it was in another one; a machine in
-- maintenance or out of order goes back to the machine status maintenance, also when that came from its group.
ALTER TABLE working_group_machines
    ADD COLUMN status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'limited', 'maintenance', 'out_of_order')),
    ADD COLUMN status_note text CHECK (status_note IS NULL OR (status_note = btrim(status_note) AND status_note <> '' AND length(status_note) <= 200)),
    ADD COLUMN status_until date,
    ADD COLUMN status_changed_at timestamptz,
    ADD COLUMN status_changed_by uuid REFERENCES people(id) ON DELETE SET NULL,
    ADD CONSTRAINT working_group_machines_status_ok_bare CHECK (status <> 'ok' OR (status_note IS NULL AND status_until IS NULL));
CREATE INDEX working_group_machines_status_changed_by_idx ON working_group_machines (status_changed_by) WHERE status_changed_by IS NOT NULL;

UPDATE working_group_machines wm
SET status = m.condition, status_note = m.condition_note, status_until = m.condition_until,
    status_changed_at = m.condition_changed_at, status_changed_by = m.condition_changed_by
FROM machines m
WHERE m.id = wm.machine_id;

ALTER TABLE working_group_status_changes DROP CONSTRAINT working_group_status_changes_group_check;
UPDATE working_group_status_changes c SET group_id = wm.group_id
FROM working_group_machines wm
WHERE c.machine_id = wm.machine_id;
DELETE FROM working_group_status_changes WHERE group_id IS NULL;
ALTER TABLE working_group_status_changes ALTER COLUMN group_id SET NOT NULL;

ALTER TABLE machines DROP CONSTRAINT machines_status_check;
ALTER TABLE machines ADD CONSTRAINT machines_status_check CHECK (status IN ('active', 'maintenance', 'retired'));
UPDATE machines SET status = 'maintenance', version = version + 1, updated_at = now()
WHERE status = 'active' AND condition IN ('maintenance', 'out_of_order');

DROP INDEX machines_condition_changed_by_idx;
ALTER TABLE machines
    DROP CONSTRAINT machines_condition_ok_bare,
    DROP COLUMN condition_changed_by,
    DROP COLUMN condition_changed_at,
    DROP COLUMN condition_until,
    DROP COLUMN condition_note,
    DROP COLUMN condition;
