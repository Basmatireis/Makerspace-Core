-- name: FindLoginAccountByEmail :one
SELECT account_id
FROM auth_identities
WHERE kind = 'password' AND disabled_at IS NULL AND identifier_normalized = sqlc.arg(identifier_normalized)::text;

-- name: GetAccountForAuthentication :one
SELECT id, status, version
FROM accounts
WHERE id = sqlc.arg(id)
FOR UPDATE;

-- name: GetLoginByEmail :one
SELECT a.id AS account_id, a.person_id, a.status, a.version AS account_version,
       i.id AS auth_identity_id, i.identifier_display AS login_email,
       pc.password_hash, pc.reset_required, p.first_name, p.last_name
FROM auth_identities i JOIN accounts a ON a.id = i.account_id
JOIN people p ON p.id = a.person_id JOIN password_credentials pc ON pc.auth_identity_id = i.id
WHERE i.kind = 'password' AND i.disabled_at IS NULL AND i.identifier_normalized = sqlc.arg(identifier_normalized)::text;

-- name: OIDCIdentityUsable :one
SELECT EXISTS (
    SELECT 1 FROM auth_identities
    WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id)
      AND kind = 'oidc' AND disabled_at IS NULL
);

-- name: CreateSession :one
-- A session of the login email identity (password or emailed code): normal assurance, or strong_mfa when the login
-- also verified a second factor. restriction confines it to one purpose (an account without web.sign_in).
INSERT INTO sessions (id, account_id, auth_identity_id, token_digest, csrf_digest, auth_method,
  base_assurance, current_assurance, authenticated_assurance, mfa_setup_required, authenticated_at,
  idle_expires_at, absolute_expires_at, managed_device_id, session_policy_id, session_policy_version,
  idle_timeout_seconds, post_session_destination, restriction, device_label)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(auth_identity_id)::uuid, sqlc.arg(token_digest), sqlc.arg(csrf_digest), sqlc.arg(auth_method),
  sqlc.arg(assurance), sqlc.arg(assurance), sqlc.arg(assurance), sqlc.arg(mfa_setup_required), now(),
  sqlc.arg(idle_expires_at), sqlc.arg(absolute_expires_at), sqlc.narg(managed_device_id), sqlc.narg(session_policy_id),
  sqlc.arg(session_policy_version), sqlc.arg(idle_timeout_seconds), sqlc.arg(post_session_destination),
  sqlc.narg(restriction), sqlc.narg(device_label))
RETURNING id;

-- name: CreatePasskeySession :one
INSERT INTO sessions (id, account_id, webauthn_credential_id, token_digest, csrf_digest, auth_method,
  base_assurance, current_assurance, authenticated_assurance, authenticated_at,
  idle_expires_at, absolute_expires_at, managed_device_id, session_policy_id, session_policy_version,
  idle_timeout_seconds, post_session_destination, device_label)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(webauthn_credential_id)::uuid, sqlc.arg(token_digest), sqlc.arg(csrf_digest), 'passkey',
  'strong_mfa', 'strong_mfa', 'strong_mfa', now(),
  sqlc.arg(idle_expires_at), sqlc.arg(absolute_expires_at), sqlc.narg(managed_device_id), sqlc.narg(session_policy_id),
  sqlc.arg(session_policy_version), sqlc.arg(idle_timeout_seconds), sqlc.arg(post_session_destination), sqlc.narg(device_label))
RETURNING id;

-- name: CreateOIDCSession :one
INSERT INTO sessions (
    id, account_id, auth_identity_id, token_digest, csrf_digest, auth_method,
    base_assurance, current_assurance, authenticated_assurance, mfa_setup_required, authenticated_at,
    idle_expires_at, absolute_expires_at,
    managed_device_id, session_policy_id, session_policy_version, idle_timeout_seconds, post_session_destination,
    device_label
)
VALUES (
    sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(auth_identity_id)::uuid, sqlc.arg(token_digest),
    sqlc.arg(csrf_digest), 'oidc', sqlc.arg(assurance), sqlc.arg(assurance), sqlc.arg(assurance),
    sqlc.arg(mfa_setup_required), sqlc.arg(authenticated_at),
    sqlc.arg(idle_expires_at), sqlc.arg(absolute_expires_at), sqlc.narg(managed_device_id), sqlc.narg(session_policy_id),
    sqlc.arg(session_policy_version), sqlc.arg(idle_timeout_seconds), sqlc.arg(post_session_destination),
    sqlc.narg(device_label)
)
RETURNING *;

