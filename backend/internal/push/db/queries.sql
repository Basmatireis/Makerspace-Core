-- name: GetPushKeys :one
SELECT public_key, private_key_ciphertext FROM push_keys;

-- name: InsertPushKeys :exec
-- The first caller wins; everybody reads the stored pair afterwards.
INSERT INTO push_keys (public_key, private_key_ciphertext) VALUES (sqlc.arg(public_key), sqlc.arg(private_key_ciphertext))
ON CONFLICT DO NOTHING;

-- name: UpsertSubscription :one
-- A browser belongs to whoever turned push on in it last: the row of another account is taken over.
INSERT INTO push_subscriptions (id, account_id, session_id, endpoint, p256dh, auth_secret, device_label)
VALUES (sqlc.arg(id), sqlc.arg(account_id), sqlc.arg(session_id)::uuid, sqlc.arg(endpoint), sqlc.arg(p256dh),
    sqlc.arg(auth_secret), sqlc.narg(device_label))
ON CONFLICT (endpoint) DO UPDATE SET account_id = EXCLUDED.account_id, session_id = EXCLUDED.session_id,
    p256dh = EXCLUDED.p256dh, auth_secret = EXCLUDED.auth_secret, device_label = EXCLUDED.device_label,
    created_at = CASE WHEN push_subscriptions.account_id = EXCLUDED.account_id
        THEN push_subscriptions.created_at ELSE now() END,
    last_seen_at = now()
RETURNING id;

-- name: DeleteOutboxOfSubscription :exec
DELETE FROM push_outbox WHERE subscription_id = sqlc.arg(subscription_id);

-- name: DeleteOldestSubscriptions :exec
-- Keeps the most recently used subscriptions of an account.
DELETE FROM push_subscriptions WHERE push_subscriptions.id IN (
    SELECT o.id FROM push_subscriptions o WHERE o.account_id = sqlc.arg(account_id)
    ORDER BY o.last_seen_at DESC, o.id DESC OFFSET sqlc.arg(keep)::integer
);

-- name: ReplaceSessionSubscriptions :exec
-- One session is one browser: an endpoint the browser replaced is gone.
DELETE FROM push_subscriptions WHERE session_id = sqlc.arg(session_id)::uuid AND endpoint <> sqlc.arg(endpoint);

-- name: LockSession :one
-- Holds off a revocation until the subscription is tied to the session, so that it ends together with it.
SELECT id FROM sessions WHERE id = sqlc.arg(id) AND revoked_at IS NULL FOR SHARE;

-- name: BindSubscription :execrows
UPDATE push_subscriptions SET session_id = sqlc.arg(session_id)::uuid, last_seen_at = now(),
    device_label = COALESCE(sqlc.narg(device_label), device_label)
WHERE endpoint = sqlc.arg(endpoint) AND account_id = sqlc.arg(account_id);

-- name: DeleteSubscriptionByEndpoint :execrows
DELETE FROM push_subscriptions WHERE endpoint = sqlc.arg(endpoint);

-- name: DeleteOwnSubscriptionByEndpoint :execrows
DELETE FROM push_subscriptions WHERE endpoint = sqlc.arg(endpoint) AND account_id = sqlc.arg(account_id);

-- name: DeleteSubscription :exec
DELETE FROM push_subscriptions WHERE id = sqlc.arg(id);

-- name: InsertOutbox :exec
INSERT INTO push_outbox (id, subscription_id, title, body, link, next_attempt_at, created_at)
VALUES (sqlc.arg(id), sqlc.arg(subscription_id), sqlc.arg(title), sqlc.arg(body), sqlc.narg(link), sqlc.arg(now), sqlc.arg(now));

-- name: HasDueOutbox :one
SELECT EXISTS (SELECT 1 FROM push_outbox WHERE next_attempt_at <= sqlc.arg(now))::boolean;

-- name: DeleteOutboxCreatedBefore :execrows
DELETE FROM push_outbox WHERE created_at < sqlc.arg(before_time);

-- name: ClaimDueOutbox :many
-- Takes due messages with everything needed to send them. notification_id is the in-app notification of the same
-- firing (the zero ID without one), so that opening the push message marks it read. An account that was disabled gets nothing.
WITH due AS (
    SELECT o.id FROM push_outbox o
    JOIN push_subscriptions s ON s.id = o.subscription_id
    JOIN accounts a ON a.id = s.account_id AND a.status = 'enabled'
    WHERE o.next_attempt_at <= sqlc.arg(now)
    ORDER BY o.next_attempt_at, o.id
    LIMIT sqlc.arg(batch_limit)
    FOR UPDATE OF o SKIP LOCKED
), claimed AS (
    UPDATE push_outbox o SET attempts = o.attempts + 1, next_attempt_at = sqlc.arg(lease_until)
    FROM due WHERE o.id = due.id
    RETURNING o.*
)
SELECT c.id, c.subscription_id, c.title, c.body, c.link, c.attempts, s.endpoint, s.p256dh, s.auth_secret,
    COALESCE(n.id, '00000000-0000-0000-0000-000000000000')::uuid AS notification_id
FROM claimed c
JOIN push_subscriptions s ON s.id = c.subscription_id
LEFT JOIN LATERAL (
    SELECT i.id FROM inbox_notifications i JOIN inbox_recipients r ON r.notification_id = i.id
    WHERE i.firing_id = c.firing_id AND r.account_id = s.account_id
    ORDER BY i.created_at DESC LIMIT 1
) n ON true;

-- name: DeleteOutbox :exec
DELETE FROM push_outbox WHERE id = sqlc.arg(id);

-- name: DeferOutbox :exec
UPDATE push_outbox SET next_attempt_at = sqlc.arg(next_attempt_at) WHERE id = sqlc.arg(id);

-- name: DeleteSubscriptionsUnusedSince :execrows
DELETE FROM push_subscriptions WHERE last_seen_at < sqlc.arg(cutoff);
