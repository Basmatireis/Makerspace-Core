-- +goose Up
-- Push notifications on people's own devices, and sessions that stay signed in on such a device.

-- device_label names browser and system in the application's own words ("Safari, iPhone"), never the raw User-Agent.
-- A remembered session lasts longer because its person asked for it; shared (managed) devices and restricted sessions
-- cannot be remembered.
ALTER TABLE sessions
    ADD COLUMN device_label text CHECK (device_label IS NULL OR length(device_label) BETWEEN 1 AND 80),
    ADD COLUMN remembered boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT sessions_remembered_check
        CHECK (NOT remembered OR (managed_device_id IS NULL AND restriction IS NULL));

-- How many days a session policy lets people stay signed in on their own device; null does not offer it. Only the
-- default policy, the one of unregistered devices, is asked for it. An idle limit may now reach the longest lifetime.
ALTER TABLE session_policies
    ADD COLUMN remembered_days integer CHECK (remembered_days BETWEEN 1 AND 90);
UPDATE session_policies SET remembered_days = 30 WHERE is_default;
ALTER TABLE sessions
    DROP CONSTRAINT sessions_idle_timeout_check,
    ADD CONSTRAINT sessions_idle_timeout_check CHECK (idle_timeout_seconds BETWEEN 60 AND 7776000);

-- The key pair push services identify this installation by (VAPID). It is created on first use. Replacing it makes
-- every subscription useless, so there is one row and it never changes.
CREATE TABLE push_keys (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    public_key text NOT NULL,
    private_key_ciphertext bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- One browser that shows an account's push notifications. The endpoint is a secret address at the browser maker's push
-- service. session_id is the sign-in it was last used with: it outlives an expired session, but a revoked one (sign-out,
-- changed password, device removed, account disabled) takes it along, see the trigger below.
CREATE TABLE push_subscriptions (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
    endpoint text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 2000),
    p256dh text NOT NULL CHECK (length(p256dh) <= 120),
    auth_secret text NOT NULL CHECK (length(auth_secret) <= 40),
    device_label text CHECK (device_label IS NULL OR length(device_label) BETWEEN 1 AND 80),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_account_idx ON push_subscriptions (account_id);
CREATE INDEX push_subscriptions_session_idx ON push_subscriptions (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX push_subscriptions_seen_idx ON push_subscriptions (last_seen_at);

-- +goose StatementBegin
CREATE FUNCTION end_push_with_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM push_subscriptions WHERE session_id = NEW.id;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER sessions_end_push AFTER UPDATE OF revoked_at ON sessions FOR EACH ROW
    WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
        AND NEW.revocation_reason IS DISTINCT FROM 'session_policy_changed'
        AND NEW.revocation_reason IS DISTINCT FROM 'people_merged') EXECUTE FUNCTION end_push_with_session();

-- Messages on their way to a push service, written in the transaction of their event and deleted once handed over.
CREATE TABLE push_outbox (
    id uuid PRIMARY KEY,
    subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
    firing_id uuid REFERENCES notification_firings(id) ON DELETE SET NULL,
    title text NOT NULL CHECK (title <> '' AND length(title) <= 120),
    body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
    link text CHECK (link IS NULL OR length(link) <= 500),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX push_outbox_due_idx ON push_outbox (next_attempt_at);
CREATE INDEX push_outbox_subscription_idx ON push_outbox (subscription_id);
CREATE INDEX push_outbox_firing_idx ON push_outbox (firing_id) WHERE firing_id IS NOT NULL;

-- NULL means the person never chose about push: they get it where the rule sends it, unless they muted the rule.
ALTER TABLE notification_rule_preferences ADD COLUMN push boolean;

ALTER TABLE notification_firing_recipients DROP CONSTRAINT notification_firing_recipients_channel_check;
ALTER TABLE notification_firing_recipients
    ADD CONSTRAINT notification_firing_recipients_channel_check
        CHECK (channel IN ('in_app', 'email', 'push', 'signage', 'tablet'));
ALTER TABLE notification_firing_recipients DROP CONSTRAINT notification_firing_recipients_status_check;
ALTER TABLE notification_firing_recipients
    ADD CONSTRAINT notification_firing_recipients_status_check CHECK (status IN (
        'sent', 'skipped_consent', 'skipped_muted', 'skipped_condition', 'throttled', 'fallback', 'skipped_offline',
        'waiting', 'skipped_no_device'
    ));

-- +goose Down
-- The earlier version cannot read a push action, so it becomes an in-app one with the same texts and people. The rules
-- are switched off for somebody to look at them.
DELETE FROM notification_firing_recipients WHERE channel = 'push' OR status = 'skipped_no_device';
DELETE FROM notification_pending_actions WHERE action->>'channel' = 'push';
UPDATE notification_rules SET enabled = false, next_run_at = NULL,
    definition = regexp_replace(
        replace(definition::text, '"channel": "push"', '"channel": "in_app"'),
        ', "push": \{[^{}]*\}|"push": \{[^{}]*\}, ', '', 'g'
    )::jsonb
WHERE jsonb_path_exists(definition, '$.** ? (@.channel == "push")');
ALTER TABLE notification_firing_recipients DROP CONSTRAINT notification_firing_recipients_status_check;
ALTER TABLE notification_firing_recipients
    ADD CONSTRAINT notification_firing_recipients_status_check CHECK (status IN (
        'sent', 'skipped_consent', 'skipped_muted', 'skipped_condition', 'throttled', 'fallback', 'skipped_offline',
        'waiting'
    ));
ALTER TABLE notification_firing_recipients DROP CONSTRAINT notification_firing_recipients_channel_check;
ALTER TABLE notification_firing_recipients
    ADD CONSTRAINT notification_firing_recipients_channel_check
        CHECK (channel IN ('in_app', 'email', 'signage', 'tablet'));
ALTER TABLE notification_rule_preferences DROP COLUMN push;
DROP TABLE push_outbox;
DROP TRIGGER sessions_end_push ON sessions;
DROP FUNCTION end_push_with_session();
DROP TABLE push_subscriptions;
DROP TABLE push_keys;
UPDATE sessions SET idle_timeout_seconds = 2592000 WHERE idle_timeout_seconds > 2592000;
ALTER TABLE sessions
    DROP CONSTRAINT sessions_idle_timeout_check,
    ADD CONSTRAINT sessions_idle_timeout_check CHECK (idle_timeout_seconds BETWEEN 60 AND 2592000);
ALTER TABLE session_policies DROP COLUMN remembered_days;
ALTER TABLE sessions DROP CONSTRAINT sessions_remembered_check, DROP COLUMN remembered, DROP COLUMN device_label;
