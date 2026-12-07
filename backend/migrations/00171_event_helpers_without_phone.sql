-- +goose Up
-- Event helpers no longer give a phone number: signups without an account confirm an e-mail address, members are
-- found by their person. Helpers who signed up with only a phone number keep their name; their number is dropped.
ALTER TABLE event_shift_assignments
    DROP CONSTRAINT event_shift_assignments_personal_data_check,
    ADD CONSTRAINT event_shift_assignments_personal_data_check CHECK (
        (is_anonymous AND person_id IS NULL AND personal_data_erased_at IS NULL
            AND first_name_snapshot IS NULL AND last_name_snapshot IS NULL AND email_snapshot IS NULL
            AND email_normalized IS NULL AND management_token_digest IS NULL)
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NULL AND first_name_snapshot IS NOT NULL
            AND last_name_snapshot IS NOT NULL AND btrim(first_name_snapshot) <> '' AND btrim(last_name_snapshot) <> '')
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NOT NULL AND first_name_snapshot IS NULL
            AND last_name_snapshot IS NULL AND email_snapshot IS NULL AND email_normalized IS NULL
            AND management_token_digest IS NULL)
    );
DROP INDEX IF EXISTS event_shift_assignments_active_phone_unique_idx;
DROP INDEX IF EXISTS event_shift_assignments_phone_idx;
-- Deliberate: Noel decided that events take no phone numbers any more; the API no longer reads or writes them.
-- squawk-ignore ban-drop-column
ALTER TABLE event_shift_assignments DROP COLUMN phone_snapshot;
-- squawk-ignore ban-drop-column
ALTER TABLE event_shift_assignments DROP COLUMN phone_normalized;

-- +goose Down
-- The phone numbers dropped on the way up cannot be restored. The earlier rule "e-mail or phone" is added back
-- NOT VALID, so helpers who had only a phone number keep their name; new rows are checked.
ALTER TABLE event_shift_assignments
    ADD COLUMN phone_snapshot text,
    ADD COLUMN phone_normalized text,
    ADD CONSTRAINT event_shift_assignments_phone_snapshot_check CHECK (phone_normalized IS NULL OR phone_snapshot IS NOT NULL);
CREATE INDEX event_shift_assignments_phone_idx ON event_shift_assignments (phone_normalized, id)
    WHERE phone_normalized IS NOT NULL;
CREATE UNIQUE INDEX event_shift_assignments_active_phone_unique_idx ON event_shift_assignments (shift_id, phone_normalized)
    WHERE status = 'active' AND phone_normalized IS NOT NULL;
ALTER TABLE event_shift_assignments
    DROP CONSTRAINT event_shift_assignments_personal_data_check,
    ADD CONSTRAINT event_shift_assignments_personal_data_check CHECK (
        (is_anonymous AND person_id IS NULL AND personal_data_erased_at IS NULL
            AND first_name_snapshot IS NULL AND last_name_snapshot IS NULL AND email_snapshot IS NULL
            AND email_normalized IS NULL AND phone_snapshot IS NULL AND phone_normalized IS NULL
            AND management_token_digest IS NULL)
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NULL AND first_name_snapshot IS NOT NULL
            AND last_name_snapshot IS NOT NULL AND btrim(first_name_snapshot) <> '' AND btrim(last_name_snapshot) <> ''
            AND (email_normalized IS NOT NULL OR phone_normalized IS NOT NULL))
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NOT NULL AND first_name_snapshot IS NULL
            AND last_name_snapshot IS NULL AND email_snapshot IS NULL AND email_normalized IS NULL
            AND phone_snapshot IS NULL AND phone_normalized IS NULL AND management_token_digest IS NULL)
    ) NOT VALID;
