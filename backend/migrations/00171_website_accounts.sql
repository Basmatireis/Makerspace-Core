-- +goose Up
-- The website that visitors sign in to (docs/website.md): the address sign-in links point to, and the digest of the key
-- its server proves itself with. Without an address and a key nobody can sign in on a website.
CREATE TABLE website_connection (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    address text CHECK (address IS NULL OR (address ~ '^https?://[^/?#@[:space:]]+$' AND length(address) <= 200)),
    key_digest bytea CHECK (key_digest IS NULL OR octet_length(key_digest) = 32),
    key_created_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((key_digest IS NULL) = (key_created_at IS NULL))
);
INSERT INTO website_connection (singleton) VALUES (true);

-- A 'website' session belongs to the website's server: it reads and changes only what is the visitor's own.
ALTER TABLE sessions DROP CONSTRAINT sessions_restriction_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_restriction_check
    CHECK (restriction IN ('notification_settings', 'website'));
ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_kind_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_kind_check
    CHECK (kind IN ('invitation', 'email_verification', 'password_reset', 'email_login', 'email_check_in', 'website_link'));

-- Consents that visitors give on the website.
ALTER TABLE notification_consents DROP CONSTRAINT notification_consents_place_check;
ALTER TABLE notification_consents ADD CONSTRAINT notification_consents_place_check
    CHECK (place IN ('app', 'kiosk', 'profile', 'website'));

-- Whoever changes the address decides where sign-in links lead, so a master needs a fresh sign-in for it.
INSERT INTO master_reauthentication_permissions (permission_id, within_minutes) VALUES ('website.connection.manage', 10)
ON CONFLICT (permission_id) DO NOTHING;

-- +goose Down
DELETE FROM master_reauthentication_permissions WHERE permission_id = 'website.connection.manage';
DELETE FROM role_permission_grants WHERE permission_id = 'website.connection.manage';
DELETE FROM auth_challenges WHERE kind = 'website_link';
ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_kind_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_kind_check
    CHECK (kind IN ('invitation', 'email_verification', 'password_reset', 'email_login', 'email_check_in'));
DELETE FROM sessions WHERE restriction = 'website';
ALTER TABLE sessions DROP CONSTRAINT sessions_restriction_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_restriction_check CHECK (restriction IN ('notification_settings'));
-- Consents stay valid; earlier versions only know the app as the place.
UPDATE notification_consents SET place = 'app' WHERE place = 'website';
ALTER TABLE notification_consents DROP CONSTRAINT notification_consents_place_check;
ALTER TABLE notification_consents ADD CONSTRAINT notification_consents_place_check
    CHECK (place IN ('app', 'kiosk', 'profile'));
-- The address and key are lost and have to be entered again.
DROP TABLE website_connection;
