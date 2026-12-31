-- Items -------------------------------------------------------------------------------------------------------

-- name: ListMediaItems :many
-- One item with id, all without; in the order in which a slideshow shows a folder.
SELECT m.*, f.content_type, f.size_bytes, f.sha256,
       btrim(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, ''))::text AS created_by_name
FROM media_items m JOIN files f ON f.id = m.file_id
LEFT JOIN accounts acc ON acc.id = m.created_by_account_id
LEFT JOIN people p ON p.id = acc.person_id
WHERE sqlc.narg(id)::uuid IS NULL OR m.id = sqlc.narg(id)::uuid
ORDER BY lower(m.name), m.id;

-- name: LockMediaItems :many
SELECT id, kind, folder_id, file_id, name FROM media_items WHERE id = ANY(sqlc.arg(ids)::text[]::uuid[]) ORDER BY id FOR UPDATE;

-- name: CreateMediaItem :exec
INSERT INTO media_items (id, file_id, kind, name, width, height, duration_ms, folder_id, metadata_removed, created_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(file_id), sqlc.arg(kind), sqlc.arg(name), sqlc.narg(width), sqlc.narg(height),
        sqlc.narg(duration_ms), sqlc.narg(folder_id), true, sqlc.narg(created_by_account_id));

-- name: UpdateMediaItem :execrows
UPDATE media_items SET name = sqlc.arg(name), caption_de = sqlc.arg(caption_de), caption_en = sqlc.arg(caption_en), alt = sqlc.narg(alt), credit = sqlc.narg(credit), credit_url = sqlc.narg(credit_url),
    license = sqlc.narg(license), license_url = sqlc.narg(license_url), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: MoveMediaItems :exec
UPDATE media_items SET folder_id = sqlc.narg(folder_id), updated_at = now() WHERE id = ANY(sqlc.arg(ids)::text[]::uuid[]);

-- name: DeleteMediaItem :exec
DELETE FROM media_items WHERE id = sqlc.arg(id);

-- name: ListMediaItemUses :many
-- What shows an item. Ended announcements of a template just lose the image, so they do not count.
SELECT m.id AS item_id, 'scene'::text AS kind, s.id, s.name FROM media_items m
JOIN signage_scenes s ON s.background_asset_id = m.id OR s.font_asset_id = m.id OR position(m.id::text IN s.blocks::text) > 0
WHERE sqlc.narg(id)::uuid IS NULL OR m.id = sqlc.narg(id)::uuid
UNION ALL
SELECT t.image_asset_id::uuid, 'template'::text, t.id, t.name FROM signage_announcement_templates t
WHERE t.image_asset_id IS NOT NULL AND (sqlc.narg(id)::uuid IS NULL OR t.image_asset_id = sqlc.narg(id)::uuid)
UNION ALL
SELECT a.image_asset_id::uuid, 'template'::text, t.id, t.name FROM signage_announcements a
JOIN signage_announcement_templates t ON t.id = a.template_id
WHERE a.own_look AND a.image_asset_id IS NOT NULL AND (a.ends_at IS NULL OR a.ends_at > sqlc.arg(now)::timestamptz)
  AND (sqlc.narg(id)::uuid IS NULL OR a.image_asset_id = sqlc.narg(id)::uuid)
UNION ALL
SELECT c.default_image_id::uuid, 'color'::text, c.id, c.name FROM website_colors c
WHERE c.default_image_id IS NOT NULL AND (sqlc.narg(id)::uuid IS NULL OR c.default_image_id = sqlc.narg(id)::uuid)
UNION ALL
SELECT m.id, 'post'::text, p.id, (p.title->>'de')::text FROM media_items m
JOIN website_posts p ON p.banner_image_id = m.id OR p.cover_image_id = m.id
WHERE sqlc.narg(id)::uuid IS NULL OR m.id = sqlc.narg(id)::uuid
UNION ALL
-- One that is not on the website keeps its title to itself: who sees the media may not see it.
SELECT a.image_id::uuid, 'announcement'::text, a.id, (CASE WHEN a.on_website THEN a.title->>'de' ELSE '' END)::text
FROM announcements a WHERE a.image_id IS NOT NULL AND (sqlc.narg(id)::uuid IS NULL OR a.image_id = sqlc.narg(id)::uuid);

-- name: MediaItemIsPlayed :one
-- True while a display plays the item: a screen may have dropped it in a draft that is not published yet.
SELECT EXISTS (
    SELECT 1 FROM signage_displays d
    JOIN LATERAL (SELECT manifest FROM signage_publications p WHERE p.display_id = d.id ORDER BY p.revision DESC LIMIT 1) l
        ON position(sqlc.arg(id)::uuid::text IN l.manifest::text) > 0
    WHERE d.revoked_at IS NULL)::boolean AS played;

-- name: MediaItemIsPublicOrPlanned :one
-- True while a published or planned post or an announcement on the website (in any period) uses the image.
SELECT (EXISTS (SELECT 1 FROM website_posts p JOIN website_colors c ON c.id = p.color_id
                WHERE p.published_at IS NOT NULL
                  AND (p.banner_image_id = sqlc.arg(id)::uuid OR p.cover_image_id = sqlc.arg(id)::uuid
                       OR (p.cover_image_id IS NULL AND c.default_image_id = sqlc.arg(id)::uuid)))
     OR EXISTS (SELECT 1 FROM announcements a WHERE a.image_id = sqlc.arg(id)::uuid AND a.on_website))::boolean AS public;

-- Folders -----------------------------------------------------------------------------------------------------

-- name: LockMediaFolders :exec
-- Whoever changes folders or what is in them waits for the others and for publications being made, which read the
-- folders (see LockMediaFoldersForPublishing of signage).
LOCK TABLE media_folders IN SHARE ROW EXCLUSIVE MODE;

-- name: ListMediaFolders :many
SELECT * FROM media_folders ORDER BY lower(name), id;

-- name: GetMediaFolderForUpdate :one
-- Waits for a screen that is being saved with this folder.
SELECT * FROM media_folders WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateMediaFolder :exec
INSERT INTO media_folders (id, name, parent_id) VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.narg(parent_id));

-- name: RenameMediaFolder :execrows
UPDATE media_folders SET name = sqlc.arg(name), updated_at = now() WHERE id = sqlc.arg(id);

-- name: MoveMediaFolderContents :many
UPDATE media_items SET folder_id = sqlc.narg(parent_id), updated_at = now() WHERE folder_id = sqlc.arg(id)::uuid RETURNING kind;

-- name: MoveMediaSubfolders :exec
UPDATE media_folders SET parent_id = sqlc.narg(parent_id), updated_at = now() WHERE parent_id = sqlc.arg(id)::uuid;

-- name: DeleteMediaFolder :exec
DELETE FROM media_folders WHERE id = sqlc.arg(id);

-- name: ListMediaFolderUses :many
-- The screens whose slideshow shows a folder, and the displays that still play such a screen as it was published.
SELECT f.id AS folder_id, 'scene'::text AS kind, s.id, s.name FROM media_folders f
JOIN signage_scenes s ON position(f.id::text IN s.blocks::text) > 0
UNION ALL
SELECT f.id, 'display'::text, d.id, d.name FROM media_folders f
CROSS JOIN signage_displays d
JOIN LATERAL (SELECT manifest FROM signage_publications p WHERE p.display_id = d.id ORDER BY p.revision DESC LIMIT 1) l
    ON position(f.id::text IN l.manifest::text) > 0
WHERE d.revoked_at IS NULL
ORDER BY 2 DESC, 4, 3;
