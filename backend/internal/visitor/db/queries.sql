-- name: GetConfiguration :one
SELECT * FROM visitor_enrollment_configuration WHERE singleton=true;

-- name: GetConfigurationForUpdate :one
SELECT * FROM visitor_enrollment_configuration WHERE singleton=true FOR UPDATE;

-- name: UpdateConfiguration :one
UPDATE visitor_enrollment_configuration
SET enabled=sqlc.arg(enabled), version=version+1,
    updated_by_account_id=sqlc.arg(updated_by_account_id), updated_at=now()
WHERE singleton=true AND version=sqlc.arg(expected_version)
RETURNING *;

-- name: ListAllowedDeviceTypes :many
SELECT device_type_id FROM visitor_enrollment_device_types ORDER BY device_type_id;

-- name: ClearAllowedDeviceTypes :exec
DELETE FROM visitor_enrollment_device_types;

-- name: AddAllowedDeviceType :exec
INSERT INTO visitor_enrollment_device_types (device_type_id) VALUES (sqlc.arg(device_type_id));

-- name: DeviceTypeExists :one
SELECT EXISTS (SELECT 1 FROM device_types WHERE id=sqlc.arg(id));

-- name: GetVisitorRole :one
-- Every new person holds the Visitor membership role (assigned by a trigger on people).
SELECT * FROM roles WHERE system_key='visitor';

-- name: GetRolePermissionGrants :many
SELECT g.id, g.permission_id, g.scope, g.minimum_assurance, g.reauth_within_minutes, gdt.device_type_id
FROM role_permission_grants g
LEFT JOIN role_permission_grant_device_types gdt ON gdt.grant_id=g.id
WHERE g.role_id=sqlc.arg(role_id)
ORDER BY g.id, gdt.device_type_id;

-- name: IsDeviceTypeAllowed :one
SELECT c.enabled
       AND md.revoked_at IS NULL AND (md.expires_at IS NULL OR md.expires_at > now())
       AND EXISTS (SELECT 1 FROM visitor_enrollment_device_types t WHERE t.device_type_id=md.device_type_id)
FROM visitor_enrollment_configuration c
JOIN managed_devices md ON md.id=sqlc.arg(managed_device_id)
WHERE c.singleton=true;

-- name: GetEnrollmentContext :one
-- Only a context whose registration code was confirmed is usable; a prepared one has tokens nobody holds anyway.
SELECT ec.* FROM visitor_enrollment_contexts ec
JOIN managed_devices md ON md.id=ec.managed_device_id
JOIN visitor_enrollment_configuration c ON c.singleton=true
WHERE ec.token_digest=sqlc.arg(token_digest) AND ec.used_at IS NULL AND ec.expires_at > now()
  AND ec.email_verified_at IS NOT NULL
  AND c.enabled
  AND md.revoked_at IS NULL AND (md.expires_at IS NULL OR md.expires_at > now())
  AND EXISTS (SELECT 1 FROM visitor_enrollment_device_types t WHERE t.device_type_id=md.device_type_id);

-- name: GetEnrollmentContextForUpdate :one
SELECT ec.* FROM visitor_enrollment_contexts ec
JOIN managed_devices md ON md.id=ec.managed_device_id
JOIN visitor_enrollment_configuration c ON c.singleton=true
WHERE ec.id=sqlc.arg(id) AND ec.used_at IS NULL AND ec.expires_at > now()
  AND c.enabled
  AND md.revoked_at IS NULL AND (md.expires_at IS NULL OR md.expires_at > now())
  AND EXISTS (SELECT 1 FROM visitor_enrollment_device_types t WHERE t.device_type_id=md.device_type_id)
FOR UPDATE OF ec;

-- name: ConsumeEnrollmentContext :execrows
-- The verified address now lives on the account; the used context keeps no copy of it.
UPDATE visitor_enrollment_contexts
SET used_at=now(), email_display=NULL, email_normalized=NULL, email_code_digest=NULL, email_code_expires_at=NULL,
    email_verified_at=NULL
WHERE id=sqlc.arg(id) AND used_at IS NULL;

-- name: GetPinnedLabRulesVersion :one
SELECT v.* FROM laborordnung_versions v
JOIN visitor_enrollment_contexts ec ON ec.lab_rules_version_id=v.id
WHERE ec.id=sqlc.arg(context_id);

-- name: CreateVisitorPerson :one
INSERT INTO people (id, first_name, last_name, email, profile_image_file_id, profile_image_source, member_since)
VALUES (sqlc.arg(id), sqlc.arg(first_name), sqlc.arg(last_name), sqlc.narg(email), sqlc.narg(profile_image_file_id), CASE WHEN sqlc.narg(profile_image_file_id)::uuid IS NULL THEN NULL ELSE 'terminal_capture' END, sqlc.arg(member_since))
RETURNING *;

-- name: CreateVisitorAccount :one
INSERT INTO accounts (id, person_id, status, provisioning_source)
VALUES (sqlc.arg(id), sqlc.arg(person_id), sqlc.arg(status), 'visitor')
RETURNING *;

-- name: DeleteExpiredEnrollmentContexts :execrows
DELETE FROM visitor_enrollment_contexts WHERE expires_at < sqlc.arg(before_time);

-- name: LoginEmailTaken :one
SELECT EXISTS (
    SELECT 1 FROM auth_identities WHERE kind = 'password' AND identifier_normalized = sqlc.arg(identifier_normalized)::text
)::boolean AS taken;

