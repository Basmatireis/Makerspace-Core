-- +goose Up
-- Checking in at a kiosk takes only an emailed code: every kiosk's check-in methods become exactly `email_code`, and
-- the constraint keeps it that way. Check-out methods are unchanged.
UPDATE managed_devices SET check_in_methods = ARRAY['email_code']::text[]
WHERE check_in_methods IS DISTINCT FROM ARRAY['email_code']::text[];
ALTER TABLE managed_devices ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code']::text[];
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_in_methods_check;
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (check_in_methods = ARRAY['email_code']::text[]);

-- +goose Down
-- The former choices of each kiosk are not restored; every kiosk keeps check-in by emailed code only.
ALTER TABLE managed_devices DROP CONSTRAINT managed_devices_check_in_methods_check;
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (
        check_in_methods <@ ARRAY['email_code', 'pin', 'password']::text[] AND cardinality(check_in_methods) >= 1);
ALTER TABLE managed_devices
    ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code', 'pin', 'password']::text[];
