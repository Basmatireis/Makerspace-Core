-- +goose Up
-- The pattern the website shows for a post without a picture. They are listed in WebsitePostPattern (api/openapi.yaml).
-- Null leaves the choice to the website, which goes by the title.
ALTER TABLE website_posts ADD COLUMN pattern text;

-- +goose Down
-- The choices are discarded; the website picks by the title again.
-- squawk-ignore ban-drop-column
ALTER TABLE website_posts DROP COLUMN pattern;
