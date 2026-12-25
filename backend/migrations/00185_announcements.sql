-- +goose Up
-- One announcement for every place that shows one: the public website, the signage screens, the entrance tablets and the
-- app (docs/announcements.md). It replaces the notices of the website and the messages to roles, which move here. The
-- table names nobody: who wrote what is in the audit log. Texts are JSON objects {"de": "...", "en": "..."}; "en" is
-- optional and the service validates the shape.
CREATE TABLE announcements (
    id uuid PRIMARY KEY,
    title jsonb NOT NULL CHECK (jsonb_typeof(title) = 'object'),
    body jsonb CHECK (body IS NULL OR jsonb_typeof(body) = 'object'),
    -- Without a label the website writes its own on the button.
    link_label jsonb CHECK (link_label IS NULL OR jsonb_typeof(link_label) = 'object'),
    link_url text CHECK (link_url IS NULL OR char_length(link_url) <= 500),
    tone text NOT NULL CHECK (tone IN ('info', 'warning', 'critical', 'neutral')),
    -- Own colour and background image, on the website and the screens; NULL is the colour of the tone.
    color text CHECK (color ~ '^#[0-9a-f]{6}$'),
    image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz,
    on_website boolean NOT NULL DEFAULT false,
    on_screens boolean NOT NULL DEFAULT false,
    -- false: only the displays in announcement_displays.
    all_displays boolean NOT NULL DEFAULT true,
    screens_style text NOT NULL DEFAULT 'banner' CHECK (screens_style IN ('banner', 'card', 'full')),
    on_kiosk boolean NOT NULL DEFAULT false,
    kiosk_style text NOT NULL DEFAULT 'start' CHECK (kiosk_style IN ('start', 'checkin')),
    kiosk_must_tap boolean NOT NULL DEFAULT false,
    on_app boolean NOT NULL DEFAULT false,
    app_style text NOT NULL DEFAULT 'bell' CHECK (app_style IN ('bell', 'toast', 'banner', 'dialog')),
    app_allow_later boolean NOT NULL DEFAULT false,
    -- When it went to the people holding the roles, and what they got; the notification may be gone before the announcement.
    app_sent_at timestamptz,
    inbox_notification_id uuid UNIQUE REFERENCES inbox_notifications(id) ON DELETE SET NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at),
    CHECK (link_label IS NULL OR link_url IS NOT NULL)
);
CREATE INDEX announcements_window_idx ON announcements (starts_at, ends_at);
CREATE INDEX announcements_image_idx ON announcements (image_id) WHERE image_id IS NOT NULL;
CREATE INDEX announcements_unsent_idx ON announcements (starts_at) WHERE on_app AND app_sent_at IS NULL;

CREATE TABLE announcement_displays (
    announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    display_id uuid NOT NULL REFERENCES signage_displays(id) ON DELETE CASCADE,
    PRIMARY KEY (announcement_id, display_id)
);
CREATE INDEX announcement_displays_display_idx ON announcement_displays (display_id);

CREATE TABLE announcement_roles (
    announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (announcement_id, role_id)
);
CREATE INDEX announcement_roles_role_idx ON announcement_roles (role_id);

-- Where the breaks of the open days and the public events announce themselves.
CREATE TABLE announcement_sources (
    source text PRIMARY KEY CHECK (source IN ('breaks', 'events')),
    on_website boolean NOT NULL,
    on_screens boolean NOT NULL,
    on_kiosk boolean NOT NULL
);
INSERT INTO announcement_sources (source, on_website, on_screens, on_kiosk) VALUES
    ('breaks', true, false, false),
    ('events', true, false, false);

-- An announcement may be a title alone.
ALTER TABLE inbox_notifications DROP CONSTRAINT inbox_notifications_body_check;
ALTER TABLE inbox_notifications
    ADD CONSTRAINT inbox_notifications_body_check CHECK (body = btrim(body) AND char_length(body) <= 2000);

-- The notices of the website, from now on deleted 30 days after their end like every announcement; an unpublished one stands nowhere until somebody chooses a place.
INSERT INTO announcements (
    id, title, body, link_label, link_url, tone, color, image_id, starts_at, ends_at, on_website, version, created_at, updated_at
)
SELECT n.id, n.title, n.description, n.link_label, n.link_url, 'info', c.hex, n.banner_image_id, n.starts_at, n.ends_at,
       n.published, n.version, n.created_at, n.updated_at
