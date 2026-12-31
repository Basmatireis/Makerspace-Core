-- name: InsertMessage :exec
INSERT INTO inbox_notifications (
    id, kind, title, body, link, created_at, expires_at, appearance, level, allow_later,
    button_kind
) VALUES (
    sqlc.arg(id), 'message', sqlc.arg(title), sqlc.arg(body), sqlc.narg(link),
    sqlc.arg(created_at), sqlc.arg(expires_at), sqlc.arg(appearance), sqlc.arg(level), sqlc.arg(allow_later),
    CASE sqlc.arg(appearance) WHEN 'dialog' THEN 'ok' ELSE 'none' END
);

-- name: UpdateMessage :exec
UPDATE inbox_notifications
SET title = sqlc.arg(title), body = sqlc.arg(body), link = sqlc.narg(link), appearance = sqlc.arg(appearance),
    level = sqlc.arg(level), allow_later = sqlc.arg(allow_later),
    button_kind = CASE sqlc.arg(appearance) WHEN 'dialog' THEN 'ok' ELSE 'none' END,
    -- Never longer than a message is kept, and never before it was written.
    expires_at = GREATEST(created_at + interval '1 microsecond', LEAST(sqlc.arg(expires_at)::timestamptz, created_at + interval '90 days'))
WHERE id = sqlc.arg(id) AND kind = 'message';

-- name: DeleteMessage :exec
DELETE FROM inbox_notifications WHERE id = sqlc.arg(id) AND kind = 'message';

-- name: DeleteOtherRecipients :exec
DELETE FROM inbox_recipients
WHERE notification_id = sqlc.arg(notification_id) AND account_id <> ALL(sqlc.arg(account_ids)::text[]::uuid[]);

-- name: InsertRecipients :execrows
INSERT INTO inbox_recipients (notification_id, account_id)
SELECT sqlc.arg(notification_id)::uuid, account_id FROM unnest(sqlc.arg(account_ids)::text[]::uuid[]) AS account_id
ON CONFLICT DO NOTHING;

-- name: ListEnabledAccountIDsByRoles :many
-- Active accounts of people who currently hold at least one of the roles.
SELECT DISTINCT a.id
FROM accounts a
JOIN person_roles pr ON pr.person_id = a.person_id
WHERE a.status = 'enabled' AND pr.role_id = ANY(sqlc.arg(role_ids)::text[]::uuid[])
ORDER BY a.id;

-- name: ListEnabledAccountIDsWithPermission :many
-- Active accounts holding a permission through a role; master holds every registered permission.
SELECT DISTINCT a.id
FROM accounts a
JOIN person_roles pr ON pr.person_id = a.person_id
JOIN roles r ON r.id = pr.role_id
WHERE a.status = 'enabled'
  AND a.id <> ALL(sqlc.arg(excluded_account_ids)::text[]::uuid[])
  AND (
      r.system_key = 'master'
      OR EXISTS (
          SELECT 1 FROM role_permission_grants g
          WHERE g.role_id = r.id AND g.permission_id = sqlc.arg(permission_id)::text
      )
  )
ORDER BY a.id;

-- name: ListEnabledAccountIDsOfPerson :many
SELECT id FROM accounts WHERE person_id = sqlc.arg(person_id) AND status = 'enabled' ORDER BY id;

-- name: ListOwnNotifications :many
SELECT n.id, n.kind, n.level, n.title, n.body, n.link, n.created_at, rc.read_at
FROM inbox_recipients rc
JOIN inbox_notifications n ON n.id = rc.notification_id
WHERE rc.account_id = sqlc.arg(account_id) AND n.expires_at > sqlc.arg(now)
ORDER BY n.created_at DESC, n.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountOwnNotifications :one
SELECT count(*)
FROM inbox_recipients rc
JOIN inbox_notifications n ON n.id = rc.notification_id
WHERE rc.account_id = sqlc.arg(account_id) AND n.expires_at > sqlc.arg(now);

