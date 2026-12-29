-- +goose Up
-- The mail to sign in to the app carries a link too, which signs in the browser that asked for it.
ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_request_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_request_check CHECK (
    kind IN ('website_link', 'email_login')
    OR (request_digest IS NULL AND request_device IS NULL AND approved_at IS NULL)
);

-- +goose Down
UPDATE auth_challenges SET request_digest = NULL, request_device = NULL, approved_at = NULL WHERE kind = 'email_login';
ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_request_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_request_check CHECK (
    kind = 'website_link' OR (request_digest IS NULL AND request_device IS NULL AND approved_at IS NULL)
);
