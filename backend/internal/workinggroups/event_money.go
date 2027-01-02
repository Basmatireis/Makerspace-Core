package workinggroups

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func requireEvents(p authorization.Principal) error {
	if err := requireRead(p); err != nil {
		return err
	}
	if !p.Has(authorization.EventsRead) {
		return apperror.PermissionDenied
	}
	return nil
}

func (s *Service) loadEventMoney(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (EventMoney, error) {
	row, err := q.GetEventMoney(ctx, id)
	if err != nil {
		return EventMoney{}, noRows(err)
	}
	money := EventMoney{
		GroupID: row.WorkingGroupID, GroupName: row.WorkingGroupName, Budget: BudgetChoice{Source: row.BudgetSource, GroupID: row.BudgetGroupID},
		BudgetName: row.BudgetGroupName, ProjectRequestNeeded: row.ProjectRequestNeeded, HasProject: row.ProjectID != nil,
		CanManage: p.Has(authorization.EventsManage),
	}
	if row.ProjectID == nil {
		return money, nil
	}
	projects, err := s.queryProjects(ctx, q, p, ProjectFilter{EventID: &id}, row.ProjectID, 1, true)
	if err != nil {
		return EventMoney{}, err
	}
	if len(projects) == 1 {
		money.Project, money.Budget, money.BudgetName = &projects[0], projects[0].Budget, projects[0].BudgetName
	}
	return money, nil
}

// GetEventMoney returns the group of an event, the budget that pays for it and its project request.
func (s *Service) GetEventMoney(ctx context.Context, p authorization.Principal, id uuid.UUID) (EventMoney, error) {
	if err := requireEvents(p); err != nil {
		return EventMoney{}, err
	}
	return s.loadEventMoney(ctx, workinggroupsdb.New(s.pool), p, id)
}

// SetEventMoney sets the group and the budget of an event and whether it needs a project request. The budget of a
// linked project is changed in the project.
func (s *Service) SetEventMoney(
	ctx context.Context, p authorization.Principal, id uuid.UUID, input EventMoneyInput, requestID *uuid.UUID,
) (result EventMoney, err error) {
	if err := requireEvents(p); err != nil {
		return EventMoney{}, err
	}
	if !p.Has(authorization.EventsManage) {
		return EventMoney{}, apperror.PermissionDenied
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if input.GroupID != nil {
			exists, err := q.WorkingGroupExists(ctx, *input.GroupID)
			if err != nil {
				return err
			}
			if !exists {
				return apperror.InvalidField("workingGroupId")
			}
		}
		budget, err := validateBudget(ctx, q, input.Budget)
		if err != nil {
			return err
		}
		changed, err := q.SetEventMoney(ctx, workinggroupsdb.SetEventMoneyParams{
			ID: id, WorkingGroupID: input.GroupID, BudgetSource: budget.Source, BudgetGroupID: budget.GroupID, ProjectRequestNeeded: input.ProjectRequestNeeded,
		})
		if err != nil {
			return err
		}
		if changed == 0 {
			return apperror.NotFound
		}
		if err := writeTaskAudit(ctx, tx, p, "event.money_changed", "event", id, requestID, []string{"workingGroupId", "budget", "projectRequestNeeded"}); err != nil {
			return err
		}
		result, err = s.loadEventMoney(ctx, q, p, id)
		return err
	})
	return result, err
}
