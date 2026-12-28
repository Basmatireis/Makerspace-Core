-- +goose Up
-- Renaming a display did not rename its managed device, so the old name stayed taken without any display showing it.
-- Device names are unique (ignoring case) and display names were not. All outdated names are freed first, then each
-- device gets its display's name, with the id added where another device has it.
UPDATE managed_devices md SET name = d.id::text
FROM signage_displays d WHERE d.managed_device_id = md.id AND md.name <> d.name;

-- +goose StatementBegin
DO $$
DECLARE
    display record;
BEGIN
    FOR display IN
        SELECT d.id, d.name, d.managed_device_id
        FROM signage_displays d JOIN managed_devices md ON md.id = d.managed_device_id
        WHERE md.name <> d.name ORDER BY d.created_at, d.id
    LOOP
        UPDATE managed_devices SET
            name = CASE WHEN EXISTS (SELECT 1 FROM managed_devices other WHERE lower(other.name) = lower(display.name))
                        THEN btrim(left(display.name, 60)) || ' (' || display.id || ')' ELSE display.name END,
            version = version + 1, updated_at = now()
        WHERE id = display.managed_device_id;
    END LOOP;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- The outdated names are gone; the current ones are valid before this migration too.
SELECT 1;