FROM website_notices n JOIN website_colors c ON c.id = n.color_id;
-- Every row was copied to announcements above, and only the replaced version of the API reads the table.
-- squawk-ignore ban-drop-table
DROP TABLE website_notices;

-- The messages that people still see in the app.
INSERT INTO announcements (
    id, title, body, link_url, tone, starts_at, ends_at, on_app, app_style, app_allow_later, app_sent_at, inbox_notification_id,
    created_at, updated_at
)
SELECT n.id, jsonb_build_object('de', n.title), jsonb_build_object('de', n.body), n.link,
       CASE n.level WHEN 'warning' THEN 'warning' WHEN 'error' THEN 'critical' ELSE 'info' END,
       n.created_at, n.expires_at, true, n.appearance, n.allow_later, n.created_at, n.id, n.created_at, n.created_at
FROM inbox_notifications n
WHERE n.kind = 'message' AND n.expires_at > now();
INSERT INTO announcement_roles (announcement_id, role_id)
SELECT r.notification_id, r.role_id FROM inbox_notification_roles r JOIN announcements a ON a.id = r.notification_id;
-- The roles of every message people still see were copied above; the others have expired.
-- squawk-ignore ban-drop-table
DROP TABLE inbox_notification_roles;

-- +goose Down
-- Announcements that stand on the website go back to the notices, with the oldest colour of the website
-- when theirs is none of its colours. What was sent to the app stays in the inbox. Lost are announcements only for
-- screens, tablets or a planned message, the other places of one on the website, the tones and the automatic settings.
CREATE TABLE website_notices (
    id uuid PRIMARY KEY,
    title jsonb NOT NULL CHECK (jsonb_typeof(title) = 'object'),
    description jsonb NOT NULL CHECK (jsonb_typeof(description) = 'object'),
    link_label jsonb CHECK (link_label IS NULL OR jsonb_typeof(link_label) = 'object'),
    link_url text CHECK (link_url IS NULL OR length(link_url) <= 500),
    color_id uuid NOT NULL REFERENCES website_colors(id) ON DELETE RESTRICT,
    banner_image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    published boolean NOT NULL DEFAULT false,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at),
    CHECK ((link_label IS NULL) = (link_url IS NULL))
);
CREATE INDEX website_notices_starts_idx ON website_notices (starts_at DESC, id DESC);
CREATE INDEX website_notices_color_idx ON website_notices (color_id);
CREATE INDEX website_notices_banner_idx ON website_notices (banner_image_id) WHERE banner_image_id IS NOT NULL;
INSERT INTO website_notices (
    id, title, description, link_label, link_url, color_id, banner_image_id, published, starts_at, ends_at, version, created_at, updated_at
)
SELECT a.id, a.title, COALESCE(a.body, a.title),
       CASE WHEN a.link_url IS NOT NULL THEN COALESCE(a.link_label, '{"de": "Mehr erfahren", "en": "Find out more"}') END,
       a.link_url, c.id,
       a.image_id, a.on_website, a.starts_at, COALESCE(a.ends_at, a.starts_at + interval '1 year'), a.version, a.created_at,
       a.updated_at
FROM announcements a
CROSS JOIN LATERAL (
    SELECT id FROM website_colors ORDER BY (hex = a.color) DESC NULLS LAST, created_at, id LIMIT 1
) c
WHERE a.on_website OR NOT (a.on_screens OR a.on_kiosk OR a.on_app);

CREATE TABLE inbox_notification_roles (
    notification_id uuid NOT NULL REFERENCES inbox_notifications(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (notification_id, role_id)
);
CREATE INDEX inbox_notification_roles_role_idx ON inbox_notification_roles (role_id);
INSERT INTO inbox_notification_roles (notification_id, role_id)
SELECT a.inbox_notification_id, r.role_id FROM announcement_roles r JOIN announcements a ON a.id = r.announcement_id
WHERE a.inbox_notification_id IS NOT NULL;

DROP TABLE announcement_sources;
DROP TABLE announcement_roles;
DROP TABLE announcement_displays;
DROP TABLE announcements;
UPDATE inbox_notifications SET body = title WHERE body = '';
ALTER TABLE inbox_notifications DROP CONSTRAINT inbox_notifications_body_check;
ALTER TABLE inbox_notifications
    ADD CONSTRAINT inbox_notifications_body_check CHECK (body = btrim(body) AND body <> '' AND char_length(body) <= 2000);
