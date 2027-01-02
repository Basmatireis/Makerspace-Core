-- name: ListAnnouncements :many
-- Everything there is, with what the app made of it. The counts only cover people who have not dismissed the message.
SELECT sqlc.embed(a),
       COALESCE((SELECT array_agg(d.display_id::text ORDER BY d.display_id) FROM announcement_displays d WHERE d.announcement_id = a.id), '{}')::text[] AS display_ids,
       COALESCE((SELECT array_agg(r.role_id::text ORDER BY r.role_id) FROM announcement_roles r WHERE r.announcement_id = a.id), '{}')::text[] AS role_ids,
       (SELECT count(*) FROM inbox_recipients rc WHERE rc.notification_id = a.inbox_notification_id)::bigint AS recipient_count,
       (SELECT count(*) FROM inbox_recipients rc WHERE rc.notification_id = a.inbox_notification_id AND rc.read_at IS NOT NULL)::bigint AS read_count
FROM announcements a
WHERE sqlc.narg(id)::uuid IS NULL OR a.id = sqlc.narg(id)::uuid
ORDER BY a.starts_at DESC, a.id DESC;

-- name: LockAnnouncement :one
SELECT * FROM announcements WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: InsertAnnouncement :exec
INSERT INTO announcements (
    title, body, link_label, link_url, tone, color, image_id, starts_at, ends_at, on_website, on_screens, all_displays,
    screens_style, on_kiosk, kiosk_style, kiosk_must_tap, on_app, app_style, app_allow_later, id
) VALUES (
    sqlc.arg(title), sqlc.narg(body), sqlc.narg(link_label), sqlc.narg(link_url), sqlc.arg(tone), sqlc.narg(color),
    sqlc.narg(image_id), sqlc.arg(starts_at), sqlc.narg(ends_at), sqlc.arg(on_website), sqlc.arg(on_screens), sqlc.arg(all_displays),
    sqlc.arg(screens_style), sqlc.arg(on_kiosk), sqlc.arg(kiosk_style), sqlc.arg(kiosk_must_tap), sqlc.arg(on_app), sqlc.arg(app_style),
    sqlc.arg(app_allow_later), sqlc.arg(id)
);

-- name: UpdateAnnouncement :exec
UPDATE announcements SET
    title = sqlc.arg(title), body = sqlc.narg(body), link_label = sqlc.narg(link_label), link_url = sqlc.narg(link_url),
    tone = sqlc.arg(tone), color = sqlc.narg(color), image_id = sqlc.narg(image_id), starts_at = sqlc.arg(starts_at),
    ends_at = sqlc.narg(ends_at), on_website = sqlc.arg(on_website), on_screens = sqlc.arg(on_screens),
    all_displays = sqlc.arg(all_displays), screens_style = sqlc.arg(screens_style), on_kiosk = sqlc.arg(on_kiosk),
    kiosk_style = sqlc.arg(kiosk_style), kiosk_must_tap = sqlc.arg(kiosk_must_tap), on_app = sqlc.arg(on_app),
    app_style = sqlc.arg(app_style), app_allow_later = sqlc.arg(app_allow_later), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: StopAnnouncement :exec
UPDATE announcements SET ends_at = sqlc.arg(now), version = version + 1, updated_at = now() WHERE id = sqlc.arg(id);

-- name: SetAnnouncementSent :exec
UPDATE announcements SET app_sent_at = sqlc.narg(sent_at), inbox_notification_id = sqlc.narg(notification_id) WHERE id = sqlc.arg(id);

-- name: DeleteAnnouncement :exec
DELETE FROM announcements WHERE id = sqlc.arg(id);

-- name: DeleteAnnouncementDisplays :exec
DELETE FROM announcement_displays WHERE announcement_id = sqlc.arg(id);

-- name: InsertAnnouncementDisplays :execrows
INSERT INTO announcement_displays (announcement_id, display_id)
SELECT sqlc.arg(id)::uuid, d.id FROM signage_displays d WHERE d.id = ANY(sqlc.arg(display_ids)::text[]::uuid[]);

-- name: DeleteAnnouncementRoles :exec
DELETE FROM announcement_roles WHERE announcement_id = sqlc.arg(id);

-- name: InsertAnnouncementRoles :execrows
INSERT INTO announcement_roles (announcement_id, role_id)
SELECT sqlc.arg(id)::uuid, r.id FROM roles r WHERE r.id = ANY(sqlc.arg(role_ids)::text[]::uuid[]);

-- name: ListDueAppAnnouncements :many
-- Planned announcements whose time has come and that still wait to reach the app.
SELECT * FROM announcements
WHERE on_app AND app_sent_at IS NULL AND starts_at <= sqlc.arg(now)::timestamptz
  AND (ends_at IS NULL OR ends_at > sqlc.arg(now)::timestamptz)
ORDER BY starts_at, id
FOR UPDATE SKIP LOCKED;

-- name: ListLiveAnnouncements :many
-- What a place shows now, the latest start first; the screens place needs the display.
SELECT a.* FROM announcements a
WHERE a.starts_at <= sqlc.arg(now)::timestamptz AND (a.ends_at IS NULL OR a.ends_at > sqlc.arg(now)::timestamptz)
  AND CASE sqlc.arg(place)::text
        WHEN 'website' THEN a.on_website
        WHEN 'kiosk' THEN a.on_kiosk
        ELSE a.on_screens AND (a.all_displays OR EXISTS (
            SELECT 1 FROM announcement_displays d WHERE d.announcement_id = a.id AND d.display_id = sqlc.narg(display_id)::uuid
        ))
      END
ORDER BY a.starts_at DESC, a.id DESC;

-- name: GetAnnouncementImage :one
SELECT i.id, i.name, i.width, i.height, i.file_id, f.content_type, f.size_bytes, f.sha256
FROM media_items i JOIN files f ON f.id = i.file_id
WHERE i.id = sqlc.arg(id) AND i.kind = 'image';

-- name: ListImageDigests :many
SELECT i.id, f.sha256 FROM media_items i JOIN files f ON f.id = i.file_id
WHERE i.id = ANY(sqlc.arg(ids)::text[]::uuid[]);

-- name: ListAnnouncementSources :many
SELECT * FROM announcement_sources ORDER BY source;

-- name: LockAnnouncementSource :one
SELECT * FROM announcement_sources WHERE source = sqlc.arg(source) FOR UPDATE;

-- name: SetAnnouncementSource :exec
UPDATE announcement_sources SET on_website = sqlc.arg(on_website), on_screens = sqlc.arg(on_screens), on_kiosk = sqlc.arg(on_kiosk)
WHERE source = sqlc.arg(source);

-- name: ListDisplayOptions :many
SELECT id, name FROM signage_displays WHERE revoked_at IS NULL ORDER BY lower(name), id;

-- name: ListRoleOptions :many
SELECT id, name FROM roles ORDER BY lower(name), id;

-- name: DeleteAnnouncementsEndedBefore :many
DELETE FROM announcements WHERE ends_at < sqlc.arg(cutoff)::timestamptz RETURNING id;
