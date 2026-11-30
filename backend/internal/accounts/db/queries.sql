-- name: CreateAccount :one
INSERT INTO accounts (id, person_id, status)
VALUES (sqlc.arg(id), sqlc.arg(person_id), sqlc.arg(status)) RETURNING *;

-- name: GetAccountForMutation :one
SELECT * FROM accounts WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: LockPersonForAccountMutation :one
SELECT p.id
FROM people p
JOIN accounts a ON a.person_id = p.id
WHERE a.id = sqlc.arg(account_id)
FOR UPDATE OF p;

-- name: GetAccountByPerson :one
SELECT * FROM accounts WHERE person_id = sqlc.arg(person_id);

-- name: GetAccountByPersonForMutation :one
SELECT * FROM accounts WHERE person_id = sqlc.arg(person_id) FOR UPDATE;

-- name: GetAccountView :one
SELECT a.id, a.person_id, a.status, a.provisioning_source, a.first_authenticated_at,
       a.version, a.created_at, a.updated_at,
       i.id AS auth_identity_id, i.identifier_display AS login_email,
       COALESCE(i.email_code_enabled, false)::boolean AS email_code_enabled,
       CASE WHEN prt.id IS NOT NULL OR pc.reset_required THEN 'reset_required'
            WHEN pc.auth_identity_id IS NULL THEN 'not_set' ELSE 'active' END AS password_status
FROM accounts a
LEFT JOIN auth_identities i ON i.account_id = a.id AND i.kind = 'password'
LEFT JOIN password_credentials pc ON pc.auth_identity_id = i.id
LEFT JOIN password_reset_tokens prt ON prt.account_id = a.id AND prt.expires_at > now()
WHERE a.id = sqlc.arg(id);

-- name: ListAccountViewsByPeople :many
SELECT a.id, a.person_id, a.status, a.provisioning_source, a.first_authenticated_at,
       a.version, a.created_at, a.updated_at,
       i.id AS auth_identity_id, i.identifier_display AS login_email,
       COALESCE(i.email_code_enabled, false)::boolean AS email_code_enabled,
       CASE WHEN EXISTS (
                SELECT 1 FROM password_reset_tokens prt
                WHERE prt.account_id = a.id AND prt.expires_at > now()
            ) OR pc.reset_required THEN 'reset_required'
            WHEN pc.auth_identity_id IS NULL THEN 'not_set' ELSE 'active' END AS password_status
FROM accounts a
LEFT JOIN auth_identities i ON i.account_id = a.id AND i.kind = 'password'
LEFT JOIN password_credentials pc ON pc.auth_identity_id = i.id
WHERE a.person_id = ANY(sqlc.arg(person_ids)::uuid[])
ORDER BY a.person_id;

-- name: GetPersonVersionForAccountCreation :one
SELECT version FROM people WHERE id = sqlc.arg(person_id) FOR UPDATE;

-- name: UpdateAccountStatus :one
UPDATE accounts SET status = sqlc.arg(status),
    administratively_disabled_at = CASE WHEN sqlc.arg(status)::text = 'disabled' THEN now() ELSE NULL END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) RETURNING *;

-- name: BumpAccountVersion :one
UPDATE accounts SET version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) RETURNING *;

-- name: DeleteAccount :one
DELETE FROM accounts WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) RETURNING id;

-- name: CreateAuthIdentity :one
INSERT INTO auth_identities (id, account_id, kind, identifier_display, identifier_normalized)
VALUES (sqlc.arg(id), sqlc.arg(account_id), 'password', sqlc.arg(identifier_display)::text, sqlc.arg(identifier_normalized)::text)
RETURNING *;

-- name: UpsertPasswordIdentity :one
-- Creates or replaces the account's login email. A changed address resets verification to the supplied value;
-- an unchanged address keeps its verification. A login email held by another account raises a unique violation.
INSERT INTO auth_identities (id, account_id, kind, identifier_display, identifier_normalized, verified_at)
VALUES (sqlc.arg(id), sqlc.arg(account_id), 'password', sqlc.arg(identifier_display)::text,
        sqlc.arg(identifier_normalized)::text, sqlc.narg(verified_at))
ON CONFLICT (account_id) WHERE kind = 'password' DO UPDATE
SET identifier_display = EXCLUDED.identifier_display,
    identifier_normalized = EXCLUDED.identifier_normalized,
    verified_at = CASE WHEN auth_identities.identifier_normalized = EXCLUDED.identifier_normalized
                       THEN auth_identities.verified_at ELSE EXCLUDED.verified_at END,
    updated_at = now()
RETURNING *;

-- name: SetPersonEmail :exec
-- Mirrors the login email into the person row (people.email is the single readable email of an account holder).
UPDATE people SET email = sqlc.arg(email)::text, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(person_id) AND email IS DISTINCT FROM sqlc.arg(email)::text;