-- name: MarkAuthenticationSucceeded :exec
WITH touched_identity AS (
    UPDATE auth_identities
    SET last_used_at = now()
    WHERE auth_identities.id = sqlc.arg(auth_identity_id)
)
UPDATE accounts
SET first_authenticated_at = COALESCE(first_authenticated_at, now()), updated_at = updated_at
WHERE accounts.id = sqlc.arg(account_id);

-- name: GetSessionPrincipal :one
-- mfa_setup_required lifts as soon as the account has a second factor, even when it was enrolled in another session.
SELECT s.id AS session_id, s.account_id, s.csrf_digest,
	       s.idle_expires_at, s.absolute_expires_at, s.last_seen_at, s.managed_device_id,
	       s.session_policy_id, s.session_policy_version, s.idle_timeout_seconds, s.post_session_destination,
	       s.auth_method, s.base_assurance, s.current_assurance, s.authenticated_at, s.assurance_expires_at,
	       COALESCE(s.authenticated_assurance, s.current_assurance)::text AS authenticated_assurance,
	       (s.mfa_setup_required AND NOT EXISTS (
	           SELECT 1 FROM mfa_totp_credentials t WHERE t.account_id = s.account_id AND t.confirmed_at IS NOT NULL
	       ) AND NOT EXISTS (
	           SELECT 1 FROM webauthn_credentials w WHERE w.account_id = s.account_id
	       ))::boolean AS mfa_setup_required,
	       s.restriction, a.person_id, p.first_name, p.last_name
FROM sessions s JOIN accounts a ON a.id = s.account_id JOIN people p ON p.id = a.person_id
LEFT JOIN auth_identities i ON i.id = s.auth_identity_id
WHERE s.token_digest = sqlc.arg(token_digest) AND s.revoked_at IS NULL
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now() AND a.status = 'enabled'
  AND (s.webauthn_credential_id IS NOT NULL OR (i.id IS NOT NULL AND i.disabled_at IS NULL));

-- name: GetSessionPostDestinationByDigest :one
SELECT post_session_destination
FROM sessions
WHERE token_digest = sqlc.arg(token_digest);

-- name: TouchSession :one
UPDATE sessions SET last_seen_at = now(),
  idle_expires_at = LEAST(now() + make_interval(secs => idle_timeout_seconds), absolute_expires_at)
WHERE id = sqlc.arg(id) AND revoked_at IS NULL AND idle_expires_at > now() AND absolute_expires_at > now()
RETURNING idle_expires_at, absolute_expires_at, post_session_destination;

-- name: GetEffectiveSessionPolicy :one
SELECT p.*
FROM session_policies p
WHERE p.id = COALESCE(
  (SELECT md.session_policy_id FROM managed_devices md
   WHERE md.id = sqlc.narg(managed_device_id) AND md.revoked_at IS NULL
     AND (md.expires_at IS NULL OR md.expires_at > now())),
  (SELECT id FROM session_policies WHERE is_default LIMIT 1)
)
LIMIT 1;

-- name: RevokeSession :exec
UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revocation_reason = COALESCE(revocation_reason, sqlc.arg(reason))
WHERE id = sqlc.arg(id);

-- name: RevokeSessionsForAccount :exec
-- Browsers whose session had expired already keep showing push notifications; they end here too.
WITH ended_push AS (DELETE FROM push_subscriptions p WHERE p.account_id = sqlc.arg(account_id))
UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revocation_reason = COALESCE(revocation_reason, sqlc.arg(reason))
WHERE sessions.account_id = sqlc.arg(account_id) AND revoked_at IS NULL;

-- name: RevokeOtherSessionsForAccount :exec
WITH ended_push AS (
  DELETE FROM push_subscriptions p
  WHERE p.account_id = sqlc.arg(account_id) AND p.session_id IS DISTINCT FROM sqlc.arg(current_session_id)::uuid
)
UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revocation_reason = COALESCE(revocation_reason, sqlc.arg(reason))
WHERE sessions.account_id = sqlc.arg(account_id) AND sessions.id <> sqlc.arg(current_session_id) AND revoked_at IS NULL;

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE absolute_expires_at < sqlc.arg(before_time)
   OR idle_expires_at < sqlc.arg(before_time)
   OR (revoked_at IS NOT NULL AND revoked_at < sqlc.arg(before_time));

