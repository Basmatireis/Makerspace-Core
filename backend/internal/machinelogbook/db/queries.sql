-- name: CreateProcess :one
INSERT INTO processes (id, name, integration) VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(integration)) RETURNING *;

-- name: ListProcesses :many
SELECT * FROM processes ORDER BY active DESC, lower(name), id;

-- name: GetProcess :one
SELECT * FROM processes WHERE id = sqlc.arg(id);

-- name: GetProcessForUpdate :one
SELECT * FROM processes WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: UpdateProcess :one
UPDATE processes SET name = sqlc.arg(name), active = sqlc.arg(active), integration = sqlc.arg(integration),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CreateMachine :one
INSERT INTO machines (id, process_id, name, status, external_identifier, automatic_collection_enabled)
VALUES (sqlc.arg(id), sqlc.arg(process_id), sqlc.arg(name), sqlc.arg(status), sqlc.narg(external_identifier), sqlc.arg(automatic_collection_enabled))
RETURNING *;

-- name: GetMachine :one
SELECT m.*, mt.name AS process_name, mt.active AS process_active, mt.integration AS process_integration, mt.version AS process_version,
       mt.created_at AS process_created_at, mt.updated_at AS process_updated_at,
       wg.id AS working_group_id, COALESCE(wg.name, '')::text AS working_group_name,
       count(j.id)::bigint AS job_count,
       COALESCE(sum(s.runtime_seconds)::bigint, 0)::bigint AS runtime_seconds,
       COALESCE(round(100.0 * count(j.id) FILTER (WHERE NOT s.running AND COALESCE(j.outcome_override, s.derived_outcome) IN ('failed', 'partial_failure')) / NULLIF(count(j.id), 0), 2), 0)::numeric AS failure_rate
FROM machines m
JOIN processes mt ON mt.id = m.process_id
LEFT JOIN working_group_machines wm ON wm.machine_id = m.id
LEFT JOIN working_groups wg ON wg.id = wm.group_id
LEFT JOIN machine_jobs j ON j.machine_id = m.id AND j.deleted_at IS NULL
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE m.id = sqlc.arg(id)
GROUP BY m.id, mt.id, wg.id;

-- name: GetMachineForUpdate :one
SELECT * FROM machines WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: ListMachines :many
SELECT m.*, mt.name AS process_name, mt.active AS process_active, mt.integration AS process_integration, mt.version AS process_version,
       mt.created_at AS process_created_at, mt.updated_at AS process_updated_at,
       wg.id AS working_group_id, COALESCE(wg.name, '')::text AS working_group_name,
       count(j.id)::bigint AS job_count,
       COALESCE(sum(s.runtime_seconds)::bigint, 0)::bigint AS runtime_seconds,
       COALESCE(round(100.0 * count(j.id) FILTER (WHERE NOT s.running AND COALESCE(j.outcome_override, s.derived_outcome) IN ('failed', 'partial_failure')) / NULLIF(count(j.id), 0), 2), 0)::numeric AS failure_rate
FROM machines m
JOIN processes mt ON mt.id = m.process_id
LEFT JOIN working_group_machines wm ON wm.machine_id = m.id
LEFT JOIN working_groups wg ON wg.id = wm.group_id
LEFT JOIN machine_jobs j ON j.machine_id = m.id AND j.deleted_at IS NULL
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE (sqlc.arg(search)::text = '' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.external_identifier, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(status)::text IS NULL OR m.status = sqlc.narg(status)::text)
GROUP BY m.id, mt.id, wg.id
ORDER BY CASE m.status WHEN 'active' THEN 0 ELSE 1 END, lower(m.name), m.id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountMachines :one
SELECT count(*) FROM machines m JOIN processes mt ON mt.id = m.process_id
WHERE (sqlc.arg(search)::text = '' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.external_identifier, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(status)::text IS NULL OR m.status = sqlc.narg(status)::text);

-- name: UpdateMachine :one
UPDATE machines SET process_id = sqlc.arg(process_id), name = sqlc.arg(name), status = sqlc.arg(status),
    external_identifier = sqlc.narg(external_identifier), automatic_collection_enabled = sqlc.arg(automatic_collection_enabled),
    serial_number = sqlc.narg(serial_number), inventory_number = sqlc.narg(inventory_number),
    bought_on = sqlc.narg(bought_on)::date, warranty_until = sqlc.narg(warranty_until)::date,
    icon = sqlc.narg(icon),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CreateOrganization :one
INSERT INTO organizations (id, name, kind, address_line, postal_code, locality, country_code, contact_name, contact_email)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(kind), sqlc.arg(address_line), sqlc.arg(postal_code), sqlc.arg(locality),
        sqlc.arg(country_code), sqlc.arg(contact_name), sqlc.arg(contact_email))
RETURNING *;

-- name: GetOrganization :one
SELECT * FROM organizations WHERE id = sqlc.arg(id);

-- name: GetOrganizationForUpdate :one
SELECT * FROM organizations WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: OrganizationIsReferenced :one
-- True while any historical record points at the organization. Soft-deleted
-- jobs count: their foreign key would otherwise be nulled out by the delete.
SELECT (EXISTS (SELECT 1 FROM machine_jobs j WHERE j.customer_organization_id = sqlc.arg(id)::uuid)
    OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_organization_id = sqlc.arg(id)::uuid)
    OR EXISTS (SELECT 1 FROM external_invoice_request_details d WHERE d.recipient_organization_id = sqlc.arg(id)::uuid))::boolean AS referenced;

-- name: DeleteOrganization :execrows
-- Members, the pricing group assignment and invoicing requirements go with it
-- through ON DELETE CASCADE.
DELETE FROM organizations WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: GetOrganizationDetail :one
SELECT o.*, pg.id AS pricing_group_id, pg.name AS pricing_group_name,
       COALESCE(a.version, 0)::bigint AS pricing_group_assignment_version,
       (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id)::bigint AS member_count
FROM organizations o
LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
LEFT JOIN pricing_groups pg ON pg.id = a.pricing_group_id
WHERE o.id = sqlc.arg(id);

-- name: ListOrganizations :many
SELECT o.*, pg.id AS pricing_group_id, pg.name AS pricing_group_name,
       COALESCE(a.version, 0)::bigint AS pricing_group_assignment_version,
       (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id)::bigint AS member_count
FROM organizations o
LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
LEFT JOIN pricing_groups pg ON pg.id = a.pricing_group_id
WHERE (sqlc.arg(search)::text = '' OR lower(o.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.contact_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.locality) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.contact_email) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(pg.name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(active)::boolean IS NULL OR o.active = sqlc.narg(active)::boolean)
  AND (sqlc.narg(kind)::text IS NULL OR o.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(pricing_group_id)::uuid IS NULL OR a.pricing_group_id = sqlc.narg(pricing_group_id)::uuid)