-- name: SyncPersonEmailFromLoginEmail :exec
UPDATE people p SET email = i.identifier_display, version = p.version + 1, updated_at = now()
FROM accounts a
JOIN auth_identities i ON i.account_id = a.id AND i.kind = 'password'
WHERE a.id = sqlc.arg(account_id) AND p.id = a.person_id AND p.email IS DISTINCT FROM i.identifier_display;

-- name: GetIdentityByAccount :one
SELECT * FROM auth_identities WHERE account_id = sqlc.arg(account_id) AND kind = 'password';

-- name: ListAuthIdentitiesByAccount :many
SELECT i.*, COALESCE(i.identifier_display, p.display_name) AS display_identifier, p.slug AS provider_slug,
       CASE
         WHEN i.disabled_at IS NOT NULL THEN false
         WHEN i.kind = 'password' THEN i.email_code_enabled OR EXISTS (
           SELECT 1 FROM password_credentials pc WHERE pc.auth_identity_id = i.id AND NOT pc.reset_required
         )
         WHEN i.kind = 'pin' THEN EXISTS (
           SELECT 1 FROM pin_credentials pc WHERE pc.auth_identity_id = i.id
         )
         WHEN i.kind = 'oidc' THEN COALESCE(p.enabled, false)
         ELSE false
       END AS usable
FROM auth_identities i
LEFT JOIN oidc_providers p ON p.id = i.provider_id
WHERE i.account_id = sqlc.arg(account_id)
ORDER BY i.kind, i.created_at, i.id;

-- name: ListAuthIdentitiesByAccounts :many
SELECT i.*, COALESCE(i.identifier_display, p.display_name) AS display_identifier, p.slug AS provider_slug,
       CASE
         WHEN i.disabled_at IS NOT NULL THEN false
         WHEN i.kind = 'password' THEN i.email_code_enabled OR EXISTS (
           SELECT 1 FROM password_credentials pc WHERE pc.auth_identity_id = i.id AND NOT pc.reset_required
         )
         WHEN i.kind = 'pin' THEN EXISTS (
           SELECT 1 FROM pin_credentials pc WHERE pc.auth_identity_id = i.id
         )
         WHEN i.kind = 'oidc' THEN COALESCE(p.enabled, false)
         ELSE false
       END AS usable
FROM auth_identities i
LEFT JOIN oidc_providers p ON p.id = i.provider_id
WHERE i.account_id = ANY(sqlc.arg(account_ids)::uuid[])
ORDER BY i.account_id, i.kind, i.created_at, i.id;

-- name: UpsertPasswordCredential :exec
INSERT INTO password_credentials (auth_identity_id, password_hash, reset_required, changed_at)
VALUES (sqlc.arg(auth_identity_id), sqlc.arg(password_hash), false, now())
ON CONFLICT (auth_identity_id) DO UPDATE
SET password_hash = EXCLUDED.password_hash, reset_required = false, changed_at = now();

-- name: VerifyPasswordIdentity :exec
UPDATE auth_identities
SET verified_at = COALESCE(verified_at, now()), disabled_at = NULL, updated_at = now()
WHERE id = sqlc.arg(id) AND kind = 'password';

-- name: MarkPasswordResetRequired :exec
UPDATE password_credentials SET reset_required = true, changed_at = now()
WHERE auth_identity_id = sqlc.arg(auth_identity_id);

-- name: RevokeSessionsForAccount :exec
UPDATE sessions
SET revoked_at = COALESCE(revoked_at, now()), revocation_reason = COALESCE(revocation_reason, sqlc.arg(reason))
WHERE account_id = sqlc.arg(account_id) AND revoked_at IS NULL;

-- name: DeletePasswordResetForAccount :exec
DELETE FROM password_reset_tokens WHERE account_id = sqlc.arg(account_id);

-- name: CreatePasswordResetToken :one
INSERT INTO password_reset_tokens (id, account_id, token_digest, created_by_account_id, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(token_digest), sqlc.arg(created_by_account_id), sqlc.arg(expires_at))
ON CONFLICT (account_id) DO UPDATE SET id = EXCLUDED.id, token_digest = EXCLUDED.token_digest,
    created_by_account_id = EXCLUDED.created_by_account_id, created_at = now(), expires_at = EXCLUDED.expires_at
RETURNING *;

-- name: AcquireMasterInvariantLock :exec
SELECT pg_advisory_xact_lock(5577006791947779410);

-- name: CountEnabledMasters :one
SELECT count(*) FROM accounts a
JOIN person_roles pr ON pr.person_id = a.person_id
JOIN roles r ON r.id = pr.role_id
WHERE a.status = 'enabled' AND r.system_key = 'master';

-- name: GetAccountIdentityByLoginEmail :one
SELECT a.*, i.id AS auth_identity_id FROM accounts a
JOIN auth_identities i ON i.account_id = a.id AND i.kind = 'password'
WHERE i.identifier_normalized = sqlc.arg(identifier_normalized)::text;