-- name: GetPasswordCredentialForAccount :one
SELECT pc.* FROM password_credentials pc JOIN auth_identities i ON i.id = pc.auth_identity_id
WHERE i.account_id = sqlc.arg(account_id) AND i.kind = 'password' AND i.disabled_at IS NULL;

-- name: UpsertPasswordCredential :exec
INSERT INTO password_credentials (auth_identity_id, password_hash, reset_required, changed_at)
VALUES (sqlc.arg(auth_identity_id), sqlc.arg(password_hash), false, now())
ON CONFLICT (auth_identity_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, reset_required = false, changed_at = now();

-- name: CreatePasswordResetToken :one
INSERT INTO password_reset_tokens (id, account_id, token_digest, created_by_account_id, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(token_digest), sqlc.narg(created_by_account_id), sqlc.arg(expires_at))
ON CONFLICT (account_id) DO UPDATE SET id = EXCLUDED.id, token_digest = EXCLUDED.token_digest,
    created_by_account_id = EXCLUDED.created_by_account_id, created_at = now(), expires_at = EXCLUDED.expires_at
RETURNING *;

-- name: GetPasswordResetByDigest :one
SELECT prt.*, i.id AS auth_identity_id
FROM password_reset_tokens prt JOIN auth_identities i ON i.account_id = prt.account_id AND i.kind = 'password'
WHERE prt.token_digest = sqlc.arg(token_digest) AND prt.expires_at > now()
FOR UPDATE OF prt;

-- name: FindPasswordResetAccountByDigest :one
SELECT account_id
FROM password_reset_tokens
WHERE token_digest = sqlc.arg(token_digest) AND expires_at > now();

-- name: DeletePasswordResetToken :exec
DELETE FROM password_reset_tokens WHERE id = sqlc.arg(id);

-- name: BumpAccountVersionAfterCredentialChange :exec
UPDATE accounts
SET version = version + 1, updated_at = now()
WHERE id = sqlc.arg(account_id);

-- name: DeleteExpiredPasswordResetTokens :execrows
DELETE FROM password_reset_tokens WHERE expires_at < sqlc.arg(before_time);

-- name: ConsumeAuthRateLimit :one
INSERT INTO auth_rate_limits (action, key_digest, window_started_at, attempt_count)
VALUES (sqlc.arg(action), sqlc.arg(key_digest), now(), 1)
ON CONFLICT (action, key_digest) DO UPDATE SET
    window_started_at = CASE WHEN auth_rate_limits.window_started_at < now() - interval '15 minutes' THEN now() ELSE auth_rate_limits.window_started_at END,
    attempt_count = CASE WHEN auth_rate_limits.window_started_at < now() - interval '15 minutes' THEN 1 ELSE auth_rate_limits.attempt_count + 1 END,
    blocked_until = CASE
        WHEN auth_rate_limits.blocked_until > now() THEN auth_rate_limits.blocked_until
        WHEN (CASE WHEN auth_rate_limits.window_started_at < now() - interval '15 minutes' THEN 1 ELSE auth_rate_limits.attempt_count + 1 END) > sqlc.arg(max_attempts)::integer
            THEN now() + interval '15 minutes'
        ELSE NULL
    END,
    updated_at = now()
RETURNING blocked_until IS NULL OR blocked_until <= now() AS allowed;

-- name: FindPasswordIdentityTarget :one
SELECT a.id AS account_id, a.status, i.id AS auth_identity_id, i.identifier_display AS delivery_address
FROM auth_identities i
JOIN accounts a ON a.id = i.account_id
WHERE i.kind = 'password' AND i.identifier_normalized = sqlc.arg(identifier_normalized)::text
  AND i.disabled_at IS NULL;

-- name: GetPasswordIdentityTargetForAccount :one
SELECT a.id AS account_id, a.status, i.id AS auth_identity_id,
       i.identifier_display AS delivery_address, i.verified_at, i.email_code_enabled
FROM auth_identities i
JOIN accounts a ON a.id = i.account_id
WHERE i.account_id = sqlc.arg(account_id) AND i.kind = 'password'
  AND i.disabled_at IS NULL;

-- name: UpsertAuthChallenge :one
INSERT INTO auth_challenges (
    id, kind, account_id, auth_identity_id, code_digest, delivery_address,
    created_by_account_id, expires_at, request_digest, request_device
) VALUES (
    sqlc.arg(id), sqlc.arg(kind), sqlc.arg(account_id), sqlc.narg(auth_identity_id),
    sqlc.arg(code_digest), sqlc.arg(delivery_address), sqlc.narg(created_by_account_id), sqlc.arg(expires_at),
    sqlc.narg(request_digest), sqlc.narg(request_device)
)
ON CONFLICT (account_id, kind) DO UPDATE SET
    id = EXCLUDED.id,
    auth_identity_id = EXCLUDED.auth_identity_id,
    code_digest = EXCLUDED.code_digest,
    delivery_address = EXCLUDED.delivery_address,
    attempt_count = 0,
    created_by_account_id = EXCLUDED.created_by_account_id,
    expires_at = EXCLUDED.expires_at,
    used_at = NULL,
    cancelled_at = NULL,
    delivery_status = 'pending',
    delivery_attempted_at = NULL,
    delivery_failure_code = NULL,
    request_digest = EXCLUDED.request_digest,
    request_device = EXCLUDED.request_device,
    approved_at = NULL,
    created_at = now()
RETURNING *;

-- name: SetAuthChallengeDelivery :exec
UPDATE auth_challenges
SET delivery_status = sqlc.arg(delivery_status), delivery_attempted_at = now(), delivery_failure_code = sqlc.narg(delivery_failure_code)
WHERE id = sqlc.arg(id) AND delivery_status = 'pending';

-- name: GetActiveAuthChallengeForUpdate :one
SELECT * FROM auth_challenges
WHERE account_id = sqlc.arg(account_id) AND kind = sqlc.arg(kind)
FOR UPDATE;

-- name: IncrementAuthChallengeFailure :exec
UPDATE auth_challenges SET attempt_count = LEAST(attempt_count + 1, 5)
WHERE id = sqlc.arg(id);

-- name: UseAuthChallenge :exec
UPDATE auth_challenges SET used_at = now()
WHERE id = sqlc.arg(id) AND used_at IS NULL AND cancelled_at IS NULL;

-- name: EnableInvitedAccount :exec
UPDATE accounts SET status = 'enabled', updated_at = now()
WHERE id = sqlc.arg(account_id) AND status = 'disabled' AND administratively_disabled_at IS NULL;

-- name: VerifyPasswordIdentity :exec
UPDATE auth_identities SET verified_at = COALESCE(verified_at, now()), updated_at = now()
WHERE id = sqlc.arg(id) AND kind = 'password';

-- name: DeleteExpiredAuthSecurityState :execrows
WITH deleted_challenges AS (
    DELETE FROM auth_challenges WHERE expires_at < sqlc.arg(before_time)::timestamptz RETURNING 1
), deleted_limits AS (
    DELETE FROM auth_rate_limits WHERE updated_at < sqlc.arg(before_time)::timestamptz - interval '1 day' RETURNING 1
), deleted_code_failures AS (
    DELETE FROM email_code_failures WHERE failed_at < sqlc.arg(before_time)::timestamptz - interval '1 day' RETURNING 1
)
SELECT count(*) FROM deleted_challenges;

-- name: UpsertKioskStaffPIN :exec
INSERT INTO kiosk_staff_pins (account_id, pin_digest, changed_at)
VALUES (sqlc.arg(account_id), sqlc.arg(pin_digest), now())
ON CONFLICT (account_id) DO UPDATE SET pin_digest = EXCLUDED.pin_digest, changed_at = now();

-- name: DeleteKioskStaffPIN :execrows
DELETE FROM kiosk_staff_pins WHERE account_id = sqlc.arg(account_id);

-- name: KioskStaffPINSet :one
SELECT EXISTS (SELECT 1 FROM kiosk_staff_pins WHERE account_id = sqlc.arg(account_id))::boolean;

-- name: DeletePasswordIdentity :exec
DELETE FROM auth_identities WHERE id = sqlc.arg(id) AND kind = 'password';

-- name: GetSessionForReauthentication :one
-- Locks the session row (FOR UPDATE OF s).
SELECT s.id, s.base_assurance, s.current_assurance, s.authenticated_at, s.assurance_expires_at,
       COALESCE(s.authenticated_assurance, s.current_assurance)::text AS authenticated_assurance,
       s.auth_method, s.mfa_setup_required
FROM sessions s LEFT JOIN auth_identities i ON i.id=s.auth_identity_id
WHERE s.id=sqlc.arg(session_id) AND s.account_id=sqlc.arg(account_id)
  AND s.revoked_at IS NULL AND s.idle_expires_at>now() AND s.absolute_expires_at>now()
  AND (s.webauthn_credential_id IS NOT NULL OR (i.id IS NOT NULL AND i.disabled_at IS NULL))
FOR UPDATE OF s;

-- name: GrantRecentAuthentication :exec
-- A proof weaker than the session's base never lowers the session's assurance; it only records what was proven
-- and when. The temporary raise expires back to the base assurance.
UPDATE sessions SET current_assurance=sqlc.arg(current_assurance), authenticated_at=sqlc.arg(authenticated_at),
    authenticated_assurance=sqlc.arg(proof_assurance), assurance_expires_at=sqlc.narg(expires_at)
WHERE id=sqlc.arg(id);

-- name: RaiseSessionToStrongMFA :exec
-- The session proved a second factor (enrollment, second-factor reauthentication): it is now equivalent to a
-- multi-factor login.
UPDATE sessions SET base_assurance='strong_mfa', current_assurance='strong_mfa', authenticated_assurance='strong_mfa',
    authenticated_at=sqlc.arg(authenticated_at), assurance_expires_at=NULL, mfa_setup_required=false
WHERE id=sqlc.arg(id);

-- name: GetAccountSecondFactorState :one
-- required: the account holds the master role or a role with a grant that needs strong_mfa.
SELECT
    EXISTS (
        SELECT 1 FROM accounts a
        JOIN person_roles pr ON pr.person_id = a.person_id
        JOIN roles r ON r.id = pr.role_id
        LEFT JOIN role_permission_grants g ON g.role_id = r.id
        WHERE a.id = sqlc.arg(account_id)::uuid AND (r.system_key = 'master' OR g.minimum_assurance = 'strong_mfa')
    )::boolean AS required,
    EXISTS (
        SELECT 1 FROM mfa_totp_credentials t WHERE t.account_id = sqlc.arg(account_id)::uuid AND t.confirmed_at IS NOT NULL
    )::boolean AS totp_enrolled,
    (SELECT count(*) FROM webauthn_credentials w WHERE w.account_id = sqlc.arg(account_id)::uuid)::bigint AS passkey_count,
    (SELECT count(*) FROM mfa_recovery_codes c WHERE c.account_id = sqlc.arg(account_id)::uuid AND c.used_at IS NULL)::bigint
        AS recovery_codes_remaining;

-- name: GetTOTPCredential :one
SELECT * FROM mfa_totp_credentials WHERE account_id = sqlc.arg(account_id);

-- name: GetTOTPCredentialForUpdate :one
SELECT * FROM mfa_totp_credentials WHERE account_id = sqlc.arg(account_id) FOR UPDATE;

-- name: ReplacePendingTOTPCredential :exec
-- Only an unconfirmed enrollment is replaced; a confirmed authenticator app stays until it is removed.
INSERT INTO mfa_totp_credentials (id, account_id, secret_ciphertext, created_at)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(secret_ciphertext), now())
ON CONFLICT (account_id) DO UPDATE SET id = EXCLUDED.id, secret_ciphertext = EXCLUDED.secret_ciphertext,
    created_at = now(), last_used_step = NULL, last_used_at = NULL
