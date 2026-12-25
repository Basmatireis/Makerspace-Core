-- +goose Up
-- Material types have one order, set by staff: the inventory, the price list and the website list them in it. The common
-- filaments start in the order the website used so far, the others follow by name.
ALTER TABLE material_types ADD COLUMN position integer NOT NULL DEFAULT 0;
UPDATE material_types t SET position = o.position
FROM (
    SELECT id, row_number() OVER (
        ORDER BY array_position(ARRAY['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA6'], upper(name)) NULLS LAST, lower(name), id
    ) AS position
    FROM material_types
) o WHERE o.id = t.id;

-- +goose Down
-- The order staff set is lost.
ALTER TABLE material_types DROP COLUMN position;