-- name: GetPasswordIdentityForAccountForUpdate :one
SELECT * FROM auth_identities
WHERE account_id = sqlc.arg(account_id) AND kind = 'password'
FOR UPDATE;

-- name: GetPersonEmailForAccount :one
SELECT p.email FROM people p JOIN accounts a ON a.person_id = p.id
WHERE a.id = sqlc.arg(account_id);

-- name: RestorePasswordIdentity :exec
UPDATE auth_identities
SET disabled_at = NULL, verified_at = COALESCE(verified_at, now()), updated_at = now()
WHERE id = sqlc.arg(id) AND kind = 'password';

-- name: DeletePasswordResetChallengesForAccount :exec
DELETE FROM auth_challenges
WHERE account_id = sqlc.arg(account_id) AND kind = 'password_reset';

-- name: DeletePasswordChallengesForAccount :exec
DELETE FROM auth_challenges
WHERE account_id = sqlc.arg(account_id)
  AND kind IN ('invitation', 'email_verification', 'password_reset', 'email_login', 'email_check_in');

-- name: DeletePINEnrollmentChallengesForAccount :exec
DELETE FROM auth_challenges
WHERE account_id = sqlc.arg(account_id) AND kind = 'pin_enrollment';

-- name: DeleteAuthIdentityForAccount :execrows
DELETE FROM auth_identities
WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id);

-- name: BumpAccountVersionForAdministrativeReset :exec
UPDATE accounts SET version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: RecoverAccount :one
UPDATE accounts SET status = 'enabled', version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: IsAccountMaster :one
SELECT EXISTS (
    SELECT 1 FROM accounts a
    JOIN person_roles pr ON pr.person_id = a.person_id
    JOIN roles r ON r.id = pr.role_id
    WHERE a.id = sqlc.arg(account_id) AND r.system_key = 'master'
);

-- name: UpsertAuthChallenge :one
INSERT INTO auth_challenges (
    id, kind, account_id, auth_identity_id, code_digest, delivery_address,
    created_by_account_id, expires_at
) VALUES (
    sqlc.arg(id), sqlc.arg(kind), sqlc.arg(account_id), sqlc.narg(auth_identity_id),
    sqlc.arg(code_digest), sqlc.narg(delivery_address), sqlc.narg(created_by_account_id), sqlc.arg(expires_at)
)
ON CONFLICT (account_id, kind) DO UPDATE SET
    id = EXCLUDED.id, auth_identity_id = EXCLUDED.auth_identity_id,
    code_digest = EXCLUDED.code_digest, delivery_address = EXCLUDED.delivery_address,
    attempt_count = 0, created_by_account_id = EXCLUDED.created_by_account_id,
    expires_at = EXCLUDED.expires_at, used_at = NULL, cancelled_at = NULL,
    delivery_status = 'pending', delivery_attempted_at = NULL,
    delivery_failure_code = NULL, created_at = now()
RETURNING *;

-- name: SetAuthChallengeDelivery :exec
UPDATE auth_challenges
SET delivery_status = sqlc.arg(delivery_status), delivery_attempted_at = now(), delivery_failure_code = sqlc.narg(delivery_failure_code)
WHERE id = sqlc.arg(id) AND delivery_status = 'pending';

-- name: MarkInvitationProvisioning :exec
UPDATE accounts SET provisioning_source = 'invitation'
WHERE id = sqlc.arg(id) AND first_authenticated_at IS NULL AND provisioning_source = 'local';

-- name: DeleteTOTPForAccount :execrows
DELETE FROM mfa_totp_credentials WHERE account_id = sqlc.arg(account_id);

-- name: DeleteRecoveryCodesForAccount :execrows
DELETE FROM mfa_recovery_codes WHERE account_id = sqlc.arg(account_id);

-- name: DeletePasskeysForAccount :execrows
-- Sessions signed in with one of these passkeys are deleted with it.
DELETE FROM webauthn_credentials WHERE account_id = sqlc.arg(account_id);

-- name: DeletePendingLoginsForAccount :exec
DELETE FROM pending_logins WHERE account_id = sqlc.arg(account_id);

-- name: SetEmailCodeEnabled :execrows
UPDATE auth_identities SET email_code_enabled = sqlc.arg(enabled), updated_at = now()
WHERE id = sqlc.arg(id) AND kind = 'password' AND email_code_enabled IS DISTINCT FROM sqlc.arg(enabled);

-- name: DeleteEmailLoginChallengesForAccount :exec
DELETE FROM auth_challenges WHERE account_id = sqlc.arg(account_id) AND kind IN ('email_login', 'email_check_in');

-- name: DeletePasswordCredentialForIdentity :exec
-- Removes only the password of a login email identity that also signs in with an emailed code.
DELETE FROM password_credentials WHERE auth_identity_id = sqlc.arg(auth_identity_id);