WHERE mfa_totp_credentials.confirmed_at IS NULL;

-- name: ConfirmTOTPCredential :exec
UPDATE mfa_totp_credentials SET confirmed_at = now(), last_used_step = sqlc.arg(step), last_used_at = now()
WHERE id = sqlc.arg(id) AND confirmed_at IS NULL;

-- name: RecordTOTPUse :exec
UPDATE mfa_totp_credentials SET last_used_step = sqlc.arg(step), last_used_at = now()
WHERE id = sqlc.arg(id) AND (last_used_step IS NULL OR last_used_step < sqlc.arg(step));

-- name: DeleteTOTPCredential :execrows
DELETE FROM mfa_totp_credentials WHERE account_id = sqlc.arg(account_id);

-- name: DeleteRecoveryCodes :exec
DELETE FROM mfa_recovery_codes WHERE account_id = sqlc.arg(account_id);

-- name: InsertRecoveryCode :exec
INSERT INTO mfa_recovery_codes (id, account_id, code_digest) VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(code_digest));

-- name: UseRecoveryCode :execrows
UPDATE mfa_recovery_codes SET used_at = now()
WHERE account_id = sqlc.arg(account_id) AND code_digest = sqlc.arg(code_digest) AND used_at IS NULL;

-- name: ListWebAuthnCredentials :many
SELECT * FROM webauthn_credentials WHERE account_id = sqlc.arg(account_id) ORDER BY created_at, id;

