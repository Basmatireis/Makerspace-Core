-- What a printer reads from the tag of a spool can differ from its article. When staff say that the spool is right all
-- the same, Core keeps that reading and does not ask again as long as the printer reads it.

-- +goose Up
ALTER TABLE filament_spools ADD COLUMN accepted_reading text CHECK (length(accepted_reading) BETWEEN 1 AND 200);

-- +goose Down
ALTER TABLE filament_spools DROP COLUMN accepted_reading;
