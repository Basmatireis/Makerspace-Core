-- +goose Up
-- Whether the machines of a device appear among what is running on the website's home page. On for 3D printers, the
-- machines that report their progress.
ALTER TABLE website_devices ADD COLUMN on_start_page boolean NOT NULL DEFAULT false;
UPDATE website_devices d SET on_start_page = true
WHERE EXISTS (
    SELECT 1 FROM website_device_machines l
    JOIN machines m ON m.id = l.machine_id
    JOIN processes p ON p.id = m.process_id
    WHERE l.device_id = d.id AND p.integration = 'fdm_printer'
);

-- +goose Down
ALTER TABLE website_devices DROP COLUMN on_start_page;
