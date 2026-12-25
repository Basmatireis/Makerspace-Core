-- +goose Up
-- What the website shows with an event, apart for its card in the overview and for its own page: a chosen drawing or an
-- uploaded image. Without a choice the website picks a drawing by the title, and the page follows the overview.
-- The drawings are listed in EventDrawing (api/openapi.yaml).
ALTER TABLE events
    ADD COLUMN overview_drawing text,
    ADD COLUMN page_drawing text;
ALTER TABLE event_files ADD COLUMN is_overview_banner boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX event_files_one_overview_banner_per_event_idx ON event_files (event_id) WHERE is_overview_banner;

-- +goose Down
-- The choices are discarded; images stay attached to their events.
DROP INDEX event_files_one_overview_banner_per_event_idx;
-- squawk-ignore ban-drop-column
ALTER TABLE event_files DROP COLUMN is_overview_banner;
ALTER TABLE events
    -- squawk-ignore ban-drop-column
    DROP COLUMN page_drawing,
    -- squawk-ignore ban-drop-column
    DROP COLUMN overview_drawing;
