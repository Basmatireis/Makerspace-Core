-- +goose Up
-- "Keep" on a slot whose printer reports another spool than the one mounted in Core: staff confirmed the mounted spool
-- for exactly this report (report_key: the tag, or for filament without a tag its material and colour). The slot shows
-- no mismatch while the same mount holds and the printer keeps reporting the same thing; a new mount or another report
-- brings it back. One row per slot; it goes with the mount.
CREATE TABLE printer_slot_report_dismissals (
    slot_id uuid PRIMARY KEY REFERENCES printer_slots(id) ON DELETE CASCADE,
    assignment_id uuid NOT NULL REFERENCES printer_spool_assignments(id) ON DELETE CASCADE,
    report_key text NOT NULL CHECK (report_key = btrim(report_key) AND report_key <> '' AND length(report_key) <= 300),
    dismissed_at timestamptz NOT NULL
);

CREATE INDEX printer_slot_report_dismissals_assignment_idx ON printer_slot_report_dismissals (assignment_id);

-- +goose Down
-- Rolling back forgets which mismatches staff kept; they show again.
DROP TABLE printer_slot_report_dismissals;
