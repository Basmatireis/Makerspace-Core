-- +goose Up
-- How many people were in the lab in each hour. Visits are deleted at check-out, and the daily sums say nothing about
-- the hours. A row holds only the seconds all visitors spent there together, nobody can be told apart. Counting starts
-- with this migration.
CREATE TABLE attendance_hourly_statistics (
    hour timestamptz PRIMARY KEY CHECK (date_trunc('hour', hour, 'UTC') = hour),
    visitor_seconds bigint NOT NULL CHECK (visitor_seconds >= 0)
);

-- Reports of the Statistics page that were saved as a template, for everybody who reads the statistics.
CREATE TABLE statistics_report_templates (
    id uuid PRIMARY KEY,
    name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
    document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
    version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Whoever reads the statistics today may also save reports.
INSERT INTO role_permission_grants (id, role_id, permission_id, scope, minimum_assurance)
SELECT uuidv7(), g.role_id, 'statistics.reports.manage', g.scope, g.minimum_assurance
FROM role_permission_grants g
WHERE g.permission_id = 'statistics.read'
  AND NOT EXISTS (
      SELECT 1 FROM role_permission_grants o
      WHERE o.role_id = g.role_id AND o.permission_id = 'statistics.reports.manage');

-- +goose Down
DELETE FROM role_permission_grants WHERE permission_id = 'statistics.reports.manage';
DROP TABLE statistics_report_templates;
DROP TABLE attendance_hourly_statistics;
