-- +goose Up
-- To-dos of the whole makerspace. They have no group and therefore no column, machine or link; the whole team sees them,
-- and signage shows them on the workshop screen. They need a due date only when they repeat. To-dos of a group are as
-- before.
ALTER TABLE working_group_todos
    ALTER COLUMN group_id DROP NOT NULL,
    ALTER COLUMN column_id DROP NOT NULL,
    ALTER COLUMN due_on DROP NOT NULL,
    ADD CONSTRAINT working_group_todos_group_column_check CHECK ((group_id IS NULL) = (column_id IS NULL)),
    ADD CONSTRAINT working_group_todos_makerspace_check
        CHECK (group_id IS NOT NULL OR num_nonnulls(machine_id, purchase_id, project_id) = 0),
    ADD CONSTRAINT working_group_todos_due_check
        CHECK (due_on IS NOT NULL OR (group_id IS NULL AND repeat_every_days IS NULL));

-- +goose Down
-- Lossy: deletes the to-dos of the whole makerspace with their comments.
DELETE FROM working_group_todos WHERE group_id IS NULL;
ALTER TABLE working_group_todos
    DROP CONSTRAINT working_group_todos_due_check,
    DROP CONSTRAINT working_group_todos_makerspace_check,
    DROP CONSTRAINT working_group_todos_group_column_check,
    ALTER COLUMN due_on SET NOT NULL,
    ALTER COLUMN column_id SET NOT NULL,
    ALTER COLUMN group_id SET NOT NULL;
