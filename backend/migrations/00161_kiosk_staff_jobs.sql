-- +goose Up
-- The kiosk whose unlocked staff area created a machine job (a new job or a claimed recorded run). The kiosk lists
-- and reaches only its own recent jobs; a job created in the app has none. Removing the device keeps the job.
ALTER TABLE machine_jobs
    ADD COLUMN created_by_device_id uuid REFERENCES managed_devices(id) ON DELETE SET NULL;

CREATE INDEX machine_jobs_created_by_device_idx ON machine_jobs (created_by_device_id, created_at DESC)
    WHERE created_by_device_id IS NOT NULL;

-- +goose Down
DROP INDEX machine_jobs_created_by_device_idx;
-- Rolling back forgets which kiosk created a job; the jobs themselves stay.
ALTER TABLE machine_jobs DROP COLUMN created_by_device_id;
