-- Images ------------------------------------------------------------------------------------------------------

-- name: ListWebsiteImages :many
SELECT i.*, f.content_type, f.size_bytes, f.sha256 FROM website_images i JOIN files f ON f.id = i.file_id
ORDER BY i.created_at DESC, i.id DESC;

-- name: GetWebsiteImage :one
SELECT i.*, f.content_type, f.size_bytes, f.sha256 FROM website_images i JOIN files f ON f.id = i.file_id
WHERE i.id = sqlc.arg(id);

-- name: CreateWebsiteImage :exec
INSERT INTO website_images (id, file_id, name, width, height)
VALUES (sqlc.arg(id), sqlc.arg(file_id), sqlc.arg(name), sqlc.arg(width), sqlc.arg(height));

-- name: UpdateWebsiteImage :execrows
UPDATE website_images SET name = sqlc.arg(name), alt = sqlc.narg(alt), credit = sqlc.narg(credit), credit_url = sqlc.narg(credit_url),
    license = sqlc.narg(license), license_url = sqlc.narg(license_url), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: DeleteWebsiteImage :one
DELETE FROM website_images WHERE id = sqlc.arg(id) RETURNING file_id;

-- name: LockWebsiteImage :one
SELECT id FROM website_images WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: ListWebsiteImageUses :many
SELECT 'color'::text AS kind, c.id, c.name FROM website_colors c WHERE c.default_image_id = sqlc.arg(id)::uuid
UNION ALL
SELECT 'post'::text, p.id, (p.title->>'de')::text FROM website_posts p WHERE p.banner_image_id = sqlc.arg(id)::uuid OR p.cover_image_id = sqlc.arg(id)::uuid
UNION ALL
SELECT 'notice'::text, n.id, (n.title->>'de')::text FROM website_notices n WHERE n.banner_image_id = sqlc.arg(id)::uuid
UNION ALL
SELECT 'device'::text, d.id, d.name FROM website_devices d WHERE d.image_id = sqlc.arg(id)::uuid OR d.scene_image_id = sqlc.arg(id)::uuid;

-- name: WebsiteImageIsPublic :one
-- True while something the public website shows uses the image.
SELECT (EXISTS (SELECT 1 FROM website_posts p JOIN website_colors c ON c.id = p.color_id
                WHERE p.published_at <= sqlc.arg(now)::timestamptz
                  AND (p.banner_image_id = sqlc.arg(id)::uuid OR p.cover_image_id = sqlc.arg(id)::uuid
                       OR (p.cover_image_id IS NULL AND c.default_image_id = sqlc.arg(id)::uuid)))
     OR EXISTS (SELECT 1 FROM website_notices n WHERE n.banner_image_id = sqlc.arg(id)::uuid AND n.published
                AND n.starts_at <= sqlc.arg(now)::timestamptz AND n.ends_at > sqlc.arg(now)::timestamptz)
     OR EXISTS (SELECT 1 FROM website_devices d WHERE d.published AND (d.image_id = sqlc.arg(id)::uuid OR d.scene_image_id = sqlc.arg(id)::uuid)))::boolean AS public;

-- name: WebsiteImageIsPublicOrPlanned :one
-- True while a published or planned post, a published notice (in any period) or a published device uses the image.
SELECT (EXISTS (SELECT 1 FROM website_posts p JOIN website_colors c ON c.id = p.color_id
                WHERE p.published_at IS NOT NULL
                  AND (p.banner_image_id = sqlc.arg(id)::uuid OR p.cover_image_id = sqlc.arg(id)::uuid
                       OR (p.cover_image_id IS NULL AND c.default_image_id = sqlc.arg(id)::uuid)))
     OR EXISTS (SELECT 1 FROM website_notices n WHERE n.banner_image_id = sqlc.arg(id)::uuid AND n.published)
     OR EXISTS (SELECT 1 FROM website_devices d WHERE d.published AND (d.image_id = sqlc.arg(id)::uuid OR d.scene_image_id = sqlc.arg(id)::uuid)))::boolean AS public;

