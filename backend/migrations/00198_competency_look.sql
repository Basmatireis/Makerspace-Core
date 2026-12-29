-- +goose Up
-- How the website draws a competency. Without a choice the website picks both by the name. The values are listed in
-- CompetencyIcon and EventDrawing (api/openapi.yaml).
ALTER TABLE competency_categories
    ADD COLUMN website_icon text,
    ADD COLUMN website_drawing text;

-- +goose Down
-- The choices are discarded; the website picks by the name again.
ALTER TABLE competency_categories
    -- squawk-ignore ban-drop-column
    DROP COLUMN website_drawing,
    -- squawk-ignore ban-drop-column
    DROP COLUMN website_icon;