-- name: GetWebAuthnCredentialByCredentialID :one
SELECT * FROM webauthn_credentials WHERE credential_id = sqlc.arg(credential_id);

-- name: InsertWebAuthnCredential :one
INSERT INTO webauthn_credentials (id, account_id, credential_id, credential, name)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(credential_id), sqlc.arg(credential)::text::jsonb, sqlc.arg(name))
RETURNING *;

-- name: UpdateWebAuthnCredentialUse :exec
UPDATE webauthn_credentials SET credential = sqlc.arg(credential)::text::jsonb, last_used_at = now() WHERE id = sqlc.arg(id);

-- name: RenameWebAuthnCredential :one
UPDATE webauthn_credentials SET name = sqlc.arg(name)
WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id)
RETURNING *;

-- name: DeleteWebAuthnCredential :execrows
DELETE FROM webauthn_credentials WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id);

-- name: CountSecondFactors :one
SELECT ((SELECT count(*) FROM mfa_totp_credentials t WHERE t.account_id = sqlc.arg(account_id)::uuid AND t.confirmed_at IS NOT NULL)
      + (SELECT count(*) FROM webauthn_credentials w WHERE w.account_id = sqlc.arg(account_id)::uuid))::bigint AS total;

-- name: CreatePendingLogin :exec
INSERT INTO pending_logins (id, token_digest, account_id, auth_identity_id, managed_device_id, expires_at, auth_method,
  restriction)
