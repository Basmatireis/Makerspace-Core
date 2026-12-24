-- +goose Up
-- Event colours are chosen freely as lower-case #rrggbb instead of from a palette; palette keys become their hex.
ALTER TABLE events DROP CONSTRAINT events_color_check;
UPDATE events SET color = CASE color
    WHEN 'purple' THEN '#6929c4' WHEN 'cyan' THEN '#1192e8' WHEN 'teal' THEN '#005d5d'
    WHEN 'magenta' THEN '#9f1853' WHEN 'green' THEN '#198038' WHEN 'blue' THEN '#002d9c'
    WHEN 'pink' THEN '#ee538b' WHEN 'yellow' THEN '#b28600' WHEN 'red' THEN '#fa4d56'
END
WHERE color IS NOT NULL;
ALTER TABLE events ADD CONSTRAINT events_color_check CHECK (color IS NULL OR color ~ '^#[0-9a-f]{6}$') NOT VALID;
ALTER TABLE events VALIDATE CONSTRAINT events_color_check;

-- +goose Down
-- Colours outside the old palette are discarded; events fall back to the derived colour.
ALTER TABLE events DROP CONSTRAINT events_color_check;
UPDATE events SET color = CASE color
    WHEN '#6929c4' THEN 'purple' WHEN '#1192e8' THEN 'cyan' WHEN '#005d5d' THEN 'teal'
    WHEN '#9f1853' THEN 'magenta' WHEN '#198038' THEN 'green' WHEN '#002d9c' THEN 'blue'
    WHEN '#ee538b' THEN 'pink' WHEN '#b28600' THEN 'yellow' WHEN '#fa4d56' THEN 'red'
END
WHERE color IS NOT NULL;
ALTER TABLE events ADD CONSTRAINT events_color_check
    CHECK (color IS NULL OR color IN ('purple', 'cyan', 'teal', 'magenta', 'green', 'blue', 'pink', 'yellow', 'red')) NOT VALID;
ALTER TABLE events VALIDATE CONSTRAINT events_color_check;