-- Colours -----------------------------------------------------------------------------------------------------

-- name: ListWebsiteColors :many
SELECT * FROM website_colors ORDER BY created_at, id;

-- name: GetWebsiteColor :one
SELECT * FROM website_colors WHERE id = sqlc.arg(id);

-- name: CreateWebsiteColor :one
INSERT INTO website_colors (id, name, hex, default_image_id)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(hex), sqlc.narg(default_image_id)) RETURNING *;

-- name: UpdateWebsiteColor :one
UPDATE website_colors SET name = sqlc.arg(name), hex = sqlc.arg(hex), default_image_id = sqlc.narg(default_image_id),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) RETURNING *;

-- name: LockWebsiteColors :many
-- Every colour, locked in one order, so that two deletions cannot remove the last ones together.
SELECT id FROM website_colors ORDER BY id FOR UPDATE;

-- name: DeleteWebsiteColor :execrows
DELETE FROM website_colors WHERE id = sqlc.arg(id);

-- name: ListWebsiteColorUses :many
SELECT 'post'::text AS kind, p.id, (p.title->>'de')::text AS name FROM website_posts p WHERE p.color_id = sqlc.arg(id)::uuid
UNION ALL
SELECT 'notice'::text, n.id, (n.title->>'de')::text FROM website_notices n WHERE n.color_id = sqlc.arg(id)::uuid;

-- name: LatestWebsiteColor :many
-- The colour of the newest post or notice; a new one gets another.
SELECT color_id FROM (
    SELECT color_id, created_at, id FROM website_posts UNION ALL SELECT color_id, created_at, id FROM website_notices
) x ORDER BY created_at DESC, id DESC LIMIT 1;

-- Posts -------------------------------------------------------------------------------------------------------

-- name: ListWebsitePosts :many
SELECT * FROM website_posts ORDER BY published_at DESC NULLS FIRST, created_at DESC, id DESC;

-- name: ListPublicWebsitePosts :many
SELECT * FROM website_posts WHERE published_at <= sqlc.arg(now)::timestamptz
ORDER BY published_at DESC, id DESC LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountPublicWebsitePosts :one
SELECT count(*) FROM website_posts WHERE published_at <= sqlc.arg(now)::timestamptz;

-- name: GetPublicWebsitePost :one
SELECT * FROM website_posts WHERE slug = sqlc.arg(slug) AND published_at <= sqlc.arg(now)::timestamptz;

-- name: GetWebsitePost :one
SELECT * FROM website_posts WHERE id = sqlc.arg(id);

-- name: GetWebsitePostForUpdate :one
SELECT * FROM website_posts WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWebsitePost :one
INSERT INTO website_posts (id, slug, title, summary, body, link_label, link_url, color_id, banner_image_id, cover_image_id, pattern)
VALUES (sqlc.arg(id), sqlc.arg(slug), sqlc.arg(title), sqlc.arg(summary), sqlc.arg(body), sqlc.narg(link_label), sqlc.narg(link_url),
        sqlc.arg(color_id), sqlc.narg(banner_image_id), sqlc.narg(cover_image_id), sqlc.narg(pattern))
RETURNING *;

-- name: UpdateWebsitePost :one
UPDATE website_posts SET slug = sqlc.arg(slug), title = sqlc.arg(title), summary = sqlc.arg(summary), body = sqlc.arg(body),
    link_label = sqlc.narg(link_label), link_url = sqlc.narg(link_url), color_id = sqlc.arg(color_id),
    banner_image_id = sqlc.narg(banner_image_id), cover_image_id = sqlc.narg(cover_image_id), pattern = sqlc.narg(pattern),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: SetWebsitePostPublication :one
UPDATE website_posts SET published_at = sqlc.narg(published_at), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: DeleteWebsitePost :exec
DELETE FROM website_posts WHERE id = sqlc.arg(id);

-- Notices -----------------------------------------------------------------------------------------------------

-- name: ListWebsiteNotices :many
SELECT * FROM website_notices ORDER BY starts_at DESC, id DESC;

