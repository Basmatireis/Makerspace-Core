-- +goose Up
-- Organizers pin an event to the top of the dashboard pinboard; the time orders pinned events, newest first.
ALTER TABLE events ADD COLUMN pinned_at timestamptz;

-- +goose Down
-- squawk-ignore ban-drop-column
ALTER TABLE events DROP COLUMN pinned_at;
