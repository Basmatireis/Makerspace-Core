-- +goose Up
-- Names of material types and their variants for the public website, in German and optionally English. They are kept apart
-- from website_material_types so that a type taken off the website keeps its names. Without a name the website shows the
-- one of the inventory.
CREATE TABLE website_material_type_names (
    material_type_id uuid PRIMARY KEY REFERENCES material_types(id) ON DELETE CASCADE,
    name jsonb NOT NULL CHECK (jsonb_typeof(name) = 'object')
);

CREATE TABLE website_material_variant_names (
    variant_id uuid PRIMARY KEY REFERENCES material_type_variants(id) ON DELETE CASCADE,
    name jsonb NOT NULL CHECK (jsonb_typeof(name) = 'object')
);

-- +goose Down
DROP TABLE website_material_variant_names;
DROP TABLE website_material_type_names;