-- name: GetCurrentWebsiteNotice :one
SELECT * FROM website_notices WHERE published AND starts_at <= sqlc.arg(now)::timestamptz AND ends_at > sqlc.arg(now)::timestamptz
ORDER BY starts_at DESC, id DESC LIMIT 1;

-- name: GetWebsiteNoticeForUpdate :one
SELECT * FROM website_notices WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWebsiteNotice :one
INSERT INTO website_notices (id, title, description, link_label, link_url, color_id, banner_image_id, published, starts_at, ends_at)
VALUES (sqlc.arg(id), sqlc.arg(title), sqlc.arg(description), sqlc.narg(link_label), sqlc.narg(link_url), sqlc.arg(color_id),
        sqlc.narg(banner_image_id), sqlc.arg(published), sqlc.arg(starts_at), sqlc.arg(ends_at))
RETURNING *;

-- name: UpdateWebsiteNotice :one
UPDATE website_notices SET title = sqlc.arg(title), description = sqlc.arg(description), link_label = sqlc.narg(link_label),
    link_url = sqlc.narg(link_url), color_id = sqlc.arg(color_id), banner_image_id = sqlc.narg(banner_image_id),
    published = sqlc.arg(published), starts_at = sqlc.arg(starts_at), ends_at = sqlc.arg(ends_at), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: DeleteWebsiteNotice :exec
DELETE FROM website_notices WHERE id = sqlc.arg(id);

-- Material ----------------------------------------------------------------------------------------------------

-- name: ListWebsiteMaterialGroups :many
SELECT * FROM website_material_groups ORDER BY position, created_at, id;

-- name: CreateWebsiteMaterialGroup :one
INSERT INTO website_material_groups (id, slug, name, description, shape, position)
VALUES (sqlc.arg(id), sqlc.arg(slug), sqlc.arg(name), sqlc.narg(description), sqlc.arg(shape), sqlc.arg(position)) RETURNING *;

-- name: UpdateWebsiteMaterialGroup :one
UPDATE website_material_groups SET slug = sqlc.arg(slug), name = sqlc.arg(name), description = sqlc.narg(description), shape = sqlc.arg(shape),
    position = sqlc.arg(position), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: GetWebsiteMaterialGroupForUpdate :one
SELECT * FROM website_material_groups WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: DeleteWebsiteMaterialGroup :execrows
DELETE FROM website_material_groups WHERE id = sqlc.arg(id);

-- name: ListWebsiteMaterialTypes :many
-- Active material types and those already in a group.
SELECT t.id, t.name, w.group_id, COALESCE(w.show_all, false)::boolean AS show_all, n.name AS public_name
FROM material_types t
LEFT JOIN website_material_types w ON w.material_type_id = t.id
LEFT JOIN website_material_type_names n ON n.material_type_id = t.id
WHERE t.active OR w.group_id IS NOT NULL
ORDER BY lower(t.name), t.id;

-- name: ListWebsiteMaterialVariants :many
SELECT v.id, v.material_type_id, v.name, n.name AS public_name
FROM material_type_variants v LEFT JOIN website_material_variant_names n ON n.variant_id = v.id
ORDER BY lower(v.name), v.id;

-- name: ListWebsiteMaterials :many
-- Active articles, without quantities: only whether there is any.
SELECT m.id, m.material_type_id, t.name AS type_name, m.name, m.color_name, m.color_hex, m.variant, m.manufacturer,
       (b.quantity > 0)::boolean AS available, w.shown, w.name AS public_name, tn.name AS type_public_name, vn.name AS variant_public_name, wt.group_id,
       (wt.group_id IS NOT NULL AND COALESCE(w.shown, wt.show_all))::boolean AS public
FROM materials m
JOIN material_types t ON t.id = m.material_type_id
JOIN material_balances b ON b.material_id = m.id
LEFT JOIN website_material_types wt ON wt.material_type_id = m.material_type_id
LEFT JOIN website_materials w ON w.material_id = m.id
LEFT JOIN website_material_type_names tn ON tn.material_type_id = m.material_type_id
LEFT JOIN website_material_variant_names vn ON vn.variant_id = m.variant_id
WHERE m.active AND m.deleted_at IS NULL AND (t.active OR wt.group_id IS NOT NULL)
ORDER BY lower(t.name), lower(COALESCE(m.color_name, m.name)), m.id;