ORDER BY o.active DESC, lower(o.name), o.id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountOrganizations :one
SELECT count(*) FROM organizations o
LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
LEFT JOIN pricing_groups pg ON pg.id = a.pricing_group_id
WHERE (sqlc.arg(search)::text = '' OR lower(o.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.contact_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.locality) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(o.contact_email) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(pg.name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(active)::boolean IS NULL OR o.active = sqlc.narg(active)::boolean)
  AND (sqlc.narg(kind)::text IS NULL OR o.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(pricing_group_id)::uuid IS NULL OR a.pricing_group_id = sqlc.narg(pricing_group_id)::uuid);

-- name: UpdateOrganization :one
UPDATE organizations SET name = sqlc.arg(name), kind = sqlc.arg(kind), active = sqlc.arg(active),
    address_line = sqlc.arg(address_line), postal_code = sqlc.arg(postal_code), locality = sqlc.arg(locality),
    country_code = sqlc.arg(country_code), contact_name = sqlc.arg(contact_name), contact_email = sqlc.arg(contact_email),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: ListOrganizationMembers :many
SELECT m.person_id, btrim(p.first_name || ' ' || p.last_name) AS display_name, m.added_at
FROM organization_members m JOIN people p ON p.id = m.person_id
WHERE m.organization_id = sqlc.arg(organization_id)
ORDER BY lower(p.last_name), lower(p.first_name), p.id;

-- name: AddOrganizationMember :one
INSERT INTO organization_members (organization_id, person_id)
VALUES (sqlc.arg(organization_id), sqlc.arg(person_id))
RETURNING added_at;

-- name: RemoveOrganizationMember :one
DELETE FROM organization_members
WHERE organization_id = sqlc.arg(organization_id) AND person_id = sqlc.arg(person_id)
RETURNING person_id;

-- name: ListActiveOrganizationsOfPeople :many
SELECT m.person_id, o.id AS organization_id, o.name AS organization_name
FROM organization_members m JOIN organizations o ON o.id = m.organization_id
WHERE o.active AND m.person_id = ANY(sqlc.arg(person_ids)::uuid[])
ORDER BY m.person_id, lower(o.name), o.id;

-- name: SearchBillingParties :many
-- A whole first or last name that equals the search leads, so short names are not lost behind the limit.
SELECT party_kind, party_id, display_name, organization_kind, pricing_group_id, pricing_group_name,
       pricing_group_assignment_version FROM (
    SELECT 'person'::text AS party_kind, p.id AS party_id, btrim(p.first_name || ' ' || p.last_name) AS display_name,
           NULL::text AS organization_kind, NULL::uuid AS pricing_group_id, NULL::text AS pricing_group_name,
           0::bigint AS pricing_group_assignment_version,
           lower(p.last_name || ' ' || p.first_name) AS ordering
    FROM people p
    WHERE (sqlc.arg(search)::text = ''
           OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
           OR lower(btrim(p.email)) = lower(sqlc.arg(search)::text)
           OR (sqlc.arg(match_email_part)::boolean
               AND strpos(lower(p.email), lower(sqlc.arg(search)::text)) > 0))
      AND (NOT sqlc.arg(checked_in)::boolean
           OR EXISTS (SELECT 1 FROM visits v WHERE v.person_id = p.id AND v.status = 'checked_in'))
    UNION ALL
    SELECT 'organization'::text, o.id, o.name, o.kind, pg.id, pg.name,
           COALESCE(a.version, 0)::bigint, lower(o.name)
    FROM organizations o
    LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
    LEFT JOIN pricing_groups pg ON pg.id = a.pricing_group_id
    WHERE o.active AND NOT sqlc.arg(checked_in)::boolean
      AND (sqlc.arg(search)::text = '' OR lower(o.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
) parties
ORDER BY strpos(' ' || lower(display_name) || ' ', ' ' || lower(sqlc.arg(search)::text) || ' ') > 0 DESC,
         ordering, party_id
LIMIT sqlc.arg(page_limit);

-- name: SearchMachineJobOperators :many
SELECT p.id AS person_id, btrim(p.first_name || ' ' || p.last_name) AS display_name
FROM people p JOIN accounts a ON a.person_id = p.id AND a.status = 'enabled'
WHERE (sqlc.arg(search)::text = ''
       OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(btrim(p.email)) = lower(sqlc.arg(search)::text)
       OR (sqlc.arg(match_email_part)::boolean
           AND strpos(lower(p.email), lower(sqlc.arg(search)::text)) > 0))
  AND (NOT sqlc.arg(checked_in)::boolean
       OR EXISTS (SELECT 1 FROM visits v WHERE v.person_id = p.id AND v.status = 'checked_in'))
ORDER BY strpos(' ' || lower(p.first_name || ' ' || p.last_name) || ' ', ' ' || lower(sqlc.arg(search)::text) || ' ') > 0 DESC,
         lower(p.last_name), lower(p.first_name), p.id
LIMIT sqlc.arg(page_limit);

-- name: GetBillingPerson :one
SELECT p.id, btrim(p.first_name || ' ' || p.last_name) AS display_name
FROM people p
WHERE p.id = sqlc.arg(id);

-- name: GetBillingOrganization :one
SELECT o.id, o.name AS display_name, o.kind AS organization_kind,
       pg.id AS pricing_group_id, pg.name AS pricing_group_name,
       COALESCE(a.version, 0)::bigint AS pricing_group_assignment_version
FROM organizations o
LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
LEFT JOIN pricing_groups pg ON pg.id = a.pricing_group_id
WHERE o.id = sqlc.arg(id);

-- name: GetMachineJobOperator :one
SELECT p.id AS person_id, btrim(p.first_name || ' ' || p.last_name) AS display_name
FROM people p
WHERE p.id = sqlc.arg(id);

-- name: OperatorExists :one
SELECT EXISTS (SELECT 1 FROM accounts WHERE person_id = sqlc.arg(person_id) AND status = 'enabled');

-- name: BillingPersonExists :one
SELECT EXISTS (SELECT 1 FROM people WHERE id = sqlc.arg(id));

-- name: ActiveOrganizationExists :one
SELECT EXISTS (SELECT 1 FROM organizations WHERE id = sqlc.arg(id) AND active);

-- name: CreatePricingGroup :one
INSERT INTO pricing_groups (id, name, description, is_default, position)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.narg(description), sqlc.arg(is_default),
    (SELECT COALESCE(max(position), 0) + 1 FROM pricing_groups)) RETURNING *;

-- name: ClearDefaultPricingGroup :exec
UPDATE pricing_groups SET is_default = false, version = version + 1, updated_at = now()
WHERE is_default AND id <> sqlc.arg(except_id);

-- name: ListPricingGroups :many
-- In the order they are checked: the default group last, because it takes everybody else.
SELECT * FROM pricing_groups ORDER BY active DESC, is_default, position, lower(name), id;

-- name: SetPricingGroupPosition :exec
UPDATE pricing_groups SET position = sqlc.arg(position), updated_at = now() WHERE id = sqlc.arg(id);

-- name: DeletePricingGroup :execrows
-- Its rates and members go with it; snapshots of jobs keep their copy of the rates.
DELETE FROM pricing_groups WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND NOT is_default;

-- name: ClearPricingGroupMembers :exec
WITH roles_gone AS (DELETE FROM role_pricing_groups r WHERE r.pricing_group_id = sqlc.arg(pricing_group_id)),
     kinds_gone AS (DELETE FROM organization_kind_pricing_groups k WHERE k.pricing_group_id = sqlc.arg(pricing_group_id))
DELETE FROM organization_pricing_group_assignments a WHERE a.pricing_group_id = sqlc.arg(pricing_group_id);

-- name: GetPricingGroup :one
SELECT * FROM pricing_groups WHERE id = sqlc.arg(id);

-- name: GetPricingGroupForUpdate :one
SELECT * FROM pricing_groups WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: GetDefaultPricingGroup :one
SELECT * FROM pricing_groups WHERE is_default AND active;

-- name: UpdatePricingGroup :one
UPDATE pricing_groups SET name = sqlc.arg(name), description = sqlc.narg(description), active = sqlc.arg(active),
    is_default = sqlc.arg(is_default), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CreatePricingRule :one
INSERT INTO pricing_rules (id, pricing_group_id, kind, process_id, material_type_id, material_unit, measure, block_size, rate, material_id, material_type_variant_id)
VALUES (sqlc.arg(id), sqlc.arg(pricing_group_id), sqlc.arg(kind), sqlc.narg(process_id), sqlc.narg(material_type_id), sqlc.narg(material_unit), sqlc.narg(measure), sqlc.narg(block_size), sqlc.arg(rate), sqlc.narg(material_id),
    sqlc.narg(material_type_variant_id))
RETURNING *;

-- name: ListPricingRulesByGroup :many
-- Rules of articles in the recycle bin are left out.
SELECT r.*, mt.name AS material_type_name, ma.name AS material_name, ma.display_id AS material_display_id, ma.unit AS article_unit,
       v.name AS material_type_variant_name
FROM pricing_rules r
LEFT JOIN material_types mt ON mt.id = r.material_type_id
LEFT JOIN material_type_variants v ON v.id = r.material_type_variant_id
LEFT JOIN materials ma ON ma.id = r.material_id
WHERE r.pricing_group_id = sqlc.arg(pricing_group_id) AND (ma.id IS NULL OR ma.deleted_at IS NULL)
ORDER BY r.active DESC, r.kind, lower(mt.name) NULLS FIRST, lower(v.name) NULLS FIRST, lower(ma.name) NULLS FIRST, r.process_id NULLS FIRST, r.measure NULLS FIRST, r.id;

-- name: GetPricingRuleForUpdate :one
SELECT * FROM pricing_rules WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: UpdatePricingRule :one
UPDATE pricing_rules SET kind = sqlc.arg(kind), process_id = sqlc.narg(process_id),
    material_type_id = sqlc.narg(material_type_id), material_unit = sqlc.narg(material_unit), measure = sqlc.narg(measure),
    block_size = sqlc.narg(block_size), rate = sqlc.arg(rate), material_id = sqlc.narg(material_id),
    material_type_variant_id = sqlc.narg(material_type_variant_id), active = sqlc.arg(active), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: GetActivePricingRulesByGroup :many
-- The rates that count for the group: its own, and the normal ones for whatever it does not price itself.
SELECT r.* FROM pricing_rules_in_effect e JOIN pricing_rules r ON r.id = e.pricing_rule_id
WHERE e.pricing_group_id = sqlc.arg(pricing_group_id)
ORDER BY r.kind, r.material_type_id NULLS FIRST, r.process_id NULLS FIRST, r.id;

-- The first active group, in the order of the groups, that one of the person's roles is in.
-- name: GetPersonRolePricingGroup :one
SELECT pg.* FROM person_roles pr
JOIN role_pricing_groups rpg ON rpg.role_id = pr.role_id
JOIN pricing_groups pg ON pg.id = rpg.pricing_group_id
WHERE pr.person_id = sqlc.arg(person_id) AND pg.active
ORDER BY pg.is_default, pg.position, lower(pg.name), pg.id
LIMIT 1;

-- name: LockPricingMembers :exec
SELECT pg_advisory_xact_lock(hashtextextended('role_pricing_groups', 0));

-- name: ListRolePricingGroups :many
-- Every role with the group it is in, or none: then its holders pay the normal prices.
SELECT r.id AS role_id, r.name AS role_name, rpg.pricing_group_id
FROM roles r LEFT JOIN role_pricing_groups rpg ON rpg.role_id = r.id
ORDER BY lower(r.name), r.id;

-- name: DeleteRolePricingGroup :exec
DELETE FROM role_pricing_groups WHERE role_id = sqlc.arg(role_id);

-- name: UpsertRolePricingGroup :exec
INSERT INTO role_pricing_groups (role_id, pricing_group_id, updated_by_account_id)
VALUES (sqlc.arg(role_id), sqlc.arg(pricing_group_id), sqlc.arg(updated_by_account_id))
ON CONFLICT (role_id) DO UPDATE SET pricing_group_id = EXCLUDED.pricing_group_id,
    updated_by_account_id = EXCLUDED.updated_by_account_id, updated_at = now();

-- name: ListOrganizationKindPricingGroups :many
SELECT organization_kind, pricing_group_id FROM organization_kind_pricing_groups ORDER BY organization_kind;

-- name: DeleteOrganizationKindPricingGroup :exec
DELETE FROM organization_kind_pricing_groups WHERE organization_kind = sqlc.arg(organization_kind);

-- name: UpsertOrganizationKindPricingGroup :exec
INSERT INTO organization_kind_pricing_groups (organization_kind, pricing_group_id, updated_by_account_id)
VALUES (sqlc.arg(organization_kind), sqlc.arg(pricing_group_id), sqlc.arg(updated_by_account_id))
ON CONFLICT (organization_kind) DO UPDATE SET pricing_group_id = EXCLUDED.pricing_group_id,
    updated_by_account_id = EXCLUDED.updated_by_account_id, updated_at = now();

-- name: ListOrganizationPricingExceptions :many
-- The organizations entered by name, which do not pay what their kind pays.
SELECT o.id AS organization_id, o.name AS organization_name, o.kind AS organization_kind, a.pricing_group_id, a.version
FROM organization_pricing_group_assignments a JOIN organizations o ON o.id = a.organization_id
ORDER BY lower(o.name), o.id;

-- name: RoleExists :one
SELECT EXISTS (SELECT 1 FROM roles WHERE id = sqlc.arg(id));

-- name: GetOrganizationPricingGroup :one
-- The group the organization is entered in by name, else the group of its kind.
SELECT pg.* FROM organizations o
LEFT JOIN organization_pricing_group_assignments a ON a.organization_id = o.id
LEFT JOIN organization_kind_pricing_groups k ON k.organization_kind = o.kind
JOIN pricing_groups pg ON pg.id = COALESCE(a.pricing_group_id, k.pricing_group_id)
WHERE o.id = sqlc.arg(organization_id) AND pg.active;

-- name: UpsertOrganizationPricingAssignment :one
INSERT INTO organization_pricing_group_assignments (organization_id, pricing_group_id, assigned_by_account_id)
VALUES (sqlc.arg(organization_id), sqlc.arg(pricing_group_id), sqlc.arg(assigned_by_account_id))
ON CONFLICT (organization_id) DO UPDATE SET pricing_group_id = EXCLUDED.pricing_group_id,
    assigned_by_account_id = EXCLUDED.assigned_by_account_id, version = organization_pricing_group_assignments.version + 1, updated_at = now()
WHERE organization_pricing_group_assignments.version = sqlc.arg(expected_version)
RETURNING *;

-- name: DeleteOrganizationPricingAssignment :one
DELETE FROM organization_pricing_group_assignments WHERE organization_id = sqlc.arg(organization_id) AND version = sqlc.arg(expected_version) RETURNING organization_id;

-- name: CreateMaterial :one
INSERT INTO materials (id, display_id, name, material_type_id, color_name, color_hex, unit, low_stock_threshold, variant, variant_id, manufacturer, package_size, count_label, storage_location, notes)
VALUES (sqlc.arg(id), sqlc.arg(display_id), sqlc.arg(name), sqlc.arg(material_type_id), sqlc.narg(color_name), sqlc.narg(color_hex), sqlc.arg(unit), sqlc.narg(low_stock_threshold),
    sqlc.narg(variant), sqlc.narg(variant_id), sqlc.narg(manufacturer), sqlc.narg(package_size), sqlc.narg(count_label), sqlc.narg(storage_location), sqlc.narg(notes)) RETURNING *;

-- name: CreateMaterialBalance :one
INSERT INTO material_balances (material_id) VALUES (sqlc.arg(material_id)) RETURNING *;

-- name: UpsertMaterialFilamentProperties :one
INSERT INTO material_filament_properties (material_id, diameter_mm)
VALUES (sqlc.arg(material_id), sqlc.arg(diameter_mm))
ON CONFLICT (material_id) DO UPDATE SET diameter_mm=EXCLUDED.diameter_mm, updated_at=now()
RETURNING *;

-- name: DeleteMaterialFilamentProperties :exec
DELETE FROM material_filament_properties WHERE material_id=sqlc.arg(material_id);

-- name: GetMaterial :one
SELECT m.*, mt.name AS material_type_name, mt.kind AS material_kind, mt.code AS material_type_code, mt.machine_use,
       b.quantity, b.inventory_value, b.average_unit_cost, b.version AS inventory_version, b.updated_at AS balance_updated_at,
       (COALESCE(-sum(t.quantity_delta) FILTER (WHERE t.quantity_delta < 0 AND t.kind NOT IN ('order_sale', 'order_sale_reversal') AND t.occurred_at >= now() - interval '30 days'), 0)
        + GREATEST(COALESCE(-sum(t.quantity_delta) FILTER (WHERE t.kind IN ('order_sale', 'order_sale_reversal') AND t.occurred_at >= now() - interval '30 days'), 0), 0))::numeric AS recent_consumption,
       fp.diameter_mm,
       COALESCE((SELECT sum(filament_spool_remaining(sp.id)) FROM filament_spools sp WHERE sp.material_id = m.id AND sp.lifecycle = 'active'), 0)::numeric AS assigned_quantity,
       dp.first_name AS deleted_by_first_name, dp.last_name AS deleted_by_last_name
FROM materials m JOIN material_balances b ON b.material_id = m.id
JOIN material_types mt ON mt.id = m.material_type_id
LEFT JOIN material_filament_properties fp ON fp.material_id=m.id
LEFT JOIN inventory_transactions t ON t.material_id = m.id AND t.deleted_at IS NULL
LEFT JOIN accounts da ON da.id = m.deleted_by
LEFT JOIN people dp ON dp.id = da.person_id
WHERE m.id = sqlc.arg(id)
GROUP BY m.id, mt.id, b.material_id, fp.material_id, dp.id;

-- name: GetMaterialForUpdate :one
SELECT m.*, b.quantity, b.inventory_value, b.average_unit_cost, b.version AS inventory_version, b.updated_at AS balance_updated_at
FROM materials m JOIN material_balances b ON b.material_id = m.id
WHERE m.id = sqlc.arg(id)
FOR UPDATE OF b, m;

-- name: ListMaterials :many
SELECT m.*, mt.name AS material_type_name, mt.kind AS material_kind, mt.code AS material_type_code, mt.machine_use,
       b.quantity, b.inventory_value, b.average_unit_cost, b.version AS inventory_version, b.updated_at AS balance_updated_at,
       (COALESCE(-sum(t.quantity_delta) FILTER (WHERE t.quantity_delta < 0 AND t.kind NOT IN ('order_sale', 'order_sale_reversal') AND t.occurred_at >= now() - interval '30 days'), 0)
        + GREATEST(COALESCE(-sum(t.quantity_delta) FILTER (WHERE t.kind IN ('order_sale', 'order_sale_reversal') AND t.occurred_at >= now() - interval '30 days'), 0), 0))::numeric AS recent_consumption,
       fp.diameter_mm,
       COALESCE((SELECT sum(filament_spool_remaining(sp.id)) FROM filament_spools sp WHERE sp.material_id = m.id AND sp.lifecycle = 'active'), 0)::numeric AS assigned_quantity,
       dp.first_name AS deleted_by_first_name, dp.last_name AS deleted_by_last_name
FROM materials m JOIN material_balances b ON b.material_id = m.id
JOIN material_types mt ON mt.id = m.material_type_id
LEFT JOIN material_filament_properties fp ON fp.material_id=m.id
LEFT JOIN inventory_transactions t ON t.material_id = m.id AND t.deleted_at IS NULL
LEFT JOIN accounts da ON da.id = m.deleted_by
LEFT JOIN people dp ON dp.id = da.person_id
WHERE m.deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(m.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.code) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.variant, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(m.manufacturer, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.color_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(m.storage_location, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.notes, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(material_type_id)::uuid IS NULL OR m.material_type_id = sqlc.narg(material_type_id)::uuid)
  AND (sqlc.arg(kind)::text = '' OR mt.kind = sqlc.arg(kind)::text)
  AND (sqlc.arg(stock_state)::text = '' OR
       (sqlc.arg(stock_state)::text = 'empty' AND b.quantity = 0) OR
       (sqlc.arg(stock_state)::text = 'low_stock' AND b.quantity > 0 AND m.low_stock_threshold IS NOT NULL AND b.quantity <= m.low_stock_threshold) OR
       (sqlc.arg(stock_state)::text = 'in_stock' AND b.quantity > 0 AND (m.low_stock_threshold IS NULL OR b.quantity > m.low_stock_threshold)))
GROUP BY m.id, mt.id, b.material_id, fp.material_id, dp.id
ORDER BY m.active DESC, lower(m.name), m.id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountMaterials :one
SELECT count(*) FROM materials m JOIN material_balances b ON b.material_id = m.id
JOIN material_types mt ON mt.id = m.material_type_id
WHERE m.deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(m.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(mt.code) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.variant, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(m.manufacturer, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.color_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(m.storage_location, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(m.notes, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (sqlc.narg(material_type_id)::uuid IS NULL OR m.material_type_id = sqlc.narg(material_type_id)::uuid)
  AND (sqlc.arg(kind)::text = '' OR mt.kind = sqlc.arg(kind)::text)
  AND (sqlc.arg(stock_state)::text = '' OR
       (sqlc.arg(stock_state)::text = 'empty' AND b.quantity = 0) OR
       (sqlc.arg(stock_state)::text = 'low_stock' AND b.quantity > 0 AND m.low_stock_threshold IS NOT NULL AND b.quantity <= m.low_stock_threshold) OR
       (sqlc.arg(stock_state)::text = 'in_stock' AND b.quantity > 0 AND (m.low_stock_threshold IS NULL OR b.quantity > m.low_stock_threshold)));

-- name: TotalInventoryValue :one
SELECT COALESCE(sum(b.inventory_value), 0)::numeric FROM material_balances b JOIN materials m ON m.id = b.material_id WHERE m.deleted_at IS NULL;

-- name: UpdateMaterial :one
UPDATE materials SET name = sqlc.arg(name), material_type_id = sqlc.arg(material_type_id), color_name = sqlc.narg(color_name), color_hex = sqlc.narg(color_hex), unit = sqlc.arg(unit),
    active = sqlc.arg(active), low_stock_threshold = sqlc.narg(low_stock_threshold), variant = sqlc.narg(variant), variant_id = sqlc.narg(variant_id),
    manufacturer = sqlc.narg(manufacturer),
    package_size = sqlc.narg(package_size), count_label = sqlc.narg(count_label), storage_location = sqlc.narg(storage_location), notes = sqlc.narg(notes),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: UpdateMaterialBalance :one
UPDATE material_balances SET quantity = sqlc.arg(quantity), inventory_value = sqlc.arg(inventory_value),
    average_unit_cost = sqlc.arg(average_unit_cost), version = version + 1, updated_at = now()
WHERE material_id = sqlc.arg(material_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: EnableInventoryUnitConversion :exec
-- Lets this transaction rewrite the quantities and unit costs of ledger rows; the immutability trigger checks the setting.
SELECT set_config('makerspace.inventory_unit_conversion', 'on', true);

-- name: DisableInventoryUnitConversion :exec
SELECT set_config('makerspace.inventory_unit_conversion', 'off', true);

-- name: ConvertMaterialLedgerUnit :exec
-- Expresses the ledger of an article (entries in the recycle bin included) in a new unit of its dimension. The inventory
-- value of every entry stays.
UPDATE inventory_transactions SET
    quantity_delta = round(quantity_delta * material_unit_factor(sqlc.arg(old_unit)::text) / material_unit_factor(sqlc.arg(new_unit)::text), 6),
    unit_acquisition_cost = round(unit_acquisition_cost * material_unit_factor(sqlc.arg(new_unit)::text) / material_unit_factor(sqlc.arg(old_unit)::text), 6)
WHERE material_id = sqlc.arg(material_id);

-- name: ConvertMaterialBalanceUnit :exec
UPDATE material_balances SET
    quantity = round(quantity * material_unit_factor(sqlc.arg(old_unit)::text) / material_unit_factor(sqlc.arg(new_unit)::text), 6),
    average_unit_cost = round(average_unit_cost * material_unit_factor(sqlc.arg(new_unit)::text) / material_unit_factor(sqlc.arg(old_unit)::text), 6),
    version = version + 1, updated_at = now()
WHERE material_id = sqlc.arg(material_id);

-- name: ConvertMaterialRunUsagesUnit :exec
-- Usages count in the unit of their article; those of this article follow it. Usages that carry no unit yet count in old_unit.
UPDATE machine_run_usages SET
    quantity = round(quantity * material_unit_factor(sqlc.arg(old_unit)::text) / material_unit_factor(sqlc.arg(new_unit)::text), 6),
    material_unit = sqlc.arg(new_unit)::text
WHERE material_id = sqlc.arg(material_id) AND COALESCE(material_unit, sqlc.arg(old_unit)::text) = sqlc.arg(old_unit)::text;

-- name: ConvertStockArticleRulesUnit :exec
-- A stock_article rate is per unit of the article.
UPDATE pricing_rules SET
    rate = round(rate * material_unit_factor(sqlc.arg(new_unit)::text) / material_unit_factor(sqlc.arg(old_unit)::text), 6),
    version = version + 1, updated_at = now()
WHERE kind = 'stock_article' AND material_id = sqlc.arg(material_id);

-- name: ConvertMaterialRulesUnit :execrows
-- Material rules of a type (type and variant rates) are per its reference unit; a unit change keeps their price.
UPDATE pricing_rules SET
    rate = round(rate * material_unit_factor(sqlc.arg(new_unit)::text) / material_unit_factor(sqlc.arg(old_unit)::text), 6),
    version = version + 1, updated_at = now()
WHERE kind = 'material' AND material_type_id = sqlc.arg(material_type_id);

-- name: ConvertExternalRunUsagesUnit :exec
-- Usages of material the recipient brought, named only by type, count in the type's unit.
UPDATE machine_run_usages SET
    quantity = round(quantity * material_unit_factor(sqlc.arg(old_unit)::text) / material_unit_factor(sqlc.arg(new_unit)::text), 6),
    material_unit = sqlc.arg(new_unit)::text
WHERE material_id IS NULL AND material_type_id = sqlc.arg(material_type_id) AND material_unit = sqlc.arg(old_unit)::text;

-- name: InsertInventoryTransaction :one
INSERT INTO inventory_transactions (id, material_id, kind, quantity_delta, unit_acquisition_cost, inventory_value_delta,
    total_purchase_price, occurred_at, supplier, note, adjustment_reason, run_usage_id, actor_account_id, purchase_reference, order_item_id)
VALUES (sqlc.arg(id), sqlc.arg(material_id), sqlc.arg(kind), sqlc.arg(quantity_delta), sqlc.arg(unit_acquisition_cost), sqlc.arg(inventory_value_delta),
    sqlc.narg(total_purchase_price), sqlc.arg(occurred_at), sqlc.narg(supplier), sqlc.narg(note), sqlc.narg(adjustment_reason), sqlc.narg(run_usage_id), sqlc.narg(actor_account_id), sqlc.narg(purchase_reference), sqlc.narg(order_item_id))
RETURNING *;

-- name: GetOrderItemSaleTransaction :one
SELECT * FROM inventory_transactions WHERE order_item_id = sqlc.arg(order_item_id) AND kind = 'order_sale' AND deleted_at IS NULL;

-- name: OrderItemHasSaleReversal :one
SELECT EXISTS(SELECT 1 FROM inventory_transactions WHERE order_item_id = sqlc.arg(order_item_id) AND kind = 'order_sale_reversal')::boolean;

-- name: ListInventoryTransactions :many
SELECT t.*, j.id AS machine_job_id, j.display_id AS machine_job_display_id,
       o.id AS order_id, o.reference AS order_reference,
       pe.first_name AS actor_first_name, pe.last_name AS actor_last_name
FROM inventory_transactions t
LEFT JOIN accounts ac ON ac.id = t.actor_account_id
LEFT JOIN people pe ON pe.id = ac.person_id
LEFT JOIN machine_run_usages u ON u.id = t.run_usage_id
LEFT JOIN machine_runs ur ON ur.id = u.run_id
LEFT JOIN order_items oi ON oi.id = t.order_item_id
LEFT JOIN orders o ON o.id = oi.order_id
LEFT JOIN machine_jobs j ON j.id = ur.job_id AND j.deleted_at IS NULL
WHERE t.material_id = sqlc.arg(material_id) AND t.deleted_at IS NULL
ORDER BY t.occurred_at DESC, t.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountInventoryTransactions :one
SELECT count(*) FROM inventory_transactions WHERE material_id = sqlc.arg(material_id) AND deleted_at IS NULL;

-- name: CreateFilamentSpool :one
INSERT INTO filament_spools (id, display_id, material_id, initial_net_weight_g, tare_weight_g, acquired_on, acquisition_reference, storage_location, notes)
VALUES (sqlc.arg(id), sqlc.arg(display_id), sqlc.arg(material_id), sqlc.arg(initial_net_weight_g), sqlc.narg(tare_weight_g), sqlc.narg(acquired_on),
    sqlc.narg(acquisition_reference), sqlc.narg(storage_location), sqlc.narg(notes))
RETURNING *;

-- name: LockSpoolLabelPrefix :exec
-- Serializes label numbering per prefix so two registrations cannot pick the same free number.
SELECT pg_advisory_xact_lock(hashtext('filament_spool_label:' || sqlc.arg(prefix)::text));

-- name: ListActiveSpoolLabelsWithPrefix :many
SELECT display_id FROM filament_spools
WHERE lifecycle = 'active' AND left(display_id, length(sqlc.arg(prefix)::text)) = sqlc.arg(prefix)::text;

-- name: ActiveSpoolLabelTaken :one
SELECT EXISTS (SELECT 1 FROM filament_spools WHERE lifecycle = 'active' AND display_id = sqlc.arg(display_id) AND id <> sqlc.arg(id))::boolean;

-- name: GetFilamentSpool :one
SELECT s.id, s.display_id, s.material_id, s.initial_net_weight_g, s.lifecycle, s.archived_at, s.retired_outcome, s.retired_quantity,
       s.tare_weight_g, s.acquired_on, s.acquisition_reference, s.storage_location, s.notes, s.accepted_reading, s.version, s.created_at, s.updated_at,
       m.display_id AS material_display_id, m.name AS material_name, mt.name AS material_type_name, m.color_name, m.color_hex, m.unit,
       m.manufacturer, m.deleted_at AS material_deleted_at,
       filament_spool_remaining(s.id)::numeric AS remaining_quantity,
       (pa.id IS NOT NULL)::boolean AS mounted,
       mu.machine_id AS mount_machine_id, mc.name AS mount_machine_name, mu.name AS mount_input_unit_name,
       pl.id AS mount_slot_id, pl.name AS mount_slot_name,
       rp.first_name AS retired_by_first_name, rp.last_name AS retired_by_last_name,
       (ro.ran_out_at IS NOT NULL)::boolean AS ran_out, COALESCE(ro.ran_out_run_display_id, '')::text AS ran_out_run_display_id
FROM filament_spools s
JOIN materials m ON m.id=s.material_id
JOIN material_types mt ON mt.id=m.material_type_id
LEFT JOIN printer_spool_assignments pa ON pa.spool_id=s.id AND pa.unmounted_at IS NULL
LEFT JOIN printer_slots pl ON pl.id=pa.slot_id
LEFT JOIN printer_input_units mu ON mu.id=pl.input_unit_id
LEFT JOIN machines mc ON mc.id=mu.machine_id
LEFT JOIN accounts ra ON ra.id=s.retired_by
LEFT JOIN people rp ON rp.id=ra.person_id
LEFT JOIN LATERAL (
    -- An active spool ran out during a print when a segment it fed was followed by a segment on another (or no)
    -- spool in the latest report of a run that is not deleted, and nobody weighed, corrected or mounted it since.
    SELECT n.started_at AS ran_out_at, r.display_id AS ran_out_run_display_id
    FROM machine_run_reported_usage_segments g
    JOIN machine_run_reported_usage_items i ON i.id = g.item_id
    JOIN machine_runs r ON r.id = i.run_id AND r.deleted_at IS NULL
    JOIN machine_run_reported_usage_segments n ON n.item_id = g.item_id AND n.segment_index = g.segment_index + 1
    WHERE s.lifecycle = 'active' AND g.spool_id = s.id AND n.spool_id IS DISTINCT FROM s.id
      AND i.report_revision = (SELECT max(x.report_revision) FROM machine_run_reported_usage_items x WHERE x.run_id = i.run_id)
      AND NOT EXISTS (SELECT 1 FROM printer_spool_assignments a WHERE a.spool_id = s.id AND a.mounted_at > n.started_at)
      AND NOT EXISTS (
          SELECT 1 FROM inventory_transactions t
          WHERE t.spool_id = s.id AND t.kind = 'adjustment' AND t.deleted_at IS NULL
            AND t.run_usage_id IS NULL AND t.created_at > n.started_at)
    ORDER BY n.started_at DESC, r.id
    LIMIT 1
) ro ON true
WHERE s.id=sqlc.arg(id);

-- name: GetFilamentSpoolForUpdate :one
SELECT * FROM filament_spools WHERE id=sqlc.arg(id) FOR UPDATE;

-- name: GetSpoolRemaining :one
SELECT filament_spool_remaining(sqlc.arg(id))::numeric;

-- name: ListFilamentSpools :many
SELECT s.id, s.display_id, s.material_id, s.initial_net_weight_g, s.lifecycle, s.archived_at, s.retired_outcome, s.retired_quantity,
       s.tare_weight_g, s.acquired_on, s.acquisition_reference, s.storage_location, s.notes, s.accepted_reading, s.version, s.created_at, s.updated_at,
       m.display_id AS material_display_id, m.name AS material_name, mt.name AS material_type_name, m.color_name, m.color_hex, m.unit,
       m.manufacturer, m.deleted_at AS material_deleted_at,
       filament_spool_remaining(s.id)::numeric AS remaining_quantity,
       (pa.id IS NOT NULL)::boolean AS mounted,
       mu.machine_id AS mount_machine_id, mc.name AS mount_machine_name, mu.name AS mount_input_unit_name,
       pl.id AS mount_slot_id, pl.name AS mount_slot_name,
       rp.first_name AS retired_by_first_name, rp.last_name AS retired_by_last_name,
       (ro.ran_out_at IS NOT NULL)::boolean AS ran_out, COALESCE(ro.ran_out_run_display_id, '')::text AS ran_out_run_display_id
FROM filament_spools s
JOIN materials m ON m.id=s.material_id
JOIN material_types mt ON mt.id=m.material_type_id
LEFT JOIN printer_spool_assignments pa ON pa.spool_id=s.id AND pa.unmounted_at IS NULL
LEFT JOIN printer_slots pl ON pl.id=pa.slot_id
LEFT JOIN printer_input_units mu ON mu.id=pl.input_unit_id
LEFT JOIN machines mc ON mc.id=mu.machine_id
LEFT JOIN accounts ra ON ra.id=s.retired_by
LEFT JOIN people rp ON rp.id=ra.person_id
LEFT JOIN LATERAL (
    -- An active spool ran out during a print when a segment it fed was followed by a segment on another (or no)
    -- spool in the latest report of a run that is not deleted, and nobody weighed, corrected or mounted it since.
    SELECT n.started_at AS ran_out_at, r.display_id AS ran_out_run_display_id
    FROM machine_run_reported_usage_segments g
    JOIN machine_run_reported_usage_items i ON i.id = g.item_id
    JOIN machine_runs r ON r.id = i.run_id AND r.deleted_at IS NULL
    JOIN machine_run_reported_usage_segments n ON n.item_id = g.item_id AND n.segment_index = g.segment_index + 1
    WHERE s.lifecycle = 'active' AND g.spool_id = s.id AND n.spool_id IS DISTINCT FROM s.id
      AND i.report_revision = (SELECT max(x.report_revision) FROM machine_run_reported_usage_items x WHERE x.run_id = i.run_id)
      AND NOT EXISTS (SELECT 1 FROM printer_spool_assignments a WHERE a.spool_id = s.id AND a.mounted_at > n.started_at)
      AND NOT EXISTS (
          SELECT 1 FROM inventory_transactions t
          WHERE t.spool_id = s.id AND t.kind = 'adjustment' AND t.deleted_at IS NULL
            AND t.run_usage_id IS NULL AND t.created_at > n.started_at)
    ORDER BY n.started_at DESC, r.id
    LIMIT 1
) ro ON true
WHERE m.deleted_at IS NULL
  AND (sqlc.arg(search)::text='' OR lower(s.display_id) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(m.name) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(m.display_id) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(m.manufacturer,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.storage_location,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.notes,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.acquisition_reference,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(mt.name) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(m.color_name,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(mc.name,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR EXISTS (SELECT 1 FROM filament_spool_identifiers i WHERE i.spool_id=s.id AND lower(i.value) LIKE '%'||lower(sqlc.arg(search)::text)||'%'))
  AND (sqlc.narg(material_id)::uuid IS NULL OR s.material_id=sqlc.narg(material_id))
  AND (sqlc.arg(lifecycle)::text='' OR s.lifecycle=sqlc.arg(lifecycle)::text)
  AND (sqlc.arg(location)::text='' OR lower(COALESCE(s.storage_location,'')) LIKE '%'||lower(sqlc.arg(location)::text)||'%')
  AND (sqlc.narg(mounted)::boolean IS NULL OR (pa.id IS NOT NULL) = sqlc.narg(mounted)::boolean)
  AND (sqlc.arg(manufacturer)::text='' OR lower(COALESCE(m.manufacturer,''))=lower(sqlc.arg(manufacturer)::text))
  AND (NOT sqlc.arg(consumable)::boolean OR s.lifecycle='active')
ORDER BY s.lifecycle, lower(s.display_id), s.id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountFilamentSpools :one
SELECT count(*)
FROM filament_spools s
JOIN materials m ON m.id=s.material_id
JOIN material_types mt ON mt.id=m.material_type_id
LEFT JOIN printer_spool_assignments pa ON pa.spool_id=s.id AND pa.unmounted_at IS NULL
LEFT JOIN printer_slots pl ON pl.id=pa.slot_id
LEFT JOIN printer_input_units mu ON mu.id=pl.input_unit_id
LEFT JOIN machines mc ON mc.id=mu.machine_id
WHERE m.deleted_at IS NULL
  AND (sqlc.arg(search)::text='' OR lower(s.display_id) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(m.name) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(m.display_id) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(m.manufacturer,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.storage_location,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.notes,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(s.acquisition_reference,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(mt.name) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(m.color_name,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR lower(COALESCE(mc.name,'')) LIKE '%'||lower(sqlc.arg(search)::text)||'%'
    OR EXISTS (SELECT 1 FROM filament_spool_identifiers i WHERE i.spool_id=s.id AND lower(i.value) LIKE '%'||lower(sqlc.arg(search)::text)||'%'))
  AND (sqlc.narg(material_id)::uuid IS NULL OR s.material_id=sqlc.narg(material_id))
  AND (sqlc.arg(lifecycle)::text='' OR s.lifecycle=sqlc.arg(lifecycle)::text)
  AND (sqlc.arg(location)::text='' OR lower(COALESCE(s.storage_location,'')) LIKE '%'||lower(sqlc.arg(location)::text)||'%')
  AND (sqlc.narg(mounted)::boolean IS NULL OR (pa.id IS NOT NULL) = sqlc.narg(mounted)::boolean)
  AND (sqlc.arg(manufacturer)::text='' OR lower(COALESCE(m.manufacturer,''))=lower(sqlc.arg(manufacturer)::text))
  AND (NOT sqlc.arg(consumable)::boolean OR s.lifecycle='active');

-- name: CountMaterialSpools :one
SELECT count(*) FROM filament_spools WHERE material_id=sqlc.arg(material_id);

-- name: UpdateFilamentSpool :one
UPDATE filament_spools SET tare_weight_g=sqlc.narg(tare_weight_g), acquired_on=sqlc.narg(acquired_on), acquisition_reference=sqlc.narg(acquisition_reference),
    storage_location=sqlc.narg(storage_location), notes=sqlc.narg(notes), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version)
RETURNING *;

-- name: AcceptSpoolReading :one
UPDATE filament_spools SET accepted_reading=sqlc.narg(reading), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version) AND lifecycle='active' RETURNING *;

-- name: BumpFilamentSpoolVersion :one
UPDATE filament_spools SET version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND version=sqlc.arg(expected_version) RETURNING *;

-- name: RetireFilamentSpool :one
UPDATE filament_spools SET lifecycle='archived', archived_at=sqlc.arg(archived_at), retired_outcome=sqlc.arg(retired_outcome),
    retired_quantity=sqlc.arg(retired_quantity), retired_by=sqlc.narg(retired_by), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND lifecycle='active' RETURNING *;

-- name: RestoreFilamentSpool :one
UPDATE filament_spools SET lifecycle='active', archived_at=NULL, retired_outcome=NULL, retired_quantity=NULL, retired_by=NULL,
    display_id=sqlc.arg(display_id), version=version+1, updated_at=now()
WHERE id=sqlc.arg(id) AND lifecycle='archived' RETURNING *;

-- name: UnmountFilamentSpool :execrows
UPDATE printer_spool_assignments SET unmounted_at=GREATEST(sqlc.arg(unmounted_at)::timestamptz, mounted_at + interval '1 microsecond'),
    unmounted_by_account_id=sqlc.narg(actor_account_id)
WHERE spool_id=sqlc.arg(spool_id) AND unmounted_at IS NULL;

-- name: AddFilamentSpoolIdentifier :one
INSERT INTO filament_spool_identifiers (id, spool_id, kind, value)
VALUES (sqlc.arg(id), sqlc.arg(spool_id), sqlc.arg(kind), sqlc.arg(value)) RETURNING *;

-- name: DeleteFilamentSpoolIdentifier :execrows
DELETE FROM filament_spool_identifiers WHERE id=sqlc.arg(id) AND spool_id=sqlc.arg(spool_id) AND retired_at IS NULL;

-- name: ListFilamentSpoolIdentifiers :many
SELECT * FROM filament_spool_identifiers WHERE spool_id=sqlc.arg(spool_id) AND retired_at IS NULL ORDER BY kind, id;

-- name: RetireSpoolIdentifiers :exec
UPDATE filament_spool_identifiers SET retired_at=sqlc.arg(retired_at) WHERE spool_id=sqlc.arg(spool_id) AND retired_at IS NULL;

-- name: RestoreSpoolIdentifiers :exec
-- Identifiers retired with the spool come back unless another spool uses the same value now.
UPDATE filament_spool_identifiers i SET retired_at=NULL
WHERE i.spool_id=sqlc.arg(spool_id) AND i.retired_at=sqlc.arg(retired_at)::timestamptz
  AND NOT EXISTS (SELECT 1 FROM filament_spool_identifiers o WHERE o.retired_at IS NULL AND o.kind=i.kind AND lower(o.value)=lower(i.value));

-- name: FindFilamentSpoolByIdentifier :one
SELECT spool_id FROM filament_spool_identifiers WHERE kind=sqlc.arg(kind) AND lower(value)=lower(sqlc.arg(value)) AND retired_at IS NULL;

-- name: FilamentSpoolIdentifierInUse :one
SELECT EXISTS(SELECT 1 FROM filament_spool_identifiers WHERE kind=sqlc.arg(kind) AND lower(value)=lower(sqlc.arg(value)) AND retired_at IS NULL);

-- name: GetFilamentSpoolPurchaseUnitCost :one
-- The unit cost of the spool's own purchase; existing-stock spools have none.
SELECT unit_acquisition_cost FROM inventory_transactions
WHERE spool_id=sqlc.arg(spool_id) AND kind='purchase' AND deleted_at IS NULL
ORDER BY occurred_at DESC, id DESC
LIMIT 1;

-- name: FilamentSpoolMounted :one
SELECT EXISTS(SELECT 1 FROM printer_spool_assignments WHERE spool_id=sqlc.arg(spool_id) AND unmounted_at IS NULL);

-- name: InsertSpoolInventoryTransaction :one
INSERT INTO inventory_transactions (id, material_id, kind, quantity_delta, unit_acquisition_cost, inventory_value_delta,
    total_purchase_price, occurred_at, supplier, note, adjustment_reason, run_usage_id, actor_account_id,
    spool_id, spool_display_id, purchase_reference)
VALUES (sqlc.arg(id), sqlc.arg(material_id), sqlc.arg(kind), sqlc.arg(quantity_delta), sqlc.arg(unit_acquisition_cost),
    sqlc.arg(inventory_value_delta), sqlc.narg(total_purchase_price), sqlc.arg(occurred_at), sqlc.narg(supplier),
    sqlc.narg(note), sqlc.narg(adjustment_reason), sqlc.narg(run_usage_id), sqlc.narg(actor_account_id),
    sqlc.arg(spool_id), sqlc.arg(spool_display_id), sqlc.narg(purchase_reference))
RETURNING *;

-- name: InsertSpoolTransfer :one
INSERT INTO inventory_transactions (id, material_id, kind, quantity_delta, unit_acquisition_cost, inventory_value_delta,
    occurred_at, note, adjustment_reason, actor_account_id, from_spool_id, from_spool_display_id,
    to_spool_id, to_spool_display_id, transfer_quantity)
VALUES (sqlc.arg(id), sqlc.arg(material_id), 'spool_transfer', 0, 0, 0, sqlc.arg(occurred_at), sqlc.narg(note),
    sqlc.narg(adjustment_reason), sqlc.narg(actor_account_id), sqlc.narg(from_spool_id),
    sqlc.narg(from_spool_display_id), sqlc.narg(to_spool_id), sqlc.narg(to_spool_display_id), sqlc.arg(transfer_quantity))
RETURNING *;

-- name: ListFilamentSpoolTransactions :many
SELECT t.*, j.id AS machine_job_id, j.display_id AS machine_job_display_id,
       o.id AS order_id, o.reference AS order_reference,
       pe.first_name AS actor_first_name, pe.last_name AS actor_last_name
FROM inventory_transactions t
LEFT JOIN accounts ac ON ac.id = t.actor_account_id
LEFT JOIN people pe ON pe.id = ac.person_id
LEFT JOIN machine_run_usages u ON u.id=t.run_usage_id
LEFT JOIN machine_runs ur ON ur.id=u.run_id
LEFT JOIN order_items oi ON oi.id = t.order_item_id
LEFT JOIN orders o ON o.id = oi.order_id
LEFT JOIN machine_jobs j ON j.id=ur.job_id AND j.deleted_at IS NULL
WHERE (t.spool_id=sqlc.arg(spool_id) OR t.from_spool_id=sqlc.arg(spool_id) OR t.to_spool_id=sqlc.arg(spool_id)) AND t.deleted_at IS NULL
ORDER BY t.occurred_at DESC, t.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountFilamentSpoolTransactions :one
SELECT count(*) FROM inventory_transactions
WHERE (spool_id=sqlc.arg(spool_id) OR from_spool_id=sqlc.arg(spool_id) OR to_spool_id=sqlc.arg(spool_id)) AND deleted_at IS NULL;

-- name: AllocatedMaterialQuantity :one
SELECT COALESCE(sum(filament_spool_remaining(s.id)), 0)::numeric
FROM filament_spools s
WHERE s.material_id=sqlc.arg(material_id) AND s.lifecycle='active';

-- name: DeleteFilamentSpool :execrows
DELETE FROM filament_spools WHERE id=sqlc.arg(id);

-- name: NextMachineJobSequence :one
SELECT nextval('machine_job_display_sequence')::bigint;

-- name: NextMachineRunSequence :one
SELECT nextval('machine_run_display_sequence')::bigint;

-- name: CreateMachineJob :one
INSERT INTO machine_jobs (id, display_id, machine_id, customer_person_id, customer_organization_id, operator_person_id, title, notes,
                          created_by_device_id)
VALUES (sqlc.arg(id), sqlc.arg(display_id), sqlc.arg(machine_id), sqlc.narg(customer_person_id), sqlc.narg(customer_organization_id),
        sqlc.narg(operator_person_id), sqlc.narg(title), sqlc.narg(notes), sqlc.narg(created_by_device_id))
RETURNING *;

-- name: GetMachineJobBase :one
SELECT * FROM machine_jobs WHERE id = sqlc.arg(id) AND deleted_at IS NULL;

-- name: GetArtifactReference :one
SELECT id, encode(sha256, 'hex')::text AS sha256, parser_status
FROM print_artifacts WHERE id = sqlc.arg(id);

-- name: GetMachineJobForUpdate :one
SELECT * FROM machine_jobs WHERE id = sqlc.arg(id) AND deleted_at IS NULL FOR UPDATE;

-- name: GetMachineJobRunSummary :one
SELECT job_id, run_count, started_at, ended_at, expected_end_at, running, runtime_seconds, COALESCE(derived_outcome, 'unknown')::text AS derived_outcome
FROM machine_job_run_summaries WHERE job_id = sqlc.arg(job_id);

-- name: InsertRunUsage :one
-- The usage keeps the unit of its article at the time, so a later unit change of the article converts it explicitly.
INSERT INTO machine_run_usages (id, run_id, material_id, spool_id, spool_display_id, ownership, external_material_name, quantity_basis, quantity, source_printer_event_id,
    estimation_method, calculation_version, estimate_quality, report_revision, staff_corrected, material_unit)
VALUES (sqlc.arg(id), sqlc.arg(run_id), sqlc.narg(material_id), sqlc.narg(spool_id), sqlc.narg(spool_display_id), sqlc.arg(ownership),
    sqlc.narg(external_material_name), sqlc.arg(quantity_basis), sqlc.arg(quantity), sqlc.narg(source_printer_event_id),
    sqlc.narg(estimation_method), sqlc.narg(calculation_version), sqlc.narg(estimate_quality), sqlc.narg(report_revision), sqlc.arg(staff_corrected),
    (SELECT m.unit FROM materials m WHERE m.id = sqlc.narg(material_id)::uuid)) RETURNING *;

-- name: ListRunUsagesForRuns :many
-- Material the recipient brought may carry only a type, a label, an article or none of them; a usage of a purged
-- article keeps its name and unit snapshot.
SELECT u.id, u.material_id, u.quantity, u.active, u.created_at, u.updated_at, u.ownership, u.spool_id, u.external_material_name, u.quantity_basis,
       u.source_printer_event_id, u.spool_display_id, u.run_id, u.estimation_method, u.calculation_version,
       u.estimate_quality, u.report_revision, u.staff_corrected, u.material_name AS material_name_snapshot, u.material_unit AS material_unit_snapshot,
       u.material_type_id AS own_material_type_id,
       COALESCE(u.external_material_name, m.name, u.material_name, et.name, CASE WHEN u.ownership = 'makerspace' THEN 'Deleted article' ELSE 'Own material' END)::text AS material_name_text,
       m.material_type_id, m.variant_id, m.variant AS variant_name,
       COALESCE(mt.name, et.name, CASE WHEN u.ownership = 'makerspace' THEN 'Deleted article' ELSE 'External' END)::text AS material_type_name,
       COALESCE(u.material_unit, m.unit, et.unit, 'g')::text AS unit
FROM machine_run_usages u
LEFT JOIN materials m ON m.id = u.material_id
LEFT JOIN material_types mt ON mt.id = m.material_type_id
LEFT JOIN material_types et ON et.id = u.material_type_id
WHERE u.run_id = ANY(sqlc.arg(run_ids)::uuid[]) AND u.active
ORDER BY lower(COALESCE(u.external_material_name, m.name, u.material_name, et.name, 'Own material')), u.id;

-- name: ListLatestReportedUsageItemsForRuns :many
SELECT i.* FROM machine_run_reported_usage_items i
WHERE i.run_id = ANY(sqlc.arg(run_ids)::uuid[])
  AND i.report_revision = (SELECT max(x.report_revision) FROM machine_run_reported_usage_items x WHERE x.run_id = i.run_id)
ORDER BY i.run_id, i.line_number;

-- name: ListLatestReportedUsageSegmentsForRuns :many
-- The segments of the latest report revision, with the article of the spool each one resolved to.
SELECT g.id, g.item_id, g.segment_index, g.input_unit_external_id, g.slot_external_id, g.started_at, g.start_layer,
       g.estimated_quantity_g, g.split, g.spool_id, g.customer_assignment_id, g.unregistered_spool_id,
       s.material_id AS spool_material_id
FROM machine_run_reported_usage_segments g
JOIN machine_run_reported_usage_items i ON i.id = g.item_id
LEFT JOIN filament_spools s ON s.id = g.spool_id
WHERE i.run_id = ANY(sqlc.arg(run_ids)::uuid[])
  AND i.report_revision = (SELECT max(x.report_revision) FROM machine_run_reported_usage_items x WHERE x.run_id = i.run_id)
ORDER BY g.item_id, g.segment_index;

-- name: GetCustomerFilamentMount :one
-- What staff said the customer filament of a mount is; the mount may be closed already.
SELECT a.customer_material_type_id, a.customer_color_name
FROM printer_spool_assignments a WHERE a.id = sqlc.arg(id) AND a.kind = 'customer';

-- name: ListActiveRunUsagesForUpdate :many
SELECT * FROM machine_run_usages WHERE run_id = sqlc.arg(run_id) AND active
ORDER BY material_id NULLS LAST, spool_id NULLS LAST, id FOR UPDATE;

-- name: GetRunUsageProvenance :one
-- Whether staff ever set the run's usage, whether a report was applied, and
-- whether a machine report is currently active.
SELECT
    EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = sqlc.arg(run_id) AND u.source_printer_event_id IS NULL) AS staff_usage,
    EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = sqlc.arg(run_id) AND u.source_printer_event_id = sqlc.arg(event_id)) AS report_applied,
    EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = sqlc.arg(run_id)) AS any_usage,
    EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = sqlc.arg(run_id) AND u.active AND u.source_printer_event_id IS NOT NULL) AS active_machine_usage;

-- name: DeactivateRunUsage :exec
UPDATE machine_run_usages SET active = false, updated_at = now() WHERE id = sqlc.arg(id) AND active;

-- name: CountRunUsages :one
SELECT count(*) FROM machine_run_usages WHERE run_id = sqlc.arg(run_id);

-- name: ListActiveJobRunIDs :many
SELECT id FROM machine_runs WHERE job_id = sqlc.arg(job_id) AND state IS DISTINCT FROM 'replaced' ORDER BY id;

-- name: ListJobRunsForUpdate :many
SELECT * FROM machine_runs WHERE job_id = sqlc.arg(job_id) ORDER BY id FOR UPDATE;

-- name: GetRunForUpdate :one
SELECT * FROM machine_runs WHERE id = sqlc.arg(id) AND deleted_at IS NULL FOR UPDATE;

-- name: GetRunBase :one
SELECT * FROM machine_runs WHERE id = sqlc.arg(id) AND deleted_at IS NULL;

-- name: SetRunSignageHidden :one
UPDATE machine_runs SET hidden_from_signage = sqlc.arg(hidden), updated_at = now()
WHERE id = sqlc.arg(id) AND deleted_at IS NULL
RETURNING *;

-- name: InsertManualRun :one
INSERT INTO machine_runs (id, display_id, machine_id, source, job_id, started_at, ended_at, outcome, history_complete)
VALUES (sqlc.arg(id), sqlc.arg(display_id), sqlc.arg(machine_id), 'manual', sqlc.arg(job_id), sqlc.arg(started_at), sqlc.arg(ended_at), sqlc.narg(outcome), true)
RETURNING *;

-- name: UpdateManualRunFacts :one
UPDATE machine_runs SET started_at = sqlc.arg(started_at), ended_at = sqlc.arg(ended_at), outcome = sqlc.narg(outcome),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'manual' AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: UpdateRecordedRunOutcome :one
UPDATE machine_runs SET outcome = sqlc.narg(outcome), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: BumpRunVersion :one
UPDATE machine_runs SET version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CancelManualRun :one
UPDATE machine_runs SET ended_at = sqlc.arg(ended_at), state = 'cancelled', outcome = 'cancelled', version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'manual' AND state IS NULL AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: EndSilentRun :one
-- Ends a recorded run whose printer went silent. The result is unknown.
UPDATE machine_runs SET state = 'unknown', ended_at = sqlc.arg(ended_at), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND state = 'running' AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MachineConnectorHeardSince :one
-- Whether a connector assigned to the machine has reported since a moment.
SELECT EXISTS (
    SELECT 1 FROM printer_connector_assignments a JOIN printer_connectors c ON c.id = a.connector_id
    WHERE a.machine_id = sqlc.arg(machine_id) AND a.ended_at IS NULL AND c.last_heartbeat_at >= sqlc.arg(since)::timestamptz
);

-- name: MarkManualRunReplaced :exec
UPDATE machine_runs SET state = 'replaced', version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'manual';

-- name: DeleteManualRun :execrows
DELETE FROM machine_runs WHERE id = sqlc.arg(id) AND source = 'manual';

-- name: AssignRunToJob :one
UPDATE machine_runs SET job_id = sqlc.arg(job_id), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND job_id IS NULL AND machine_id = sqlc.arg(machine_id)
RETURNING *;

-- name: DetachRunFromJob :one
UPDATE machine_runs SET job_id = NULL, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND job_id IS NOT NULL
RETURNING *;

-- name: SetRecordedRunOutcomeFromMachine :one
UPDATE machine_runs SET outcome = CASE state WHEN 'finished' THEN 'successful' WHEN 'failed' THEN 'failed' WHEN 'cancelled' THEN 'cancelled' END,
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND outcome IS NULL AND state IN ('finished', 'failed', 'cancelled')
RETURNING *;

-- name: ListRuns :many
WITH runs AS (
    SELECT r.id, r.display_id, r.machine_id, m.name AS machine_name, r.source,
           (CASE WHEN r.source = 'manual' THEN COALESCE(r.state, CASE WHEN r.ended_at > sqlc.arg(now)::timestamptz THEN 'running' ELSE 'finished' END)
                 ELSE r.state END)::text AS run_state,
           r.job_id, j.display_id AS job_display_id, j.title AS job_title,
           c.name AS connector_name, r.file_name,
           COALESCE(r.started_at, r.first_observed_at)::timestamptz AS run_started_at, r.ended_at, r.estimated_end_at, r.last_observed_at, r.progress_percent, r.outcome,
           (SELECT COALESCE(max(hc.last_heartbeat_at), 'epoch') FROM printer_connector_assignments ha JOIN printer_connectors hc ON hc.id = ha.connector_id
            WHERE ha.machine_id = r.machine_id AND ha.ended_at IS NULL)::timestamptz AS last_heartbeat_at,
           r.reported_quantity_g, r.reported_quantity_basis, r.reported_spool_id, sp.display_id AS spool_display_id,
           mat.id AS material_id, mat.name AS material_name, r.version, r.hidden_from_signage,
           COALESCE(j.hidden_from_signage, false) AS job_hidden_from_signage,
           r.artifact_id, COALESCE(encode(pa.sha256, 'hex'), '')::text AS artifact_sha256, pa.parser_status AS artifact_parser_status,
           EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = r.id AND u.active AND u.source_printer_event_id IS NOT NULL) AS usages_from_machine
    FROM machine_runs r
    JOIN machines m ON m.id = r.machine_id
    LEFT JOIN machine_jobs j ON j.id = r.job_id
    LEFT JOIN printer_connector_assignments a ON a.id = r.assignment_id
    LEFT JOIN printer_connectors c ON c.id = a.connector_id
    LEFT JOIN filament_spools sp ON sp.id = r.reported_spool_id
    LEFT JOIN materials mat ON mat.id = sp.material_id
    LEFT JOIN print_artifacts pa ON pa.id = r.artifact_id
    LEFT JOIN people cp ON cp.id = j.customer_person_id
    LEFT JOIN organizations co ON co.id = j.customer_organization_id
    LEFT JOIN people op ON op.id = j.operator_person_id
    WHERE r.deleted_at IS NULL
      AND (sqlc.narg(run_id)::uuid IS NULL OR r.id = sqlc.narg(run_id)::uuid)
      AND (sqlc.narg(job_id)::uuid IS NULL OR r.job_id = sqlc.narg(job_id)::uuid)
      AND (sqlc.narg(item_ids)::uuid[] IS NULL OR r.id = ANY(sqlc.narg(item_ids)::uuid[]) OR r.job_id = ANY(sqlc.narg(item_ids)::uuid[]))
      AND (sqlc.arg(search)::text = '' OR r.display_id ILIKE '%' || sqlc.arg(search)::text || '%' OR r.file_name ILIKE '%' || sqlc.arg(search)::text || '%'
           OR m.name ILIKE '%' || sqlc.arg(search)::text || '%' OR j.display_id ILIKE '%' || sqlc.arg(search)::text || '%'
           OR j.title ILIKE '%' || sqlc.arg(search)::text || '%' OR mat.name ILIKE '%' || sqlc.arg(search)::text || '%'
           OR sp.display_id ILIKE '%' || sqlc.arg(search)::text || '%'
           OR COALESCE(cp.first_name || ' ' || cp.last_name, co.name, '') ILIKE '%' || sqlc.arg(search)::text || '%'
           OR COALESCE(op.first_name || ' ' || op.last_name, '') ILIKE '%' || sqlc.arg(search)::text || '%')
      AND (sqlc.narg(machine_id)::uuid IS NULL OR r.machine_id = sqlc.narg(machine_id)::uuid)
      AND (sqlc.narg(source)::text IS NULL OR r.source = sqlc.narg(source)::text)
      AND (sqlc.narg(assigned)::boolean IS NULL OR (r.job_id IS NOT NULL) = sqlc.narg(assigned)::boolean)
      AND (sqlc.narg(from_time)::timestamptz IS NULL OR COALESCE(r.started_at, r.first_observed_at) >= sqlc.narg(from_time)::timestamptz)
      AND (sqlc.narg(to_time)::timestamptz IS NULL OR COALESCE(r.started_at, r.first_observed_at) < sqlc.narg(to_time)::timestamptz)
)
SELECT *, count(*) OVER ()::bigint AS total FROM runs
WHERE cardinality(sqlc.arg(states)::text[]) = 0 OR run_state = ANY(sqlc.arg(states)::text[])
ORDER BY CASE WHEN sqlc.arg(oldest_first)::boolean THEN run_started_at END ASC,
         CASE WHEN NOT sqlc.arg(oldest_first)::boolean THEN run_started_at END DESC,
         CASE WHEN sqlc.arg(oldest_first)::boolean THEN id END ASC,
         CASE WHEN NOT sqlc.arg(oldest_first)::boolean THEN id END DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: ListRunEvents :many
SELECT id, kind, occurred_at, payload FROM printer_events
WHERE run_id = sqlc.arg(run_id)
  AND kind NOT IN ('slot_observation', 'progress')
ORDER BY occurred_at, id
LIMIT 200;

-- name: ListPrinterErrorCodeFacts :many
SELECT source_family, code, title, link FROM printer_error_codes WHERE code = ANY(sqlc.arg(codes)::text[]);

-- name: ListMachineJobIDs :many
SELECT j.id FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN people cp ON cp.id = j.customer_person_id
LEFT JOIN organizations co ON co.id = j.customer_organization_id
LEFT JOIN people op ON op.id = j.operator_person_id
WHERE j.deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR lower(j.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(cp.first_name || ' ' || cp.last_name, co.name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(op.first_name || ' ' || op.last_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(j.title, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(j.notes, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR EXISTS (SELECT 1 FROM machine_runs rr WHERE rr.job_id = j.id AND rr.deleted_at IS NULL
                  AND (lower(rr.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(rr.file_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'))
       OR EXISTS (SELECT 1 FROM machine_run_usages u JOIN machine_runs ur ON ur.id = u.run_id JOIN materials mat ON mat.id = u.material_id
                  WHERE ur.job_id = j.id AND ur.state IS DISTINCT FROM 'replaced' AND u.active AND lower(mat.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'))
  AND (sqlc.narg(machine_id)::uuid IS NULL OR j.machine_id = sqlc.narg(machine_id)::uuid)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR j.customer_person_id = sqlc.narg(customer_id)::uuid OR j.customer_organization_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(operator_id)::uuid IS NULL OR j.operator_person_id = sqlc.narg(operator_id)::uuid)
  AND (sqlc.narg(material_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM machine_run_usages u JOIN machine_runs ur ON ur.id = u.run_id
                  WHERE ur.job_id = j.id AND ur.state IS DISTINCT FROM 'replaced' AND u.active AND u.material_id = sqlc.narg(material_id)::uuid))
  AND (sqlc.narg(outcome)::text IS NULL OR (CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END) = sqlc.narg(outcome)::text)
  AND (sqlc.narg(from_time)::timestamptz IS NULL OR s.started_at >= sqlc.narg(from_time)::timestamptz)
  AND (sqlc.narg(to_time)::timestamptz IS NULL OR s.started_at < sqlc.narg(to_time)::timestamptz)
ORDER BY s.started_at DESC NULLS LAST, j.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountMachineJobs :one
SELECT count(*) FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN people cp ON cp.id = j.customer_person_id
LEFT JOIN organizations co ON co.id = j.customer_organization_id
LEFT JOIN people op ON op.id = j.operator_person_id
WHERE j.deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR lower(j.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(m.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(cp.first_name || ' ' || cp.last_name, co.name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(op.first_name || ' ' || op.last_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR lower(COALESCE(j.title, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(j.notes, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'
       OR EXISTS (SELECT 1 FROM machine_runs rr WHERE rr.job_id = j.id AND rr.deleted_at IS NULL
                  AND (lower(rr.display_id) LIKE '%' || lower(sqlc.arg(search)::text) || '%' OR lower(COALESCE(rr.file_name, '')) LIKE '%' || lower(sqlc.arg(search)::text) || '%'))
       OR EXISTS (SELECT 1 FROM machine_run_usages u JOIN machine_runs ur ON ur.id = u.run_id JOIN materials mat ON mat.id = u.material_id
                  WHERE ur.job_id = j.id AND ur.state IS DISTINCT FROM 'replaced' AND u.active AND lower(mat.name) LIKE '%' || lower(sqlc.arg(search)::text) || '%'))
  AND (sqlc.narg(machine_id)::uuid IS NULL OR j.machine_id = sqlc.narg(machine_id)::uuid)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR j.customer_person_id = sqlc.narg(customer_id)::uuid OR j.customer_organization_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(operator_id)::uuid IS NULL OR j.operator_person_id = sqlc.narg(operator_id)::uuid)
  AND (sqlc.narg(material_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM machine_run_usages u JOIN machine_runs ur ON ur.id = u.run_id
                  WHERE ur.job_id = j.id AND ur.state IS DISTINCT FROM 'replaced' AND u.active AND u.material_id = sqlc.narg(material_id)::uuid))
  AND (sqlc.narg(outcome)::text IS NULL OR (CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END) = sqlc.narg(outcome)::text)
  AND (sqlc.narg(from_time)::timestamptz IS NULL OR s.started_at >= sqlc.narg(from_time)::timestamptz)
  AND (sqlc.narg(to_time)::timestamptz IS NULL OR s.started_at < sqlc.narg(to_time)::timestamptz);

-- name: UpdateMachineJobFacts :one
-- The runs of the job move with it in the same statement: the composite
-- foreign key (job_id, machine_id) is checked at the end of the statement.
WITH moved AS (
    UPDATE machine_runs SET machine_id = sqlc.arg(machine_id), updated_at = now()
    WHERE job_id = sqlc.arg(id) AND machine_id <> sqlc.arg(machine_id)
    RETURNING id
)
UPDATE machine_jobs SET machine_id = sqlc.arg(machine_id),
    customer_person_id = sqlc.narg(customer_person_id), customer_organization_id = sqlc.narg(customer_organization_id),
    operator_person_id = sqlc.arg(operator_person_id), outcome_override = sqlc.narg(outcome_override), title = sqlc.narg(title), notes = sqlc.narg(notes),
    -- Notes, the operator and the signage flag are not billed; the other facts are (see billing_revision).
    billing_revision = billing_revision + (CASE WHEN machine_jobs.machine_id IS DISTINCT FROM sqlc.arg(machine_id)
        OR machine_jobs.customer_person_id IS DISTINCT FROM sqlc.narg(customer_person_id)
        OR machine_jobs.customer_organization_id IS DISTINCT FROM sqlc.narg(customer_organization_id)
        OR machine_jobs.outcome_override IS DISTINCT FROM sqlc.narg(outcome_override)
        OR machine_jobs.title IS DISTINCT FROM sqlc.narg(title) THEN 1 ELSE 0 END),
    version = version + 1, updated_at = now()
WHERE machine_jobs.id = sqlc.arg(id) AND machine_jobs.version = sqlc.arg(expected_version)
RETURNING *;

-- name: CountJobRecordedRuns :one
SELECT count(*) FROM machine_runs WHERE job_id = sqlc.arg(job_id) AND source = 'recorded';

-- name: BumpMachineJobVersion :one
-- Runs or usages changed, which is always a billing change.
UPDATE machine_jobs SET version = version + 1, billing_revision = billing_revision + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CreatePricingSnapshot :one
INSERT INTO machine_job_pricing_snapshots (id, machine_job_id, revision, pricing_group_id, pricing_group_name, reason,
    complete, calculated_amount, captured_by_account_id)
VALUES (sqlc.arg(id), sqlc.arg(machine_job_id), sqlc.arg(revision), sqlc.narg(pricing_group_id), sqlc.arg(pricing_group_name),
    sqlc.arg(reason), sqlc.arg(complete), sqlc.narg(calculated_amount), sqlc.narg(captured_by_account_id)) RETURNING *;

-- name: InsertPricingSnapshotRule :one
INSERT INTO machine_job_pricing_snapshot_rules (id, snapshot_id, source_rule_id, kind, label, selector, material_type_id, material_type_variant_id, material_id,
    measure, block_size, unit, rate, missing)
VALUES (sqlc.arg(id), sqlc.arg(snapshot_id), sqlc.narg(source_rule_id), sqlc.arg(kind), sqlc.arg(label), sqlc.arg(selector), sqlc.narg(material_type_id),
    sqlc.narg(material_type_variant_id), sqlc.narg(material_id), sqlc.narg(measure), sqlc.narg(block_size), sqlc.arg(unit), sqlc.narg(rate), sqlc.arg(missing)) RETURNING *;

-- name: GetPricingSnapshot :one
SELECT * FROM machine_job_pricing_snapshots WHERE id = sqlc.arg(id);

-- name: ListPricingSnapshotRules :many
SELECT * FROM machine_job_pricing_snapshot_rules WHERE snapshot_id = sqlc.arg(snapshot_id) ORDER BY kind, label, id;

-- name: NextPricingSnapshotRevision :one
SELECT COALESCE(max(revision), 0)::integer + 1 FROM machine_job_pricing_snapshots WHERE machine_job_id = sqlc.arg(machine_job_id);

-- name: ActivatePricingSnapshot :one
UPDATE machine_jobs SET active_pricing_snapshot_id = sqlc.arg(snapshot_id), pricing_status = sqlc.arg(pricing_status),
    calculated_price = sqlc.narg(calculated_price), effective_price = sqlc.narg(effective_price), version = version + 1, billing_revision = billing_revision + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: RecalculateMachineJobPrice :one
-- The billing revision advances when the caller says the runs or usages changed (billing_change) or when the
-- recalculation changes the charge itself.
UPDATE machine_jobs SET pricing_status = sqlc.arg(pricing_status), calculated_price = sqlc.narg(calculated_price),
    effective_price = sqlc.narg(effective_price), version = version + 1,
    billing_revision = billing_revision + (CASE WHEN sqlc.arg(billing_change)::boolean
        OR machine_jobs.pricing_status IS DISTINCT FROM sqlc.arg(pricing_status)
        OR machine_jobs.calculated_price IS DISTINCT FROM sqlc.narg(calculated_price)
        OR machine_jobs.effective_price IS DISTINCT FROM sqlc.narg(effective_price) THEN 1 ELSE 0 END),
    updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: RefreshMachineJobPrice :one
-- Keeps the price of a running job current without bumping its version.
UPDATE machine_jobs SET pricing_status = sqlc.arg(pricing_status), calculated_price = sqlc.narg(calculated_price),
    effective_price = sqlc.narg(effective_price), updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetMachineJobPriceAdjustment :one
UPDATE machine_jobs SET price_adjustment_kind = sqlc.arg(kind), price_adjustment_value = sqlc.arg(value),
    price_adjustment_reason = sqlc.arg(reason), price_adjusted_by_account_id = sqlc.arg(actor_account_id),
    price_adjusted_at = sqlc.arg(adjusted_at), effective_price = sqlc.narg(effective_price), version = version + 1,
    billing_revision = billing_revision + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: ClearMachineJobPriceAdjustment :one
UPDATE machine_jobs SET price_adjustment_kind = NULL, price_adjustment_value = NULL, price_adjustment_reason = NULL,
    price_adjusted_by_account_id = NULL, price_adjusted_at = NULL, effective_price = calculated_price,
    version = version + 1, billing_revision = billing_revision + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: CountOverviewJobs :one
SELECT count(*) FILTER (WHERE s.started_at >= date_trunc('day', now()))::bigint AS jobs_today,
       count(*) FILTER (WHERE s.started_at >= date_trunc('week', now()))::bigint AS jobs_this_week,
       count(*) FILTER (WHERE NOT EXISTS(SELECT 1 FROM order_job_claims c WHERE c.machine_job_id=j.id))::bigint AS unassigned_jobs,
       COALESCE(sum(j.effective_price) FILTER (WHERE NOT EXISTS(SELECT 1 FROM order_job_claims c WHERE c.machine_job_id=j.id)), 0)::numeric AS unassigned_estimated_amount,
       count(*) FILTER (WHERE s.started_at >= date_trunc('week', now()) AND NOT s.running AND COALESCE(j.outcome_override, s.derived_outcome) IN ('failed', 'partial_failure'))::bigint AS failed_or_partial_this_week
FROM machine_jobs j
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE j.deleted_at IS NULL;

-- name: ListRecentJobIDs :many
SELECT j.id FROM machine_jobs j
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE j.deleted_at IS NULL
ORDER BY s.started_at DESC NULLS LAST, j.id DESC LIMIT sqlc.arg(page_limit);

-- name: ListLowStockMaterialIDs :many
SELECT m.id FROM materials m JOIN material_balances b ON b.material_id = m.id
WHERE m.active AND m.deleted_at IS NULL AND (b.quantity = 0 OR (m.low_stock_threshold IS NOT NULL AND b.quantity <= m.low_stock_threshold))
ORDER BY b.quantity = 0 DESC, b.quantity, lower(m.name), m.id LIMIT sqlc.arg(page_limit);

-- name: CountLowStockMaterials :one
SELECT count(*) FROM materials m JOIN material_balances b ON b.material_id = m.id
WHERE m.active AND m.deleted_at IS NULL AND (b.quantity = 0 OR (m.low_stock_threshold IS NOT NULL AND b.quantity <= m.low_stock_threshold));

-- name: OverviewDailyActivity :many
SELECT day::date AS activity_date, count(s.job_id)::bigint AS job_count
FROM generate_series(date_trunc('day', now()) - interval '6 days', date_trunc('day', now()), interval '1 day') day
LEFT JOIN machine_job_run_summaries s ON s.started_at >= day AND s.started_at < day + interval '1 day'
GROUP BY day ORDER BY day;

-- name: StatisticMaterialUsage :many
SELECT mt.id::text AS key, mt.name AS label,
       COALESCE(-sum(t.quantity_delta * material_unit_factor(m.unit)) / material_unit_factor(mt.unit), 0)::numeric AS value
FROM inventory_transactions t JOIN materials m ON m.id = t.material_id JOIN material_types mt ON mt.id = m.material_type_id
WHERE (t.kind IN ('machine_run_consumption', 'manual_consumption') OR (t.kind = 'adjustment' AND t.adjustment_reason = 'job_corrected'))
  AND t.occurred_at >= sqlc.arg(from_time) AND t.occurred_at < sqlc.arg(to_time) AND t.deleted_at IS NULL
GROUP BY mt.id, mt.name ORDER BY lower(mt.name), mt.id;

-- name: StatisticMachineRuntime :many
SELECT m.id::text AS key, m.name AS label, COALESCE(sum(rt.seconds) / 3600.0, 0)::numeric AS value
FROM machines m
LEFT JOIN machine_jobs j ON j.machine_id = m.id AND j.deleted_at IS NULL
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id AND s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
LEFT JOIN LATERAL (
    SELECT sum(GREATEST(EXTRACT(EPOCH FROM (LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END, sqlc.arg(now)::timestamptz)
                                            - COALESCE(r.started_at, r.first_observed_at))), 0)) AS seconds
    FROM machine_runs r WHERE r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced' AND s.job_id IS NOT NULL
) rt ON true
GROUP BY m.id, m.name ORDER BY value DESC, lower(m.name);

-- name: StatisticMachineJobCounts :many
SELECT m.id::text AS key, m.name AS label, count(s.job_id)::numeric AS value
FROM machines m
LEFT JOIN machine_jobs j ON j.machine_id = m.id AND j.deleted_at IS NULL
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id AND s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY m.id, m.name ORDER BY value DESC, lower(m.name);

-- name: StatisticAcquisitionCost :many
SELECT to_char(date_trunc('month', occurred_at), 'YYYY-MM') AS label, COALESCE(-sum(inventory_value_delta) FILTER (WHERE inventory_value_delta < 0), 0)::numeric AS value
FROM inventory_transactions WHERE occurred_at >= sqlc.arg(from_time) AND occurred_at < sqlc.arg(to_time) AND deleted_at IS NULL
GROUP BY date_trunc('month', occurred_at) ORDER BY date_trunc('month', occurred_at);

-- name: StatisticCustomerCharges :many
SELECT to_char(date_trunc('month', s.started_at), 'YYYY-MM') AS label, COALESCE(sum(j.effective_price), 0)::numeric AS value
FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY date_trunc('month', s.started_at) ORDER BY date_trunc('month', s.started_at);

-- name: StatisticAdjustmentLoss :many
SELECT to_char(date_trunc('month', occurred_at), 'YYYY-MM') AS label, COALESCE(-sum(quantity_delta) FILTER (WHERE quantity_delta < 0), 0)::numeric AS value
FROM inventory_transactions WHERE kind IN ('adjustment', 'disposal') AND occurred_at >= sqlc.arg(from_time) AND occurred_at < sqlc.arg(to_time) AND deleted_at IS NULL
GROUP BY date_trunc('month', occurred_at) ORDER BY date_trunc('month', occurred_at);

-- name: StatisticMachineFailureRates :many
SELECT m.id::text AS key, m.name AS label,
       COALESCE(round(100.0 * count(s.job_id) FILTER (WHERE NOT s.running AND COALESCE(j.outcome_override, s.derived_outcome) IN ('failed', 'partial_failure')) / NULLIF(count(s.job_id), 0), 2), 0)::numeric AS value
FROM machines m
LEFT JOIN machine_jobs j ON j.machine_id = m.id AND j.deleted_at IS NULL
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id AND s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY m.id, m.name ORDER BY value DESC, lower(m.name);

-- name: ListWorkItems :many
WITH items AS (
    SELECT 'run'::text AS kind, r.id, r.display_id, NULL::text AS title, r.file_name,
           1::integer AS run_count,
           r.machine_id, m.name AS machine_name,
           NULL::uuid AS customer_id, NULL::text AS customer_kind, NULL::text AS customer_name, NULL::text AS customer_organization_kind,
           NULL::uuid AS customer_pricing_group_id, NULL::text AS customer_pricing_group_name, 0::bigint AS customer_pricing_group_assignment_version,
           NULL::uuid AS operator_person_id, NULL::text AS operator_name,
           (CASE WHEN r.state = 'running' THEN 'running_unassigned' ELSE 'unassigned' END)::text AS status,
           'recorded'::text AS source,
           COALESCE(r.started_at, r.first_observed_at)::timestamptz AS started_at,
           COALESCE(r.ended_at, r.estimated_end_at) AS ends_at, r.estimated_end_at, r.progress_percent,
           NULL::numeric AS effective_price,
           NULL::text AS billing_state, NULL::uuid AS billing_order_id, NULL::text AS billing_order_reference,
           r.version,
           concat_ws(' ', r.display_id, r.file_name, m.name)::text AS search_text,
           COALESCE(r.file_name, r.display_id)::text AS name_key,
           EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.run_id = r.id AND u.active AND u.material_id = ANY(sqlc.arg(material_ids)::uuid[]))
               OR COALESCE(pf.material_id = ANY(sqlc.arg(material_ids)::uuid[]), false) AS material_match
    FROM machine_runs r
    JOIN machines m ON m.id = r.machine_id
    LEFT JOIN filament_spools pf ON pf.id = r.reported_spool_id
    WHERE r.job_id IS NULL AND r.source = 'recorded' AND r.deleted_at IS NULL
    UNION ALL
    SELECT 'job'::text, j.id, j.display_id, j.title, lr.file_name,
           COALESCE(s.run_count, 0)::integer,
           j.machine_id, m.name,
           COALESCE(j.customer_person_id, j.customer_organization_id),
           (CASE WHEN j.customer_person_id IS NOT NULL THEN 'person' WHEN j.customer_organization_id IS NOT NULL THEN 'organization' END)::text,
           COALESCE(btrim(cp.first_name || ' ' || cp.last_name), co.name)::text,
           co.kind,
           cog.id,
           cog.name,
           COALESCE(coa.version, 0)::bigint,
           j.operator_person_id, btrim(op.first_name || ' ' || op.last_name)::text,
           (CASE WHEN s.job_id IS NULL AND j.artifact_id IS NOT NULL THEN 'planned'
                 WHEN COALESCE(s.running, false) THEN 'running'
                 ELSE COALESCE(j.outcome_override, NULLIF(s.derived_outcome, 'unknown'), 'needs_outcome') END)::text,
           (CASE WHEN EXISTS (SELECT 1 FROM machine_runs rr WHERE rr.job_id = j.id AND rr.source = 'recorded') THEN 'recorded' ELSE 'manual' END)::text,
           s.started_at, COALESCE(s.ended_at, s.expected_end_at), CASE WHEN s.running THEN s.expected_end_at END,
           CASE WHEN s.running THEN lr.progress_percent END,
           j.effective_price,
           (CASE WHEN oc.machine_job_id IS NOT NULL THEN
                    (CASE WHEN oi.source_billing_revision IS NOT NULL AND oi.source_billing_revision <> j.billing_revision THEN 'order_outdated' ELSE 'on_order' END)
                 WHEN j.pricing_status = 'pending' THEN 'pending'
                 WHEN j.pricing_status = 'incomplete' THEN 'price_incomplete'
                 -- MachineJob.NothingToBill: ended, priced completely, final price zero.
                 WHEN NOT COALESCE(s.running, false) AND (s.job_id IS NOT NULL OR j.artifact_id IS NULL) AND j.effective_price = 0
                 THEN 'nothing_to_bill'
                 ELSE 'not_on_order' END)::text,
           oo.id, oo.reference,
           j.version,
           concat_ws(' ', j.display_id, j.title, j.notes, m.name, COALESCE(btrim(cp.first_name || ' ' || cp.last_name), co.name), btrim(op.first_name || ' ' || op.last_name),
                     (SELECT string_agg(sr.display_id || ' ' || COALESCE(sr.file_name, ''), ' ') FROM machine_runs sr WHERE sr.job_id = j.id))::text,
           COALESCE(j.title, lr.file_name, j.display_id)::text,
           EXISTS (SELECT 1 FROM machine_run_usages u JOIN machine_runs ur ON ur.id = u.run_id
                   WHERE ur.job_id = j.id AND ur.state IS DISTINCT FROM 'replaced' AND u.active AND u.material_id = ANY(sqlc.arg(material_ids)::uuid[]))
    FROM machine_jobs j
    JOIN machines m ON m.id = j.machine_id
    LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
    LEFT JOIN LATERAL (
        SELECT lrr.file_name, lrr.progress_percent FROM machine_runs lrr
        WHERE lrr.job_id = j.id AND lrr.source = 'recorded' AND lrr.state IS DISTINCT FROM 'replaced'
        ORDER BY COALESCE(lrr.started_at, lrr.first_observed_at) DESC, lrr.id DESC LIMIT 1
    ) lr ON true
    LEFT JOIN people cp ON cp.id = j.customer_person_id
    LEFT JOIN organizations co ON co.id = j.customer_organization_id
    LEFT JOIN organization_pricing_group_assignments coa ON coa.organization_id = co.id
    LEFT JOIN pricing_groups cog ON cog.id = coa.pricing_group_id
    LEFT JOIN people op ON op.id = j.operator_person_id
    LEFT JOIN order_job_claims oc ON oc.machine_job_id = j.id
    LEFT JOIN order_items oi ON oi.id = oc.order_item_id
    LEFT JOIN orders oo ON oo.id = oi.order_id
    WHERE j.deleted_at IS NULL
)
SELECT i.kind, i.id, i.display_id, i.title, i.file_name, i.run_count, i.machine_id, i.machine_name,
       i.customer_id, i.customer_kind, i.customer_name, i.customer_organization_kind, i.customer_pricing_group_id,
       i.customer_pricing_group_name, i.customer_pricing_group_assignment_version, i.operator_person_id, i.operator_name,
       i.status, i.source, i.started_at, i.ends_at, i.estimated_end_at, i.progress_percent, i.effective_price,
       i.billing_state, i.billing_order_id, i.billing_order_reference, i.version,
       count(*) OVER ()::bigint AS total
FROM items i
WHERE (cardinality(sqlc.arg(statuses)::text[]) = 0 OR i.status = ANY(sqlc.arg(statuses)::text[]))
  AND (cardinality(sqlc.arg(machine_ids)::uuid[]) = 0 OR i.machine_id = ANY(sqlc.arg(machine_ids)::uuid[]))
  AND (cardinality(sqlc.arg(sources)::text[]) = 0 OR i.source = ANY(sqlc.arg(sources)::text[]))
  AND (cardinality(sqlc.arg(material_ids)::uuid[]) = 0 OR i.material_match)
  AND (cardinality(sqlc.arg(billing_states)::text[]) = 0 OR i.billing_state = ANY(sqlc.arg(billing_states)::text[]))
  AND (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(operator_person_id)::uuid IS NULL OR i.operator_person_id = sqlc.narg(operator_person_id)::uuid)
  AND (sqlc.narg(from_time)::timestamptz IS NULL OR i.started_at >= sqlc.narg(from_time)::timestamptz)
  AND (sqlc.narg(to_time)::timestamptz IS NULL OR i.started_at < sqlc.narg(to_time)::timestamptz)
  AND (sqlc.arg(search)::text = '' OR i.search_text ILIKE '%' || sqlc.arg(search)::text || '%')
ORDER BY
    CASE WHEN sqlc.arg(active_order)::boolean THEN (CASE i.status WHEN 'running' THEN 1 WHEN 'running_unassigned' THEN 2 WHEN 'unassigned' THEN 3 ELSE 4 END) END ASC,
    CASE WHEN sqlc.arg(sort_key)::text = 'startedAt' AND sqlc.arg(sort_direction)::text = 'asc' THEN i.started_at END ASC,
    CASE WHEN sqlc.arg(sort_key)::text = 'startedAt' AND sqlc.arg(sort_direction)::text = 'desc' THEN i.started_at END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = 'name' AND sqlc.arg(sort_direction)::text = 'asc' THEN lower(i.name_key) END ASC,
    CASE WHEN sqlc.arg(sort_key)::text = 'name' AND sqlc.arg(sort_direction)::text = 'desc' THEN lower(i.name_key) END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = 'machine' AND sqlc.arg(sort_direction)::text = 'asc' THEN lower(i.machine_name) END ASC,
    CASE WHEN sqlc.arg(sort_key)::text = 'machine' AND sqlc.arg(sort_direction)::text = 'desc' THEN lower(i.machine_name) END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = 'customer' AND sqlc.arg(sort_direction)::text = 'asc' THEN lower(i.customer_name) END ASC NULLS LAST,
    CASE WHEN sqlc.arg(sort_key)::text = 'customer' AND sqlc.arg(sort_direction)::text = 'desc' THEN lower(i.customer_name) END DESC NULLS LAST,
    CASE WHEN sqlc.arg(sort_key)::text = 'price' AND sqlc.arg(sort_direction)::text = 'asc' THEN i.effective_price END ASC NULLS LAST,
    CASE WHEN sqlc.arg(sort_key)::text = 'price' AND sqlc.arg(sort_direction)::text = 'desc' THEN i.effective_price END DESC NULLS LAST,
    CASE WHEN sqlc.arg(active_order)::boolean THEN i.started_at END DESC,
    CASE WHEN sqlc.arg(sort_direction)::text = 'asc' THEN i.id END ASC,
    CASE WHEN sqlc.arg(sort_direction)::text = 'desc' THEN i.id END DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: ListRunningMachineNames :many
SELECT DISTINCT name::text AS name FROM (
    SELECT m.name FROM machine_runs r JOIN machines m ON m.id = r.machine_id
    WHERE r.deleted_at IS NULL
      AND ((r.source = 'manual' AND r.state IS NULL AND r.ended_at > sqlc.arg(now)::timestamptz)
           OR (r.source = 'recorded' AND r.state = 'running'))
) running ORDER BY 1;

-- name: ListMachineActivityMachines :many
SELECT id, status, condition FROM machines ORDER BY lower(name), id;

-- name: ListMachineRunningRuns :many
SELECT DISTINCT ON (r.machine_id) r.machine_id, r.id, r.display_id, r.file_name, j.id AS job_id, j.display_id AS job_display_id, j.title AS job_title,
       COALESCE(r.started_at, r.first_observed_at)::timestamptz AS started_at,
       COALESCE(r.ended_at, r.estimated_end_at) AS ends_at, r.source, r.last_observed_at
FROM machine_runs r
LEFT JOIN machine_jobs j ON j.id = r.job_id
WHERE r.deleted_at IS NULL
  AND ((r.source = 'manual' AND r.state IS NULL AND r.ended_at > sqlc.arg(now)::timestamptz)
       OR (r.source = 'recorded' AND r.state = 'running'))
ORDER BY r.machine_id, COALESCE(r.started_at, r.first_observed_at) DESC, r.id DESC;

-- name: ListMachineConnectorStates :many
SELECT DISTINCT ON (a.machine_id) a.machine_id, a.runtime_state, a.runtime_error_code, c.last_heartbeat_at
FROM printer_connector_assignments a JOIN printer_connectors c ON c.id = a.connector_id
WHERE a.ended_at IS NULL
ORDER BY a.machine_id, a.activated_at DESC, a.id DESC;

-- name: ListMachineLastJobStarts :many
SELECT j.machine_id, max(s.started_at)::timestamptz AS last_started_at
FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE s.started_at <= sqlc.arg(now)::timestamptz GROUP BY j.machine_id;

-- name: StatisticPeriodTotals :one
WITH jobs AS (
    SELECT CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END AS outcome, j.effective_price,
           COALESCE((SELECT sum(GREATEST(EXTRACT(EPOCH FROM (LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END, sqlc.arg(now)::timestamptz)
                                                                  - COALESCE(r.started_at, r.first_observed_at))), 0))
                     FROM machine_runs r WHERE r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced'), 0) AS seconds
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
), cost AS (
    SELECT COALESCE(-sum(inventory_value_delta) FILTER (WHERE kind IN ('machine_run_consumption', 'manual_consumption') OR (kind = 'adjustment' AND adjustment_reason = 'job_corrected')), 0) AS material_cost
    FROM inventory_transactions WHERE occurred_at >= sqlc.arg(from_time) AND occurred_at < sqlc.arg(to_time) AND deleted_at IS NULL
)
SELECT (SELECT count(*) FROM jobs)::bigint AS jobs,
       (SELECT round(COALESCE(sum(seconds), 0) / 3600.0, 4) FROM jobs)::numeric AS runtime_hours,
       (SELECT COALESCE(sum(effective_price), 0) FROM jobs)::numeric AS charges,
       (SELECT material_cost FROM cost)::numeric AS material_cost,
       (SELECT COALESCE(round(100.0 * count(*) FILTER (WHERE outcome IN ('failed', 'partial_failure')) / NULLIF(count(*) FILTER (WHERE outcome <> 'unknown'), 0), 2), 0) FROM jobs)::numeric AS failure_rate;

-- name: StatisticMonths :many
WITH months AS (
    SELECT generate_series(date_trunc('month', sqlc.arg(from_time)::timestamptz AT TIME ZONE 'UTC'),
                           date_trunc('month', (sqlc.arg(to_time)::timestamptz - interval '1 microsecond') AT TIME ZONE 'UTC'),
                           interval '1 month') AS month_start
), job_charges AS (
    SELECT date_trunc('month', s.started_at AT TIME ZONE 'UTC') AS month_start, sum(j.effective_price) AS charges
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
    GROUP BY 1
), costs AS (
    SELECT date_trunc('month', occurred_at AT TIME ZONE 'UTC') AS month_start,
           -sum(inventory_value_delta) FILTER (WHERE kind IN ('machine_run_consumption', 'manual_consumption') OR (kind = 'adjustment' AND adjustment_reason = 'job_corrected')) AS material_cost,
           -sum(inventory_value_delta) FILTER (WHERE (kind = 'disposal' OR (kind = 'adjustment' AND run_usage_id IS NULL)) AND inventory_value_delta < 0) AS losses
    FROM inventory_transactions WHERE occurred_at >= sqlc.arg(from_time) AND occurred_at < sqlc.arg(to_time) AND deleted_at IS NULL
    GROUP BY 1
)
SELECT to_char(m.month_start, 'YYYY-MM')::text AS month,
       COALESCE(jc.charges, 0)::numeric AS charges,
       COALESCE(c.material_cost, 0)::numeric AS material_cost,
       COALESCE(c.losses, 0)::numeric AS losses
FROM months m LEFT JOIN job_charges jc ON jc.month_start = m.month_start LEFT JOIN costs c ON c.month_start = m.month_start
ORDER BY m.month_start;

-- name: StatisticRuntimePoints :many
SELECT date_trunc(sqlc.arg(unit)::text, s.started_at AT TIME ZONE 'UTC')::date AS bucket_start, j.machine_id,
       round(sum(GREATEST(EXTRACT(EPOCH FROM (LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END, sqlc.arg(now)::timestamptz)
                                              - COALESCE(r.started_at, r.first_observed_at))), 0)) / 3600.0, 4)::numeric AS hours
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
JOIN machine_runs r ON r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced'
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY 1, 2 ORDER BY 1, 2;

-- name: StatisticMaterialCostByType :many
SELECT mt.id::text AS key, mt.name AS label, (-sum(t.inventory_value_delta))::numeric AS value
FROM inventory_transactions t JOIN materials m ON m.id = t.material_id JOIN material_types mt ON mt.id = m.material_type_id
WHERE (t.kind IN ('machine_run_consumption', 'manual_consumption') OR (t.kind = 'adjustment' AND t.adjustment_reason = 'job_corrected'))
  AND t.occurred_at >= sqlc.arg(from_time) AND t.occurred_at < sqlc.arg(to_time) AND t.deleted_at IS NULL
GROUP BY mt.id, mt.name ORDER BY lower(mt.name), mt.id;

-- name: StatisticMachineSummaries :many
WITH jobs AS (
    SELECT j.id, j.machine_id, j.effective_price,
           CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END AS outcome,
           COALESCE((SELECT sum(GREATEST(EXTRACT(EPOCH FROM (LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END, sqlc.arg(now)::timestamptz)
                                                                  - COALESCE(r.started_at, r.first_observed_at))), 0))
                     FROM machine_runs r WHERE r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced'), 0) AS seconds
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
)
SELECT m.id AS machine_id, m.name, mt.name AS process_name, count(j.id)::bigint AS jobs,
       round(COALESCE(sum(j.seconds), 0) / 3600.0, 4)::numeric AS runtime_hours,
       COALESCE(round(100.0 * count(j.id) FILTER (WHERE j.outcome IN ('failed', 'partial_failure')) / NULLIF(count(j.id) FILTER (WHERE j.outcome <> 'unknown'), 0), 2), 0)::numeric AS failure_rate,
       COALESCE(sum(j.effective_price), 0)::numeric AS charges
FROM machines m
JOIN processes mt ON mt.id = m.process_id
JOIN jobs j ON j.machine_id = m.id
GROUP BY m.id, m.name, mt.name ORDER BY lower(m.name), m.id;

-- name: JobIsOnOrder :one
-- A job is on an order while an order item that was not removed references it
-- or while it is claimed, whatever the state of the order.
SELECT (EXISTS (SELECT 1 FROM order_job_claims c WHERE c.machine_job_id = sqlc.arg(job_id))
    OR EXISTS (SELECT 1 FROM order_items i WHERE i.source_machine_job_id = sqlc.arg(job_id) AND i.removed_at IS NULL))::boolean AS on_order;

-- name: SoftDeleteMachineJob :one
UPDATE machine_jobs SET deleted_at = sqlc.arg(deleted_at), deleted_by = sqlc.narg(deleted_by), version = version + 1, billing_revision = billing_revision + 1, updated_at = sqlc.arg(deleted_at)
WHERE id = sqlc.arg(id) AND deleted_at IS NULL AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: SoftDeleteMachineRun :exec
-- A deleted run is detached from its job but remembers it for the recycle bin.
UPDATE machine_runs SET deleted_at = sqlc.arg(deleted_at), deleted_by = sqlc.narg(deleted_by), former_job_id = COALESCE(job_id, former_job_id), job_id = NULL,
    version = version + 1, updated_at = sqlc.arg(deleted_at)
WHERE id = sqlc.arg(id) AND deleted_at IS NULL;

-- name: DetachRunForJobDeletion :exec
-- A recorded run that outlives its deleted job becomes unassigned but remembers the job.
UPDATE machine_runs SET former_job_id = job_id, job_id = NULL, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND source = 'recorded' AND job_id IS NOT NULL;

-- name: ListDeletedMachineJobs :many
SELECT j.id, j.display_id, j.title, j.machine_id, m.name AS machine_name, j.deleted_at, j.version,
       p.first_name AS deleted_by_first_name, p.last_name AS deleted_by_last_name,
       (SELECT count(*) FROM machine_runs r WHERE r.deleted_at = j.deleted_at AND r.former_job_id = j.id)::bigint AS deleted_run_count,
       (SELECT count(*) FROM machine_runs r WHERE r.deleted_at IS NULL AND r.job_id IS NULL AND r.former_job_id = j.id)::bigint AS detached_run_count,
       EXISTS (SELECT 1 FROM inventory_transactions t JOIN machine_run_usages u ON u.id = t.run_usage_id
               WHERE u.run_id IN (SELECT r.id FROM machine_runs r WHERE r.former_job_id = j.id AND r.deleted_at = j.deleted_at)) AS has_inventory_bookings
FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
LEFT JOIN accounts a ON a.id = j.deleted_by
LEFT JOIN people p ON p.id = a.person_id
WHERE j.deleted_at IS NOT NULL
ORDER BY j.deleted_at DESC, j.id DESC
LIMIT 500;

-- name: ListDeletedMachineRuns :many
SELECT r.id, r.display_id, r.file_name, r.source, r.machine_id, m.name AS machine_name, r.deleted_at, r.version,
       p.first_name AS deleted_by_first_name, p.last_name AS deleted_by_last_name,
       j.id AS former_job_id, j.display_id AS former_job_display_id, j.deleted_at AS former_job_deleted_at,
       EXISTS (SELECT 1 FROM inventory_transactions t JOIN machine_run_usages u ON u.id = t.run_usage_id WHERE u.run_id = r.id) AS has_inventory_bookings
FROM machine_runs r
JOIN machines m ON m.id = r.machine_id
LEFT JOIN accounts a ON a.id = r.deleted_by
LEFT JOIN people p ON p.id = a.person_id
LEFT JOIN machine_jobs j ON j.id = r.former_job_id
WHERE r.deleted_at IS NOT NULL
ORDER BY r.deleted_at DESC, r.id DESC
LIMIT 500;

-- name: GetDeletedMachineJobForUpdate :one
SELECT * FROM machine_jobs WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL FOR UPDATE;

-- name: GetDeletedMachineRunForUpdate :one
SELECT * FROM machine_runs WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL FOR UPDATE;

-- name: RestoreMachineJob :exec
UPDATE machine_jobs SET deleted_at = NULL, deleted_by = NULL, version = version + 1, billing_revision = billing_revision + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: RestoreMachineRun :exec
-- Back into its former job when that job is alive; otherwise unassigned.
UPDATE machine_runs
SET deleted_at = NULL, deleted_by = NULL,
    job_id = CASE WHEN sqlc.arg(reattach)::boolean THEN former_job_id ELSE NULL END,
    former_job_id = NULL, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: ListRunsDeletedWithJob :many
-- The runs that went into the bin together with the job (same moment), locked for the restore.
SELECT * FROM machine_runs
WHERE former_job_id = sqlc.arg(job_id) AND deleted_at = sqlc.arg(deleted_at)::timestamptz
ORDER BY started_at, id
FOR UPDATE;

-- name: ReattachDetachedRunsOfJob :execrows
-- Recorded runs the job deletion detached, as long as they are still unassigned and alive.
UPDATE machine_runs SET job_id = former_job_id, former_job_id = NULL, version = version + 1, updated_at = now()
WHERE former_job_id = sqlc.arg(job_id) AND job_id IS NULL AND deleted_at IS NULL AND source = 'recorded';

-- name: ForgetFormerJobOfRuns :exec
UPDATE machine_runs SET former_job_id = NULL WHERE former_job_id = sqlc.arg(job_id);

-- name: CountLedgerEntriesOfJob :one
-- Ledger entries that refer to the job's usages or to the usages of the runs deleted with it; the ledger is immutable,
-- so such a job cannot be removed for good.
SELECT count(*) FROM inventory_transactions t JOIN machine_run_usages u ON u.id = t.run_usage_id
WHERE u.run_id IN (SELECT r.id FROM machine_runs r WHERE r.former_job_id = sqlc.arg(job_id) AND r.deleted_at = sqlc.arg(deleted_at)::timestamptz);

-- name: CountLedgerEntriesOfRun :one
SELECT count(*) FROM inventory_transactions t JOIN machine_run_usages u ON u.id = t.run_usage_id WHERE u.run_id = sqlc.arg(run_id);

-- name: PurgeMachineRun :execrows
-- Usages, measures, reported items, reports and timelapse rows cascade; the inventory ledger keeps its copies.
DELETE FROM machine_runs WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: PurgeMachineJob :execrows
DELETE FROM machine_jobs WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: CountLiveRunsOfJob :one
SELECT count(*) FROM machine_runs WHERE job_id = sqlc.arg(job_id) AND deleted_at IS NULL;

-- name: SumRunUsageLedger :one
-- The net quantity and value the ledger holds for a run usage.
SELECT COALESCE(sum(quantity_delta), 0)::numeric AS quantity, COALESCE(sum(inventory_value_delta), 0)::numeric AS value
FROM inventory_transactions WHERE run_usage_id = sqlc.arg(run_usage_id) AND deleted_at IS NULL;

-- name: SumRunUsageTopUps :one
-- What was added to a spool because the usage took more than it had on record, less what was taken back.
SELECT COALESCE(sum(quantity_delta), 0)::numeric AS quantity, COALESCE(sum(inventory_value_delta), 0)::numeric AS value
FROM inventory_transactions
WHERE run_usage_id = sqlc.arg(run_usage_id) AND kind = 'adjustment' AND adjustment_reason <> 'job_corrected'
  AND deleted_at IS NULL;

-- name: CreateMaterialType :one
-- A new type comes last in the order of the types.
INSERT INTO material_types (id, name, unit, kind, code, machine_use, position)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(unit), sqlc.arg(kind), sqlc.arg(code), sqlc.arg(machine_use),
    (SELECT COALESCE(max(position), 0) + 1 FROM material_types)) RETURNING *;

-- name: LockMaterialTypes :many
SELECT id FROM material_types ORDER BY id FOR NO KEY UPDATE;

-- name: SetMaterialTypeOrder :exec
UPDATE material_types SET position = array_position((sqlc.arg(ids)::text[])::uuid[], id)
WHERE id = ANY((sqlc.arg(ids)::text[])::uuid[]);

-- name: PlaceMaterialTypeBeside :exec
-- Types with the same position are listed by name, so the type stands next to the other one. It is
-- as active as the other one.
UPDATE material_types t SET position = o.position, active = o.active FROM material_types o WHERE t.id = sqlc.arg(id) AND o.id = sqlc.arg(other_id);

-- name: InsertMaterialTypeProcess :exec
INSERT INTO material_type_processes (material_type_id, process_id) VALUES (sqlc.arg(material_type_id), sqlc.arg(process_id));

-- name: DeleteMaterialTypeProcesses :exec
DELETE FROM material_type_processes WHERE material_type_id = sqlc.arg(material_type_id);

-- name: ListMaterialTypeProcesses :many
SELECT material_type_id, process_id FROM material_type_processes
WHERE material_type_id = ANY(sqlc.arg(material_type_ids)::uuid[])
ORDER BY material_type_id, process_id;

-- name: GetMachineProcess :one
SELECT mt.id AS process_id, mt.integration FROM machines m JOIN processes mt ON mt.id = m.process_id WHERE m.id = sqlc.arg(machine_id);

-- name: ListMaterialsOutsideProcess :many
-- Materials of the given ones whose type is not usable for the process.
SELECT m.id, m.name FROM materials m JOIN material_types mt ON mt.id = m.material_type_id
WHERE m.id = ANY(sqlc.arg(material_ids)::uuid[])
  AND (NOT mt.machine_use OR m.deleted_at IS NOT NULL
       OR NOT EXISTS (SELECT 1 FROM material_type_processes p WHERE p.material_type_id = m.material_type_id AND p.process_id = sqlc.arg(process_id)::uuid))
ORDER BY lower(m.name), m.id;

-- name: UpsertRunMeasure :exec
INSERT INTO machine_run_measures (run_id, measure, value) VALUES (sqlc.arg(run_id), sqlc.arg(measure), sqlc.arg(value))
ON CONFLICT (run_id, measure) DO UPDATE SET value = EXCLUDED.value;

-- name: DeleteRunMeasures :exec
DELETE FROM machine_run_measures WHERE run_id = sqlc.arg(run_id);

-- name: ListRunMeasuresForRuns :many
SELECT run_id, measure, value FROM machine_run_measures
WHERE run_id = ANY(sqlc.arg(run_ids)::uuid[])
ORDER BY run_id, measure;

-- name: ListMaterialTypes :many
SELECT t.*,
       (SELECT count(*) FROM materials m WHERE m.material_type_id = t.id)::bigint AS material_count,
       (SELECT count(*) FROM pricing_rules r WHERE r.material_type_id = t.id)::bigint AS pricing_rule_count
FROM material_types t
ORDER BY t.active DESC, t.position, lower(t.name), t.id;

-- name: GetMaterialType :one
SELECT t.*,
       (SELECT count(*) FROM materials m WHERE m.material_type_id = t.id)::bigint AS material_count,
       (SELECT count(*) FROM pricing_rules r WHERE r.material_type_id = t.id)::bigint AS pricing_rule_count
FROM material_types t WHERE t.id = sqlc.arg(id);

-- name: GetMaterialTypeForUpdate :one
SELECT * FROM material_types WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: GetMaterialTypeForShare :one
SELECT * FROM material_types WHERE id = sqlc.arg(id) FOR SHARE;

-- name: UpdateMaterialType :one
UPDATE material_types SET name = sqlc.arg(name), unit = sqlc.arg(unit), kind = sqlc.arg(kind), active = sqlc.arg(active),
    code = sqlc.arg(code), machine_use = sqlc.arg(machine_use), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: MaterialTypeIsReferenced :one
-- True while a material, a pricing rule (active or not) or a run usage of material the recipient brought uses the type.
-- Pricing snapshots only keep a nullable pointer and their own label text.
SELECT (EXISTS (SELECT 1 FROM materials m WHERE m.material_type_id = sqlc.arg(id)::uuid)
    OR EXISTS (SELECT 1 FROM pricing_rules r WHERE r.material_type_id = sqlc.arg(id)::uuid)
    OR EXISTS (SELECT 1 FROM machine_run_usages u WHERE u.material_type_id = sqlc.arg(id)::uuid))::boolean AS referenced;

-- name: MaterialTypeHasMaterials :one
-- True while a material (deleted ones included) uses the type.
SELECT EXISTS (SELECT 1 FROM materials m WHERE m.material_type_id = sqlc.arg(id)::uuid)::boolean AS has_materials;

-- name: DeletePricingRulesOfMaterialType :execrows
DELETE FROM pricing_rules WHERE material_type_id = sqlc.arg(material_type_id);

-- name: DeletePricingRule :execrows
DELETE FROM pricing_rules WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: DeleteMaterialType :execrows
DELETE FROM material_types WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: ListMaterialTypeVariants :many
-- Variants of the given types by name, with the articles (deleted ones included) and the active material pricing
-- rules that use them.
SELECT v.id, v.material_type_id, v.name,
       (SELECT count(*) FROM materials m WHERE m.variant_id = v.id)::bigint AS material_count,
       (SELECT count(*) FROM pricing_rules r WHERE r.material_type_variant_id = v.id AND r.active)::bigint AS pricing_rule_count
FROM material_type_variants v
WHERE v.material_type_id = ANY((sqlc.arg(material_type_ids)::text[])::uuid[])
ORDER BY v.material_type_id, lower(v.name), v.name, v.id;

-- name: GetMaterialTypeVariantForUpdate :one
SELECT * FROM material_type_variants WHERE id = sqlc.arg(id) AND material_type_id = sqlc.arg(material_type_id) FOR UPDATE;

-- name: GetMaterialTypeVariantForRename :one
-- Locks the variant FOR NO KEY UPDATE: articles reading its name (FOR SHARE) wait, foreign-key checks do not.
SELECT * FROM material_type_variants WHERE id = sqlc.arg(id) AND material_type_id = sqlc.arg(material_type_id) FOR NO KEY UPDATE;

-- name: GetMaterialTypeVariant :one
SELECT * FROM material_type_variants WHERE id = sqlc.arg(id);

-- name: FindMaterialTypeVariantByName :one
-- Share-locks the variant so its name cannot change before the article that takes it commits.
SELECT * FROM material_type_variants WHERE material_type_id = sqlc.arg(material_type_id) AND lower(name) = lower(sqlc.arg(name)::text)
FOR SHARE;

-- name: CreateMaterialTypeVariant :one
INSERT INTO material_type_variants (id, material_type_id, name) VALUES (sqlc.arg(id), sqlc.arg(material_type_id), sqlc.arg(name))
RETURNING *;

-- name: RenameMaterialTypeVariant :one
UPDATE material_type_variants SET name = sqlc.arg(name), updated_at = now() WHERE id = sqlc.arg(id) RETURNING *;

-- name: MaterialTypeVariantIsReferenced :one
-- True while an article (deleted ones included) or an active pricing rule uses the variant.
SELECT (EXISTS (SELECT 1 FROM materials m WHERE m.variant_id = sqlc.arg(id)::uuid)
    OR EXISTS (SELECT 1 FROM pricing_rules r WHERE r.material_type_variant_id = sqlc.arg(id)::uuid AND r.active))::boolean AS referenced;

-- name: DeleteInactivePricingRulesOfVariant :execrows
-- Removes the inactive rules of a variant before the variant row (the composite foreign key restricts them).
DELETE FROM pricing_rules WHERE material_type_variant_id = sqlc.arg(id)::uuid AND NOT active;

-- name: DeleteMaterialTypeVariant :execrows
DELETE FROM material_type_variants WHERE id = sqlc.arg(id);

-- name: CountMaterialTypeVariants :one
SELECT count(*) FROM material_type_variants WHERE material_type_id = sqlc.arg(material_type_id);

-- name: ListMaterialsOfVariantForUpdate :many
-- Articles of a variant, deleted ones included, locked for a rename of the variant.
SELECT m.id, m.name, m.color_name, m.manufacturer, m.unit FROM materials m
WHERE m.variant_id = sqlc.arg(variant_id)
ORDER BY m.id
FOR UPDATE;

-- name: RenameVariantOfMaterial :exec
UPDATE materials SET variant = sqlc.arg(variant), name = sqlc.arg(name), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: MoveVariantMaterialToType :exec
UPDATE materials SET material_type_id = sqlc.arg(material_type_id), variant = NULL, variant_id = NULL, name = sqlc.arg(name),
    version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id);

-- name: MovePricingRulesOfVariantToType :execrows
-- The active rates of a variant become the rates of the type it is made into.
UPDATE pricing_rules SET material_type_id = sqlc.arg(material_type_id), material_type_variant_id = NULL, version = version + 1, updated_at = now()
WHERE material_type_variant_id = sqlc.arg(variant_id) AND active;

-- name: ListTypeRatesMissingInType :many
-- Active rates of one type in the pricing groups where the other type has none, neither the group's own nor a normal one.
SELECT r.* FROM pricing_rules r
WHERE r.kind = 'material' AND r.active AND r.material_type_id = sqlc.arg(material_type_id) AND r.material_type_variant_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM pricing_rules o JOIN pricing_groups g ON g.id = o.pricing_group_id
      WHERE (o.pricing_group_id = r.pricing_group_id OR g.is_default) AND o.kind = 'material' AND o.active
      AND o.material_type_id = sqlc.arg(other_type_id) AND o.material_type_variant_id IS NULL)
ORDER BY r.id;

-- name: CopyWebsiteGroupOfType :exec
INSERT INTO website_material_types (material_type_id, group_slug)
SELECT sqlc.arg(id)::uuid, w.group_slug FROM website_material_types w WHERE w.material_type_id = sqlc.arg(from_type_id);

-- name: CopyWebsiteNameOfVariantToType :exec
INSERT INTO website_material_type_names (material_type_id, name)
SELECT sqlc.arg(id)::uuid, n.name FROM website_material_variant_names n WHERE n.variant_id = sqlc.arg(variant_id);

-- name: ListActiveSnapshotsUsingMaterial :many
-- The active pricing snapshots of jobs that used an article of the makerspace, removed usages included: a correction can
-- add them again.
SELECT DISTINCT j.active_pricing_snapshot_id::uuid AS snapshot_id
FROM machine_run_usages u JOIN machine_runs r ON r.id = u.run_id JOIN machine_jobs j ON j.id = r.job_id
WHERE u.material_id = sqlc.arg(material_id) AND u.ownership = 'makerspace' AND j.active_pricing_snapshot_id IS NOT NULL;

-- name: ListWorkItemMaterialTotals :many
-- Material of jobs (their runs that are not replaced) and of unassigned runs, summed per material type and unit.
SELECT COALESCE(r.job_id, r.id)::uuid AS item_id, COALESCE(mt.name, 'External')::text AS material_type_name, COALESCE(u.material_unit, m.unit, 'g')::text AS unit, sum(u.quantity)::numeric AS quantity
FROM machine_run_usages u
JOIN machine_runs r ON r.id = u.run_id
LEFT JOIN materials m ON m.id = u.material_id
LEFT JOIN material_types mt ON mt.id = m.material_type_id
WHERE u.active AND r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced'
  AND COALESCE(r.job_id, r.id) = ANY(sqlc.arg(item_ids)::uuid[])
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;

-- name: ListWorkItemMeasureTotals :many
SELECT COALESCE(r.job_id, r.id)::uuid AS item_id, me.measure, sum(me.value)::bigint AS value
FROM machine_run_measures me
JOIN machine_runs r ON r.id = me.run_id
WHERE r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced'
  AND COALESCE(r.job_id, r.id) = ANY(sqlc.arg(item_ids)::uuid[])
GROUP BY 1, 2
ORDER BY 1, 2;

-- name: MachineHasActiveWork :one
SELECT EXISTS (
    SELECT 1 FROM machine_jobs j WHERE j.machine_id = sqlc.arg(machine_id) AND j.deleted_at IS NULL
    UNION ALL
    SELECT 1 FROM machine_runs r WHERE r.machine_id = sqlc.arg(machine_id) AND r.deleted_at IS NULL
);

-- name: MachineHasMountedSpool :one
SELECT EXISTS (
    SELECT 1 FROM printer_spool_assignments a
    JOIN printer_slots s ON s.id = a.slot_id
    JOIN printer_input_units u ON u.id = s.input_unit_id
    WHERE u.machine_id = sqlc.arg(machine_id) AND a.unmounted_at IS NULL
);

-- name: MachineHasConnectorAssignments :one
SELECT EXISTS (SELECT 1 FROM printer_connector_assignments WHERE machine_id = sqlc.arg(machine_id));

-- name: BumpConnectorsOfDeletedMachine :exec
-- The connectors drop the machine's assignment on their next configuration pull.
UPDATE printer_connectors SET configuration_revision = configuration_revision + 1, version = version + 1, updated_at = now()
WHERE id IN (SELECT connector_id FROM printer_connector_assignments WHERE machine_id = sqlc.arg(machine_id) AND ended_at IS NULL);

-- name: DeleteMachineErrorOccurrences :exec
DELETE FROM printer_error_occurrences WHERE machine_id = sqlc.arg(machine_id);

-- name: DeleteMachineRunsOfMachine :exec
-- Only tombstoned runs are left at this point; usages, measures and reported items cascade.
DELETE FROM machine_runs WHERE machine_id = sqlc.arg(machine_id);

-- name: DeleteMachineJobsOfMachine :exec
DELETE FROM machine_jobs WHERE machine_id = sqlc.arg(machine_id);

-- name: DeleteMachinePrinterEvents :exec
DELETE FROM printer_events WHERE machine_id = sqlc.arg(machine_id)::uuid;

-- name: DeleteMachineSpoolMountHistory :exec
DELETE FROM printer_spool_assignments WHERE slot_id IN (
    SELECT s.id FROM printer_slots s JOIN printer_input_units u ON u.id = s.input_unit_id WHERE u.machine_id = sqlc.arg(machine_id)
);

-- name: DeleteMachineConnectorAssignments :exec
DELETE FROM printer_connector_assignments WHERE machine_id = sqlc.arg(machine_id);

-- name: DeleteMachine :execrows
-- The printer profile, its input units, slots and live statuses go with it through ON DELETE CASCADE.
DELETE FROM machines WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: CountMaterialsOfType :one
SELECT count(*) FROM materials WHERE material_type_id = sqlc.arg(material_type_id);

-- name: FindMaterialByName :one
SELECT id FROM materials WHERE lower(name) = lower(sqlc.arg(name)::text);

-- name: ListMaterialTypeProcessNames :many
SELECT process_id FROM material_type_processes WHERE material_type_id = sqlc.arg(material_type_id) ORDER BY process_id;

-- name: ListInventoryVariantSuggestions :many
-- Distinct variants by frequency, optionally restricted to one material type.
SELECT m.variant::text AS value FROM materials m
WHERE m.variant IS NOT NULL AND (sqlc.narg(material_type_id)::uuid IS NULL OR m.material_type_id = sqlc.narg(material_type_id)::uuid)
GROUP BY m.variant ORDER BY count(*) DESC, lower(m.variant), m.variant
LIMIT 50;

-- name: ListInventoryManufacturerSuggestions :many
SELECT m.manufacturer::text AS value FROM materials m
WHERE m.manufacturer IS NOT NULL
GROUP BY m.manufacturer ORDER BY count(*) DESC, lower(m.manufacturer), m.manufacturer
LIMIT 50;

-- name: ListInventorySupplierSuggestions :many
SELECT t.supplier::text AS value FROM inventory_transactions t
WHERE t.kind = 'purchase' AND t.supplier IS NOT NULL
GROUP BY t.supplier ORDER BY count(*) DESC, lower(t.supplier), t.supplier
LIMIT 50;

-- name: ListInventoryStorageLocationSuggestions :many
SELECT value::text FROM (
    SELECT storage_location AS value FROM materials WHERE storage_location IS NOT NULL
    UNION ALL
    SELECT storage_location FROM filament_spools WHERE storage_location IS NOT NULL
) x
GROUP BY value ORDER BY count(*) DESC, lower(value), value
LIMIT 50;

-- name: ListOwnUnbilledJobs :many
-- The person's own ended jobs that are priced completely, cost something and are on no order: what they still owe
-- for jobs. The same conditions as the not_on_order billing state of the work table.
SELECT j.id, j.display_id,
       COALESCE(j.title, (SELECT r.file_name FROM machine_runs r WHERE r.job_id = j.id AND r.file_name IS NOT NULL
                          ORDER BY COALESCE(r.started_at, r.first_observed_at) DESC, r.id DESC LIMIT 1), j.display_id)::text AS title,
       m.name AS machine_name, s.started_at, j.effective_price::numeric AS price
FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
JOIN machine_job_run_summaries s ON s.job_id = j.id AND NOT s.running
WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
  AND j.pricing_status = 'complete' AND j.active_pricing_snapshot_id IS NOT NULL AND j.effective_price > 0
  AND NOT EXISTS (SELECT 1 FROM order_job_claims c WHERE c.machine_job_id = j.id)
ORDER BY s.started_at DESC, j.id DESC;

-- name: ListOwnRecentJobs :many
-- The latest jobs the person is the customer or the operator of. Order details only for their own jobs.
SELECT j.id, j.display_id,
       COALESCE(j.title, (SELECT r.file_name FROM machine_runs r WHERE r.job_id = j.id AND r.file_name IS NOT NULL
                          ORDER BY COALESCE(r.started_at, r.first_observed_at) DESC, r.id DESC LIMIT 1), j.display_id)::text AS title,
       m.name AS machine_name, s.started_at, s.ended_at,
       (CASE WHEN s.job_id IS NULL THEN 'planned'
             WHEN s.running THEN 'running'
             ELSE COALESCE(j.outcome_override, NULLIF(s.derived_outcome, 'unknown'), 'needs_outcome') END)::text AS status,
       j.effective_price,
       (j.customer_person_id IS NOT DISTINCT FROM sqlc.arg(person_id)::uuid)::boolean AS own,
       (CASE WHEN oc.machine_job_id IS NOT NULL THEN
                (CASE WHEN oi.source_billing_revision IS NOT NULL AND oi.source_billing_revision <> j.billing_revision THEN 'order_outdated' ELSE 'on_order' END)
             WHEN j.pricing_status = 'pending' THEN 'pending'
             WHEN j.pricing_status = 'incomplete' THEN 'price_incomplete'
             -- MachineJob.NothingToBill: ended, priced completely, final price zero.
             WHEN NOT COALESCE(s.running, false) AND (s.job_id IS NOT NULL OR j.artifact_id IS NULL) AND j.effective_price = 0
                 THEN 'nothing_to_bill'
             ELSE 'not_on_order' END)::text AS billing_state,
       oo.reference AS order_reference
FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN order_job_claims oc ON oc.machine_job_id = j.id
LEFT JOIN order_items oi ON oi.id = oc.order_item_id
LEFT JOIN orders oo ON oo.id = oi.order_id
WHERE j.deleted_at IS NULL
  AND (j.customer_person_id = sqlc.arg(person_id)::uuid OR j.operator_person_id = sqlc.arg(person_id)::uuid)
ORDER BY COALESCE(s.started_at, j.created_at) DESC, j.id DESC
LIMIT sqlc.arg(page_limit);

-- name: ListAccountJobs :many
-- The jobs made for the person, for their account on the website, or one of them.
SELECT j.id, j.display_id,
       COALESCE(j.title, (SELECT r.file_name FROM machine_runs r WHERE r.job_id = j.id AND r.file_name IS NOT NULL
                          ORDER BY COALESCE(r.started_at, r.first_observed_at) DESC, r.id DESC LIMIT 1), j.display_id)::text AS title,
       m.name AS machine_name, p.name AS process_name, s.started_at, s.ended_at,
       (CASE WHEN s.job_id IS NULL THEN 'planned'
             WHEN s.running THEN 'running'
             ELSE COALESCE(j.outcome_override, NULLIF(s.derived_outcome, 'unknown'), 'ended') END)::text AS status,
       j.effective_price
FROM machine_jobs j
JOIN machines m ON m.id = j.machine_id
JOIN processes p ON p.id = m.process_id
LEFT JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE j.deleted_at IS NULL AND j.customer_person_id = sqlc.arg(person_id)::uuid
  AND (sqlc.narg(job_ids)::uuid[] IS NULL OR j.id = ANY(sqlc.narg(job_ids)::uuid[]))
ORDER BY COALESCE(s.started_at, j.created_at) DESC, j.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountAccountJobs :one
SELECT count(*)::bigint FROM machine_jobs WHERE deleted_at IS NULL AND customer_person_id = sqlc.arg(person_id)::uuid;

-- name: GetOwnJobStatistics :one
-- All-time figures of the jobs the person is the customer of; jobs without a run do not count.
WITH own AS (
    SELECT j.id, s.runtime_seconds,
           CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END AS outcome
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
)
SELECT count(*)::bigint AS jobs,
       count(*) FILTER (WHERE outcome = 'successful')::bigint AS successful_jobs,
       count(*) FILTER (WHERE outcome IN ('failed', 'partial_failure'))::bigint AS failed_jobs,
       count(*) FILTER (WHERE outcome <> 'unknown')::bigint AS finished_jobs,
       COALESCE(sum(runtime_seconds), 0)::bigint AS machine_seconds,
       COALESCE((SELECT sum(u.quantity * material_unit_factor(COALESCE(u.material_unit, mat.unit, 'g'))) FROM machine_run_usages u
                 JOIN machine_runs r ON r.id = u.run_id AND r.state IS DISTINCT FROM 'replaced'
                 LEFT JOIN materials mat ON mat.id = u.material_id
                 WHERE r.job_id IN (SELECT id FROM own) AND u.active AND material_unit_dimension(COALESCE(u.material_unit, mat.unit, 'g')) = 'mass'), 0)::float8 AS material_grams
FROM own;

-- name: GetOwnFavouriteMachine :one
-- The machine with most of the person's jobs; ties go to the one used last.
SELECT m.name, count(*)::bigint AS jobs
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
JOIN machines m ON m.id = j.machine_id
WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
GROUP BY m.id, m.name
ORDER BY count(*) DESC, max(s.started_at) DESC, m.id
LIMIT 1;

-- name: ListOwnMachineTimes :many
-- The machines with the most run time of the person's jobs; ties go to the one used last.
SELECT m.name, sum(s.runtime_seconds)::bigint AS machine_seconds, count(*)::bigint AS jobs
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
JOIN machines m ON m.id = j.machine_id
WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
GROUP BY m.id, m.name
HAVING sum(s.runtime_seconds) > 0
ORDER BY sum(s.runtime_seconds) DESC, max(s.started_at) DESC, m.id
LIMIT sqlc.arg(page_limit);

-- name: ListOwnMaterialUses :many
-- Active usage of the person's jobs per material type, in the base unit of the type's dimension, most jobs first.
-- Usages without a material, of replaced runs or in a unit of another dimension than the type's are left out.
SELECT t.name, material_unit_dimension(t.unit)::text AS dimension,
       sum(u.quantity * material_unit_factor(COALESCE(u.material_unit, mat.unit)))::float8 AS amount,
       count(DISTINCT j.id)::bigint AS jobs
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
JOIN machine_runs r ON r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced'
JOIN machine_run_usages u ON u.run_id = r.id AND u.active
JOIN materials mat ON mat.id = u.material_id
JOIN material_types t ON t.id = mat.material_type_id
WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
  AND material_unit_dimension(COALESCE(u.material_unit, mat.unit)) = material_unit_dimension(t.unit)
GROUP BY t.id, t.name, t.unit
ORDER BY count(DISTINCT j.id) DESC, sum(u.quantity * material_unit_factor(COALESCE(u.material_unit, mat.unit))) DESC, t.name, t.id
LIMIT sqlc.arg(page_limit);

-- name: ListOwnJobsPerMonth :many
-- The person's jobs per calendar month (UTC, by first run start) from from_time's month up to now's month.
WITH months AS (
    SELECT generate_series(date_trunc('month', sqlc.arg(from_time)::timestamptz AT TIME ZONE 'UTC'),
                           date_trunc('month', sqlc.arg(now)::timestamptz AT TIME ZONE 'UTC'),
                           interval '1 month') AS month_start
), own AS (
    SELECT date_trunc('month', s.started_at AT TIME ZONE 'UTC') AS month_start
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE j.customer_person_id = sqlc.arg(person_id) AND j.deleted_at IS NULL
      AND s.started_at >= sqlc.arg(from_time)::timestamptz
)
SELECT to_char(mo.month_start, 'YYYY-MM')::text AS month, count(own.month_start)::bigint AS jobs
FROM months mo LEFT JOIN own ON own.month_start = mo.month_start
GROUP BY mo.month_start
ORDER BY mo.month_start;

-- name: ListRunConsumptionFacts :many
-- What Core knows about why a recorded run has (no) consumption: the latest
-- connector report and the reason of the run's last terminal outcome event.
SELECT r.id AS run_id, (r.assignment_id IS NULL)::boolean AS assignment_removed,
       cr.consumption_state, cr.consumption_reason, cr.consumption_detail,
       COALESCE((SELECT e.payload->>'reason' FROM printer_events e
                 WHERE e.run_id = r.id AND e.kind = 'terminal_outcome'
                 ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1), '')::text AS terminal_reason
FROM machine_runs r
LEFT JOIN machine_run_connector_reports cr ON cr.run_id = r.id
WHERE r.id = ANY(sqlc.arg(run_ids)::uuid[]) AND r.source = 'recorded';

-- name: DeleteRunTimelapsesForRuns :many
-- Removes the timelapse rows of runs being deleted and returns their files; the
-- caller deletes the file rows and queues the blobs in the same transaction.
DELETE FROM machine_run_timelapses WHERE run_id = ANY(sqlc.arg(run_ids)::uuid[]) RETURNING run_id, file_id;

-- name: DeleteFilesQueueBlobs :exec
-- Deletes file rows and queues their storage blobs for the maintenance loop.
WITH deleted AS (
    DELETE FROM files WHERE id = ANY(sqlc.arg(file_ids)::uuid[]) RETURNING storage_key
)
INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted
ON CONFLICT (storage_key) DO NOTHING;

-- name: ListProcessMeasures :many
SELECT process_id, key, label, unit, block_size, position FROM process_measures
WHERE process_id = ANY((sqlc.arg(process_ids)::text[])::uuid[])
ORDER BY process_id, position, key;

-- name: ReplaceProcessMeasures :exec
DELETE FROM process_measures WHERE process_id = sqlc.arg(process_id);

-- name: InsertProcessMeasure :exec
INSERT INTO process_measures (process_id, key, label, unit, block_size, position)
VALUES (sqlc.arg(process_id), sqlc.arg(key), sqlc.arg(label), sqlc.arg(unit), sqlc.arg(block_size), sqlc.arg(position));

-- name: CountMeasureUses :one
-- Pricing rules and runs that use a measure of the process; removing the measure must not strand them.
SELECT (SELECT count(*) FROM pricing_rules r WHERE r.process_id = sqlc.arg(process_id) AND r.measure = sqlc.arg(key))
     + (SELECT count(*) FROM machine_run_measures rm JOIN machine_runs ru ON ru.id = rm.run_id
        WHERE rm.measure = sqlc.arg(key) AND ru.machine_id IN (SELECT id FROM machines WHERE process_id = sqlc.arg(process_id)));

-- name: ListProcessesByIDs :many
SELECT id, integration FROM processes WHERE id = ANY((sqlc.arg(process_ids)::text[])::uuid[]);

-- name: ListActiveFDMProcessIDs :many
SELECT id FROM processes WHERE integration = 'fdm_printer' AND active ORDER BY id;

-- name: NextMaterialSequence :one
SELECT nextval('material_display_sequence')::bigint;

-- name: FindMaterialTypeByCode :one
SELECT id FROM material_types WHERE upper(code) = upper(sqlc.arg(code)::text);

-- name: ListMaterialPrices :many
-- Sale prices of articles per active pricing group: the rate of the article, else of its variant, else of its type; at
-- each level the group's own rate, else the normal one. Material rules are per the type's reference unit and are
-- converted to the article's unit.
SELECT m.id AS material_id, g.id AS pricing_group_id, g.name AS pricing_group_name,
       (CASE WHEN r.kind = 'stock_article' THEN r.rate
             ELSE round(r.rate * material_unit_factor(m.unit) / material_unit_factor(r.material_unit), 6) END)::numeric AS rate,
       (CASE WHEN r.kind = 'stock_article' THEN 'stock_article' WHEN r.material_type_variant_id IS NOT NULL THEN 'material_type_variant'
             ELSE 'material_type' END)::text AS source,
       r.id AS pricing_rule_id
FROM materials m
CROSS JOIN pricing_groups g
JOIN LATERAL (
    SELECT p.* FROM pricing_rules p
    WHERE p.active
      AND (p.pricing_group_id = g.id OR p.pricing_group_id = (SELECT d.id FROM pricing_groups d WHERE d.is_default AND d.active))
      AND ((p.kind = 'stock_article' AND p.material_id = m.id)
        OR (p.kind = 'material' AND p.material_type_id = m.material_type_id
            AND (p.material_type_variant_id IS NULL OR p.material_type_variant_id = m.variant_id)))
    ORDER BY p.material_id NULLS LAST, p.material_type_variant_id NULLS LAST, (p.pricing_group_id = g.id) DESC
    LIMIT 1
) r ON true
WHERE m.id = ANY((sqlc.arg(material_ids)::text[])::uuid[]) AND g.active
ORDER BY m.id, g.is_default DESC, g.position, lower(g.name), g.id;

-- name: CountMaterialUses :one
-- Rows that still point at an article; an article with any of them is not removed by the configuration import.
SELECT (SELECT count(*) FROM inventory_transactions x WHERE x.material_id = m.id)::bigint AS ledger_entries,
       (SELECT count(*) FROM filament_spools x WHERE x.material_id = m.id)::bigint AS spools,
       (SELECT count(*) FROM machine_run_usages x WHERE x.material_id = m.id)::bigint AS run_usages,
       (SELECT count(*) FROM machine_run_reported_usage_items x WHERE x.material_id = m.id)::bigint AS reported_usages,
       (SELECT count(*) FROM order_items x WHERE x.source_material_id = m.id)::bigint AS order_items
FROM materials m WHERE m.id = sqlc.arg(id);

-- name: DeleteMaterial :execrows
-- material_balances, material_filament_properties and stock_article rules go with the row (ON DELETE CASCADE).
DELETE FROM materials WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version);

-- name: SoftDeleteMaterial :one
UPDATE materials SET deleted_at = sqlc.arg(deleted_at), deleted_by = sqlc.narg(deleted_by), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND deleted_at IS NULL
RETURNING *;

-- name: RestoreMaterial :one
UPDATE materials SET deleted_at = NULL, deleted_by = NULL, version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) AND version = sqlc.arg(expected_version) AND deleted_at IS NOT NULL
RETURNING *;

-- name: UnmountSpoolsOfMaterial :exec
UPDATE printer_spool_assignments a SET unmounted_at = GREATEST(sqlc.arg(unmounted_at)::timestamptz, a.mounted_at + interval '1 microsecond'),
    unmounted_by_account_id = sqlc.narg(actor_account_id)
FROM filament_spools s
WHERE s.id = a.spool_id AND s.material_id = sqlc.arg(material_id) AND a.unmounted_at IS NULL;

-- name: SnapshotRunUsagesOfMaterial :exec
-- Run usages keep the article's name and unit before a purge detaches them.
UPDATE machine_run_usages u SET material_name = m.name, material_unit = m.unit
FROM materials m WHERE m.id = u.material_id AND u.material_id = sqlc.arg(material_id);

-- name: EnableInventoryPurge :exec
-- Lets this transaction hard-delete ledger rows; the immutability trigger checks the setting.
SELECT set_config('makerspace.inventory_purge', 'on', true);

-- name: PurgeMaterial :execrows
DELETE FROM materials WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: ListDeletedMaterials :many
SELECT m.id, m.display_id, m.name, m.unit, m.deleted_at, m.version, mt.name AS material_type_name, mt.kind AS material_kind,
       b.quantity, (SELECT count(*) FROM filament_spools s WHERE s.material_id = m.id)::bigint AS spool_count,
       p.first_name AS deleted_by_first_name, p.last_name AS deleted_by_last_name
FROM materials m
JOIN material_types mt ON mt.id = m.material_type_id
JOIN material_balances b ON b.material_id = m.id
LEFT JOIN accounts a ON a.id = m.deleted_by
LEFT JOIN people p ON p.id = a.person_id
WHERE m.deleted_at IS NOT NULL
ORDER BY m.deleted_at DESC, m.id DESC
LIMIT 500;

-- name: ListRetiredSpoolIDs :many
-- Archived spools of articles that are not in the bin, most recently retired first.
SELECT s.id FROM filament_spools s JOIN materials m ON m.id = s.material_id
WHERE s.lifecycle = 'archived' AND m.deleted_at IS NULL
ORDER BY s.archived_at DESC NULLS LAST, s.id DESC
LIMIT 500;

-- name: ListDeletedInventoryTransactions :many
SELECT t.*, j.id AS machine_job_id, j.display_id AS machine_job_display_id,
       o.id AS order_id, o.reference AS order_reference,
       pe.first_name AS actor_first_name, pe.last_name AS actor_last_name,
       m.name AS material_name, m.display_id AS material_display_id, m.unit AS material_unit,
       dp.first_name AS deleted_by_first_name, dp.last_name AS deleted_by_last_name
FROM inventory_transactions t
JOIN materials m ON m.id = t.material_id
LEFT JOIN accounts ac ON ac.id = t.actor_account_id
LEFT JOIN people pe ON pe.id = ac.person_id
LEFT JOIN machine_run_usages u ON u.id = t.run_usage_id
LEFT JOIN machine_runs ur ON ur.id = u.run_id
LEFT JOIN order_items oi ON oi.id = t.order_item_id
LEFT JOIN orders o ON o.id = oi.order_id
LEFT JOIN machine_jobs j ON j.id = ur.job_id AND j.deleted_at IS NULL
LEFT JOIN accounts da ON da.id = t.deleted_by
LEFT JOIN people dp ON dp.id = da.person_id
WHERE t.deleted_at IS NOT NULL AND m.deleted_at IS NULL
ORDER BY t.deleted_at DESC, t.id DESC
LIMIT 500;

-- name: GetInventoryTransaction :one
SELECT * FROM inventory_transactions WHERE id = sqlc.arg(id);

-- name: SetInventoryTransactionDeleted :execrows
UPDATE inventory_transactions SET deleted_at = sqlc.narg(deleted_at), deleted_by = sqlc.narg(deleted_by)
WHERE id = sqlc.arg(id) AND (deleted_at IS NULL) = (sqlc.narg(deleted_at)::timestamptz IS NOT NULL);

-- name: PurgeInventoryTransaction :execrows
DELETE FROM inventory_transactions WHERE id = sqlc.arg(id) AND deleted_at IS NOT NULL;

-- name: SetMachineJobSignageHidden :exec
-- The job's signage flag is presentation only: it never changes the job version, so orders do not see it as a change.
UPDATE machine_jobs SET hidden_from_signage = sqlc.arg(hidden), updated_at = now()
WHERE id = sqlc.arg(id) AND deleted_at IS NULL;

-- name: SetRunUsageMaterialType :exec
UPDATE machine_run_usages u SET material_type_id = sqlc.narg(material_type_id),
    material_unit = COALESCE(u.material_unit, (SELECT t.unit FROM material_types t WHERE t.id = sqlc.narg(material_type_id)::uuid))
WHERE u.id = sqlc.arg(id);

-- name: MaterialTypeExists :one
SELECT EXISTS (SELECT 1 FROM material_types WHERE id = sqlc.arg(id))::boolean;

-- name: GetMaterialTypeOfMaterial :one
SELECT material_type_id FROM materials WHERE id = sqlc.arg(id);

-- name: GetMaterialKindOfMaterial :one
SELECT mt.kind FROM materials m JOIN material_types mt ON mt.id = m.material_type_id WHERE m.id = sqlc.arg(id);

-- name: ListJobAttentionFacts :many
-- Whether an order item refers to each job (claimed, or an item that was not removed) and whether the claiming
-- order's snapshot is older than the job.
SELECT j.id AS job_id,
       (EXISTS (SELECT 1 FROM order_job_claims c WHERE c.machine_job_id = j.id)
        OR EXISTS (SELECT 1 FROM order_items i WHERE i.source_machine_job_id = j.id AND i.removed_at IS NULL))::boolean AS on_order,
       EXISTS (SELECT 1 FROM order_job_claims c JOIN order_items i ON i.id = c.order_item_id
               WHERE c.machine_job_id = j.id AND i.source_billing_revision IS NOT NULL AND i.source_billing_revision <> j.billing_revision)::boolean AS order_outdated
FROM machine_jobs j
WHERE j.id = ANY(sqlc.arg(job_ids)::uuid[]);

-- name: ListMachineAttentionFacts :many
-- The connector of each machine's active assignment, its open printer errors and its ended runs without a job.
SELECT m.id AS machine_id, m.status, m.condition,
       (ca.id IS NOT NULL)::boolean AS has_connector, ca.runtime_state, ca.runtime_error_code, ca.health_state, ca.last_heartbeat_at,
       EXISTS (SELECT 1 FROM printer_error_occurrences e WHERE e.machine_id = m.id AND e.assignment_id = ca.id AND e.resolved_at IS NULL)::boolean AS printer_error_open,
       (SELECT count(*) FROM machine_runs r
        WHERE r.machine_id = m.id AND r.job_id IS NULL AND r.source = 'recorded' AND r.deleted_at IS NULL
          AND r.state IS DISTINCT FROM 'running')::bigint AS unassigned_runs
FROM machines m
LEFT JOIN LATERAL (
    SELECT a.id, a.runtime_state, a.runtime_error_code, c.health_state, c.last_heartbeat_at
    FROM printer_connector_assignments a JOIN printer_connectors c ON c.id = a.connector_id
    WHERE a.machine_id = m.id AND a.ended_at IS NULL AND a.enabled AND c.lifecycle = 'active'
    ORDER BY a.activated_at DESC, a.id DESC LIMIT 1
) ca ON true
WHERE m.id = ANY(sqlc.arg(machine_ids)::uuid[]);

-- name: StatisticUsageByWeekdayHour :many
-- Machine time of runs per hour of the week in the makerspace's time zone (Monday = 0). Runs of jobs and unassigned
-- recorded runs, replaced and deleted runs left out, clipped to the period; a running run counts until now.
WITH runs AS (
    SELECT r.id,
           GREATEST(COALESCE(r.started_at, r.first_observed_at), sqlc.arg(from_time)::timestamptz) AS s,
           LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END,
                 sqlc.arg(now)::timestamptz, sqlc.arg(to_time)::timestamptz) AS e
    FROM machine_runs r
    LEFT JOIN machine_jobs j ON j.id = r.job_id
    WHERE r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced' AND (r.job_id IS NULL OR j.deleted_at IS NULL)
      AND COALESCE(r.started_at, r.first_observed_at) < sqlc.arg(to_time)::timestamptz
), hours AS (
    SELECT r.id, GREATEST(r.s, h) AS hs, LEAST(r.e, h + interval '1 hour') AS he
    FROM runs r, generate_series(date_trunc('hour', r.s), r.e, interval '1 hour') AS h
    WHERE r.e > r.s
)
SELECT (EXTRACT(ISODOW FROM hs AT TIME ZONE sqlc.arg(time_zone)::text)::integer - 1)::integer AS weekday,
       EXTRACT(HOUR FROM hs AT TIME ZONE sqlc.arg(time_zone)::text)::integer AS hour,
       count(DISTINCT id)::bigint AS runs,
       round(sum(EXTRACT(EPOCH FROM (he - hs))) / 60.0, 2)::numeric AS minutes
FROM hours WHERE he > hs
GROUP BY 1, 2 ORDER BY 1, 2;

-- name: StatisticJobsByOutcome :many
SELECT (CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END)::text AS outcome,
       count(*)::bigint AS jobs
FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY 1 ORDER BY 1;

-- name: StatisticJobsByWeek :many
WITH weeks AS (
    SELECT generate_series(date_trunc('week', sqlc.arg(from_time)::timestamptz AT TIME ZONE 'UTC'),
                           date_trunc('week', (sqlc.arg(to_time)::timestamptz - interval '1 microsecond') AT TIME ZONE 'UTC'),
                           interval '1 week') AS week_start
), counts AS (
    SELECT date_trunc('week', s.started_at AT TIME ZONE 'UTC') AS week_start, count(*) AS jobs
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
    GROUP BY 1
)
SELECT w.week_start::date AS week_start, COALESCE(c.jobs, 0)::bigint AS jobs
FROM weeks w LEFT JOIN counts c ON c.week_start = w.week_start
ORDER BY w.week_start;

-- name: StatisticMaterialByMonth :many
-- Quantities are summed in the reference unit of the material type.
SELECT to_char(date_trunc('month', t.occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM')::text AS month,
       mt.id AS material_type_id, mt.name AS material_type_name, mt.unit,
       round(-sum(t.quantity_delta * material_unit_factor(m.unit)) / material_unit_factor(mt.unit), 6)::numeric AS quantity,
       (-sum(t.inventory_value_delta))::numeric AS cost
FROM inventory_transactions t JOIN materials m ON m.id = t.material_id JOIN material_types mt ON mt.id = m.material_type_id
WHERE (t.kind IN ('machine_run_consumption', 'manual_consumption') OR (t.kind = 'adjustment' AND t.adjustment_reason = 'job_corrected'))
  AND t.occurred_at >= sqlc.arg(from_time) AND t.occurred_at < sqlc.arg(to_time)
GROUP BY 1, mt.id, mt.name, mt.unit ORDER BY 1, lower(mt.name), mt.id;

-- name: StatisticMaterialLossByType :many
-- Inventory value consumed by failed or cancelled runs (net of their corrections) plus disposals and negative stock
-- corrections other than job corrections.
SELECT mt.id::text AS key, mt.name AS label, (-sum(t.inventory_value_delta))::numeric AS value
FROM inventory_transactions t
JOIN materials m ON m.id = t.material_id
JOIN material_types mt ON mt.id = m.material_type_id
LEFT JOIN machine_run_usages u ON u.id = t.run_usage_id
LEFT JOIN machine_runs r ON r.id = u.run_id
WHERE t.occurred_at >= sqlc.arg(from_time) AND t.occurred_at < sqlc.arg(to_time)
  AND (((t.kind = 'machine_run_consumption' OR (t.kind = 'adjustment' AND t.adjustment_reason = 'job_corrected'))
        AND r.outcome IN ('failed', 'cancelled'))
       OR ((t.kind = 'disposal' OR (t.kind = 'adjustment' AND t.run_usage_id IS NULL)) AND t.inventory_value_delta < 0))
GROUP BY mt.id, mt.name
HAVING sum(t.inventory_value_delta) < 0
ORDER BY lower(mt.name), mt.id;

-- name: StatisticMaterialChargesByType :many
-- Makerspace material of the period's jobs at the material rates of each job's active pricing snapshot, by the
-- article's type. A usage takes the most specific entry of the snapshot that covers it, as job pricing does: the
-- article's own rate, else its variant's, else its type's. An entry of the article counts whatever type it had then.
SELECT mt.id::text AS key, mt.name AS label,
       round(sum(u.quantity * material_unit_factor(COALESCE(u.material_unit, m.unit)) / material_unit_factor(sr.unit) * sr.rate), 2)::numeric AS value
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
JOIN machine_runs r ON r.job_id = j.id AND r.state IS DISTINCT FROM 'replaced' AND r.deleted_at IS NULL
JOIN machine_run_usages u ON u.run_id = r.id AND u.active AND u.ownership = 'makerspace'
JOIN materials m ON m.id = u.material_id
JOIN material_types mt ON mt.id = m.material_type_id
JOIN machine_job_pricing_snapshot_rules sr
  ON sr.snapshot_id = j.active_pricing_snapshot_id AND sr.kind IN ('material', 'stock_article')
     AND NOT sr.missing
     AND (sr.material_id = m.id OR (sr.material_id IS NULL AND sr.material_type_id = mt.id AND (sr.material_type_variant_id IS NULL OR sr.material_type_variant_id = m.variant_id)))
     AND (CASE WHEN sr.material_id IS NOT NULL THEN 1 WHEN sr.material_type_variant_id IS NOT NULL THEN 2 ELSE 3 END) = (
         SELECT min(CASE WHEN x.material_id IS NOT NULL THEN 1 WHEN x.material_type_variant_id IS NOT NULL THEN 2 ELSE 3 END)
         FROM machine_job_pricing_snapshot_rules x
         WHERE x.snapshot_id = j.active_pricing_snapshot_id AND x.kind IN ('material', 'stock_article')
           AND (x.material_id = m.id OR (x.material_id IS NULL AND x.material_type_id = mt.id AND (x.material_type_variant_id IS NULL OR x.material_type_variant_id = m.variant_id))))
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY mt.id, mt.name ORDER BY lower(mt.name), mt.id;

-- name: StatisticPricingGroups :many
SELECT COALESCE(ps.pricing_group_name, 'Unpriced')::text AS pricing_group_name, count(*)::bigint AS jobs,
       COALESCE(sum(j.effective_price), 0)::numeric AS charges,
       COALESCE(sum(GREATEST(j.calculated_price - j.effective_price, 0)), 0)::numeric AS discounts
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN machine_job_pricing_snapshots ps ON ps.id = j.active_pricing_snapshot_id
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY 1 ORDER BY 3 DESC, 1;

-- name: StatisticPricingGroupMonths :many
SELECT to_char(date_trunc('month', s.started_at AT TIME ZONE 'UTC'), 'YYYY-MM')::text AS month,
       COALESCE(ps.pricing_group_name, 'Unpriced')::text AS pricing_group_name,
       COALESCE(sum(j.effective_price), 0)::numeric AS charges
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN machine_job_pricing_snapshots ps ON ps.id = j.active_pricing_snapshot_id
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time)
GROUP BY 1, 2 ORDER BY 1, 2;

-- name: StatisticBillingTotals :one
-- How much price adjustments on the period's jobs and price changes of their order items took off, and the effective price of its ended jobs that no order
-- item refers to.
SELECT (COALESCE(sum(GREATEST(j.calculated_price - j.effective_price, 0)), 0)
        + COALESCE(sum(GREATEST(oi.unit_price * oi.quantity - oi.amount, 0)), 0))::numeric AS discounts,
       COALESCE(sum(j.effective_price) FILTER (
           WHERE NOT s.running AND j.effective_price > 0
             AND NOT EXISTS (SELECT 1 FROM order_job_claims c WHERE c.machine_job_id = j.id)
             AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.source_machine_job_id = j.id AND i.removed_at IS NULL)), 0)::numeric AS not_billed
FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN order_job_claims oc ON oc.machine_job_id = j.id
LEFT JOIN order_items oi ON oi.id = oc.order_item_id
WHERE s.started_at >= sqlc.arg(from_time) AND s.started_at < sqlc.arg(to_time);

-- name: StatisticMachineUtilization :many
-- Seconds runs occupied each machine that is not retired, in the period and during the timeslots of scheduled open
-- days, plus the open-day seconds of the period. Gaps between timeslots are not open-day time. Runs of jobs and unassigned recorded runs; a running run counts until now.
WITH runs AS (
    SELECT r.machine_id,
           GREATEST(COALESCE(r.started_at, r.first_observed_at), sqlc.arg(from_time)::timestamptz) AS s,
           LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END,
                 sqlc.arg(now)::timestamptz, sqlc.arg(to_time)::timestamptz) AS e
    FROM machine_runs r
    LEFT JOIN machine_jobs j ON j.id = r.job_id
    WHERE r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced' AND (r.job_id IS NULL OR j.deleted_at IS NULL)
      AND COALESCE(r.started_at, r.first_observed_at) < sqlc.arg(to_time)::timestamptz
), days AS (
    SELECT GREATEST(t.starts_at, sqlc.arg(from_time)::timestamptz) AS s,
           LEAST(t.ends_at, sqlc.arg(to_time)::timestamptz, sqlc.arg(now)::timestamptz) AS e
    FROM open_day_timeslots t
    JOIN open_days o ON o.id = t.open_day_id
    JOIN open_day_periods p ON p.id = o.period_id
    WHERE o.status = 'scheduled' AND p.status <> 'draft'
      AND t.starts_at < sqlc.arg(to_time)::timestamptz AND t.ends_at > sqlc.arg(from_time)::timestamptz
)
SELECT m.id AS machine_id,
       COALESCE((SELECT sum(EXTRACT(EPOCH FROM (r.e - r.s))) FROM runs r WHERE r.machine_id = m.id AND r.e > r.s), 0)::numeric AS busy_seconds,
       COALESCE((SELECT sum(EXTRACT(EPOCH FROM (LEAST(r.e, d.e) - GREATEST(r.s, d.s))))
                 FROM runs r JOIN days d ON d.s < r.e AND d.e > r.s
                 WHERE r.machine_id = m.id), 0)::numeric AS open_day_busy_seconds,
       COALESCE((SELECT sum(EXTRACT(EPOCH FROM (d.e - d.s))) FROM days d WHERE d.e > d.s), 0)::numeric AS open_day_seconds
FROM machines m
WHERE m.status <> 'retired'
ORDER BY m.id;

-- name: ListKioskDeviceJobIDs :many
-- The jobs a kiosk's staff area created (new or claimed) since the given time, newest first.
SELECT id FROM machine_jobs
WHERE created_by_device_id = sqlc.arg(device_id) AND created_at >= sqlc.arg(since)::timestamptz AND deleted_at IS NULL
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(page_limit);

-- name: GetKioskJobScope :one
SELECT created_by_device_id, created_at FROM machine_jobs WHERE id = sqlc.arg(id) AND deleted_at IS NULL;

-- name: ListKioskClaimableRuns :many
-- Recorded runs nobody has assigned to a job that started since the given time, newest first.
SELECT r.id, r.display_id, r.file_name, r.state, r.version,
       COALESCE(r.started_at, r.first_observed_at)::timestamptz AS started_at, r.ended_at,
       m.name AS machine_name
FROM machine_runs r JOIN machines m ON m.id = r.machine_id
WHERE r.source = 'recorded' AND r.job_id IS NULL AND r.deleted_at IS NULL
  AND COALESCE(r.started_at, r.first_observed_at) >= sqlc.arg(since)::timestamptz
ORDER BY COALESCE(r.started_at, r.first_observed_at) DESC, r.id DESC
LIMIT sqlc.arg(page_limit);

-- name: ListKioskPeople :many
-- People to pick on a kiosk: everyone checked in, and with search_all everyone whose name matches. No contact data.
SELECT p.id AS person_id, btrim(p.first_name || ' ' || p.last_name) AS display_name,
       v.checked_in_at, p.last_visit_on,
       (p.profile_image_file_id IS NOT NULL)::boolean AS has_profile_image,
       (lower(btrim(p.first_name || ' ' || p.last_name)) IN (
           SELECT lower(btrim(o.first_name || ' ' || o.last_name)) FROM people o GROUP BY 1 HAVING count(*) > 1
       ))::boolean AS shares_name
FROM people p LEFT JOIN visits v ON v.person_id = p.id AND v.status = 'checked_in'
WHERE (sqlc.arg(search_all)::boolean OR v.id IS NOT NULL)
  AND (sqlc.arg(search)::text = ''
       OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || lower(sqlc.arg(search)::text) || '%')
  AND (NOT sqlc.arg(operators_only)::boolean
       OR EXISTS (SELECT 1 FROM accounts a WHERE a.person_id = p.id AND a.status = 'enabled'))
ORDER BY v.id IS NOT NULL DESC, lower(p.last_name), lower(p.first_name), p.id
LIMIT sqlc.arg(page_limit);

-- name: ListKioskMachines :many
SELECT m.id, m.name, m.status, m.condition, pr.id AS process_id, pr.name AS process_name
FROM machines m JOIN processes pr ON pr.id = m.process_id
WHERE m.status <> 'retired'
ORDER BY lower(m.name), m.id;

-- name: ListKioskPriceMachines :many
-- Machines the price lookup of a kiosk may show: not retired, with an active process.
SELECT m.id, m.name, m.process_id
FROM machines m JOIN processes p ON p.id = m.process_id
WHERE m.status <> 'retired' AND p.active
ORDER BY lower(m.name), m.id;

-- name: ListKioskPriceMaterials :many
-- Active, not deleted articles of active material types, with only what the price lookup shows.
SELECT m.id, m.name, m.unit, m.count_label, m.color_name, m.color_hex, m.material_type_id, m.variant_id,
       mt.name AS material_type_name, mt.machine_use
FROM materials m JOIN material_types mt ON mt.id = m.material_type_id
WHERE m.active AND m.deleted_at IS NULL AND mt.active
ORDER BY lower(mt.name), lower(m.name), m.id;

-- name: ListKioskPriceProcesses :many
SELECT id, name FROM processes WHERE active ORDER BY lower(name), id;

-- name: ListKioskPriceTypeProcesses :many
SELECT mtp.material_type_id, mtp.process_id
FROM material_type_processes mtp JOIN processes p ON p.id = mtp.process_id
WHERE p.active
ORDER BY mtp.material_type_id, mtp.process_id;

-- name: ListOpenUnregisteredSpoolRuns :many
-- The runs a not yet registered spool fed, with the grams nothing accounts for yet: lines and segments of the latest
-- report revision with a usable quantity, of runs whose usage staff neither entered nor cleared.
SELECT u.id AS unregistered_spool_id, r.id AS run_id, r.display_id AS run_display_id, r.job_id, j.display_id AS job_display_id,
       r.ended_at, sum(l.quantity)::numeric AS quantity_g
FROM unregistered_spools u
JOIN LATERAL (
    SELECT i.run_id, i.report_revision, i.quality, i.estimated_quantity_g AS quantity
    FROM machine_run_reported_usage_items i WHERE i.unregistered_spool_id = u.id AND i.spool_id IS NULL
    UNION ALL
    SELECT i.run_id, i.report_revision, i.quality, g.estimated_quantity_g AS quantity
    FROM machine_run_reported_usage_segments g JOIN machine_run_reported_usage_items i ON i.id = g.item_id
    WHERE g.unregistered_spool_id = u.id AND g.spool_id IS NULL
) l ON l.quality <> 'unresolved' AND l.quantity > 0
JOIN machine_runs r ON r.id = l.run_id AND r.deleted_at IS NULL
LEFT JOIN machine_jobs j ON j.id = r.job_id
WHERE u.status = 'open'
  AND (sqlc.narg(id)::uuid IS NULL OR u.id = sqlc.narg(id)::uuid)
  AND l.report_revision = (SELECT max(x.report_revision) FROM machine_run_reported_usage_items x WHERE x.run_id = l.run_id)
  AND NOT EXISTS (SELECT 1 FROM machine_run_usages m WHERE m.run_id = r.id AND m.source_printer_event_id IS NULL)
  AND (NOT EXISTS (SELECT 1 FROM machine_run_usages m WHERE m.run_id = r.id)
    OR EXISTS (SELECT 1 FROM machine_run_usages m WHERE m.run_id = r.id AND m.active))
GROUP BY u.id, r.id, r.display_id, r.job_id, j.display_id, r.ended_at
ORDER BY u.id, r.ended_at DESC NULLS FIRST, r.id;

-- name: ListOpenUnregisteredSpools :many
SELECT u.*, m.name AS machine_name
FROM unregistered_spools u LEFT JOIN machines m ON m.id = u.machine_id
WHERE u.status = 'open' ORDER BY u.last_used_at DESC, u.id;

-- name: ListUnregisteredSpoolsByIDs :many
SELECT * FROM unregistered_spools WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: FindUnregisteredSpoolByIdentifier :one
-- The remembered spool a new identifier belongs to, unless it was registered: by tray UUID or by the chip UID read.
SELECT id FROM unregistered_spools
WHERE status IN ('open', 'customer')
  AND ((sqlc.arg(kind)::text = 'bambu_tray_uuid' AND lower(tray_uuid) = lower(sqlc.arg(value)::text))
    OR (sqlc.arg(kind)::text = 'nfc' AND lower(tag_uid) = lower(sqlc.arg(value)::text)))
ORDER BY last_used_at DESC, id LIMIT 1;

-- name: LockSpoolTag :exec
-- Serialises the registration of a tag with prints that report it; the key is the same as in the printer connectors.
SELECT pg_advisory_xact_lock(hashtextextended('spool_tag:' || lower(sqlc.arg(value)::text), 0));

-- name: GetUnregisteredSpoolForUpdate :one
SELECT * FROM unregistered_spools WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: SettleUnregisteredSpool :exec
UPDATE unregistered_spools SET status = sqlc.arg(status), spool_id = sqlc.narg(spool_id), updated_at = now()
WHERE id = sqlc.arg(id);

-- name: AssignUnregisteredItemsToSpool :exec
-- Only runs nothing accounts for yet; a line staff settled by hand keeps what they entered.
UPDATE machine_run_reported_usage_items SET spool_id = sqlc.arg(spool_id)
WHERE unregistered_spool_id = sqlc.arg(id) AND spool_id IS NULL AND run_id = ANY(sqlc.arg(run_ids)::uuid[]);

-- name: AssignUnregisteredSegmentsToSpool :exec
UPDATE machine_run_reported_usage_segments g SET spool_id = sqlc.arg(spool_id)
FROM machine_run_reported_usage_items i
WHERE i.id = g.item_id AND g.unregistered_spool_id = sqlc.arg(id) AND g.spool_id IS NULL
  AND i.run_id = ANY(sqlc.arg(run_ids)::uuid[]);

-- name: SetReportedSpoolOfRuns :exec
-- The run's single-line summary names the spool too, when the report has one line fed by one spool.
UPDATE machine_runs r SET reported_spool_id = sqlc.arg(spool_id)
WHERE r.id = ANY(sqlc.arg(run_ids)::uuid[]) AND r.reported_spool_id IS NULL AND r.reported_event_id IS NOT NULL
  AND (SELECT count(*) FROM machine_run_reported_usage_items i WHERE i.source_printer_event_id = r.reported_event_id) = 1
  AND EXISTS (SELECT 1 FROM machine_run_reported_usage_items i
              WHERE i.source_printer_event_id = r.reported_event_id AND i.spool_id = sqlc.arg(spool_id));

-- name: ListSpoolPrints :many
-- The runs whose recorded material comes from a spool now, the latest first.
SELECT r.id AS run_id, r.display_id AS run_display_id, r.file_name, r.job_id, j.display_id AS job_display_id, m.name AS machine_name,
       COALESCE(r.ended_at, r.started_at, r.first_observed_at)::timestamptz AS printed_at, sum(u.quantity)::numeric AS quantity_g
FROM machine_run_usages u
JOIN machine_runs r ON r.id = u.run_id AND r.deleted_at IS NULL
JOIN machines m ON m.id = r.machine_id
LEFT JOIN machine_jobs j ON j.id = r.job_id
WHERE u.spool_id = sqlc.arg(spool_id)::uuid AND u.active AND (r.job_id IS NULL OR j.deleted_at IS NULL)
GROUP BY r.id, j.id, m.id
ORDER BY printed_at DESC, r.id DESC
LIMIT 200;

-- name: ListRunsInLockOrder :many
-- Jobs before their runs, the order every job operation locks in.
SELECT id FROM machine_runs WHERE id = ANY(sqlc.arg(ids)::uuid[]) AND deleted_at IS NULL ORDER BY job_id NULLS FIRST, id;

-- name: ListRunsOnSpool :many
-- Every run whose recorded material comes from a spool now, with what it used; jobs before their runs.
SELECT r.id AS run_id, sum(u.quantity)::numeric AS quantity
FROM machine_run_usages u
JOIN machine_runs r ON r.id = u.run_id AND r.deleted_at IS NULL
WHERE u.spool_id = sqlc.arg(spool_id)::uuid AND u.active
GROUP BY r.id
ORDER BY r.job_id NULLS FIRST, r.id;

-- name: MoveSpoolIdentifiers :exec
UPDATE filament_spool_identifiers SET spool_id=sqlc.arg(to_spool_id) WHERE spool_id=sqlc.arg(from_spool_id) AND retired_at IS NULL;

-- name: GetOpenSpoolMountForUpdate :one
SELECT slot_id FROM printer_spool_assignments WHERE spool_id=sqlc.arg(spool_id)::uuid AND unmounted_at IS NULL FOR UPDATE;

-- name: MountSpoolInFreedSlot :exec
-- Mounts a spool where another one was unmounted in the same transaction.
INSERT INTO printer_spool_assignments (id, slot_id, spool_id, mounted_at, mounted_by_account_id, source)
SELECT sqlc.arg(id), sqlc.arg(slot_id), sqlc.arg(spool_id), max(unmounted_at), sqlc.narg(actor_account_id), 'manual'
FROM printer_spool_assignments WHERE slot_id=sqlc.arg(slot_id);

-- name: ListLastPurchases :many
-- The latest purchase with a price per article.
SELECT DISTINCT ON (material_id) material_id, unit_acquisition_cost, occurred_at FROM inventory_transactions
WHERE material_id = ANY(sqlc.arg(material_ids)::text[]::uuid[]) AND kind = 'purchase' AND total_purchase_price > 0 AND deleted_at IS NULL
ORDER BY material_id, occurred_at DESC, id DESC;

-- name: ListPriceListArticles :many
-- The articles of the price list: active, not deleted, of active types. With the names and sections of the website,
-- which are the only ones in two languages.
SELECT m.id, m.display_id, m.name, m.unit, m.count_label, m.color_name, m.color_hex, m.material_type_id, m.variant_id, m.variant,
       t.name AS type_name, t.kind AS type_kind, p.name AS section_name, COALESCE(p.slug, '')::text AS section_slug,
       tn.name AS type_public_name, vn.name AS variant_public_name, cn.name AS color_public_name, w.name AS public_name
FROM materials m
JOIN material_types t ON t.id = m.material_type_id
LEFT JOIN website_material_types wt ON wt.material_type_id = t.id
LEFT JOIN website_places p ON p.kind = 'material_group' AND p.slug = wt.group_slug
LEFT JOIN website_material_type_names tn ON tn.material_type_id = t.id
LEFT JOIN website_material_variant_names vn ON vn.variant_id = m.variant_id
LEFT JOIN website_color_names cn ON cn.color = lower(btrim(m.color_name))
LEFT JOIN website_materials w ON w.material_id = m.id
WHERE m.active AND m.deleted_at IS NULL AND t.active
ORDER BY p.position NULLS LAST, t.position, lower(t.name), t.id, lower(m.name), m.id;
