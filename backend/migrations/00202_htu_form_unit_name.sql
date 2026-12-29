-- The forms for HTU always name the makerspace, never the working group.

-- +goose Up
ALTER TABLE working_group_finance_rules ALTER COLUMN request_unit_name SET DEFAULT 'Makerspace';
UPDATE working_group_finance_rules SET request_unit_name = 'Makerspace' WHERE btrim(request_unit_name) = '';
-- squawk-ignore ban-drop-column
ALTER TABLE working_group_finance_rules DROP COLUMN request_add_group_name;

-- +goose Down
ALTER TABLE working_group_finance_rules ADD COLUMN request_add_group_name boolean NOT NULL DEFAULT true;
ALTER TABLE working_group_finance_rules ALTER COLUMN request_unit_name SET DEFAULT '';
