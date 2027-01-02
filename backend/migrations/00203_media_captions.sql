-- A short caption per picture in both languages; a poster that shows a folder puts it large next to the picture.

-- +goose Up
ALTER TABLE media_items
    ADD COLUMN caption_de text NOT NULL DEFAULT '' CHECK (caption_de = btrim(caption_de) AND length(caption_de) <= 80),
    ADD COLUMN caption_en text NOT NULL DEFAULT '' CHECK (caption_en = btrim(caption_en) AND length(caption_en) <= 80);

-- +goose Down
-- squawk-ignore ban-drop-column
ALTER TABLE media_items DROP COLUMN caption_de, DROP COLUMN caption_en;