VALUES (sqlc.arg(id), sqlc.arg(token_digest), sqlc.arg(account_id), sqlc.arg(auth_identity_id), sqlc.narg(managed_device_id),
  sqlc.arg(expires_at), sqlc.arg(auth_method), sqlc.narg(restriction));

-- name: GetPendingLoginForUpdate :one
SELECT * FROM pending_logins WHERE token_digest = sqlc.arg(token_digest) AND expires_at > now() FOR UPDATE;

-- name: GetPendingLogin :one
SELECT * FROM pending_logins WHERE token_digest = sqlc.arg(token_digest) AND expires_at > now();

-- name: RecordPendingLoginFailure :one
UPDATE pending_logins SET failed_attempts = failed_attempts + 1 WHERE id = sqlc.arg(id) RETURNING failed_attempts;

-- name: DeletePendingLogin :exec
DELETE FROM pending_logins WHERE id = sqlc.arg(id);

-- name: DeletePendingLoginsForAccount :exec
DELETE FROM pending_logins WHERE account_id = sqlc.arg(account_id);

-- name: DeleteExpiredPendingLogins :execrows
DELETE FROM pending_logins WHERE expires_at < sqlc.arg(before_time);

-- name: SecondFactorThrottleBlocked :one
SELECT EXISTS (
    SELECT 1 FROM second_factor_throttles WHERE account_id = sqlc.arg(account_id) AND blocked_until > now()
);

-- name: RecordSecondFactorFailure :exec
-- Same back-off as the PIN throttle: one second, then doubling up to five minutes; a quiet quarter hour resets it.
INSERT INTO second_factor_throttles (account_id, failure_count, blocked_until)
VALUES (sqlc.arg(account_id), 1, now() + interval '1 second')
ON CONFLICT (account_id) DO UPDATE SET
    failure_count = CASE
        WHEN second_factor_throttles.updated_at < now() - interval '15 minutes' THEN 1
        ELSE LEAST(second_factor_throttles.failure_count + 1, 20)
    END,
    blocked_until = now() + CASE
        WHEN second_factor_throttles.updated_at < now() - interval '15 minutes' THEN interval '1 second'
        ELSE make_interval(secs => LEAST(300, power(2, LEAST(second_factor_throttles.failure_count, 8))::integer))
    END,
    updated_at = now();

-- name: ClearSecondFactorThrottle :exec
DELETE FROM second_factor_throttles WHERE account_id = sqlc.arg(account_id);

