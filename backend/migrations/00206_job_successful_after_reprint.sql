-- +goose Up
-- Several runs of a job are attempts at the same work: a reprint follows a
-- failed print. One successful run therefore makes the job successful; before,
-- a failed run next to it made the job a partial failure.
CREATE OR REPLACE VIEW machine_job_run_summaries AS
WITH runs AS (
    SELECT r.job_id,
           COALESCE(r.started_at, r.first_observed_at) AS started_at,
           CASE
               WHEN r.source = 'manual' THEN r.state IS NULL AND r.ended_at > now()
               ELSE r.state = 'running'
           END AS running,
           CASE
               WHEN r.source = 'manual' THEN r.ended_at
               ELSE COALESCE(r.ended_at, GREATEST(r.estimated_end_at, now()), now())
           END AS effective_end,
           r.outcome
    FROM machine_runs r
    JOIN machine_jobs j ON j.id = r.job_id AND j.deleted_at IS NULL
    WHERE r.job_id IS NOT NULL AND r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced'
)
SELECT job_id,
       count(*) AS run_count,
       min(started_at) AS started_at,
       CASE WHEN bool_or(running) THEN NULL ELSE max(effective_end) END AS ended_at,
       max(effective_end) AS expected_end_at,
       bool_or(running) AS running,
       COALESCE(sum(GREATEST(0, extract(epoch FROM (effective_end - started_at)))), 0)::bigint AS runtime_seconds,
       CASE
           WHEN bool_or(running) THEN NULL
           WHEN bool_or(outcome IS NULL) THEN 'unknown'
           WHEN bool_or(outcome = 'successful') THEN 'successful'
           WHEN bool_and(outcome = 'cancelled') THEN 'cancelled'
           WHEN bool_and(outcome = 'failed') THEN 'failed'
           ELSE 'partial_failure'
       END AS derived_outcome
FROM runs
GROUP BY job_id;

-- +goose Down
CREATE OR REPLACE VIEW machine_job_run_summaries AS
WITH runs AS (
    SELECT r.job_id,
           COALESCE(r.started_at, r.first_observed_at) AS started_at,
           CASE
               WHEN r.source = 'manual' THEN r.state IS NULL AND r.ended_at > now()
               ELSE r.state = 'running'
           END AS running,
           CASE
               WHEN r.source = 'manual' THEN r.ended_at
               ELSE COALESCE(r.ended_at, GREATEST(r.estimated_end_at, now()), now())
           END AS effective_end,
           r.outcome
    FROM machine_runs r
    JOIN machine_jobs j ON j.id = r.job_id AND j.deleted_at IS NULL
    WHERE r.job_id IS NOT NULL AND r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced'
)
SELECT job_id,
       count(*) AS run_count,
       min(started_at) AS started_at,
       CASE WHEN bool_or(running) THEN NULL ELSE max(effective_end) END AS ended_at,
       max(effective_end) AS expected_end_at,
       bool_or(running) AS running,
       COALESCE(sum(GREATEST(0, extract(epoch FROM (effective_end - started_at)))), 0)::bigint AS runtime_seconds,
       CASE
           WHEN bool_or(running) THEN NULL
           WHEN bool_or(outcome IS NULL) THEN 'unknown'
           WHEN bool_and(outcome = 'successful') THEN 'successful'
           WHEN bool_and(outcome = 'cancelled') THEN 'cancelled'
           WHEN bool_and(outcome = 'failed') THEN 'failed'
           ELSE 'partial_failure'
       END AS derived_outcome
FROM runs
GROUP BY job_id;
