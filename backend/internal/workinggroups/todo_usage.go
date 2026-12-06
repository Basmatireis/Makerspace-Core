package workinggroups

import (
	"context"
	"math"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// MaxUsageThreshold bounds the operating hours and runs after which a to-do falls due.
	MaxUsageThreshold = 100000
	// TodoUsageInterval is how often the usage of the machines is compared with the thresholds of open to-dos.
	TodoUsageInterval = 15 * time.Minute
	// todoUsageBatch bounds how many to-dos one pass makes due.
	todoUsageBatch = 200
	// usageFallbackDays is the due date of the next to-do of a series without days and without use to go by.
	usageFallbackDays = 365
	// minEstimateSpan is the least time of use an estimate is based on.
	minEstimateSpan = 24 * time.Hour
)

// usageRules are the machine and usage thresholds of a to-do.
type usageRules struct {
	machine *uuid.UUID
	hours   *int
	runs    *int
}

func (r usageRules) counts() bool { return r.hours != nil || r.runs != nil }

// validateUsageRules checks the thresholds and that they have a machine; checkMachine also checks that the machine
// belongs to the group (only when the machine is new: a machine that left the group keeps counting).
func validateUsageRules(ctx context.Context, q *workinggroupsdb.Queries, groupID uuid.UUID, rules usageRules, checkMachine bool) error {
	if rules.hours != nil && (*rules.hours < 1 || *rules.hours > MaxUsageThreshold) {
		return apperror.InvalidField("repeatEveryRunHours")
	}
	if rules.runs != nil && (*rules.runs < 1 || *rules.runs > MaxUsageThreshold) {
		return apperror.InvalidField("repeatEveryRuns")
	}
	if rules.counts() && rules.machine == nil {
		err := apperror.New(http.StatusUnprocessableEntity, "machine_required", "Operating hours and runs need a machine")
		err.Details["reason"] = "machineId"
		return err
	}
	if !checkMachine || rules.machine == nil {
		return nil
	}
	belongs, err := q.MachineBelongsToWorkingGroup(ctx, workinggroupsdb.MachineBelongsToWorkingGroupParams{
		GroupID: groupID, MachineID: *rules.machine,
	})
	if err != nil {
		return err
	}
	if !belongs {
		return withDetail(
			apperror.New(http.StatusUnprocessableEntity, "machine_not_in_working_group", "The machine does not belong to this group"),
			"machineId", *rules.machine,
		)
	}
	return nil
}

// usageRatio is how many times the use so far fits into the nearest threshold: 2 means half of it is used. ok is
// false without any use towards a threshold.
func usageRatio(runSeconds, runs int64, hours, runCount *int) (ratio float64, ok bool) {
	ratio = math.Inf(1)
	if hours != nil && runSeconds > 0 {
		ratio = math.Min(ratio, float64(*hours)*3600/float64(runSeconds))
	}
	if runCount != nil && runs > 0 {
		ratio = math.Min(ratio, float64(*runCount)/float64(runs))
	}
	return ratio, !math.IsInf(ratio, 1)
}

// expectedSpan is how long from since the first threshold takes at the pace of use between since and now. ok is false
// with less than a day of counting or without use.
func expectedSpan(since, now time.Time, runSeconds, runs int64, hours, runCount *int) (time.Duration, bool) {
	elapsed := now.Sub(since)
	if elapsed < minEstimateSpan {
		return 0, false
	}
	ratio, ok := usageRatio(runSeconds, runs, hours, runCount)
	if !ok {
		return 0, false
	}
	span := float64(elapsed) * ratio
	if span > float64(MaxRepeatDays)*24*float64(time.Hour) {
		span = float64(MaxRepeatDays) * 24 * float64(time.Hour)
	}
	return time.Duration(span), true
}

// nextUsageDueDays is the due date, in days from today, of the next to-do of a series that falls due by use only: the
// pace of the cycle just done, or a year without use to go by, between 1 and MaxRepeatDays.
func nextUsageDueDays(since, now time.Time, runSeconds, runs int64, hours, runCount *int) int {
	span, ok := expectedSpan(since, now, runSeconds, runs, hours, runCount)
	if !ok {
		return usageFallbackDays
	}
	days := int(math.Round(span.Hours() / 24))
	return min(max(days, 1), MaxRepeatDays)
}

// todoUsage builds the usage of an open to-do with thresholds; nil otherwise.
func todoUsage(row workinggroupsdb.ListWorkingGroupTodosRow, hours, runs *int, now time.Time) *TodoUsage {
	if row.DoneAt.Valid || !row.UsageSince.Valid || row.MachineID == nil || (hours == nil && runs == nil) {
		return nil
	}
	usage := &TodoUsage{
		Since:    row.UsageSince.Time.UTC(),
		RunHours: math.Round(float64(row.UsageRunSeconds)/360) / 10,
		Runs:     row.UsageRuns,
		Reached:  row.UsageReached,
	}
	if usage.Reached != "" {
		return usage
	}
	if span, ok := expectedSpan(usage.Since, now, row.UsageRunSeconds, row.UsageRuns, hours, runs); ok {
		at := usage.Since.Add(span)
		if at.Before(now) {
			at = now
		}
		day := time.Date(at.Year(), at.Month(), at.Day(), 0, 0, 0, 0, time.UTC)
		usage.EstimatedOn = &day
	}
	return usage
}

// MakeUsageDueTodos makes the open to-dos whose machine reached a usage threshold due today at the latest and notes
// which threshold it was. Each to-do changes in its own transaction under its group's lock, like every other change of
// a to-do, with a system audit event. It returns how many to-dos it changed.
func (s *Service) MakeUsageDueTodos(ctx context.Context) (int, error) {
	candidates, err := workinggroupsdb.New(s.pool).ReachedWorkingGroupTodoUsage(ctx, workinggroupsdb.ReachedWorkingGroupTodoUsageParams{
		RowLimit: todoUsageBatch,
	})
	if err != nil {
		return 0, err
	}
	now := time.Now().In(s.location)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	changed := 0
	for _, candidate := range candidates {
		marked := false
		err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
			q := workinggroupsdb.New(tx)
			if _, err := q.LockWorkingGroup(ctx, candidate.GroupID); err != nil {
				return noRows(err)
			}
			id := candidate.ID
			rows, err := q.ReachedWorkingGroupTodoUsage(ctx, workinggroupsdb.ReachedWorkingGroupTodoUsageParams{ID: &id, RowLimit: 1})
			if err != nil || len(rows) == 0 {
				return err
			}
			updated, err := q.MarkWorkingGroupTodoUsageReached(ctx, workinggroupsdb.MarkWorkingGroupTodoUsageReachedParams{
				Reached: rows[0].Reached, Today: dateParam(&today), ID: id,
			})
			if err != nil || updated == 0 {
				return err
			}
			marked = true
			return audit.Write(ctx, tx, audit.Event{
				ActorType: audit.ActorSystem, Action: "working_group_todo.usage_reached", ResourceType: "working_group_todo",
				ResourceID: &id, ChangedFields: []string{"usageReached", "dueOn"},
			})
		})
		if err != nil {
			if apperror.IsCode(err, "not_found") {
				continue
			}
			return changed, err
		}
		if marked {
			changed++
		}
	}
	return changed, nil
}
