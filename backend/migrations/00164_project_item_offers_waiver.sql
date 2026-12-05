-- +goose Up
-- A finance manager can exempt one cost plan item from the three-offers rule.
ALTER TABLE working_group_project_items
    ADD COLUMN offers_waived boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE working_group_project_items
    DROP COLUMN offers_waived;
