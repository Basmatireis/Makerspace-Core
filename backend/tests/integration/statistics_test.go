package integration_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/statistics"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Each part of the answer that another page protects needs that page's permission here too.
func TestStatisticsLeaveOutWhatTheReaderMayNotSee(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	day := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, -2)
	period, openDay := ids.New(), ids.New()
	for _, step := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO open_day_periods (id, name, starts_on, ends_on, status) VALUES ($1, 'Term', $2, $3, 'archived')`, []any{period, day.AddDate(0, 0, -9), day.AddDate(0, 0, 9)}},
		{`INSERT INTO open_days (id, period_id, starts_at, ends_at, status) VALUES ($1, $2, $3, $4, 'scheduled')`, []any{openDay, period, day.Add(14 * time.Hour), day.Add(16 * time.Hour)}},
		{`INSERT INTO attendance_daily_statistics (day, visitor_count, daily_unique_visitors, visitor_seconds, completed_visit_count, completed_visit_seconds, peak_occupancy) VALUES ($1, 7, 6, 9000, 7, 9000, 4)`, []any{day}},
		{`INSERT INTO attendance_hourly_statistics (hour, visitor_seconds) VALUES ($1, 5400), ($2, 3600)`, []any{day.Add(14 * time.Hour), day.Add(15 * time.Hour)}},
	} {
		if _, err := pool.Exec(ctx, step.sql, step.args...); err != nil {
			t.Fatalf("%s: %v", step.sql, err)
		}
	}
	service := statistics.NewService(pool, time.UTC)

	none, _ := principalWithPermissions(t, pool, "stats-none", "machines.read", "attendance.statistics.read")
	if _, err := service.Activity(ctx, none, day, day); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("activity without statistics.read: %v", err)
	}
	if _, err := service.Trainings(ctx, none, day, day); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("trainings without statistics.read: %v", err)
	}

	reader, _ := principalWithPermissions(t, pool, "stats-reader", "statistics.read")
	seen, err := service.Activity(ctx, reader, day, day)
	if err != nil {
		t.Fatal(err)
	}
	if len(seen.OpenDays) != 1 || seen.OpenDays[0].From != 14 || seen.OpenDays[0].To != 16 {
		t.Fatalf("open days = %+v", seen.OpenDays)
	}
	if seen.OpenDays[0].Visits != nil || seen.OpenDays[0].People != nil {
		t.Fatalf("visits shown without attendance.statistics.read: %+v", seen.OpenDays[0])
	}

	visits, _ := principalWithPermissions(t, pool, "stats-visits", "statistics.read", "attendance.statistics.read")
	if seen, err = service.Activity(ctx, visits, day, day); err != nil {
		t.Fatal(err)
	}
	open := seen.OpenDays[0]
	if open.Visits == nil || *open.Visits != 7 || len(open.People) != 2 || open.People[0] != 1.5 || open.People[1] != 1 {
		t.Fatalf("visits = %+v", open)
	}

	for _, span := range [][2]time.Time{{day, day.AddDate(0, 0, -1)}, {day.AddDate(-11, 0, 0), day}} {
		if _, err := service.Activity(ctx, reader, span[0], span[1]); !apperror.IsCode(err, "validation_failed") {
			t.Fatalf("period %v: %v", span, err)
		}
	}
}

func TestStatisticsReportTemplates(t *testing.T) {
	ctx := testContext(t)
	// As in the app: the simple protocol of the schema helper sends JSON as bytes.
	config := migratedPool(t).Config().Copy()
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeCacheStatement
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	service := statistics.NewService(pool, time.UTC)
	reader, _ := principalWithPermissions(t, pool, "reports-reader", "statistics.read")
	editor, _ := principalWithPermissions(t, pool, "reports-editor", "statistics.read", "statistics.reports.manage")
	stranger, _ := principalWithPermissions(t, pool, "reports-stranger", "machines.read")
	document := json.RawMessage(`{"format":"a4","blocks":[]}`)

	if _, err := service.CreateTemplate(ctx, reader, nil, "Mine", document); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("create without permission: %v", err)
	}
	if _, err := service.CreateTemplate(ctx, editor, nil, "  ", document); !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("create without a name: %v", err)
	}
	made, err := service.CreateTemplate(ctx, editor, nil, " Semester ", document)
	if err != nil || made.Name != "Semester" || made.Version != 1 {
		t.Fatalf("created = %+v, %v", made, err)
	}
	if _, err = service.UpdateTemplate(ctx, reader, nil, made.ID, 1, "Mine", document); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("update without permission: %v", err)
	}
	changed, err := service.UpdateTemplate(ctx, editor, nil, made.ID, 1, "Year", document)
	if err != nil || changed.Name != "Year" || changed.Version != 2 {
		t.Fatalf("changed = %+v, %v", changed, err)
	}
	if _, err = service.UpdateTemplate(ctx, editor, nil, made.ID, 1, "Old", document); !apperror.IsCode(err, "stale_write") {
		t.Fatalf("update of an old version: %v", err)
	}
	if list, err := service.Templates(ctx, reader); err != nil || len(list) != 1 || list[0].Name != "Year" {
		t.Fatalf("templates = %+v, %v", list, err)
	}
	if _, err = service.Templates(ctx, stranger); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("templates without statistics.read: %v", err)
	}
	if err = service.DeleteTemplate(ctx, reader, nil, made.ID, 2); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("delete without permission: %v", err)
	}
	if err = service.DeleteTemplate(ctx, editor, nil, made.ID, 1); !apperror.IsCode(err, "stale_write") {
		t.Fatalf("delete of an old version: %v", err)
	}
	if err = service.DeleteTemplate(ctx, editor, nil, made.ID, 2); err != nil {
		t.Fatal(err)
	}
	if err = service.DeleteTemplate(ctx, editor, nil, made.ID, 2); !apperror.IsCode(err, "not_found") {
		t.Fatalf("delete twice: %v", err)
	}
	var events int
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM audit_events WHERE resource_type = 'statistics_report_template' AND resource_id = $1 AND actor_account_id = $2`, made.ID, editor.AccountID).Scan(&events); err != nil || events != 3 {
		t.Fatalf("audit events = %d, %v", events, err)
	}
}
