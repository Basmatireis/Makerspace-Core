-- name: GetPrincipalRolePermissions :many
-- room_access_withdrawn: the person's latest room access entry says they have none. Without an entry it is false.
SELECT r.id AS role_id, r.system_key, g.id AS grant_id, g.permission_id, g.scope,
       g.minimum_assurance, g.reauth_within_minutes, gdt.device_type_id,
       COALESCE(NOT access.has_access, false)::boolean AS room_access_withdrawn
FROM accounts a
JOIN person_roles pr ON pr.person_id = a.person_id
JOIN roles r ON r.id = pr.role_id
LEFT JOIN role_permission_grants g ON g.role_id = r.id
LEFT JOIN role_permission_grant_device_types gdt ON gdt.grant_id = g.id
LEFT JOIN LATERAL (
    SELECT e.has_access FROM room_access_entries e
    WHERE e.person_id = a.person_id ORDER BY e.recorded_at DESC, e.id DESC LIMIT 1
) access ON true
WHERE a.id = sqlc.arg(account_id) ORDER BY r.id, g.permission_id, g.id, gdt.device_type_id;

-- name: ListMasterReauthenticationPermissions :many
SELECT permission_id, within_minutes FROM master_reauthentication_permissions ORDER BY permission_id;
