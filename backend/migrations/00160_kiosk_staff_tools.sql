-- +goose Up
-- Staff tools on an entrance kiosk: a per-device switch and a staff PIN (stored only as a peppered Argon2 hash).
-- Staff tools are on only while a PIN is set.
ALTER TABLE managed_devices
    ADD COLUMN staff_tools_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN staff_pin_hash text CHECK (staff_pin_hash IS NULL OR staff_pin_hash <> ''),
    ADD CONSTRAINT managed_devices_staff_tools_pin_check CHECK (NOT staff_tools_enabled OR staff_pin_hash IS NOT NULL);

-- One row per unlocked staff area. Only the digest of the opaque token in the kiosk's cookie is stored. A row ends
-- when the kiosk locks, at expires_at (idle, extended on use) or at absolute_expires_at, whichever comes first.
CREATE TABLE kiosk_staff_unlocks (
    id uuid PRIMARY KEY,
    managed_device_id uuid NOT NULL REFERENCES managed_devices(id) ON DELETE CASCADE,
    token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
    created_at timestamptz NOT NULL,
    last_used_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    CHECK (expires_at <= absolute_expires_at)
);

CREATE INDEX kiosk_staff_unlocks_device_idx ON kiosk_staff_unlocks (managed_device_id);
CREATE INDEX kiosk_staff_unlocks_expiry_idx ON kiosk_staff_unlocks (expires_at);

-- Wrong staff PINs share the persistent PIN back-off, keyed by the device.
ALTER TABLE pin_login_throttles DROP CONSTRAINT pin_login_throttles_dimension_check;
ALTER TABLE pin_login_throttles
    ADD CONSTRAINT pin_login_throttles_dimension_check
        CHECK (dimension IN ('login_name', 'source', 'kiosk_staff_device'));

-- A managed device can act itself (a kiosk's unlocked staff area). Its events name the device, never a person.
ALTER TABLE audit_events
    ADD COLUMN actor_device_id uuid REFERENCES managed_devices(id) ON DELETE SET NULL;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_actor_type_check;
ALTER TABLE audit_events
    ADD CONSTRAINT audit_events_actor_type_check CHECK (actor_type IN ('user', 'system', 'unknown', 'device'));
ALTER TABLE audit_events
    ADD CONSTRAINT audit_events_device_actor_check CHECK (
        (actor_type = 'device' AND actor_account_id IS NULL) OR (actor_type <> 'device' AND actor_device_id IS NULL)
    );
CREATE INDEX audit_events_actor_device_idx ON audit_events (actor_device_id, occurred_at DESC)
    WHERE actor_device_id IS NOT NULL;

-- +goose Down
-- Device-actor events cannot be expressed without the column; they are removed with it.
DELETE FROM audit_events WHERE actor_type = 'device';
DROP INDEX audit_events_actor_device_idx;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_device_actor_check;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_actor_type_check;
ALTER TABLE audit_events
    ADD CONSTRAINT audit_events_actor_type_check CHECK (actor_type IN ('user', 'system', 'unknown'));
ALTER TABLE audit_events DROP COLUMN actor_device_id;

DELETE FROM pin_login_throttles WHERE dimension = 'kiosk_staff_device';
ALTER TABLE pin_login_throttles DROP CONSTRAINT pin_login_throttles_dimension_check;
ALTER TABLE pin_login_throttles
    ADD CONSTRAINT pin_login_throttles_dimension_check CHECK (dimension IN ('login_name', 'source'));

DROP TABLE kiosk_staff_unlocks;

ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_staff_tools_pin_check;
ALTER TABLE managed_devices DROP COLUMN staff_pin_hash;
ALTER TABLE managed_devices DROP COLUMN staff_tools_enabled;
