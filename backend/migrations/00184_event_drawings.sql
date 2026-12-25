-- +goose Up
-- What the website shows with an event, apart for its card in the overview and for its own page: a chosen drawing or an
-- uploaded image. Without a choice the website picks a drawing by the title, and the page follows the overview.
-- The drawings are listed in EventDrawing (api/openapi.yaml). The image of the page fills its whole head when it has a
-- text colour, else it stands beside the text. The background colour is a box behind that text.
ALTER TABLE events
    ADD COLUMN overview_drawing text,
    ADD COLUMN page_drawing text;
ALTER TABLE event_files
    ADD COLUMN is_overview_banner boolean NOT NULL DEFAULT false,
    ADD COLUMN banner_text_color text CHECK (banner_text_color ~ '^#[0-9a-f]{6}$'),
    ADD COLUMN banner_background_color text CHECK (banner_background_color ~ '^#[0-9a-f]{6}$'),
    ADD CONSTRAINT event_files_banner_background_needs_text CHECK (
        banner_background_color IS NULL OR banner_text_color IS NOT NULL
    );
CREATE UNIQUE INDEX event_files_one_overview_banner_per_event_idx ON event_files (event_id) WHERE is_overview_banner;

-- +goose Down
-- The choices are discarded; images stay attached to their events.
DROP INDEX event_files_one_overview_banner_per_event_idx;
ALTER TABLE event_files
    DROP CONSTRAINT event_files_banner_background_needs_text,
    -- squawk-ignore ban-drop-column
    DROP COLUMN banner_background_color,
    -- squawk-ignore ban-drop-column
    DROP COLUMN banner_text_color,
    -- squawk-ignore ban-drop-column
    DROP COLUMN is_overview_banner;
ALTER TABLE events
    -- squawk-ignore ban-drop-column
    DROP COLUMN page_drawing,
    -- squawk-ignore ban-drop-column
    DROP COLUMN overview_drawing;