-- name: InsertWebAuthnChallenge :exec
INSERT INTO webauthn_challenges (id, challenge_digest, purpose, account_id, session_id, pending_login_id, session_data, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(challenge_digest), sqlc.arg(purpose), sqlc.narg(account_id), sqlc.narg(session_id),
        sqlc.narg(pending_login_id), sqlc.arg(session_data)::text::jsonb, sqlc.arg(expires_at));

-- name: DeleteWebAuthnChallengesForSession :exec
DELETE FROM webauthn_challenges WHERE session_id = sqlc.arg(session_id) AND purpose = sqlc.arg(purpose);

-- name: DeleteWebAuthnChallengesForPendingLogin :exec
DELETE FROM webauthn_challenges WHERE pending_login_id = sqlc.arg(pending_login_id);

-- name: ConsumeWebAuthnChallenge :one
-- Single use: the row is deleted whether or not the assertion then verifies.
DELETE FROM webauthn_challenges
WHERE challenge_digest = sqlc.arg(challenge_digest) AND purpose = sqlc.arg(purpose)
RETURNING *;

-- name: DeleteExpiredWebAuthnChallenges :execrows
DELETE FROM webauthn_challenges WHERE expires_at < sqlc.arg(before_time);

-- name: GetAccountWebAuthnUser :one
SELECT a.id, a.status, COALESCE(i.identifier_display, '')::text AS login_email, p.first_name, p.last_name
FROM accounts a JOIN people p ON p.id = a.person_id
LEFT JOIN auth_identities i ON i.account_id = a.id AND i.kind = 'password'
WHERE a.id = sqlc.arg(account_id);


-- name: FindEmailCodeTarget :one
-- The login email identity behind an address, whether or not it signs in with an emailed code. A password that must
-- be reset blocks the emailed code as it blocks the password.
SELECT a.id AS account_id, a.person_id, a.status, i.id AS auth_identity_id, i.identifier_display AS delivery_address,
       i.email_code_enabled, COALESCE(pc.reset_required, false)::boolean AS reset_required
FROM auth_identities i
JOIN accounts a ON a.id = i.account_id
LEFT JOIN password_credentials pc ON pc.auth_identity_id = i.id
WHERE i.kind = 'password' AND i.disabled_at IS NULL AND i.identifier_normalized = sqlc.arg(identifier_normalized)::text;

-- name: GetEmailCodeTargetForAccount :one
-- The login email identity of an account, for an administrator who sends it a sign-in code.
SELECT a.id AS account_id, a.status, i.id AS auth_identity_id, i.identifier_normalized, i.identifier_display AS delivery_address,
       i.email_code_enabled, COALESCE(pc.reset_required, false)::boolean AS reset_required
FROM auth_identities i
JOIN accounts a ON a.id = i.account_id
LEFT JOIN password_credentials pc ON pc.auth_identity_id = i.id
WHERE i.account_id = sqlc.arg(account_id) AND i.kind = 'password' AND i.disabled_at IS NULL;

-- name: IsAccountMaster :one
SELECT EXISTS (
    SELECT 1 FROM accounts a
    JOIN person_roles pr ON pr.person_id = a.person_id
    JOIN roles r ON r.id = pr.role_id
    WHERE a.id = sqlc.arg(account_id) AND r.system_key = 'master'
);

-- name: ConsumeEmailCodeChallenge :execrows
-- Uses an emailed sign-in code once; zero rows means it was used, replaced, exhausted or expired meanwhile.
UPDATE auth_challenges SET used_at = now()
WHERE id = sqlc.arg(id) AND kind IN ('email_login', 'email_check_in', 'website_link') AND used_at IS NULL AND cancelled_at IS NULL
  AND attempt_count < 5 AND expires_at > now();

-- name: SetEmailCodeEnabled :execrows
UPDATE auth_identities SET email_code_enabled = sqlc.arg(enabled), updated_at = now()
WHERE id = sqlc.arg(id) AND kind = 'password' AND email_code_enabled IS DISTINCT FROM sqlc.arg(enabled);

-- name: DeleteEmailLoginChallengesForAccount :exec
DELETE FROM auth_challenges WHERE account_id = sqlc.arg(account_id) AND kind IN ('email_login', 'email_check_in', 'website_link');

-- name: GetSignInLinkAccount :one
SELECT account_id FROM auth_challenges WHERE id = sqlc.arg(id) AND kind = sqlc.arg(kind);

-- name: GetApprovedSignInLink :one
SELECT id FROM auth_challenges
WHERE request_digest = sqlc.arg(request_digest)::bytea AND kind = sqlc.arg(kind) AND approved_at IS NOT NULL;

