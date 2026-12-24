-- +goose Up
-- Content of the public website (docs/website.md). Texts are JSON objects {"de": "...", "en": "..."}; "en" is optional and
-- the service validates the shape. The tables name nobody: who changed what is in the audit log.
CREATE TABLE website_images (
    id uuid PRIMARY KEY,
    file_id uuid NOT NULL UNIQUE REFERENCES files(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 150),
    width integer NOT NULL CHECK (width > 0),
    height integer NOT NULL CHECK (height > 0),
    alt jsonb CHECK (alt IS NULL OR jsonb_typeof(alt) = 'object'),
    credit text CHECK (credit IS NULL OR (credit = btrim(credit) AND credit <> '' AND length(credit) <= 150)),
    credit_url text CHECK (credit_url IS NULL OR length(credit_url) <= 500),
    license text CHECK (license IS NULL OR (license = btrim(license) AND license <> '' AND length(license) <= 100)),
    license_url text CHECK (license_url IS NULL OR length(license_url) <= 500),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Colours for banners, each with the image a post without a cover shows.
CREATE TABLE website_colors (
    id uuid PRIMARY KEY,
    name text NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 60),
    hex text NOT NULL CHECK (hex ~ '^#[0-9a-f]{6}$'),
    default_image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX website_colors_name_ci_idx ON website_colors (lower(name));
CREATE INDEX website_colors_default_image_idx ON website_colors (default_image_id) WHERE default_image_id IS NOT NULL;

-- A post needs a colour, so a new installation starts with some.
INSERT INTO website_colors (id, name, hex) VALUES
    (uuidv7(), 'Purple', '#be95ff'),
    (uuidv7(), 'Yellow', '#f1c21b'),
    (uuidv7(), 'Orange', '#ff832b'),
    (uuidv7(), 'Teal', '#3ddbd9');

-- published_at: NULL is a draft, a moment in the future a planned post.
CREATE TABLE website_posts (
    id uuid PRIMARY KEY,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
    title jsonb NOT NULL CHECK (jsonb_typeof(title) = 'object'),
    summary jsonb NOT NULL CHECK (jsonb_typeof(summary) = 'object'),
    body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
    link_label jsonb CHECK (link_label IS NULL OR jsonb_typeof(link_label) = 'object'),
    link_url text CHECK (link_url IS NULL OR length(link_url) <= 500),
    color_id uuid NOT NULL REFERENCES website_colors(id) ON DELETE RESTRICT,
    banner_image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    cover_image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    published_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((link_label IS NULL) = (link_url IS NULL))
);
CREATE INDEX website_posts_published_idx ON website_posts (published_at DESC, id DESC) WHERE published_at IS NOT NULL;
CREATE INDEX website_posts_color_idx ON website_posts (color_id);
CREATE INDEX website_posts_banner_idx ON website_posts (banner_image_id) WHERE banner_image_id IS NOT NULL;
CREATE INDEX website_posts_cover_idx ON website_posts (cover_image_id) WHERE cover_image_id IS NOT NULL;

-- A notice is no post: a banner with a short text beside it, shown on top of the news and on the home page.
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

-- Material: groups of the website, the material types in them and per-article choices. Nothing is public until its type is in
-- a group and the type (show_all) or the article (shown) says so.
CREATE TABLE website_material_groups (
    id uuid PRIMARY KEY,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
    name jsonb NOT NULL CHECK (jsonb_typeof(name) = 'object'),
    description jsonb CHECK (description IS NULL OR jsonb_typeof(description) = 'object'),
    shape text NOT NULL CHECK (shape IN ('spool', 'thread', 'sheet', 'roll', 'part')),
    position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE website_material_types (
    material_type_id uuid PRIMARY KEY REFERENCES material_types(id) ON DELETE CASCADE,
    group_id uuid NOT NULL REFERENCES website_material_groups(id) ON DELETE CASCADE,
    show_all boolean NOT NULL
);
CREATE INDEX website_material_types_group_idx ON website_material_types (group_id);

CREATE TABLE website_materials (
    material_id uuid PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    -- NULL follows the material type.
    shown boolean,
    name jsonb CHECK (name IS NULL OR jsonb_typeof(name) = 'object'),
    CHECK (shown IS NOT NULL OR name IS NOT NULL)
);

CREATE TABLE website_devices (
    id uuid PRIMARY KEY,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
    name text NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 150),
    category jsonb NOT NULL CHECK (jsonb_typeof(category) = 'object'),
    kind jsonb NOT NULL CHECK (jsonb_typeof(kind) = 'object'),
    summary jsonb NOT NULL CHECK (jsonb_typeof(summary) = 'object'),
    specs jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(specs) = 'array'),
    ideas jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ideas) = 'array'),
    steps jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(steps) = 'array'),
    image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    scene_image_id uuid REFERENCES website_images(id) ON DELETE RESTRICT,
    material_group_id uuid REFERENCES website_material_groups(id) ON DELETE SET NULL,
    published boolean NOT NULL DEFAULT false,
    -- Shows the live state and progress of the linked machines.
    show_live boolean NOT NULL DEFAULT false,
    position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX website_devices_image_idx ON website_devices (image_id) WHERE image_id IS NOT NULL;
CREATE INDEX website_devices_scene_image_idx ON website_devices (scene_image_id) WHERE scene_image_id IS NOT NULL;
CREATE INDEX website_devices_material_group_idx ON website_devices (material_group_id) WHERE material_group_id IS NOT NULL;

-- One description may stand for several machines ("we have two of them"); a machine belongs to one description.
CREATE TABLE website_device_machines (
    machine_id uuid PRIMARY KEY REFERENCES machines(id) ON DELETE CASCADE,
    device_id uuid NOT NULL REFERENCES website_devices(id) ON DELETE CASCADE
);
CREATE INDEX website_device_machines_device_idx ON website_device_machines (device_id);

-- +goose Down
DROP TABLE website_device_machines;
DROP TABLE website_devices;
DROP TABLE website_materials;
DROP TABLE website_material_types;
DROP TABLE website_material_groups;
DROP TABLE website_notices;
DROP TABLE website_posts;
DROP TABLE website_colors;
DROP TABLE website_images;
