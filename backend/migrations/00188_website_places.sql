-- +goose Up
-- The website describes its devices and the sections of its material page itself. It tells the app which ones there are
-- (docs/website.md), so that staff can choose where a machine or a material type shows up.
CREATE TABLE website_places (
    kind text NOT NULL CHECK (kind IN ('device', 'material_group')),
    slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
    name jsonb NOT NULL CHECK (jsonb_typeof(name) = 'object'),
    position integer NOT NULL CHECK (position >= 0),
    PRIMARY KEY (kind, slug)
);
INSERT INTO website_places (kind, slug, name, position)
SELECT 'device', slug, jsonb_build_object('de', name), row_number() OVER (ORDER BY position, created_at, id) - 1
FROM website_devices WHERE published
UNION ALL
SELECT 'material_group', slug, name, row_number() OVER (ORDER BY position, created_at, id) - 1 FROM website_material_groups;

-- The device of the website that shows the state of a machine. The slug is no foreign key: a choice outlives a place
-- the website leaves out for a while.
CREATE TABLE website_machines (
    machine_id uuid PRIMARY KEY REFERENCES machines(id) ON DELETE CASCADE,
    device_slug text NOT NULL CHECK (device_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(device_slug) <= 100)
);
INSERT INTO website_machines (machine_id, device_slug)
SELECT l.machine_id, d.slug FROM website_device_machines l JOIN website_devices d ON d.id = l.device_id
WHERE d.published AND d.show_live;

-- Every link that showed a state moved to website_machines above.
-- squawk-ignore ban-drop-table
DROP TABLE website_device_machines;
-- The descriptions are in the repository of the website now (src/data/devices.json there), which is their only reader.
-- squawk-ignore ban-drop-table
DROP TABLE website_devices;

-- A material type is on the website with all its articles or not at all. Types that showed only single articles leave the
-- website, so that nothing becomes public by this migration but articles hidden one by one.
ALTER TABLE website_material_types
    ADD COLUMN group_slug text CHECK (group_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(group_slug) <= 100);
DELETE FROM website_material_types WHERE NOT show_all;
UPDATE website_material_types t SET group_slug = g.slug FROM website_material_groups g WHERE g.id = t.group_id;
-- Every row has a slug now: group_id was required and pointed to a group.
-- squawk-ignore adding-not-nullable-field
ALTER TABLE website_material_types ALTER COLUMN group_slug SET NOT NULL;
-- The slug replaces the group.
-- squawk-ignore ban-drop-column
ALTER TABLE website_material_types DROP COLUMN group_id;
-- It is true in every row that is left.
-- squawk-ignore ban-drop-column
ALTER TABLE website_material_types DROP COLUMN show_all;
-- Slugs and names moved to website_places; the texts are in the repository of the website now.
-- squawk-ignore ban-drop-table
DROP TABLE website_material_groups;

-- One name per colour for all articles that have it. The key is the colour of the inventory in lower case.
CREATE TABLE website_color_names (
    color text PRIMARY KEY CHECK (color = lower(btrim(color)) AND color <> '' AND length(color) <= 200),
    name jsonb NOT NULL CHECK (jsonb_typeof(name) = 'object')
);
-- Where articles of one colour had different names, the most frequent one stays.
INSERT INTO website_color_names (color, name)
SELECT DISTINCT ON (color) color, name FROM (
    SELECT lower(btrim(m.color_name)) AS color, w.name, count(*) AS uses
    FROM website_materials w JOIN materials m ON m.id = w.material_id
    WHERE w.name IS NOT NULL AND btrim(m.color_name) <> ''
    GROUP BY 1, 2
) names ORDER BY color, uses DESC, name::text;

-- Articles without a colour keep a name of their own.
DELETE FROM website_materials w USING materials m
WHERE m.id = w.material_id AND (w.name IS NULL OR btrim(m.color_name) <> '');
-- Whether a single article is shown is no longer a choice.
-- squawk-ignore ban-drop-column
ALTER TABLE website_materials DROP COLUMN shown;
-- Rows without a name were deleted above.
-- squawk-ignore adding-not-nullable-field
ALTER TABLE website_materials ALTER COLUMN name SET NOT NULL;

-- +goose Down
-- Restores the structure. The descriptions of devices and material groups do not come back: devices stay empty, groups
-- keep their name.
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
INSERT INTO website_material_groups (id, slug, name, shape, position)
SELECT uuidv7(), slug, name, 'part', position FROM website_places WHERE kind = 'material_group';

ALTER TABLE website_material_types
    ADD COLUMN group_id uuid REFERENCES website_material_groups(id) ON DELETE CASCADE,
    ADD COLUMN show_all boolean NOT NULL DEFAULT true;
UPDATE website_material_types t SET group_id = g.id FROM website_material_groups g WHERE g.slug = t.group_slug;
DELETE FROM website_material_types WHERE group_id IS NULL;
ALTER TABLE website_material_types
    ALTER COLUMN group_id SET NOT NULL, ALTER COLUMN show_all DROP DEFAULT, DROP COLUMN group_slug;
CREATE INDEX website_material_types_group_idx ON website_material_types (group_id);

ALTER TABLE website_materials ADD COLUMN shown boolean;
ALTER TABLE website_materials ALTER COLUMN name DROP NOT NULL;
ALTER TABLE website_materials ADD CONSTRAINT website_materials_check CHECK (shown IS NOT NULL OR name IS NOT NULL);
INSERT INTO website_materials (material_id, name)
SELECT m.id, c.name FROM materials m JOIN website_color_names c ON c.color = lower(btrim(m.color_name))
ON CONFLICT (material_id) DO NOTHING;
DROP TABLE website_color_names;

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
    show_live boolean NOT NULL DEFAULT false,
    position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    on_start_page boolean NOT NULL DEFAULT false
);
CREATE INDEX website_devices_image_idx ON website_devices (image_id) WHERE image_id IS NOT NULL;
CREATE INDEX website_devices_scene_image_idx ON website_devices (scene_image_id) WHERE scene_image_id IS NOT NULL;
CREATE INDEX website_devices_material_group_idx ON website_devices (material_group_id) WHERE material_group_id IS NOT NULL;
CREATE TABLE website_device_machines (
    machine_id uuid PRIMARY KEY REFERENCES machines(id) ON DELETE CASCADE,
    device_id uuid NOT NULL REFERENCES website_devices(id) ON DELETE CASCADE
);
CREATE INDEX website_device_machines_device_idx ON website_device_machines (device_id);

DROP TABLE website_machines;
DROP TABLE website_places;