-- name: WebsiteMaterialTypeExists :one
SELECT EXISTS (SELECT 1 FROM material_types WHERE id = sqlc.arg(id))::boolean AS found;

-- name: PutWebsiteMaterialType :exec
INSERT INTO website_material_types (material_type_id, group_id, show_all)
VALUES (sqlc.arg(material_type_id), sqlc.arg(group_id), sqlc.arg(show_all))
ON CONFLICT (material_type_id) DO UPDATE SET group_id = EXCLUDED.group_id, show_all = EXCLUDED.show_all;

-- name: DeleteWebsiteMaterialType :exec
DELETE FROM website_material_types WHERE material_type_id = sqlc.arg(material_type_id);

-- name: ListWebsiteMaterialVariantIDs :many
SELECT id FROM material_type_variants WHERE material_type_id = sqlc.arg(material_type_id);

-- name: PutWebsiteMaterialTypeName :exec
INSERT INTO website_material_type_names (material_type_id, name) VALUES (sqlc.arg(material_type_id), sqlc.arg(name))
ON CONFLICT (material_type_id) DO UPDATE SET name = EXCLUDED.name;

-- name: DeleteWebsiteMaterialTypeName :exec
DELETE FROM website_material_type_names WHERE material_type_id = sqlc.arg(material_type_id);

-- name: PutWebsiteMaterialVariantName :exec
INSERT INTO website_material_variant_names (variant_id, name) VALUES (sqlc.arg(variant_id), sqlc.arg(name))
ON CONFLICT (variant_id) DO UPDATE SET name = EXCLUDED.name;

-- name: DeleteWebsiteMaterialVariantName :exec
DELETE FROM website_material_variant_names WHERE variant_id = sqlc.arg(variant_id);

-- name: WebsiteMaterialExists :one
SELECT EXISTS (SELECT 1 FROM materials WHERE id = sqlc.arg(id) AND deleted_at IS NULL)::boolean AS found;

-- name: PutWebsiteMaterial :exec
INSERT INTO website_materials (material_id, shown, name) VALUES (sqlc.arg(material_id), sqlc.narg(shown), sqlc.narg(name))
ON CONFLICT (material_id) DO UPDATE SET shown = EXCLUDED.shown, name = EXCLUDED.name;

-- name: DeleteWebsiteMaterial :exec
DELETE FROM website_materials WHERE material_id = sqlc.arg(material_id);

-- Devices -----------------------------------------------------------------------------------------------------

-- name: ListWebsiteDevices :many
SELECT * FROM website_devices WHERE published OR NOT sqlc.arg(only_published)::boolean ORDER BY position, created_at, id;

-- name: GetWebsiteDeviceForUpdate :one
SELECT * FROM website_devices WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateWebsiteDevice :one
INSERT INTO website_devices (id, slug, name, category, kind, summary, specs, ideas, steps, image_id, scene_image_id, material_group_id, published, show_live, on_start_page, position)
VALUES (sqlc.arg(id), sqlc.arg(slug), sqlc.arg(name), sqlc.arg(category), sqlc.arg(kind), sqlc.arg(summary), sqlc.arg(specs), sqlc.arg(ideas),
        sqlc.arg(steps), sqlc.narg(image_id), sqlc.narg(scene_image_id), sqlc.narg(material_group_id), sqlc.arg(published), sqlc.arg(show_live),
        sqlc.arg(on_start_page), sqlc.arg(position))
RETURNING *;

