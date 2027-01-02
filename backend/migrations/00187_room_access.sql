-- +goose Up
-- Who has access to the rooms is decided and switched in a separate access system. The entries record by hand what
-- was done there; the latest entry of a person says whether they have access right now, no entry means not recorded.
CREATE TABLE room_access_entries (
    id uuid PRIMARY KEY,
    person_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    has_access boolean NOT NULL,
    note text NOT NULL DEFAULT '' CHECK (note = btrim(note) AND length(note) <= 200),
    recorded_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX room_access_entries_person_idx ON room_access_entries (person_id, recorded_at DESC, id DESC);
CREATE INDEX room_access_entries_recorded_by_idx ON room_access_entries (recorded_by_account_id)
    WHERE recorded_by_account_id IS NOT NULL;

-- What a person needs to earn room access. Supervisors can always earn it.
ALTER TABLE staffing_rules
    ADD COLUMN room_access_trainees boolean NOT NULL DEFAULT true,
    ADD COLUMN room_access_open_days boolean NOT NULL DEFAULT true,
    ADD COLUMN room_access_lab_rules boolean NOT NULL DEFAULT true,
    ADD COLUMN room_access_profile_photo boolean NOT NULL DEFAULT false;

-- +goose Down
-- Drops the recorded access history for good; the access system itself is not affected.
ALTER TABLE staffing_rules
    DROP COLUMN room_access_profile_photo,
    DROP COLUMN room_access_lab_rules,
    DROP COLUMN room_access_open_days,
    DROP COLUMN room_access_trainees;
DROP TABLE room_access_entries;
