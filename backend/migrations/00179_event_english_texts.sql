-- +goose Up
-- Optional English versions of what the public website shows of an event; without one it shows the German text.
ALTER TABLE events
    ADD COLUMN public_title_en text,
    ADD COLUMN public_description_en text,
    ADD COLUMN public_location_en text;
ALTER TABLE event_sessions
    ADD COLUMN name_en text,
    ADD COLUMN location_en text,
    ADD COLUMN description_en text;

-- +goose Down
-- The English texts are discarded.
ALTER TABLE event_sessions
    -- squawk-ignore ban-drop-column
    DROP COLUMN description_en,
    -- squawk-ignore ban-drop-column
    DROP COLUMN location_en,
    -- squawk-ignore ban-drop-column
    DROP COLUMN name_en;
ALTER TABLE events
    -- squawk-ignore ban-drop-column
    DROP COLUMN public_location_en,
    -- squawk-ignore ban-drop-column
    DROP COLUMN public_description_en,
    -- squawk-ignore ban-drop-column
    DROP COLUMN public_title_en;
