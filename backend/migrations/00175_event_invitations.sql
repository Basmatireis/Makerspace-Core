-- +goose Up
-- Organizers invite people to an event, by name or through a role they hold when the invitation is sent; each invited
-- person gets one row, so a role change later neither invites nor uninvites anyone.
CREATE TABLE event_invitations (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    -- The role the person was reached through; null when invited by name or when the role is gone.
    role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
    invited_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    message text CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, person_id)
);
CREATE INDEX event_invitations_person_idx ON event_invitations (person_id);
CREATE INDEX event_invitations_role_idx ON event_invitations (role_id) WHERE role_id IS NOT NULL;
CREATE INDEX event_invitations_account_idx ON event_invitations (invited_by_account_id)
    WHERE invited_by_account_id IS NOT NULL;

-- +goose Down
DROP TABLE event_invitations;
