-- +goose Up
-- Who may sign up for a helper position, beyond the existing eligibility (any member or members with listed roles):
-- public_signup says whether people without an account may sign up too, with a confirmed e-mail address
-- ('verified') or without any details ('anonymous'); is_public lists the position on the public page. A position open
-- to people without an account is always listed. The shift's own is_public stays and the service keeps it equal to
-- "any position is public", so the public page queries keep working.
ALTER TABLE event_shift_requirements
    ADD COLUMN public_signup text NOT NULL DEFAULT 'none' CHECK (public_signup IN ('none', 'verified', 'anonymous')),
    ADD COLUMN is_public boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT event_shift_requirements_public_signup_listed_check CHECK (public_signup = 'none' OR is_public),
    ADD CONSTRAINT event_shift_requirements_public_signup_anyone_check
        CHECK (public_signup = 'none' OR eligibility_mode = 'anyone');

-- Until now a public shift took signups from anyone with name and contact on every position open to anyone, and
-- listed its role-only positions with a sign-in hint.
UPDATE event_shift_requirements r
SET is_public = s.is_public,
    public_signup = CASE WHEN s.is_public AND r.eligibility_mode = 'anyone' THEN 'verified' ELSE 'none' END
FROM event_shifts s
WHERE s.id = r.shift_id;

-- Trainings a member must hold (a training record, trained or trainer) to take the position.
CREATE TABLE event_shift_requirement_trainings (
    requirement_id uuid NOT NULL REFERENCES event_shift_requirements(id) ON DELETE CASCADE,
    training_id uuid NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
    PRIMARY KEY (requirement_id, training_id)
);

CREATE INDEX event_shift_requirement_trainings_training_idx
    ON event_shift_requirement_trainings (training_id, requirement_id);

-- An anonymous helper is only counted: no person, no name, no contact, nothing to manage later.
ALTER TABLE event_shift_assignments
    ADD COLUMN is_anonymous boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT event_shift_assignments_check2,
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
    );

-- Registration of attendees (participants, visitors) for the whole event, one programme item or one shift, separate
-- from the helpers. One registration per target; capacity NULL means unlimited. The signup rules work like the ones
-- of a helper position.
CREATE TABLE event_attendance (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    session_id uuid,
    shift_id uuid,
    capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 100000),
    eligibility_mode text NOT NULL DEFAULT 'anyone' CHECK (eligibility_mode IN ('anyone', 'roles')),
    public_signup text NOT NULL DEFAULT 'none' CHECK (public_signup IN ('none', 'verified', 'anonymous')),
    is_public boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, event_id),
    FOREIGN KEY (session_id, event_id) REFERENCES event_sessions(id, event_id) ON DELETE CASCADE,
    FOREIGN KEY (shift_id, event_id) REFERENCES event_shifts(id, event_id) ON DELETE CASCADE,
    CHECK (session_id IS NULL OR shift_id IS NULL),
    CHECK (public_signup = 'none' OR is_public),
    CHECK (public_signup = 'none' OR eligibility_mode = 'anyone')
);

CREATE UNIQUE INDEX event_attendance_event_unique_idx ON event_attendance (event_id)
    WHERE session_id IS NULL AND shift_id IS NULL;
CREATE UNIQUE INDEX event_attendance_session_unique_idx ON event_attendance (session_id) WHERE session_id IS NOT NULL;
CREATE UNIQUE INDEX event_attendance_shift_unique_idx ON event_attendance (shift_id) WHERE shift_id IS NOT NULL;

CREATE INDEX event_attendance_event_idx ON event_attendance (event_id, id);

