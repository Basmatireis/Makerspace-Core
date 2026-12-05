-- +goose Up
-- Sign-in with a username and PIN goes away, in the web application and at the kiosk. A PIN now only opens the
-- staff area of an entrance kiosk: every person who may unlock it sets a staff PIN of their own, which replaces the
-- shared staff PIN of each kiosk. A staff PIN says that the staff area may open, not who opened it.

-- PIN sign-ins, their sessions and their setup challenges end. The PIN identities and their credentials are removed:
-- a staff PIN is looked up without a username, so a login PIN cannot become one. Accounts that signed in with a PIN
-- only keep their other methods (password, emailed code, single sign-on, passkey) or get a new one from an
-- administrator.
DELETE FROM sessions WHERE auth_method = 'pin';
DELETE FROM pending_logins WHERE auth_identity_id IN (SELECT id FROM auth_identities WHERE kind = 'pin');
DELETE FROM auth_challenges WHERE kind = 'pin_enrollment';
DELETE FROM auth_identities WHERE kind = 'pin';
-- squawk-ignore ban-drop-table
DROP TABLE pin_credentials;
DROP INDEX auth_identities_pin_account_idx;

ALTER TABLE auth_identities DROP CONSTRAINT auth_identities_kind_check;
ALTER TABLE auth_identities ADD CONSTRAINT auth_identities_kind_check CHECK (kind IN ('password', 'oidc'));
ALTER TABLE sessions DROP CONSTRAINT sessions_auth_method_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_auth_method_check
    CHECK (auth_method IN ('password', 'oidc', 'passkey', 'email_code'));
ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_kind_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_kind_check
    CHECK (kind IN ('invitation', 'email_verification', 'password_reset', 'email_login', 'email_check_in'));

-- The persistent back-off keeps only the kiosk staff dimension.
DELETE FROM pin_login_throttles WHERE dimension <> 'kiosk_staff_device';
ALTER TABLE pin_login_throttles DROP CONSTRAINT pin_login_throttles_dimension_check;
ALTER TABLE pin_login_throttles
    ADD CONSTRAINT pin_login_throttles_dimension_check CHECK (dimension = 'kiosk_staff_device');

-- Kiosks no longer accept a PIN to check in or out. A kiosk left without a way to check in gets the emailed code and
-- the password; one left without a way to check out gets them too, unless tapping a name in the presence list is on.
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_in_methods_check;
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_out_methods_check;
UPDATE managed_devices SET
    check_in_methods = array_remove(check_in_methods, 'pin'),
    check_out_methods = array_remove(check_out_methods, 'pin')
WHERE 'pin' = ANY (check_in_methods) OR 'pin' = ANY (check_out_methods);
UPDATE managed_devices SET check_in_methods = ARRAY['email_code', 'password']::text[]
WHERE cardinality(check_in_methods) = 0;
UPDATE managed_devices SET check_out_methods = ARRAY['email_code', 'password']::text[]
WHERE cardinality(check_out_methods) = 0 AND NOT allow_tap_checkout;
ALTER TABLE managed_devices ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code', 'password']::text[];
ALTER TABLE managed_devices ALTER COLUMN check_out_methods SET DEFAULT ARRAY['email_code', 'password']::text[];
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (
        check_in_methods <@ ARRAY['email_code', 'password']::text[] AND cardinality(check_in_methods) >= 1),
    ADD CONSTRAINT managed_devices_check_out_methods_check CHECK (
        check_out_methods <@ ARRAY['email_code', 'password']::text[]
        AND (cardinality(check_out_methods) >= 1 OR allow_tap_checkout));

-- The shared staff PIN of a kiosk is replaced by the staff PINs of people; the switch stays. Open unlocks end.
DELETE FROM kiosk_staff_unlocks;
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_staff_tools_pin_check;
-- Deliberate: a shared PIN cannot become a personal one; staff set their own.
-- squawk-ignore ban-drop-column
ALTER TABLE managed_devices DROP COLUMN staff_pin_hash;

-- One staff PIN per account, stored only as an HMAC with the server's PIN pepper (never in the database): the kiosk
-- asks for the PIN alone, so the digest is the lookup key. Two people may choose the same PIN.
CREATE TABLE kiosk_staff_pins (
    account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    pin_digest bytea NOT NULL CHECK (octet_length(pin_digest) = 32),
    changed_at timestamptz NOT NULL
);
CREATE INDEX kiosk_staff_pins_digest_idx ON kiosk_staff_pins (pin_digest);

