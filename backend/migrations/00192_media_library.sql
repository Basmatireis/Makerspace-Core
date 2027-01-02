-- +goose Up
-- One media library for screens, website and announcements: the assets of signage and the images of the website become
-- one table, sorted into folders. Every row keeps its id, so whatever shows it keeps showing it.
CREATE TABLE media_folders (
    id uuid PRIMARY KEY,
    name text NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
    parent_id uuid REFERENCES media_folders(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (parent_id <> id)
);
CREATE UNIQUE INDEX media_folders_name_idx ON media_folders (parent_id, lower(name)) NULLS NOT DISTINCT;

-- squawk-ignore renaming-table -- the backend is stopped while it updates; no older release runs beside it
ALTER TABLE signage_assets RENAME TO media_items;
-- squawk-ignore renaming-object -- nothing names the index
ALTER INDEX signage_assets_created_idx RENAME TO media_items_created_idx;
-- metadata_removed: false for images uploaded to signage before, whose files may still say where a photo was taken.
ALTER TABLE media_items
    ADD COLUMN folder_id uuid REFERENCES media_folders(id) ON DELETE RESTRICT,
    ADD COLUMN alt jsonb CHECK (alt IS NULL OR jsonb_typeof(alt) = 'object'),
    ADD COLUMN credit text CHECK (credit IS NULL OR (credit = btrim(credit) AND credit <> '' AND length(credit) <= 150)),
    ADD COLUMN credit_url text CHECK (credit_url IS NULL OR length(credit_url) <= 500),
    ADD COLUMN license text CHECK (license IS NULL OR (license = btrim(license) AND license <> '' AND length(license) <= 100)),
    ADD COLUMN license_url text CHECK (license_url IS NULL OR length(license_url) <= 500),
    ADD COLUMN metadata_removed boolean NOT NULL DEFAULT false,
    ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX media_items_folder_idx ON media_items (folder_id);

INSERT INTO media_folders (id, name) SELECT uuidv7(), 'Website' WHERE EXISTS (SELECT 1 FROM website_images);
INSERT INTO media_items (
    id, file_id, kind, name, width, height, folder_id, alt, credit, credit_url, license, license_url, metadata_removed,
    version, created_at, updated_at
)
SELECT i.id, i.file_id, 'image', i.name, i.width, i.height, (SELECT f.id FROM media_folders f), i.alt, i.credit, i.credit_url,
       i.license, i.license_url, true, i.version, i.created_at, i.updated_at
FROM website_images i;

ALTER TABLE website_colors DROP CONSTRAINT website_colors_default_image_id_fkey,
    ADD CONSTRAINT website_colors_default_image_id_fkey FOREIGN KEY (default_image_id) REFERENCES media_items(id) ON DELETE RESTRICT;
ALTER TABLE website_posts DROP CONSTRAINT website_posts_banner_image_id_fkey,
    ADD CONSTRAINT website_posts_banner_image_id_fkey FOREIGN KEY (banner_image_id) REFERENCES media_items(id) ON DELETE RESTRICT,
    DROP CONSTRAINT website_posts_cover_image_id_fkey,
    ADD CONSTRAINT website_posts_cover_image_id_fkey FOREIGN KEY (cover_image_id) REFERENCES media_items(id) ON DELETE RESTRICT;
ALTER TABLE announcements DROP CONSTRAINT announcements_image_id_fkey,
    ADD CONSTRAINT announcements_image_id_fkey FOREIGN KEY (image_id) REFERENCES media_items(id) ON DELETE RESTRICT;
-- squawk-ignore ban-drop-table -- its rows are in media_items now
DROP TABLE website_images;

-- +goose Down
-- Folders are lost. Images of posts, colours and announcements and those with a description or credit go back to the
-- website. An image that screens use as well cannot be in both tables, and one that may still say where it was taken must
-- not become public: the migration stops then.
CREATE TABLE website_images (
    id uuid PRIMARY KEY,
    file_id uuid NOT NULL UNIQUE REFERENCES files(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 150),
    width integer NOT NULL CHECK (width > 0),
    height integer NOT NULL CHECK (height > 0),
    alt jsonb CHECK (alt IS NULL OR jsonb_typeof(alt) = 'object'),
    credit text CHECK (credit IS NULL OR (credit = btrim(credit) AND credit <> '' AND length(credit) <= 150)),
    credit_url text CHECK (credit_url IS NULL OR length(credit_url) <= 500),
    license text CHECK (license IS NULL OR (license = btrim(license) AND license <> '' AND length(license) <= 100)),
    license_url text CHECK (license_url IS NULL OR length(license_url) <= 500),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The release before knows no folder in a slideshow and refuses unknown keys. What is published keeps the pictures the
-- folder had, at most 50; a draft starts empty.
-- +goose StatementBegin
CREATE FUNCTION media_blocks_without_folders(blocks jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT COALESCE(jsonb_agg(
        CASE WHEN block->'widget' ? 'folderId' THEN jsonb_set(block, '{widget}', jsonb_set(
            (block->'widget') - 'folderId', '{mediaIds}',
            (SELECT COALESCE(jsonb_agg(m.id ORDER BY m.n), '[]'::jsonb)
             FROM jsonb_array_elements(block->'widget'->'mediaIds') WITH ORDINALITY AS m(id, n) WHERE m.n <= 50)))
        ELSE block END ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements(blocks) WITH ORDINALITY AS b(block, position)
$$;
-- +goose StatementEnd
UPDATE signage_scenes SET blocks = media_blocks_without_folders(blocks) WHERE position('"folderId"' IN blocks::text) > 0;
UPDATE signage_publications p SET manifest = jsonb_set(p.manifest, '{scenes}', (
    SELECT jsonb_agg(CASE WHEN jsonb_typeof(scene->'blocks') = 'array'
        THEN jsonb_set(scene, '{blocks}', media_blocks_without_folders(scene->'blocks')) ELSE scene END ORDER BY position)
    FROM jsonb_array_elements(p.manifest->'scenes') WITH ORDINALITY AS s(scene, position)))
WHERE position('"folderId"' IN p.manifest::text) > 0;
DROP FUNCTION media_blocks_without_folders(jsonb);

CREATE TEMPORARY TABLE media_on_screens ON COMMIT DROP AS
SELECT m.id FROM media_items m
WHERE EXISTS (SELECT 1 FROM signage_scenes s WHERE s.background_asset_id = m.id OR position(m.id::text IN s.blocks::text) > 0)
   OR EXISTS (SELECT 1 FROM signage_announcement_templates t WHERE t.image_asset_id = m.id)
   OR EXISTS (SELECT 1 FROM signage_announcements a WHERE a.image_asset_id = m.id)
   OR EXISTS (
        SELECT 1 FROM signage_displays d
        JOIN LATERAL (SELECT manifest FROM signage_publications p WHERE p.display_id = d.id ORDER BY p.revision DESC LIMIT 1) l
            ON position(m.id::text IN l.manifest::text) > 0
        WHERE d.revoked_at IS NULL);
CREATE TEMPORARY TABLE media_on_website ON COMMIT DROP AS
SELECT m.id FROM media_items m
WHERE EXISTS (SELECT 1 FROM website_colors c WHERE c.default_image_id = m.id)
   OR EXISTS (SELECT 1 FROM website_posts p WHERE p.banner_image_id = m.id OR p.cover_image_id = m.id)
   OR EXISTS (SELECT 1 FROM announcements a WHERE a.image_id = m.id);
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM media_on_website JOIN media_on_screens USING (id)) THEN
        RAISE EXCEPTION 'an image is used by a screen or display and by the website: choose another one on one side first';
    END IF;
    -- The release before would serve such a file as it is, with the place where the photo was taken.
    IF EXISTS (SELECT 1 FROM media_on_website JOIN media_items m USING (id) WHERE NOT m.metadata_removed) THEN
        RAISE EXCEPTION 'the website uses an image uploaded to signage before the media library: upload it again and choose the new one first';
    END IF;
END $$;
-- +goose StatementEnd
CREATE TEMPORARY TABLE media_back ON COMMIT DROP AS
SELECT id FROM media_on_website
UNION
SELECT m.id FROM media_items m
WHERE m.kind = 'image' AND m.metadata_removed AND m.id NOT IN (SELECT id FROM media_on_screens)
  AND (m.alt IS NOT NULL OR m.credit IS NOT NULL OR m.credit_url IS NOT NULL OR m.license IS NOT NULL OR m.license_url IS NOT NULL);
INSERT INTO website_images (id, file_id, name, width, height, alt, credit, credit_url, license, license_url, version, created_at, updated_at)
SELECT m.id, m.file_id, m.name, m.width, m.height, m.alt, m.credit, m.credit_url, m.license, m.license_url, m.version,
       m.created_at, m.updated_at
FROM media_items m JOIN media_back b ON b.id = m.id;
ALTER TABLE website_colors DROP CONSTRAINT website_colors_default_image_id_fkey,
    ADD CONSTRAINT website_colors_default_image_id_fkey FOREIGN KEY (default_image_id) REFERENCES website_images(id) ON DELETE RESTRICT;
ALTER TABLE website_posts DROP CONSTRAINT website_posts_banner_image_id_fkey,
    ADD CONSTRAINT website_posts_banner_image_id_fkey FOREIGN KEY (banner_image_id) REFERENCES website_images(id) ON DELETE RESTRICT,
    DROP CONSTRAINT website_posts_cover_image_id_fkey,
    ADD CONSTRAINT website_posts_cover_image_id_fkey FOREIGN KEY (cover_image_id) REFERENCES website_images(id) ON DELETE RESTRICT;
ALTER TABLE announcements DROP CONSTRAINT announcements_image_id_fkey,
    ADD CONSTRAINT announcements_image_id_fkey FOREIGN KEY (image_id) REFERENCES website_images(id) ON DELETE RESTRICT;
DELETE FROM media_items m USING media_back b WHERE m.id = b.id;
DROP INDEX media_items_folder_idx;
ALTER TABLE media_items
    DROP COLUMN folder_id, DROP COLUMN alt, DROP COLUMN credit, DROP COLUMN credit_url, DROP COLUMN license,
    DROP COLUMN license_url, DROP COLUMN metadata_removed, DROP COLUMN version, DROP COLUMN updated_at;
ALTER INDEX media_items_created_idx RENAME TO signage_assets_created_idx;
ALTER TABLE media_items RENAME TO signage_assets;
DROP TABLE media_folders;
