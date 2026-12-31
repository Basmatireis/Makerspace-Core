-- +goose Up
-- What the mail of a notification shows beside its text (colour, drawing, facts, button), as JSON. Rows live for
-- minutes; one without details is mailed as plain text with a button.
ALTER TABLE notification_mail_outbox ADD COLUMN details jsonb;
-- When people were reminded that the answer to a data request is due; each request reminds once.
ALTER TABLE privacy_subject_requests ADD COLUMN due_reminder_at timestamptz;

-- +goose Down
ALTER TABLE privacy_subject_requests DROP COLUMN due_reminder_at;
ALTER TABLE notification_mail_outbox DROP COLUMN details;
