-- name: FirstDay :one
-- The start of the first run or open day, now without any.
SELECT LEAST(
    sqlc.arg(now)::timestamptz,
    (SELECT min(COALESCE(r.started_at, r.first_observed_at)) FROM machine_runs r WHERE r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced'),
    (SELECT min(o.starts_at) FROM open_days o JOIN open_day_periods p ON p.id = o.period_id WHERE o.status = 'scheduled' AND p.status <> 'draft')
)::timestamptz AS first_at;

-- name: ListMachines :many
SELECT m.id, m.name, m.process_id, p.name AS process_name, (p.integration = 'fdm_printer')::boolean AS printer,
       (m.status = 'retired')::boolean AS retired, m.bought_on, m.created_at
FROM machines m JOIN processes p ON p.id = m.process_id
ORDER BY (p.integration = 'fdm_printer') DESC, lower(p.name), lower(m.name), m.id;

-- name: ListMaterialTypes :many
SELECT id, name, unit FROM material_types ORDER BY position, lower(name), id;

-- name: ListArticles :many
-- Amounts in the unit of the article's type. The pace is that of the last eight weeks with an open day; without open
-- days it is that of the last eight weeks.
WITH open_weeks AS (
    SELECT DISTINCT date_trunc('week', o.starts_at AT TIME ZONE sqlc.arg(time_zone)::text) AS week
    FROM open_days o JOIN open_day_periods p ON p.id = o.period_id
    WHERE o.status = 'scheduled' AND p.status <> 'draft' AND o.starts_at < sqlc.arg(now)::timestamptz
    ORDER BY 1 DESC LIMIT 8
), pace AS (
    SELECT COALESCE(min(week) AT TIME ZONE sqlc.arg(time_zone)::text, sqlc.arg(now)::timestamptz - interval '56 days') AS since,
           CASE WHEN count(*) = 0 THEN 8 ELSE count(*) END AS weeks
    FROM open_weeks
), used AS (
    SELECT t.material_id, -sum(t.quantity_delta) / (SELECT weeks FROM pace) AS per_week
    FROM inventory_transactions t
    WHERE t.occurred_at >= (SELECT since FROM pace) AND t.deleted_at IS NULL
      AND (t.kind IN ('machine_run_consumption', 'manual_consumption') OR (t.kind = 'adjustment' AND t.adjustment_reason = 'job_corrected'))
    GROUP BY t.material_id
), bought AS (
    SELECT DISTINCT ON (t.material_id) t.material_id, t.unit_acquisition_cost AS cost
    FROM inventory_transactions t
    WHERE t.kind = 'purchase' AND t.deleted_at IS NULL AND t.unit_acquisition_cost > 0
    ORDER BY t.material_id, t.occurred_at DESC, t.id DESC
)
SELECT m.id, m.material_type_id, v.name AS variant, m.name, (m.active AND m.deleted_at IS NULL)::boolean AS active,
       (COALESCE(b.quantity, 0) * f.factor)::numeric AS stock,
       (m.low_stock_threshold * f.factor)::numeric AS minimum,
       (GREATEST(COALESCE(used.per_week, 0), 0) * f.factor)::numeric AS used_per_week,
       (COALESCE(bought.cost, b.average_unit_cost, 0) / f.factor)::numeric AS unit_cost
FROM materials m
JOIN material_types mt ON mt.id = m.material_type_id
CROSS JOIN LATERAL (SELECT material_unit_factor(m.unit) / material_unit_factor(mt.unit) AS factor) f
LEFT JOIN material_type_variants v ON v.id = m.variant_id
LEFT JOIN material_balances b ON b.material_id = m.id
LEFT JOIN used ON used.material_id = m.id
LEFT JOIN bought ON bought.material_id = m.id
ORDER BY mt.position, lower(mt.name), lower(v.name) NULLS FIRST, lower(m.name), m.id;

-- name: ListJobs :many
-- Jobs that started in the period. On an order the price is the amount of its item, with its share of a change of the
-- whole order.
SELECT j.id, j.display_id, j.machine_id, s.started_at::timestamptz AS started_at,
       (CASE WHEN s.running THEN 'unknown' ELSE COALESCE(j.outcome_override, s.derived_outcome, 'unknown') END)::text AS outcome,
       ps.pricing_group_name, COALESCE(j.customer_person_id, j.customer_organization_id) AS customer_id,
       COALESCE(j.calculated_price, 0)::numeric AS list_price,
       COALESCE(o.charged, j.effective_price, 0)::numeric AS charged,
       (o.status IS NOT NULL)::boolean AS ordered, COALESCE(o.paid, false)::boolean AS paid
FROM machine_jobs j
JOIN machine_job_run_summaries s ON s.job_id = j.id
LEFT JOIN machine_job_pricing_snapshots ps ON ps.id = j.active_pricing_snapshot_id
LEFT JOIN LATERAL (
    SELECT o.status,
           (i.amount * CASE WHEN t.items > 0 THEN price_after_change(t.items, o.change_kind, o.change_value) / t.items ELSE 1 END)::numeric AS charged,
           (o.status = 'finalized' AND o.total_amount
               - COALESCE((SELECT sum(a.amount) FROM order_adjustments a WHERE a.order_id = o.id), 0)
               - COALESCE((SELECT sum(pa.amount) FROM payment_allocations pa WHERE pa.order_id = o.id), 0) <= 0) AS paid
    FROM order_job_claims c
    JOIN order_items i ON i.id = c.order_item_id AND i.removed_at IS NULL
    JOIN orders o ON o.id = i.order_id AND o.status IN ('draft', 'finalized')
    CROSS JOIN LATERAL (SELECT sum(x.amount) AS items FROM order_items x WHERE x.order_id = o.id AND x.removed_at IS NULL) t
    WHERE c.machine_job_id = j.id
) o ON true
WHERE j.deleted_at IS NULL AND s.started_at >= sqlc.arg(from_time)::timestamptz AND s.started_at < sqlc.arg(to_time)::timestamptz
ORDER BY s.started_at, j.id;

-- name: ListRuns :many
-- Runs of the period's jobs, and recorded runs of the period that belong to no job.
SELECT r.job_id, r.machine_id, COALESCE(r.started_at, r.first_observed_at)::timestamptz AS started_at,
       GREATEST(EXTRACT(EPOCH FROM (LEAST(CASE WHEN r.source = 'manual' THEN r.ended_at ELSE COALESCE(r.ended_at, sqlc.arg(now)::timestamptz) END, sqlc.arg(now)::timestamptz)
                                    - COALESCE(r.started_at, r.first_observed_at))), 0)::numeric AS seconds,
       COALESCE(r.outcome, 'unknown')::text AS outcome
FROM machine_runs r
LEFT JOIN machine_jobs j ON j.id = r.job_id
LEFT JOIN machine_job_run_summaries s ON s.job_id = r.job_id
WHERE r.deleted_at IS NULL AND r.state IS DISTINCT FROM 'replaced' AND (r.job_id IS NULL OR j.deleted_at IS NULL)
  AND COALESCE(s.started_at, r.started_at, r.first_observed_at) >= sqlc.arg(from_time)::timestamptz
  AND COALESCE(s.started_at, r.started_at, r.first_observed_at) < sqlc.arg(to_time)::timestamptz
ORDER BY COALESCE(r.started_at, r.first_observed_at), r.id;

-- name: ListJobMaterials :many
-- What the period's jobs took from the stock, per article and in the unit of its type, and what their active prices
-- make of it. A usage takes the most specific rule that covers it, as job pricing does.
WITH jobs AS (
    SELECT j.id, j.active_pricing_snapshot_id AS snapshot_id
    FROM machine_jobs j JOIN machine_job_run_summaries s ON s.job_id = j.id
    WHERE j.deleted_at IS NULL AND s.started_at >= sqlc.arg(from_time)::timestamptz AND s.started_at < sqlc.arg(to_time)::timestamptz
), usages AS (
    SELECT jobs.id AS job_id, jobs.snapshot_id, r.outcome, u.id, u.material_id, u.quantity, u.material_unit, u.active
    FROM jobs
    JOIN machine_runs r ON r.job_id = jobs.id AND r.state IS DISTINCT FROM 'replaced' AND r.deleted_at IS NULL
    JOIN machine_run_usages u ON u.run_id = r.id AND u.ownership = 'makerspace' AND u.material_id IS NOT NULL
), taken AS (
    SELECT u.job_id, u.material_id, -sum(t.quantity_delta) AS quantity, -sum(t.inventory_value_delta) AS cost,
           -sum(t.quantity_delta) FILTER (WHERE u.outcome IN ('failed', 'cancelled')) AS lost,
           -sum(t.inventory_value_delta) FILTER (WHERE u.outcome IN ('failed', 'cancelled')) AS lost_cost
    FROM usages u JOIN inventory_transactions t ON t.run_usage_id = u.id AND t.deleted_at IS NULL
    GROUP BY u.job_id, u.material_id
), charges AS (
    SELECT u.job_id, u.material_id,
           sum(u.quantity * material_unit_factor(COALESCE(u.material_unit, m.unit)) / material_unit_factor(rule.unit) * rule.rate) AS charge
    FROM usages u
    JOIN materials m ON m.id = u.material_id
    JOIN LATERAL (
        SELECT sr.unit, sr.rate, sr.missing FROM machine_job_pricing_snapshot_rules sr
        WHERE sr.snapshot_id = u.snapshot_id AND sr.kind IN ('material', 'stock_article')
          AND (sr.material_id = m.id OR (sr.material_id IS NULL AND sr.material_type_id = m.material_type_id
               AND (sr.material_type_variant_id IS NULL OR sr.material_type_variant_id = m.variant_id)))
        ORDER BY CASE WHEN sr.material_id IS NOT NULL THEN 1 WHEN sr.material_type_variant_id IS NOT NULL THEN 2 ELSE 3 END
        LIMIT 1
    ) rule ON NOT rule.missing
    WHERE u.active
    GROUP BY u.job_id, u.material_id
)
SELECT taken.job_id, taken.material_id, (taken.quantity * f.factor)::numeric AS quantity, taken.cost::numeric AS cost,
       (COALESCE(taken.lost, 0) * f.factor)::numeric AS lost, COALESCE(taken.lost_cost, 0)::numeric AS lost_cost,
       COALESCE(charges.charge, 0)::numeric AS charge
FROM taken
JOIN materials m ON m.id = taken.material_id
JOIN material_types mt ON mt.id = m.material_type_id
CROSS JOIN LATERAL (SELECT material_unit_factor(m.unit) / material_unit_factor(mt.unit) AS factor) f
LEFT JOIN charges ON charges.job_id = taken.job_id AND charges.material_id = taken.material_id
WHERE taken.quantity > 0
ORDER BY taken.job_id, taken.material_id;

-- name: ListSales :many
-- Items of finalized orders that are no jobs, with their share of a change of the whole order.
SELECT o.finalized_at::timestamptz AS sold_at, i.source_material_id,
       (CASE WHEN m.id IS NULL THEN i.quantity ELSE i.quantity * material_unit_factor(i.unit) / material_unit_factor(mt.unit) END)::numeric AS quantity,
       (i.amount * CASE WHEN t.items > 0 THEN price_after_change(t.items, o.change_kind, o.change_value) / t.items ELSE 1 END)::numeric AS charged,
       COALESCE((SELECT -sum(x.inventory_value_delta) FROM inventory_transactions x WHERE x.order_item_id = i.id AND x.deleted_at IS NULL), 0)::numeric AS cost
FROM orders o
JOIN order_items i ON i.order_id = o.id AND i.removed_at IS NULL AND i.kind <> 'machine_job'
LEFT JOIN materials m ON m.id = i.source_material_id
LEFT JOIN material_types mt ON mt.id = m.material_type_id
CROSS JOIN LATERAL (SELECT sum(x.amount) AS items FROM order_items x WHERE x.order_id = o.id AND x.removed_at IS NULL) t
WHERE o.status = 'finalized' AND o.finalized_at >= sqlc.arg(from_time)::timestamptz AND o.finalized_at < sqlc.arg(to_time)::timestamptz
ORDER BY o.finalized_at, i.id;

-- name: ListStockPurchases :many
SELECT t.occurred_at, t.material_id, t.supplier, COALESCE(t.total_purchase_price, t.inventory_value_delta)::numeric AS amount
FROM inventory_transactions t
WHERE t.kind = 'purchase' AND t.deleted_at IS NULL
  AND t.occurred_at >= sqlc.arg(from_time) AND t.occurred_at < sqlc.arg(to_time)
ORDER BY t.occurred_at, t.id;

-- name: ListGroupPurchases :many
-- What the working groups spent, as the Budget page counts it: purchases that were made, against the budget that pays
-- for them, and bookings. Projects paid from money that is not the makerspace's are left out.
SELECT x.spent_on::date AS spent_on, x.item::text AS item, x.group_name, x.amount::numeric AS amount
FROM (
    SELECT (COALESCE(p.bought_at, p.ordered_at, p.received_at, p.refunded_at, p.approved_at, p.created_at) AT TIME ZONE sqlc.arg(time_zone)::text)::date AS spent_on,
           p.item, g.name AS group_name, COALESCE(p.receipt_amount, p.quantity * p.unit_price) AS amount, p.id
    FROM working_group_purchases p
    LEFT JOIN working_group_projects xp ON xp.id = p.project_id
    LEFT JOIN working_groups g ON g.id = CASE WHEN xp.id IS NULL THEN p.group_id ELSE xp.budget_group_id END
    WHERE p.status IN ('ordered', 'bought', 'received', 'refunded') AND (xp.id IS NULL OR xp.budget_source IN ('group', 'shared'))
    UNION ALL
    SELECT b.booked_on, b.text, g.name, b.amount, b.id
    FROM working_group_bookings b JOIN working_groups g ON g.id = b.group_id
) x
WHERE x.spent_on >= sqlc.arg(from_day)::date AND x.spent_on <= sqlc.arg(to_day)::date
ORDER BY x.spent_on, x.id;

-- name: ListOpenDays :many
-- Open days that have begun; staff is how many people were on shift at once, weighted by the length of the timeslots.
SELECT o.starts_at, o.ends_at,
       COALESCE((SELECT sum(slot.people * slot.seconds) / NULLIF(sum(slot.seconds), 0)
                 FROM (SELECT EXTRACT(EPOCH FROM (t.ends_at - t.starts_at)) AS seconds,
                              (SELECT count(DISTINCT a.person_id) FROM open_day_assignments a WHERE a.timeslot_id = t.id) AS people
                       FROM open_day_timeslots t WHERE t.open_day_id = o.id) slot), 0)::numeric AS staff
FROM open_days o JOIN open_day_periods p ON p.id = o.period_id
WHERE o.status = 'scheduled' AND p.status <> 'draft'
  AND o.starts_at >= sqlc.arg(from_time) AND o.starts_at < sqlc.arg(to_time) AND o.starts_at <= sqlc.arg(now)::timestamptz
ORDER BY o.starts_at, o.id;

-- name: ListVisitDays :many
-- Checked-out visits per UTC day, and who is still there.
SELECT d.day::date AS day, sum(d.visits)::bigint AS visits
FROM (
    SELECT s.day, s.visitor_count AS visits FROM attendance_daily_statistics s
    UNION ALL
    SELECT (v.checked_in_at AT TIME ZONE 'UTC')::date, 1 FROM visits v WHERE v.status = 'checked_in'
) d
WHERE d.day >= sqlc.arg(from_day)::date AND d.day <= sqlc.arg(to_day)::date
GROUP BY d.day ORDER BY d.day;

-- name: FirstVisitHour :one
-- Since when people are counted by the hour; now while nobody was.
SELECT COALESCE(min(hour), sqlc.arg(now)::timestamptz)::timestamptz AS first_hour FROM attendance_hourly_statistics;

-- name: ListVisitHours :many
SELECT hour, visitor_seconds FROM attendance_hourly_statistics
WHERE hour >= sqlc.arg(from_time) AND hour < sqlc.arg(to_time) ORDER BY hour;

-- name: ListOutages :many
-- Times a machine was out of order or in maintenance, from the history of its condition.
SELECT c.machine_id::uuid AS machine_id, c.status, c.note, c.changed_at AS from_time,
       COALESCE(c.next_at, sqlc.arg(now)::timestamptz)::timestamptz AS to_time
FROM (
    SELECT h.machine_id, h.status, h.note, h.changed_at,
           lead(h.changed_at) OVER (PARTITION BY h.machine_id ORDER BY h.changed_at, h.id) AS next_at
    FROM working_group_status_changes h WHERE h.machine_id IS NOT NULL
) c
WHERE c.status IN ('maintenance', 'out_of_order')
  AND c.changed_at < sqlc.arg(to_time)::timestamptz AND COALESCE(c.next_at, sqlc.arg(now)::timestamptz) > sqlc.arg(from_time)::timestamptz
ORDER BY c.machine_id, c.changed_at;

-- name: ListBreaks :many
SELECT name, starts_on, ends_on FROM open_day_academic_breaks
WHERE ends_on >= sqlc.arg(from_day)::date AND starts_on <= sqlc.arg(to_day)::date
ORDER BY starts_on, id;

-- name: ListEvents :many
SELECT s.starts_at, (CASE WHEN sqlc.arg(internal)::boolean THEN e.name ELSE COALESCE(e.public_title, e.name) END)::text AS name
FROM event_sessions s JOIN events e ON e.id = s.event_id
WHERE s.status = 'scheduled' AND s.starts_at >= sqlc.arg(from_time) AND s.starts_at < sqlc.arg(to_time)
  AND (sqlc.arg(internal)::boolean OR (e.is_public AND s.is_public))
ORDER BY s.starts_at, s.id;

-- name: ListTrainings :many
-- Only counts. A person used a machine with a job as its customer or operator.
WITH work AS (
    SELECT j.customer_person_id, j.operator_person_id, m.process_id, (s.started_at >= sqlc.arg(recent_time)::timestamptz) AS recent
    FROM machine_jobs j
    JOIN machine_job_run_summaries s ON s.job_id = j.id
    JOIN machines m ON m.id = j.machine_id
    WHERE j.deleted_at IS NULL
      AND s.started_at >= sqlc.arg(from_time)::timestamptz AND s.started_at < sqlc.arg(to_time)::timestamptz
), people_on AS (
    SELECT work.customer_person_id AS person_id, work.process_id, work.recent FROM work WHERE work.customer_person_id IS NOT NULL
    UNION
    SELECT work.operator_person_id, work.process_id, work.recent FROM work WHERE work.operator_person_id IS NOT NULL
), trained AS (
    SELECT r.training_id, r.person_id, COALESCE(r.completed_on, r.created_at::date) AS completed_on FROM training_records r
    WHERE r.status = 'completed' AND COALESCE(r.completed_on, r.created_at::date) <= sqlc.arg(to_day)::date
)
SELECT t.id, t.name, count(r.person_id)::bigint AS trained,
       count(r.person_id) FILTER (WHERE r.completed_on >= sqlc.arg(from_day)::date)::bigint AS added,
       count(r.person_id) FILTER (WHERE EXISTS (
           SELECT 1 FROM people_on u JOIN training_processes tp ON tp.process_id = u.process_id AND tp.training_id = t.id
           WHERE u.person_id = r.person_id))::bigint AS used,
       count(r.person_id) FILTER (WHERE EXISTS (
           SELECT 1 FROM people_on u JOIN training_processes tp ON tp.process_id = u.process_id AND tp.training_id = t.id
           WHERE u.person_id = r.person_id AND u.recent))::bigint AS recent
FROM trainings t LEFT JOIN trained r ON r.training_id = t.id
WHERE t.active AND EXISTS (SELECT 1 FROM training_processes tp WHERE tp.training_id = t.id)
GROUP BY t.id, t.name, t.sort_order
HAVING count(r.person_id) > 0
ORDER BY t.sort_order, lower(t.name), t.id;

-- name: ListReportTemplates :many
SELECT * FROM statistics_report_templates ORDER BY lower(name), id;

-- name: LockReportTemplates :exec
-- New templates wait for each other, so that the limit holds.
SELECT pg_advisory_xact_lock(hashtext('statistics_report_templates'));

-- name: CountReportTemplates :one
SELECT count(*) FROM statistics_report_templates;

-- name: LockReportTemplate :one
SELECT * FROM statistics_report_templates WHERE id = sqlc.arg(id) FOR UPDATE;

-- name: CreateReportTemplate :one
INSERT INTO statistics_report_templates (id, name, document) VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(document)) RETURNING *;

-- name: UpdateReportTemplate :one
UPDATE statistics_report_templates SET name = sqlc.arg(name), document = sqlc.arg(document), version = version + 1, updated_at = now()
WHERE id = sqlc.arg(id) RETURNING *;

-- name: DeleteReportTemplate :exec
DELETE FROM statistics_report_templates WHERE id = sqlc.arg(id);
