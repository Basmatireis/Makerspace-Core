-- +goose Up
-- The link in the mail may be opened on another device than the one that asked for it. The browser that asked holds a
-- secret, of which only the digest is stored, and is signed in with it once the link was confirmed.
ALTER TABLE auth_challenges
    ADD COLUMN request_digest bytea CHECK (octet_length(request_digest) = 32),
    ADD COLUMN request_device text CHECK (length(request_device) BETWEEN 1 AND 80),
    ADD COLUMN approved_at timestamptz,
    ADD CONSTRAINT auth_challenges_request_check CHECK (
        kind = 'website_link' OR (request_digest IS NULL AND request_device IS NULL AND approved_at IS NULL)
    );
CREATE UNIQUE INDEX auth_challenges_request_digest_idx ON auth_challenges (request_digest)
    WHERE request_digest IS NOT NULL;

-- +goose Down
DROP INDEX auth_challenges_request_digest_idx;
ALTER TABLE auth_challenges
    DROP CONSTRAINT auth_challenges_request_check,
    DROP COLUMN approved_at,
    DROP COLUMN request_device,
    DROP COLUMN request_digest;