-- Permissions: the five PIN sign-in permissions go; kiosk_staff.unlock lets a person set a staff PIN. Roles that
-- already hold every permission of the staff area everywhere get it, so the people who could use the staff tools
-- before can set their PIN right away. The master role derives its permissions from application code.
DELETE FROM role_permission_grants WHERE permission_id IN (
    'accounts.pin.enroll.self', 'accounts.pin.enroll.all', 'accounts.pin.remove.self', 'accounts.pin.remove.all',
    'accounts.pin.reset');
DELETE FROM master_reauthentication_permissions WHERE permission_id IN (
    'accounts.pin.enroll.self', 'accounts.pin.enroll.all', 'accounts.pin.remove.self', 'accounts.pin.remove.all',
    'accounts.pin.reset');
INSERT INTO role_permission_grants (id, role_id, permission_id, scope, minimum_assurance)
SELECT uuidv7(), g.role_id, 'kiosk_staff.unlock', 'global', 'low'
FROM role_permission_grants g
WHERE g.scope = 'global' AND g.permission_id IN (
    'machine_jobs.read', 'machine_jobs.create', 'machine_jobs.edit', 'machines.read', 'inventory.read',
    'printer_slots.assign', 'filament_spools.manage', 'inventory.articles.manage')
GROUP BY g.role_id
HAVING count(DISTINCT g.permission_id) = 8;

-- +goose Down
-- PIN sign-in comes back without any PIN identities; staff PINs of people and the kiosk_staff.unlock grants are
-- removed, and kiosks with staff tools switch them off until a shared PIN is set again.
DELETE FROM role_permission_grants WHERE permission_id = 'kiosk_staff.unlock';
DELETE FROM master_reauthentication_permissions WHERE permission_id = 'kiosk_staff.unlock';
DROP TABLE kiosk_staff_pins;

DELETE FROM kiosk_staff_unlocks;
ALTER TABLE managed_devices ADD COLUMN staff_pin_hash text CHECK (staff_pin_hash IS NULL OR staff_pin_hash <> '');
UPDATE managed_devices SET staff_tools_enabled = false WHERE staff_tools_enabled;
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_staff_tools_pin_check CHECK (NOT staff_tools_enabled OR staff_pin_hash IS NOT NULL);

ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_in_methods_check;
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_out_methods_check;
ALTER TABLE managed_devices ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code', 'pin', 'password']::text[];
ALTER TABLE managed_devices ALTER COLUMN check_out_methods SET DEFAULT ARRAY['email_code', 'pin', 'password']::text[];
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (
        check_in_methods <@ ARRAY['email_code', 'pin', 'password']::text[] AND cardinality(check_in_methods) >= 1),
    ADD CONSTRAINT managed_devices_check_out_methods_check CHECK (
        check_out_methods <@ ARRAY['email_code', 'pin', 'password']::text[]
        AND (cardinality(check_out_methods) >= 1 OR allow_tap_checkout));

ALTER TABLE pin_login_throttles DROP CONSTRAINT pin_login_throttles_dimension_check;
ALTER TABLE pin_login_throttles
    ADD CONSTRAINT pin_login_throttles_dimension_check
        CHECK (dimension IN ('login_name', 'source', 'kiosk_staff_device'));

ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_kind_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_kind_check
    CHECK (kind IN ('invitation', 'email_verification', 'password_reset', 'pin_enrollment', 'email_login', 'email_check_in'));
ALTER TABLE sessions DROP CONSTRAINT sessions_auth_method_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_auth_method_check
    CHECK (auth_method IN ('password', 'pin', 'oidc', 'passkey', 'email_code'));
ALTER TABLE auth_identities DROP CONSTRAINT auth_identities_kind_check;
ALTER TABLE auth_identities ADD CONSTRAINT auth_identities_kind_check CHECK (kind IN ('password', 'pin', 'oidc'));

CREATE UNIQUE INDEX auth_identities_pin_account_idx ON auth_identities (account_id) WHERE kind = 'pin';
CREATE TABLE pin_credentials (
    auth_identity_id uuid PRIMARY KEY REFERENCES auth_identities(id) ON DELETE CASCADE,
    pin_hash text NOT NULL CHECK (pin_hash <> ''),
    changed_at timestamptz NOT NULL DEFAULT now()
);
