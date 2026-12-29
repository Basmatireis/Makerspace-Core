-- +goose Up
-- One normal price for everything (the rates of the default pricing group); a pricing group stores only the rates that
-- differ. Per level the group's own rate counts before the normal one, and levels go from the article over its variant
-- to its type. The order of the groups decides who pays what, so roles no longer carry a priority, and organizations
-- are priced by their kind unless one is entered by name.

-- The order in which groups are checked. The default group always comes last, whatever its position.
ALTER TABLE pricing_groups ADD COLUMN position integer NOT NULL DEFAULT 0;
UPDATE pricing_groups g SET position = o.position
FROM (
    SELECT p.id, row_number() OVER (
        ORDER BY (SELECT max(r.priority) FROM role_pricing_groups r WHERE r.pricing_group_id = p.id) DESC NULLS LAST, lower(p.name), p.id
    ) AS position
    FROM pricing_groups p
) o WHERE o.id = g.id;

-- Roles in the default group need no entry: whoever is in no other group pays the normal prices.
DELETE FROM role_pricing_groups r USING pricing_groups g WHERE g.id = r.pricing_group_id AND g.is_default;
-- squawk-ignore ban-drop-column
ALTER TABLE role_pricing_groups DROP COLUMN priority;

CREATE TABLE organization_kind_pricing_groups (
    organization_kind text PRIMARY KEY CHECK (organization_kind IN ('company', 'institute', 'association', 'other')),
    pricing_group_id uuid NOT NULL REFERENCES pricing_groups(id) ON DELETE RESTRICT,
    updated_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX organization_kind_pricing_groups_group_idx ON organization_kind_pricing_groups (pricing_group_id);

-- Keep every price a group resolves today. Where the default group prices a variant or an article and the group does
-- not, the group used its own rate of a higher level; from now on the normal rate of the lower level would win. That
-- rate therefore becomes a rate of the group's own. Variants first, because an article can take the rate of its variant.
INSERT INTO pricing_rules (id, pricing_group_id, kind, material_type_id, material_type_variant_id, material_unit, rate)
SELECT uuidv7(), own.pricing_group_id, 'material', normal.material_type_id, normal.material_type_variant_id, own.material_unit, own.rate
FROM pricing_rules normal
JOIN pricing_groups d ON d.id = normal.pricing_group_id AND d.is_default
JOIN pricing_rules own ON own.kind = 'material' AND own.active AND own.pricing_group_id <> d.id
    AND own.material_type_id = normal.material_type_id AND own.material_type_variant_id IS NULL
WHERE normal.kind = 'material' AND normal.active AND normal.material_type_variant_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM pricing_rules o WHERE o.pricing_group_id = own.pricing_group_id AND o.kind = 'material' AND o.active
      AND o.material_type_variant_id = normal.material_type_variant_id);

INSERT INTO pricing_rules (id, pricing_group_id, kind, material_id, rate)
SELECT uuidv7(), g.id, 'stock_article', m.id, round(own.rate * material_unit_factor(m.unit) / material_unit_factor(own.material_unit), 6)
FROM pricing_rules normal
JOIN pricing_groups d ON d.id = normal.pricing_group_id AND d.is_default
JOIN materials m ON m.id = normal.material_id
JOIN pricing_groups g ON g.id <> d.id
JOIN LATERAL (
    SELECT r.rate, r.material_unit FROM pricing_rules r
    WHERE r.pricing_group_id = g.id AND r.kind = 'material' AND r.active AND r.material_type_id = m.material_type_id
      AND (r.material_type_variant_id IS NULL OR r.material_type_variant_id = m.variant_id)
    ORDER BY r.material_type_variant_id NULLS LAST LIMIT 1
) own ON true
WHERE normal.kind = 'stock_article' AND normal.active
  AND NOT EXISTS (SELECT 1 FROM pricing_rules o WHERE o.pricing_group_id = g.id AND o.kind = 'stock_article' AND o.active AND o.material_id = m.id);

-- The rates that count for a group: its own, and the normal ones for whatever it has no rate of its own.
CREATE VIEW pricing_rules_in_effect AS
SELECT g.id AS pricing_group_id, r.id AS pricing_rule_id
FROM pricing_groups g
JOIN pricing_rules r ON r.active AND r.pricing_group_id = g.id
UNION ALL
SELECT g.id, r.id
FROM pricing_groups g
JOIN pricing_groups d ON d.is_default AND d.active AND d.id <> g.id
JOIN pricing_rules r ON r.active AND r.pricing_group_id = d.id
WHERE NOT EXISTS (
    SELECT 1 FROM pricing_rules o
    WHERE o.pricing_group_id = g.id AND o.active AND o.kind = r.kind
      AND o.process_id IS NOT DISTINCT FROM r.process_id AND o.measure IS NOT DISTINCT FROM r.measure
      AND o.material_type_id IS NOT DISTINCT FROM r.material_type_id
      AND o.material_type_variant_id IS NOT DISTINCT FROM r.material_type_variant_id
      AND o.material_id IS NOT DISTINCT FROM r.material_id);

-- +goose Down
-- The rates added above stay: they are what the groups paid before. The groups of organization kinds are lost.
DROP VIEW pricing_rules_in_effect;
DROP TABLE organization_kind_pricing_groups;
ALTER TABLE role_pricing_groups ADD COLUMN priority integer;
UPDATE role_pricing_groups r SET priority = o.priority
FROM (
    SELECT rpg.role_id, row_number() OVER (ORDER BY g.is_default DESC, g.position DESC, rpg.role_id) * 10 AS priority
    FROM role_pricing_groups rpg JOIN pricing_groups g ON g.id = rpg.pricing_group_id
) o WHERE o.role_id = r.role_id;
ALTER TABLE role_pricing_groups
    ALTER COLUMN priority SET NOT NULL,
    ADD CONSTRAINT role_pricing_groups_priority_check CHECK (priority > 0),
    ADD CONSTRAINT role_pricing_groups_priority_key UNIQUE (priority);
ALTER TABLE pricing_groups DROP COLUMN position;