-- name: CountOwnUnreadNotifications :one
SELECT count(*)
FROM inbox_recipients rc
JOIN inbox_notifications n ON n.id = rc.notification_id
WHERE rc.account_id = sqlc.arg(account_id) AND rc.read_at IS NULL AND n.expires_at > sqlc.arg(now);

-- name: MarkOwnNotificationRead :execrows
-- Idempotent: an already read notification keeps its first read time but still counts as found.
UPDATE inbox_recipients
SET read_at = COALESCE(read_at, sqlc.arg(now))
WHERE notification_id = sqlc.arg(notification_id) AND account_id = sqlc.arg(account_id);

-- name: MarkAllOwnNotificationsRead :execrows
UPDATE inbox_recipients
SET read_at = sqlc.arg(now)
WHERE account_id = sqlc.arg(account_id) AND read_at IS NULL;

-- name: DeleteOwnRecipient :execrows
DELETE FROM inbox_recipients
WHERE notification_id = sqlc.arg(notification_id) AND account_id = sqlc.arg(account_id);

-- name: DeleteOrphanedSystemNotification :exec
-- A system notification nobody holds any more carries no information. Messages stay until they expire so
-- that the counts of their announcement are complete.
DELETE FROM inbox_notifications n
WHERE n.id = sqlc.arg(id)
  AND n.kind <> 'message'
  AND NOT EXISTS (SELECT 1 FROM inbox_recipients rc WHERE rc.notification_id = n.id);

-- name: DeleteExpiredNotifications :execrows
DELETE FROM inbox_notifications WHERE expires_at <= sqlc.arg(now);

-- name: DeleteNotificationsCreatedBefore :execrows
DELETE FROM inbox_notifications WHERE created_at < sqlc.arg(before_time);

-- name: MailDeliveryEnabled :one
SELECT COALESCE((SELECT enabled FROM mail_configuration LIMIT 1), false)::boolean;

-- name: ClaimDueNotificationMails :many
-- Takes due mails for one delivery pass: the attempt is counted and the next one pushed out before anything is sent,
-- so a pass that dies half way never sends a mail twice in quick succession.
UPDATE notification_mail_outbox o
SET attempts = o.attempts + 1, next_attempt_at = sqlc.arg(lease_until)
WHERE o.id IN (
    SELECT x.id FROM notification_mail_outbox x
    WHERE x.next_attempt_at <= sqlc.arg(now)
    ORDER BY x.next_attempt_at, x.id
    LIMIT sqlc.arg(batch_limit)
    FOR UPDATE SKIP LOCKED
)
RETURNING o.id, o.kind, o.person_id, o.organization_id, o.subject, o.body, o.link, o.details, o.attempts;

-- name: GetNotificationMailAddress :one
-- The address is read only when the mail is sent; a deleted person or organization yields none. can_sign_in says
-- whether the recipient is a person with an enabled account, who can open the notification settings the mail links.
SELECT COALESCE((SELECT NULLIF(btrim(p.email), '') FROM people p WHERE p.id = sqlc.narg(person_id)),
                (SELECT NULLIF(btrim(o.contact_email), '') FROM organizations o WHERE o.id = sqlc.narg(organization_id)), '')::text AS address,
       EXISTS (SELECT 1 FROM accounts a WHERE a.person_id = sqlc.narg(person_id) AND a.status = 'enabled')::boolean
           AS can_sign_in;

-- name: DeleteNotificationMail :exec
DELETE FROM notification_mail_outbox WHERE id = sqlc.arg(id);

-- name: DeferNotificationMail :exec
UPDATE notification_mail_outbox SET next_attempt_at = sqlc.arg(next_attempt_at) WHERE id = sqlc.arg(id);

-- name: DeleteNotificationMailsCreatedBefore :execrows
DELETE FROM notification_mail_outbox WHERE created_at < sqlc.arg(before_time);

