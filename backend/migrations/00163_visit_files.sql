-- +goose Up
-- Visitor uploads at an entrance kiosk: per-device switch and limits. A person tapping their own name opens a QR
-- code that lets their phone send files to their open visit.
ALTER TABLE managed_devices
    ADD COLUMN visitor_uploads_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN upload_max_file_bytes bigint NOT NULL DEFAULT 100000000
        CONSTRAINT managed_devices_upload_max_file_bytes_check
            CHECK (upload_max_file_bytes BETWEEN 1000000 AND 500000000),
    ADD COLUMN upload_max_files_per_visit integer NOT NULL DEFAULT 10
        CONSTRAINT managed_devices_upload_max_files_check CHECK (upload_max_files_per_visit BETWEEN 1 AND 50),
    ADD COLUMN upload_allowed_extensions text[] NOT NULL
        DEFAULT '{stl,3mf,obj,step,stp,gcode,bgcode,svg,dxf,pdf,png,jpg,jpeg}'
        CONSTRAINT managed_devices_upload_extensions_check CHECK (
            cardinality(upload_allowed_extensions) BETWEEN 1 AND 50
            AND array_to_string(upload_allowed_extensions, ',') ~ '^[a-z0-9]{1,10}(,[a-z0-9]{1,10})*$'
        );

-- A single-purpose upload link for one open visit, created by one kiosk. Only the digest of its token is stored; it
-- ends after 15 minutes and goes with the visit.
CREATE TABLE visit_upload_links (
    id uuid PRIMARY KEY,
    visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    managed_device_id uuid NOT NULL REFERENCES managed_devices(id) ON DELETE CASCADE,
    token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    CHECK (expires_at > created_at)
);
CREATE INDEX visit_upload_links_visit_idx ON visit_upload_links (visit_id);
CREATE INDEX visit_upload_links_device_idx ON visit_upload_links (managed_device_id);
CREATE INDEX visit_upload_links_expiry_idx ON visit_upload_links (expires_at);

-- Files a visitor sent to their open visit. They belong to the visit: every check-out and voiding deletes them with
-- their stored blobs in its transaction. A visit removed another way (the person deleted) leaves visit_id empty, and
-- the maintenance loop deletes those files.
CREATE TABLE visit_files (
    id uuid PRIMARY KEY,
    visit_id uuid REFERENCES visits(id) ON DELETE SET NULL,
    file_id uuid NOT NULL UNIQUE REFERENCES files(id) ON DELETE CASCADE,
    -- The kiosk whose link brought the file; that kiosk lists and removes it.
    managed_device_id uuid REFERENCES managed_devices(id) ON DELETE SET NULL,
    upload_link_id uuid REFERENCES visit_upload_links(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX visit_files_visit_idx ON visit_files (visit_id, created_at);
CREATE INDEX visit_files_link_idx ON visit_files (upload_link_id) WHERE upload_link_id IS NOT NULL;
CREATE INDEX visit_files_device_idx ON visit_files (managed_device_id) WHERE managed_device_id IS NOT NULL;
CREATE INDEX visit_files_orphan_idx ON visit_files (id) WHERE visit_id IS NULL;

-- When the "visitor uploaded files" trigger last fired for a visit, so a batch of uploads raises it once.
ALTER TABLE visits ADD COLUMN files_notified_at timestamptz;

-- Supervisors may download the files of the people who are here. The Supervisor membership role is identified by
-- its system key; the master role derives its permissions from application code and needs no row.
INSERT INTO role_permission_grants (id, role_id, permission_id, scope, minimum_assurance)
SELECT uuidv7(), r.id, 'visit_files.read', 'global', 'low'
FROM roles r
WHERE r.system_key = 'supervisor'
  AND NOT EXISTS (
      SELECT 1 FROM role_permission_grants g
      WHERE g.role_id = r.id AND g.permission_id = 'visit_files.read' AND g.scope = 'global'
  );

-- +goose Down
DELETE FROM role_permission_grants WHERE permission_id = 'visit_files.read';
DELETE FROM master_reauthentication_permissions WHERE permission_id = 'visit_files.read';
ALTER TABLE visits DROP COLUMN files_notified_at;
-- The uploaded files go with the table; their blobs are queued for deletion.
WITH deleted AS (
    DELETE FROM files WHERE id IN (SELECT file_id FROM visit_files) RETURNING storage_key
)
INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted
ON CONFLICT (storage_key) DO NOTHING;
DROP TABLE visit_files;
DROP TABLE visit_upload_links;
ALTER TABLE managed_devices DROP COLUMN upload_allowed_extensions;
ALTER TABLE managed_devices DROP COLUMN upload_max_files_per_visit;
ALTER TABLE managed_devices DROP COLUMN upload_max_file_bytes;
ALTER TABLE managed_devices DROP COLUMN visitor_uploads_enabled;
