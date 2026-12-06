-- +goose Up
-- Checking in at a kiosk takes only an emailed code, and checking out only a tap on one's name in the presence list:
-- every kiosk's check-in methods become exactly `email_code`, its check-out methods none, and tap check-out is on.
-- The constraints keep it that way.
UPDATE managed_devices SET check_in_methods = ARRAY['email_code']::text[], check_out_methods = ARRAY[]::text[],
    allow_tap_checkout = true
WHERE check_in_methods IS DISTINCT FROM ARRAY['email_code']::text[] OR cardinality(check_out_methods) > 0
    OR NOT allow_tap_checkout;
ALTER TABLE managed_devices
    ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code']::text[],
    ALTER COLUMN check_out_methods SET DEFAULT ARRAY[]::text[],
    ALTER COLUMN allow_tap_checkout SET DEFAULT true;
ALTER TABLE managed_devices
    DROP CONSTRAINT managed_devices_check_in_methods_check,
    DROP CONSTRAINT managed_devices_check_out_methods_check;
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (check_in_methods = ARRAY['email_code']::text[]),
    ADD CONSTRAINT managed_devices_check_out_methods_check CHECK (
        cardinality(check_out_methods) = 0 AND allow_tap_checkout);

-- +goose Down
-- The former choices of each kiosk are not restored; every kiosk keeps check-in by emailed code and check-out by tap.
ALTER TABLE managed_devices
    DROP CONSTRAINT managed_devices_check_in_methods_check,
    DROP CONSTRAINT managed_devices_check_out_methods_check;
ALTER TABLE managed_devices
    ADD CONSTRAINT managed_devices_check_in_methods_check CHECK (
        check_in_methods <@ ARRAY['email_code', 'pin', 'password']::text[] AND cardinality(check_in_methods) >= 1),
    ADD CONSTRAINT managed_devices_check_out_methods_check CHECK (
        check_out_methods <@ ARRAY['email_code', 'pin', 'password']::text[]
        AND (cardinality(check_out_methods) >= 1 OR allow_tap_checkout));
ALTER TABLE managed_devices
    ALTER COLUMN check_in_methods SET DEFAULT ARRAY['email_code', 'pin', 'password']::text[],
    ALTER COLUMN check_out_methods SET DEFAULT ARRAY['email_code', 'pin', 'password']::text[],
    ALTER COLUMN allow_tap_checkout SET DEFAULT false;