-- name: UpsertAccountPresence :exec
-- Only the latest moment the account had the application open in a visible tab is kept.
INSERT INTO account_presence (account_id, last_visible_at) VALUES (sqlc.arg(account_id), sqlc.arg(now))
ON CONFLICT (account_id) DO UPDATE SET last_visible_at = EXCLUDED.last_visible_at;

-- name: UpsertAccountDevicePresence :exec
-- Only the latest moment the account had the application open in a visible tab on the managed device is kept.
INSERT INTO account_device_presence (account_id, managed_device_id, last_visible_at)
VALUES (sqlc.arg(account_id), sqlc.arg(managed_device_id), sqlc.arg(now))
ON CONFLICT (account_id, managed_device_id) DO UPDATE SET last_visible_at = EXCLUDED.last_visible_at;

-- name: ClaimUndeliveredNotifications :many
-- Marks everything not yet delivered to the account as delivered and returns the notifications that need to appear
-- on screen: banners and dialogs always, toasts only while they are recent (an account that was away for days does not
-- get a burst of old pop-ups). Bell-only notifications are marked delivered and not returned, and so are notifications
-- the account already read in the bell list before the poll came round.
WITH claimed AS (
    UPDATE inbox_recipients rc
    SET delivered_at = sqlc.arg(now)
    FROM inbox_notifications cn
    WHERE cn.id = rc.notification_id AND rc.account_id = sqlc.arg(account_id) AND rc.delivered_at IS NULL
      AND cn.expires_at > sqlc.arg(now)
    RETURNING rc.notification_id, rc.read_at
)
SELECT n.*
FROM claimed c
JOIN inbox_notifications n ON n.id = c.notification_id
WHERE c.read_at IS NULL
  AND (n.appearance IN ('banner', 'dialog') OR (n.appearance = 'toast' AND n.created_at > sqlc.arg(toast_since)))
ORDER BY n.created_at DESC, n.id DESC
LIMIT sqlc.arg(max_rows);

-- name: ListPinnedNotifications :many
-- Banners and dialogs that stay on screen until the account closes, acknowledges or postpones them.
SELECT n.*
FROM inbox_recipients rc
JOIN inbox_notifications n ON n.id = rc.notification_id
WHERE rc.account_id = sqlc.arg(account_id) AND n.appearance IN ('banner', 'dialog') AND n.expires_at > sqlc.arg(now)
  AND rc.read_at IS NULL AND rc.acknowledged_at IS NULL
  AND (rc.snoozed_until IS NULL OR rc.snoozed_until <= sqlc.arg(now))
ORDER BY n.created_at DESC, n.id DESC
LIMIT sqlc.arg(max_rows);

-- name: MarkOwnNotificationSeen :execrows
UPDATE inbox_recipients
SET seen_at = COALESCE(seen_at, sqlc.arg(now)), delivered_at = COALESCE(delivered_at, sqlc.arg(now))
WHERE notification_id = sqlc.arg(notification_id) AND account_id = sqlc.arg(account_id);

-- name: AcknowledgeOwnNotification :execrows
-- Acknowledging also reads and sees the notification, and ends a postponement.
UPDATE inbox_recipients
SET acknowledged_at = COALESCE(acknowledged_at, sqlc.arg(now)), read_at = COALESCE(read_at, sqlc.arg(now)),
    seen_at = COALESCE(seen_at, sqlc.arg(now)), delivered_at = COALESCE(delivered_at, sqlc.arg(now)),
    snoozed_until = NULL
WHERE notification_id = sqlc.arg(notification_id) AND account_id = sqlc.arg(account_id);

-- name: PostponeOwnNotification :execrows
UPDATE inbox_recipients
SET snoozed_until = sqlc.arg(until), seen_at = COALESCE(seen_at, sqlc.arg(now)),
    delivered_at = COALESCE(delivered_at, sqlc.arg(now))
WHERE notification_id = sqlc.arg(notification_id) AND account_id = sqlc.arg(account_id);
