-- +goose Up
-- Organizers invite people to attend an event, a programme item or a shift: to one of its registrations
-- (event_attendance), by name or through a role they hold when the invitation is sent. Each invited person gets one row
-- per registration, so a role change later neither invites nor uninvites anyone. An invited person accepts by
-- registering (an active attendee of the registration) and may then skip the registration's role and training rules;
-- declined_at records a refusal, also when they cancel their registration later. The optional message goes out with
-- the notification only and is not stored.
CREATE TABLE event_invitations (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    attendance_id uuid NOT NULL,
    person_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    -- The role the person was reached through; null when invited by name or when the role is gone.
    role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
    invited_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    declined_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (attendance_id, event_id) REFERENCES event_attendance(id, event_id) ON DELETE CASCADE,
    UNIQUE (attendance_id, person_id)
);
CREATE INDEX event_invitations_event_idx ON event_invitations (event_id);
CREATE INDEX event_invitations_person_idx ON event_invitations (person_id);
CREATE INDEX event_invitations_role_idx ON event_invitations (role_id) WHERE role_id IS NOT NULL;
CREATE INDEX event_invitations_account_idx ON event_invitations (invited_by_account_id)
    WHERE invited_by_account_id IS NOT NULL;

-- +goose Down
DROP TABLE event_invitations;
