-- name: GetKioskUploadSettings :one
-- The visitor upload settings of a kiosk that may take uploads now (a kiosk, not revoked, not expired).
SELECT terminal_enabled, visitor_uploads_enabled, upload_max_file_bytes, upload_max_files_per_visit,
       upload_allowed_extensions
FROM managed_devices
WHERE id = sqlc.arg(id) AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now());

-- name: GetOpenVisit :one
SELECT v.id, p.first_name, p.last_name
FROM visits v JOIN people p ON p.id = v.person_id
WHERE v.id = sqlc.arg(id) AND v.status = 'checked_in';

-- name: LockOpenVisit :one
-- Serializes uploads to a visit with its check-out and voiding, which lock the same row.
SELECT v.id, v.files_notified_at FROM visits v
WHERE v.id = sqlc.arg(id) AND v.status = 'checked_in'
FOR UPDATE;

-- name: CreateUploadLink :one
INSERT INTO visit_upload_links (id, visit_id, managed_device_id, token_digest, created_at, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(visit_id), sqlc.arg(managed_device_id), sqlc.arg(token_digest), sqlc.arg(created_at),
  sqlc.arg(expires_at))
RETURNING *;

-- name: GetLiveUploadLink :one
-- A link that may still take files: not expired, its visit open and its kiosk still taking visitor uploads.
SELECT l.id, l.visit_id, l.managed_device_id, l.expires_at, p.first_name, p.last_name,
       md.upload_max_file_bytes, md.upload_max_files_per_visit, md.upload_allowed_extensions
FROM visit_upload_links l
JOIN visits v ON v.id = l.visit_id AND v.status = 'checked_in'
JOIN people p ON p.id = v.person_id
JOIN managed_devices md ON md.id = l.managed_device_id
WHERE l.token_digest = sqlc.arg(token_digest) AND l.expires_at > sqlc.arg(now)
  AND md.terminal_enabled AND md.visitor_uploads_enabled AND md.revoked_at IS NULL
  AND (md.expires_at IS NULL OR md.expires_at > now());

-- name: CountVisitFiles :one
SELECT count(*) FROM visit_files WHERE visit_id = sqlc.arg(visit_id);

-- name: CreateVisitFile :one
INSERT INTO visit_files (id, visit_id, file_id, managed_device_id, upload_link_id, created_at)
VALUES (sqlc.arg(id), sqlc.arg(visit_id), sqlc.arg(file_id), sqlc.arg(managed_device_id), sqlc.arg(upload_link_id),
  sqlc.arg(created_at))
RETURNING *;

-- name: MarkVisitFilesNotified :exec
UPDATE visits SET files_notified_at = sqlc.arg(notified_at) WHERE id = sqlc.arg(id);

-- name: ListLinkFiles :many
SELECT vf.id, f.original_filename, f.size_bytes, vf.created_at
FROM visit_files vf JOIN files f ON f.id = vf.file_id
WHERE vf.upload_link_id = sqlc.arg(upload_link_id)
ORDER BY vf.created_at, vf.id;

-- name: ListKioskLinkFiles :many
-- The files of a visit that arrived through the named links of one kiosk: the links its upload screen holds.
SELECT vf.id, f.original_filename, f.size_bytes, vf.created_at
FROM visit_files vf
JOIN files f ON f.id = vf.file_id
JOIN visit_upload_links l ON l.id = vf.upload_link_id
WHERE vf.visit_id = sqlc.arg(visit_id) AND l.visit_id = sqlc.arg(visit_id)
  AND l.managed_device_id = sqlc.arg(managed_device_id)
  AND l.id = ANY((sqlc.arg(link_ids)::text[])::uuid[])
ORDER BY vf.created_at, vf.id;

-- name: DeleteKioskLinkFile :one
-- Removes one file that reached an open visit through one of the named links of a kiosk; the visit_files row goes
-- with the file and the blob is queued for the maintenance loop.
WITH target AS (
    SELECT vf.file_id FROM visit_files vf
    JOIN visits v ON v.id = vf.visit_id AND v.status = 'checked_in'
    JOIN visit_upload_links l ON l.id = vf.upload_link_id
    WHERE vf.id = sqlc.arg(id) AND vf.visit_id = sqlc.arg(visit_id) AND l.visit_id = sqlc.arg(visit_id)
      AND l.managed_device_id = sqlc.arg(managed_device_id)
      AND l.id = ANY((sqlc.arg(link_ids)::text[])::uuid[])
), deleted AS (
    DELETE FROM files WHERE id IN (SELECT file_id FROM target) RETURNING storage_key
), queued AS (
    INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted
    ON CONFLICT (storage_key) DO NOTHING
)
SELECT count(*) FROM deleted;

-- name: ListOpenVisitFiles :many
SELECT vf.id, vf.visit_id, f.original_filename, f.content_type, f.size_bytes, vf.created_at
FROM visit_files vf
JOIN visits v ON v.id = vf.visit_id AND v.status = 'checked_in'
JOIN files f ON f.id = vf.file_id
ORDER BY vf.created_at, vf.id
LIMIT 2000;

-- name: GetOpenVisitFile :one
SELECT vf.id, vf.visit_id, vf.file_id
FROM visit_files vf
JOIN visits v ON v.id = vf.visit_id AND v.status = 'checked_in'
WHERE vf.id = sqlc.arg(id);

-- name: DeleteExpiredUploadLinks :execrows
-- Links that expired before the cutoff take no files and no upload screen still holds them; their files stay with
-- the visit and lose only the link reference. A check-out deletes the visit's links with the visit at once.
DELETE FROM visit_upload_links WHERE expires_at <= sqlc.arg(cutoff);

-- name: DeleteOrphanedVisitFiles :execrows
-- Files whose visit was removed without a check-out (the person deleted, for example) go too.
WITH deleted AS (
    DELETE FROM files WHERE id IN (SELECT file_id FROM visit_files WHERE visit_id IS NULL) RETURNING storage_key
), queued AS (
    INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted
    ON CONFLICT (storage_key) DO NOTHING
)
SELECT storage_key FROM deleted;