-- name: ApproveSignInLink :execrows
-- Zero rows means the link was approved before or no browser waits for it.
UPDATE auth_challenges SET approved_at = now()
WHERE id = sqlc.arg(id) AND request_digest IS NOT NULL AND approved_at IS NULL;

-- name: RevokeWebsiteSessions :exec
UPDATE sessions SET revoked_at = now(), revocation_reason = sqlc.arg(reason)
WHERE restriction = 'website' AND revoked_at IS NULL;

-- name: DeleteWebsiteLinks :exec
DELETE FROM auth_challenges WHERE kind = 'website_link';

-- name: RecordEmailCodeFailure :exec
INSERT INTO email_code_failures (id, account_id) VALUES (sqlc.arg(id), sqlc.arg(account_id));

-- name: CountEmailCodeFailures :one
SELECT count(*)::bigint AS failures FROM email_code_failures
WHERE account_id = sqlc.arg(account_id) AND failed_at > sqlc.arg(since)::timestamptz;

-- name: DeletePasswordCredential :exec
-- Removes only the password of a login email identity that also signs in with an emailed code.
DELETE FROM password_credentials WHERE auth_identity_id = sqlc.arg(auth_identity_id);

-- name: GetRememberedDays :one
SELECT remembered_days FROM session_policies WHERE is_default LIMIT 1;

-- name: RememberSession :one
-- Keeps the caller's own session on this device for longer. Never a shared device or a restricted session.
UPDATE sessions SET remembered = true, idle_timeout_seconds = sqlc.arg(idle_timeout_seconds),
  absolute_expires_at = sqlc.arg(absolute_expires_at),
  idle_expires_at = LEAST(now() + make_interval(secs => sqlc.arg(idle_timeout_seconds)::integer), sqlc.arg(absolute_expires_at)),
  last_seen_at = now()
WHERE id = sqlc.arg(id) AND revoked_at IS NULL AND managed_device_id IS NULL AND restriction IS NULL
RETURNING idle_expires_at, absolute_expires_at, post_session_destination;

-- name: ListOwnDevices :many
-- The browsers an account is signed in with in the app, and those that only still show its push notifications because
-- their session expired. The website's sessions are not listed.
SELECT s.id, true AS signed_in, s.device_label, md.name AS managed_device_name, s.created_at, s.last_seen_at,
  s.remembered, EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.session_id = s.id) AS push
FROM sessions s LEFT JOIN managed_devices md ON md.id = s.managed_device_id
WHERE s.account_id = sqlc.arg(account_id) AND s.revoked_at IS NULL AND s.restriction IS NULL
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
UNION ALL
SELECT p.id, false, p.device_label, NULL, p.created_at, p.last_seen_at, false, true
FROM push_subscriptions p LEFT JOIN sessions s ON s.id = p.session_id AND s.revoked_at IS NULL
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
WHERE p.account_id = sqlc.arg(account_id) AND s.id IS NULL
ORDER BY last_seen_at DESC, id;

-- name: RevokeOwnSession :execrows
UPDATE sessions SET revoked_at = now(), revocation_reason = 'device_removed'
WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id) AND restriction IS NULL AND revoked_at IS NULL;

-- name: DeleteOwnPushSubscription :execrows
DELETE FROM push_subscriptions WHERE id = sqlc.arg(id) AND account_id = sqlc.arg(account_id);

-- name: ContinueDevice :one
-- The session that replaces another one in the same browser takes over its push notifications and how long it lasts.
WITH moved_push AS (
  UPDATE push_subscriptions p SET session_id = sqlc.arg(new_session_id)::uuid
  WHERE p.session_id = sqlc.arg(old_session_id)::uuid
)
UPDATE sessions n SET remembered = o.remembered,
  idle_timeout_seconds = CASE WHEN o.remembered THEN o.idle_timeout_seconds ELSE n.idle_timeout_seconds END,
  absolute_expires_at = CASE WHEN o.remembered THEN o.absolute_expires_at ELSE n.absolute_expires_at END,
  idle_expires_at = CASE WHEN o.remembered THEN o.idle_expires_at ELSE n.idle_expires_at END
FROM sessions o
WHERE n.id = sqlc.arg(new_session_id) AND o.id = sqlc.arg(old_session_id)
RETURNING n.idle_expires_at, n.absolute_expires_at;
