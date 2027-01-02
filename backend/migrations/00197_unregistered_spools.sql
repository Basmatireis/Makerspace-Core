-- +goose Up
-- A print can use a spool whose RFID tag the printer reads but that nobody registered yet. Core remembers that spool
-- and the reported lines and segments it fed, so that registering it later books those prints on it. It is not
-- stock: nothing is booked until staff confirm the material. The descriptive columns are what the printer read.
-- open waits for staff, registered is an inventory spool now, customer belongs to a customer, and former_customer did
-- so until somebody registered it: its earlier prints stay the customer's.
CREATE TABLE unregistered_spools (
    id uuid PRIMARY KEY,
    tray_uuid text CHECK (tray_uuid IS NULL OR (tray_uuid = btrim(tray_uuid) AND tray_uuid <> '' AND length(tray_uuid) <= 255)),
    tag_uid text CHECK (tag_uid IS NULL OR (tag_uid = btrim(tag_uid) AND tag_uid <> '' AND length(tag_uid) <= 255)),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'registered', 'customer', 'former_customer')),
    spool_id uuid REFERENCES filament_spools(id) ON DELETE SET NULL,
    machine_id uuid REFERENCES machines(id) ON DELETE SET NULL,
    material_type text CHECK (material_type IS NULL OR length(material_type) <= 40),
    sub_brand text CHECK (sub_brand IS NULL OR length(sub_brand) <= 80),
    color_hex text CHECK (color_hex IS NULL OR color_hex ~ '^[0-9A-F]{6}$'),
    product_code text CHECK (product_code IS NULL OR length(product_code) <= 40),
    first_used_at timestamptz NOT NULL,
    last_used_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (tray_uuid IS NOT NULL OR tag_uid IS NOT NULL),
    CHECK (spool_id IS NULL OR status = 'registered')
);
-- Like for registered spools, the tray UUID identifies the spool and the chip UID only a tag without one. A spool
-- that was registered and later retired can be tracked again.
CREATE UNIQUE INDEX unregistered_spools_tray_uuid_idx ON unregistered_spools (lower(tray_uuid))
    WHERE tray_uuid IS NOT NULL AND status IN ('open', 'customer');
CREATE UNIQUE INDEX unregistered_spools_tag_uid_idx ON unregistered_spools (lower(tag_uid))
    WHERE tray_uuid IS NULL AND status IN ('open', 'customer');
CREATE INDEX unregistered_spools_spool_idx ON unregistered_spools (spool_id) WHERE spool_id IS NOT NULL;

ALTER TABLE machine_run_reported_usage_items
    ADD COLUMN unregistered_spool_id uuid REFERENCES unregistered_spools(id) ON DELETE SET NULL;
ALTER TABLE machine_run_reported_usage_segments
    ADD COLUMN unregistered_spool_id uuid REFERENCES unregistered_spools(id) ON DELETE SET NULL;
CREATE INDEX machine_run_reported_usage_items_unregistered_idx ON machine_run_reported_usage_items (unregistered_spool_id)
    WHERE unregistered_spool_id IS NOT NULL;
CREATE INDEX machine_run_reported_usage_segments_unregistered_idx ON machine_run_reported_usage_segments (unregistered_spool_id)
    WHERE unregistered_spool_id IS NOT NULL;

-- +goose Down
-- The remembered spools are lost, and with them the prints that wait for a decision. What was booked stays booked.
ALTER TABLE machine_run_reported_usage_segments DROP COLUMN unregistered_spool_id;
ALTER TABLE machine_run_reported_usage_items DROP COLUMN unregistered_spool_id;
DROP TABLE unregistered_spools;
