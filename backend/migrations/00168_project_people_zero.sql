-- +goose Up
-- A project may name 0 people taking part (for example a purchase for the space without an event).
ALTER TABLE working_group_projects
    DROP CONSTRAINT working_group_projects_people_check,
    ADD CONSTRAINT working_group_projects_people_check CHECK (people >= 0 AND people <= 100000);

-- +goose Down
UPDATE working_group_projects SET people = 1 WHERE people = 0;
ALTER TABLE working_group_projects
    DROP CONSTRAINT working_group_projects_people_check,
    ADD CONSTRAINT working_group_projects_people_check CHECK (people >= 1 AND people <= 100000);
