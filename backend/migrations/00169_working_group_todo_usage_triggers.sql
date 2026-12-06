-- +goose Up
-- A repeating to-do can also fall due by the use of one machine of the group: after a number of operating hours or of
-- runs, whichever comes first together with the repeat interval in days. usage_since is the moment counting started
-- (creation, or when the previous to-do of the series was done); usage_reached names the threshold that pulled the
-- due date forward. The machine is a plain reference: when it is deleted, counting stops and the to-do stays.
ALTER TABLE working_group_todos
    ADD COLUMN machine_id uuid REFERENCES machines(id) ON DELETE SET NULL,
    ADD COLUMN repeat_every_run_hours integer
        CHECK (repeat_every_run_hours IS NULL OR repeat_every_run_hours BETWEEN 1 AND 100000),
    ADD COLUMN repeat_every_runs integer CHECK (repeat_every_runs IS NULL OR repeat_every_runs BETWEEN 1 AND 100000),
    ADD COLUMN usage_since timestamptz,
    ADD COLUMN usage_reached text CHECK (usage_reached IS NULL OR usage_reached IN ('run_hours', 'runs')),
    ADD CONSTRAINT working_group_todos_usage_since_check
        CHECK ((repeat_every_run_hours IS NULL AND repeat_every_runs IS NULL) OR usage_since IS NOT NULL);

CREATE INDEX working_group_todos_machine_idx ON working_group_todos (machine_id) WHERE machine_id IS NOT NULL;

-- Counting the runs of one machine since a moment.
CREATE INDEX machine_runs_machine_started_idx ON machine_runs (machine_id, (COALESCE(started_at, first_observed_at)))
    WHERE deleted_at IS NULL;

-- +goose Down
DROP INDEX machine_runs_machine_started_idx;
DROP INDEX working_group_todos_machine_idx;
ALTER TABLE working_group_todos
    DROP CONSTRAINT working_group_todos_usage_since_check,
    DROP COLUMN usage_reached,
    DROP COLUMN usage_since,
    DROP COLUMN repeat_every_runs,
    DROP COLUMN repeat_every_run_hours,
    DROP COLUMN machine_id;
