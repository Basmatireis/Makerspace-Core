-- +goose Up
-- The drawing a machine or place has in lists. Without a choice the app picks one by the name. The values are listed in
-- ItemIcon (api/openapi.yaml).
ALTER TABLE machines
    ADD COLUMN icon text;

ALTER TABLE working_group_places
    ADD COLUMN icon text;

-- +goose Down
-- The choices are discarded; the app picks by the name again.
ALTER TABLE working_group_places
    -- squawk-ignore ban-drop-column
    DROP COLUMN icon;

ALTER TABLE machines
    -- squawk-ignore ban-drop-column
    DROP COLUMN icon;
