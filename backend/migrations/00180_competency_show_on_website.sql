-- +goose Up
-- Whether a competency may appear on the public website and in the public open-day calendar.
ALTER TABLE competency_categories ADD COLUMN show_on_website boolean NOT NULL DEFAULT true;

-- +goose Down
ALTER TABLE competency_categories DROP COLUMN show_on_website;
