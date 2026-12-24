-- +goose Up
-- An organizer-chosen colour per event, from a fixed palette the app can show readably in light and dark themes.
-- NULL keeps the colour the app derives from the event id.
ALTER TABLE events ADD COLUMN color text;
ALTER TABLE events ADD CONSTRAINT events_color_check
    CHECK (color IS NULL OR color IN ('purple', 'cyan', 'teal', 'magenta', 'green', 'blue', 'pink', 'yellow', 'red')) NOT VALID;
ALTER TABLE events VALIDATE CONSTRAINT events_color_check;

-- A shift that only people who could join one of its positions see in the member list of upcoming shifts.
ALTER TABLE event_shifts ADD COLUMN eligible_only boolean NOT NULL DEFAULT false;

-- +goose Down
-- The chosen colours are discarded; events fall back to the derived colour. Shifts limited to eligible people
-- become visible to every member again.
-- squawk-ignore ban-drop-column
ALTER TABLE event_shifts DROP COLUMN eligible_only;
ALTER TABLE events DROP CONSTRAINT events_color_check;
-- squawk-ignore ban-drop-column
ALTER TABLE events DROP COLUMN color;