-- name: UpdateWebsiteDevice :one
UPDATE website_devices SET slug = sqlc.arg(slug), name = sqlc.arg(name), category = sqlc.arg(category), kind = sqlc.arg(kind), summary = sqlc.arg(summary),
    specs = sqlc.arg(specs), ideas = sqlc.arg(ideas), steps = sqlc.arg(steps), image_id = sqlc.narg(image_id), scene_image_id = sqlc.narg(scene_image_id),
    material_group_id = sqlc.narg(material_group_id), published = sqlc.arg(published), show_live = sqlc.arg(show_live),
    on_start_page = sqlc.arg(on_start_page), position = sqlc.arg(position),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: DeleteWebsiteDevice :exec
DELETE FROM website_devices WHERE id = sqlc.arg(id);

-- name: ListWebsiteDeviceMachines :many
SELECT l.device_id, l.machine_id, m.name FROM website_device_machines l JOIN machines m ON m.id = l.machine_id ORDER BY lower(m.name), m.id;

-- name: DeleteWebsiteDeviceMachines :exec
DELETE FROM website_device_machines WHERE device_id = sqlc.arg(device_id);

-- name: AddWebsiteDeviceMachine :exec
INSERT INTO website_device_machines (machine_id, device_id) VALUES (sqlc.arg(machine_id), sqlc.arg(device_id));

-- name: ListWebsiteMachineChoices :many
SELECT id, name FROM machines WHERE status <> 'retired' ORDER BY lower(name), id;

-- name: ListWebsiteLiveMachines :many
-- Machines of published descriptions with show_live, with what decides whether a visitor can use them. The note of the
-- machine's status is internal and not selected. A manual run is running until its planned end. A recorded run ends when
-- the connector says so; one whose estimated end is before overdue_before no longer counts while no connector that was
-- heard from after online_since is connected to the printer, because nobody would report its end.
SELECT l.machine_id, d.slug, d.on_start_page, m.condition, m.condition_until,
       EXISTS (SELECT 1 FROM machine_runs r WHERE r.machine_id = m.id AND r.deleted_at IS NULL
               AND ((r.source = 'manual' AND r.state IS NULL AND r.ended_at > sqlc.arg(now)::timestamptz)
                    OR (r.source = 'recorded' AND r.state = 'running'
                        AND (r.estimated_end_at IS NULL OR r.estimated_end_at > sqlc.arg(overdue_before)::timestamptz
                             OR EXISTS (SELECT 1 FROM printer_connector_assignments a JOIN printer_connectors c ON c.id = a.connector_id
                                        WHERE a.machine_id = m.id AND a.ended_at IS NULL
                                          AND a.runtime_state IS DISTINCT FROM 'disconnected'
                                          AND c.last_heartbeat_at > sqlc.arg(online_since)::timestamptz)))))::boolean AS running
FROM website_device_machines l JOIN website_devices d ON d.id = l.device_id JOIN machines m ON m.id = l.machine_id
WHERE d.published AND d.show_live AND m.status <> 'retired'
ORDER BY d.position, d.created_at, lower(m.name), m.id;

-- name: ListTakenWebsiteSlugs :many
-- The addresses of one kind (post, device, group) that are the wanted one or a numbered form of it.
SELECT x.slug FROM (
    SELECT 'post'::text AS kind, p.id, p.slug FROM website_posts p
    UNION ALL SELECT 'device'::text, d.id, d.slug FROM website_devices d
    UNION ALL SELECT 'group'::text, g.id, g.slug FROM website_material_groups g
) x WHERE x.kind = sqlc.arg(kind)::text AND (x.slug = sqlc.arg(slug)::text OR x.slug LIKE sqlc.arg(slug)::text || '-%');

-- Connection --------------------------------------------------------------------------------------------------

-- name: GetWebsiteConnection :one
SELECT * FROM website_connection WHERE singleton;

-- name: SetWebsiteAddress :one
UPDATE website_connection SET address = sqlc.narg(address), version = version + 1, updated_at = now()
WHERE singleton AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: SetWebsiteKey :one
UPDATE website_connection SET key_digest = sqlc.narg(key_digest), version = version + 1, updated_at = now(),
    key_created_at = CASE WHEN sqlc.narg(key_digest)::bytea IS NULL THEN NULL ELSE now() END
WHERE singleton
RETURNING *;