CREATE TABLE event_attendance_roles (
    attendance_id uuid NOT NULL REFERENCES event_attendance(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (attendance_id, role_id)
);

CREATE INDEX event_attendance_roles_role_idx ON event_attendance_roles (role_id, attendance_id);

CREATE TABLE event_attendance_trainings (
    attendance_id uuid NOT NULL REFERENCES event_attendance(id) ON DELETE CASCADE,
    training_id uuid NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
    PRIMARY KEY (attendance_id, training_id)
);

CREATE INDEX event_attendance_trainings_training_idx ON event_attendance_trainings (training_id, attendance_id);

-- One attendee: a member (person_id, with name and e-mail snapshots for the list), someone without an account (name
-- and a confirmed e-mail address, a management token for cancelling), or an anonymous count. Personal data is
-- erased by the retention engine like the helper signups.
CREATE TABLE event_attendees (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL,
    attendance_id uuid NOT NULL,
    person_id uuid REFERENCES people(id) ON DELETE CASCADE,
    first_name_snapshot text,
    last_name_snapshot text,
    email_snapshot text,
    email_normalized text,
    is_anonymous boolean NOT NULL DEFAULT false,
    source text NOT NULL CHECK (source IN ('member', 'public', 'staff_entry')),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
    management_token_digest bytea,
    created_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    cancelled_at timestamptz,
    cancelled_by_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    personal_data_erased_at timestamptz,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (attendance_id, event_id) REFERENCES event_attendance(id, event_id) ON DELETE CASCADE,
    CONSTRAINT event_attendees_email_check CHECK (email_normalized IS NULL OR email_snapshot IS NOT NULL),
    CONSTRAINT event_attendees_cancelled_check CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
    CONSTRAINT event_attendees_cancelled_by_check CHECK (status = 'cancelled' OR cancelled_by_account_id IS NULL),
    CONSTRAINT event_attendees_personal_data_check CHECK (
        (is_anonymous AND person_id IS NULL AND personal_data_erased_at IS NULL AND first_name_snapshot IS NULL
            AND last_name_snapshot IS NULL AND email_snapshot IS NULL AND email_normalized IS NULL
            AND management_token_digest IS NULL)
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NULL AND first_name_snapshot IS NOT NULL
            AND last_name_snapshot IS NOT NULL AND btrim(first_name_snapshot) <> '' AND btrim(last_name_snapshot) <> ''
            AND (person_id IS NOT NULL OR email_normalized IS NOT NULL))
        OR
        (NOT is_anonymous AND personal_data_erased_at IS NOT NULL AND first_name_snapshot IS NULL
            AND last_name_snapshot IS NULL AND email_snapshot IS NULL AND email_normalized IS NULL
            AND management_token_digest IS NULL)
    )
);

CREATE INDEX event_attendees_attendance_active_idx ON event_attendees (attendance_id, id) WHERE status = 'active';
CREATE INDEX event_attendees_event_idx ON event_attendees (event_id, id);
CREATE INDEX event_attendees_person_idx ON event_attendees (person_id, id) WHERE person_id IS NOT NULL;
CREATE INDEX event_attendees_email_idx ON event_attendees (email_normalized, id) WHERE email_normalized IS NOT NULL;
CREATE UNIQUE INDEX event_attendees_active_person_unique_idx ON event_attendees (attendance_id, person_id)
    WHERE status = 'active' AND person_id IS NOT NULL;
CREATE UNIQUE INDEX event_attendees_active_email_unique_idx ON event_attendees (attendance_id, email_normalized)
    WHERE status = 'active' AND email_normalized IS NOT NULL;
CREATE UNIQUE INDEX event_attendees_token_unique_idx ON event_attendees (management_token_digest)
    WHERE management_token_digest IS NOT NULL;

-- One-time codes that confirm an e-mail address for a signup or registration without an account. Only the digest is
-- stored; a code expires after a short time or a few wrong attempts.
CREATE TABLE event_email_codes (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    email_normalized text NOT NULL,
    code_digest bytea NOT NULL,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX event_email_codes_lookup_idx ON event_email_codes (event_id, email_normalized, created_at DESC);
CREATE INDEX event_email_codes_expiry_idx ON event_email_codes (expires_at);

-- +goose Down
-- A rollback intentionally discards attendee registrations, pending e-mail codes and anonymous helper counts: none of
-- them can be represented in the earlier schema.
DROP TABLE event_email_codes;
DROP TABLE event_attendees;
DROP TABLE event_attendance_trainings;
DROP TABLE event_attendance_roles;
DROP TABLE event_attendance;
DELETE FROM event_shift_assignments WHERE is_anonymous;
ALTER TABLE event_shift_assignments
    DROP CONSTRAINT event_shift_assignments_personal_data_check,
    DROP COLUMN is_anonymous,
    ADD CONSTRAINT event_shift_assignments_check2 CHECK (
        (personal_data_erased_at IS NULL AND first_name_snapshot IS NOT NULL AND last_name_snapshot IS NOT NULL
            AND btrim(first_name_snapshot) <> '' AND btrim(last_name_snapshot) <> ''
            AND (email_normalized IS NOT NULL OR phone_normalized IS NOT NULL))
        OR
        (personal_data_erased_at IS NOT NULL AND first_name_snapshot IS NULL AND last_name_snapshot IS NULL
            AND email_snapshot IS NULL AND email_normalized IS NULL AND phone_snapshot IS NULL
            AND phone_normalized IS NULL AND management_token_digest IS NULL)
    );
DROP TABLE event_shift_requirement_trainings;
ALTER TABLE event_shift_requirements
    DROP CONSTRAINT event_shift_requirements_public_signup_anyone_check,
    DROP CONSTRAINT event_shift_requirements_public_signup_listed_check,
    DROP COLUMN is_public,
    DROP COLUMN public_signup;