-- name: ClearEnrollmentEmailCode :exec
-- Withdraws a code whose mail could not be delivered, unless a newer code replaced it meanwhile.
UPDATE visitor_enrollment_contexts SET email_code_digest=NULL, email_code_expires_at=NULL
WHERE id=sqlc.arg(id) AND email_code_digest=sqlc.arg(email_code_digest);

-- name: RecordEnrollmentEmailCodeFailure :exec
UPDATE visitor_enrollment_contexts SET email_code_attempts=LEAST(email_code_attempts+1, 5) WHERE id=sqlc.arg(id);

-- name: EnableVisitorEmailCode :execrows
UPDATE auth_identities SET email_code_enabled=true, updated_at=now()
WHERE account_id=sqlc.arg(account_id) AND kind='password';

-- name: LockRegistrationAddress :exec
-- Serializes preparing registrations for one address at one kiosk, so there is at most one pending context per pair.
SELECT pg_advisory_xact_lock(hashtextextended('visitor_registration:' || sqlc.arg(managed_device_id)::text || ':' || sqlc.arg(email_normalized)::text, 0));

-- name: GetPendingRegistrationForUpdate :one
-- The prepared, not yet confirmed registration of an address at a kiosk that still takes visitor registrations.
SELECT ec.* FROM visitor_enrollment_contexts ec
JOIN managed_devices md ON md.id=ec.managed_device_id
JOIN visitor_enrollment_configuration c ON c.singleton=true
WHERE ec.managed_device_id=sqlc.arg(managed_device_id) AND ec.email_normalized=sqlc.arg(email_normalized)::text
  AND ec.email_verified_at IS NULL AND ec.used_at IS NULL AND ec.expires_at > now()
  AND c.enabled
  AND md.revoked_at IS NULL AND (md.expires_at IS NULL OR md.expires_at > now())
  AND EXISTS (SELECT 1 FROM visitor_enrollment_device_types t WHERE t.device_type_id=md.device_type_id)
ORDER BY ec.created_at DESC, ec.id DESC
LIMIT 1
FOR UPDATE OF ec;

-- name: CreatePreparedRegistration :exec
-- The token and CSRF digests are of random values nobody holds: the context becomes usable only when the code is
-- confirmed, which replaces both.
INSERT INTO visitor_enrollment_contexts (
    id, managed_device_id, token_digest, csrf_digest, expires_at, email_display, email_normalized, email_code_digest,
    email_code_expires_at, email_codes_sent
) VALUES (
    sqlc.arg(id), sqlc.arg(managed_device_id), sqlc.arg(token_digest), sqlc.arg(csrf_digest), sqlc.arg(expires_at),
    sqlc.arg(email_display), sqlc.arg(email_normalized), sqlc.arg(email_code_digest), sqlc.arg(email_code_expires_at), 1
);

-- name: ReplaceRegistrationCode :exec
-- A new code replaces the previous one and its wrong attempts; the context lives at least as long as the new code.
UPDATE visitor_enrollment_contexts
SET email_display=sqlc.arg(email_display), email_code_digest=sqlc.arg(email_code_digest),
    email_code_expires_at=sqlc.arg(email_code_expires_at), email_code_attempts=0,
    email_codes_sent=email_codes_sent+1, expires_at=GREATEST(expires_at, sqlc.arg(email_code_expires_at))
WHERE id=sqlc.arg(id) AND email_verified_at IS NULL AND used_at IS NULL;

-- name: StartRegistration :execrows
-- Confirms the address, retires the code, hands out fresh context and CSRF tokens and pins the Lab Rules version in
-- effect now, the one the kiosk will show.
UPDATE visitor_enrollment_contexts
SET email_verified_at=now(), email_code_digest=NULL, email_code_expires_at=NULL,
    token_digest=sqlc.arg(token_digest), csrf_digest=sqlc.arg(csrf_digest), expires_at=sqlc.arg(expires_at),
    lab_rules_version_id=(
        SELECT v.id FROM laborordnung_versions v WHERE v.status='published' AND v.effective_at <= now()
        ORDER BY v.effective_at DESC, v.id DESC LIMIT 1
    )
WHERE visitor_enrollment_contexts.id=sqlc.arg(id) AND email_verified_at IS NULL AND used_at IS NULL;

-- name: RegistrationCodeFailures :one
-- Wrong registration codes for one address (keyed by digest) within the rolling day that started with the first one.
SELECT COALESCE((
    SELECT attempt_count FROM auth_rate_limits
    WHERE action=sqlc.arg(action) AND key_digest=sqlc.arg(key_digest) AND window_started_at > now() - interval '24 hours'
), 0)::integer AS failures;

-- name: RecordRegistrationCodeFailure :exec
INSERT INTO auth_rate_limits (action, key_digest, window_started_at, attempt_count)
VALUES (sqlc.arg(action), sqlc.arg(key_digest), now(), 1)
ON CONFLICT (action, key_digest) DO UPDATE SET
    window_started_at = CASE WHEN auth_rate_limits.window_started_at <= now() - interval '24 hours' THEN now() ELSE auth_rate_limits.window_started_at END,
    attempt_count = CASE WHEN auth_rate_limits.window_started_at <= now() - interval '24 hours' THEN 1 ELSE auth_rate_limits.attempt_count + 1 END,
    updated_at = now();
