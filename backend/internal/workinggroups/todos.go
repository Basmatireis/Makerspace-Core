package workinggroups

import (
	"context"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ListTodos lists the open and done to-dos of the whole makerspace and of the groups the caller is inside, optionally
// of one group only: to-dos of a group are never shown outside it.
func (s *Service) ListTodos(ctx context.Context, p authorization.Principal, groupID *uuid.UUID) ([]Todo, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	rows, err := workinggroupsdb.New(s.pool).ListWorkingGroupTodos(ctx, workinggroupsdb.ListWorkingGroupTodosParams{
		CallerPersonID: &p.PersonID, CallerManage: p.Has(authorization.WorkingGroupsManage), CallerFinance: seesEveryGroupsMoney(p), GroupID: groupID,
		RowLimit: MaxTicketListRows,
	})
	if err != nil {
		return nil, err
	}
	items := make([]Todo, 0, len(rows))
	for _, row := range rows {
		items = append(items, todoFromRow(row))
	}
	if err := attachLatestComments(ctx, workinggroupsdb.New(s.pool), p, nil, items); err != nil {
		return nil, err
	}
	return items, nil
}

// GetTodo returns one to-do with its comments; for a caller outside its group it does not exist (404).
func (s *Service) GetTodo(ctx context.Context, p authorization.Principal, id uuid.UUID) (TodoDetail, error) {
	if err := requireRead(p); err != nil {
		return TodoDetail{}, err
	}
	return loadTodoDetail(ctx, workinggroupsdb.New(s.pool), p, id)
}

// CreateTodo adds a to-do to a group the caller is inside, or without a group one for the whole makerspace.
func (s *Service) CreateTodo(
	ctx context.Context,
	p authorization.Principal,
	input CreateTodoInput,
	requestID *uuid.UUID,
) (result TodoDetail, err error) {
	if err := requireRead(p); err != nil {
		return TodoDetail{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if input.GroupID != nil {
			if _, err := q.LockWorkingGroup(ctx, *input.GroupID); err != nil {
				return noRows(err)
			}
			if err := requireInside(ctx, q, p, *input.GroupID); err != nil {
				return err
			}
		}
		title, err := validateText(input.Title, "title", MaxTodoTitleRunes, true)
		if err != nil {
			return err
		}
		if err := validateRepeat(input.RepeatEveryDays); err != nil {
			return err
		}
		if err := validateTodoDue(input.GroupID, input.DueOn, input.RepeatEveryDays != nil); err != nil {
			return err
		}
		if err := requireGroupMachine(ctx, q, input.GroupID, input.MachineID); err != nil {
			return err
		}
		if input.AssigneePersonID != nil {
			if err := requireTodoAssignee(ctx, q, p, input.GroupID, *input.AssigneePersonID); err != nil {
				return err
			}
		}
		column := input.ColumnID
		if column != nil {
			if err := requireTodoColumn(ctx, q, input.GroupID, *column); err != nil {
				return err
			}
		} else if input.GroupID != nil {
			first, err := firstColumn(ctx, q, *input.GroupID)
			if err != nil {
				return err
			}
			column = &first
		}
		id := ids.New()
		creator := p.PersonID
		if err := q.CreateWorkingGroupTodo(ctx, workinggroupsdb.CreateWorkingGroupTodoParams{
			ID: id, GroupID: input.GroupID, Title: title, AssigneePersonID: input.AssigneePersonID,
			DueOn: dateParam(input.DueOn), ColumnID: column, RepeatEveryDays: intPtr32(input.RepeatEveryDays),
			CreatedByPersonID: &creator, MachineID: input.MachineID,
		}); err != nil {
			return err
		}
		if err := writeTaskAudit(ctx, tx, p, "working_group_todo.created", "working_group_todo", id, requestID, createdTodoFields); err != nil {
			return err
		}
		result, err = loadTodoDetail(ctx, q, p, id)
		return err
	})
	return result, err
}

// UpdateTodo changes the fields that are set under optimistic locking.
func (s *Service) UpdateTodo(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input UpdateTodoInput,
	requestID *uuid.UUID,
) (TodoDetail, error) {
	return s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		if input.ExpectedVersion < 1 {
			return apperror.Invalid("expectedVersion must be positive")
		}
		if core.Version != input.ExpectedVersion {
			return apperror.StaleWrite
		}
		title, assignee, due, column, repeat := core.Title, core.AssigneePersonID, dateValue(core.DueOn), core.ColumnID, core.RepeatEveryDays
		var changed []string
		if input.Title != nil {
			clean, err := validateText(*input.Title, "title", MaxTodoTitleRunes, true)
			if err != nil {
				return err
			}
			if clean != title {
				title = clean
				changed = append(changed, "title")
			}
		}
		if input.Assignee.Set && !sameID(input.Assignee.Value, assignee) {
			// Nobody takes a to-do of the whole makerspace away from somebody else, except leads and management.
			if core.GroupID == nil && assignee != nil && *assignee != p.PersonID {
				if err := requireManageOrLeadOfAny(ctx, q, p); err != nil {
					return err
				}
			}
			if input.Assignee.Value != nil {
				if err := requireTodoAssignee(ctx, q, p, core.GroupID, *input.Assignee.Value); err != nil {
					return err
				}
			}
			assignee = input.Assignee.Value
			changed = append(changed, "assigneePersonId")
		}
		if input.DueOn.Set && !sameDate(input.DueOn.Value, due) {
			due = input.DueOn.Value
			changed = append(changed, "dueOn")
		}
		if input.ColumnID != nil && !sameID(input.ColumnID, column) {
			if err := requireTodoColumn(ctx, q, core.GroupID, *input.ColumnID); err != nil {
				return err
			}
			column = input.ColumnID
			changed = append(changed, "columnId")
		}
		if input.RepeatEveryDays.Set {
			if err := validateRepeat(input.RepeatEveryDays.Value); err != nil {
				return err
			}
			var current *int
			if repeat != nil {
				value := int(*repeat)
				current = &value
			}
			if !sameInt(input.RepeatEveryDays.Value, current) {
				repeat = intPtr32(input.RepeatEveryDays.Value)
				changed = append(changed, "repeatEveryDays")
			}
		}
		machine := core.MachineID
		if input.Machine.Set && !sameID(input.Machine.Value, machine) {
			machine = input.Machine.Value
			if err := requireGroupMachine(ctx, q, core.GroupID, machine); err != nil {
				return err
			}
			changed = append(changed, "machineId")
		}
		if len(changed) == 0 {
			return nil
		}
		if err := validateTodoDue(core.GroupID, due, repeat != nil); err != nil {
			return err
		}
		if _, err := q.UpdateWorkingGroupTodo(ctx, workinggroupsdb.UpdateWorkingGroupTodoParams{
			ID: id, Title: title, AssigneePersonID: assignee, DueOn: dateParam(due), ColumnID: column, RepeatEveryDays: repeat,
			MachineID: machine,
		}); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_todo.updated", "working_group_todo", id, requestID, changed)
	})
}

// MarkTodoDone marks a to-do as done. A repeating to-do creates the next open one with the same title, assignee (only
// in a group), column, machine and interval in the same transaction, due after the interval from today.
func (s *Service) MarkTodoDone(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (result TodoDetail, err error) {
	var next *uuid.UUID
	result, err = s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		if core.DoneAt.Valid {
			return stateConflict("The to-do is already done")
		}
		repeats := core.RepeatEveryDays != nil
		if _, err := q.SetWorkingGroupTodoDone(ctx, workinggroupsdb.SetWorkingGroupTodoDoneParams{ID: id, Done: true}); err != nil {
			return err
		}
		fields := []string{"doneAt"}
		successor := false
		if repeats {
			exists, existsErr := q.OpenWorkingGroupTodoSuccessorExists(ctx, workinggroupsdb.OpenWorkingGroupTodoSuccessorExistsParams{
				GroupID: core.GroupID, Title: core.Title, RepeatEveryDays: core.RepeatEveryDays, MachineID: core.MachineID, ID: id,
			})
			if existsErr != nil {
				return existsErr
			}
			successor = exists
		}
		if repeats && !successor {
			// Whoever took a to-do of the whole makerspace took it once; the next one is open to everybody again.
			var assignee *uuid.UUID
			if core.GroupID != nil && core.AssigneePersonID != nil {
				assignee = core.AssigneePersonID
				member, err := q.IsWorkingGroupMember(ctx, workinggroupsdb.IsWorkingGroupMemberParams{
					GroupID: *core.GroupID, PersonID: *assignee,
				})
				if err != nil {
					return err
				}
				if !member {
					assignee = nil
				}
			}
			now := time.Now().In(s.location)
			due := time.Date(now.Year(), now.Month(), now.Day()+int(*core.RepeatEveryDays), 0, 0, 0, 0, time.UTC)
			nextID := ids.New()
			creator := p.PersonID
			if err := q.CreateWorkingGroupTodo(ctx, workinggroupsdb.CreateWorkingGroupTodoParams{
				ID: nextID, GroupID: core.GroupID, Title: core.Title, AssigneePersonID: assignee, DueOn: dateParam(&due),
				ColumnID: core.ColumnID, RepeatEveryDays: core.RepeatEveryDays, CreatedByPersonID: &creator,
				MachineID: core.MachineID,
			}); err != nil {
				return err
			}
			if err := writeTaskAudit(ctx, tx, p, "working_group_todo.created", "working_group_todo", nextID, requestID, createdTodoFields); err != nil {
				return err
			}
			next = &nextID
			fields = append(fields, "nextTodoId")
		}
		return writeTaskAudit(ctx, tx, p, "working_group_todo.done", "working_group_todo", id, requestID, fields)
	})
	result.NextTodoID = next
	return result, err
}

// ReopenTodo clears the done mark of a to-do.
func (s *Service) ReopenTodo(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (TodoDetail, error) {
	return s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		if !core.DoneAt.Valid {
			return stateConflict("The to-do is not done")
		}
		if _, err := q.SetWorkingGroupTodoDone(ctx, workinggroupsdb.SetWorkingGroupTodoDoneParams{ID: id, Done: false}); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_todo.reopened", "working_group_todo", id, requestID, []string{"doneAt"})
	})
}

// DeleteTodo removes a to-do with its comments for good.
func (s *Service) DeleteTodo(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	_, err := s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, _ workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		if _, err := q.DeleteWorkingGroupTodo(ctx, id); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_todo.deleted", "working_group_todo", id, requestID, nil)
	})
	return err
}

// DeleteTodoComment removes one comment of a to-do for good. Only working_groups.manage may; people outside the group
// get 404 like for every to-do operation.
func (s *Service) DeleteTodoComment(
	ctx context.Context,
	p authorization.Principal,
	id, commentID uuid.UUID,
	requestID *uuid.UUID,
) (TodoDetail, error) {
	return s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, _ workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		if !p.Has(authorization.WorkingGroupsManage) {
			return apperror.PermissionDenied
		}
		removed, err := q.DeleteWorkingGroupTodoComment(ctx, workinggroupsdb.DeleteWorkingGroupTodoCommentParams{ID: commentID, TodoID: &id})
		if err != nil {
			return err
		}
		if removed == 0 {
			return apperror.NotFound
		}
		return writeTaskAudit(ctx, tx, p, "working_group_comment.deleted", "working_group_comment", commentID, requestID, nil)
	})
}

// AddTodoComment adds a comment to a to-do; only those who see the to-do see its comments.
func (s *Service) AddTodoComment(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input CommentInput,
	requestID *uuid.UUID,
) (TodoDetail, error) {
	return s.changeTodo(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, _ workinggroupsdb.GetWorkingGroupTodoCoreRow) error {
		text, err := validateText(input.Text, "text", MaxCommentRunes, true)
		if err != nil {
			return err
		}
		author := p.PersonID
		if err := q.AddWorkingGroupComment(ctx, workinggroupsdb.AddWorkingGroupCommentParams{
			ID: ids.New(), TodoID: &id, AuthorPersonID: &author, Text: text, Internal: true,
		}); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_todo.commented", "working_group_todo", id, requestID, []string{"comments"})
	})
}

// changeTodo runs one change of a to-do: read permission, to-do lookup, the lock of its group or, without one, of all
// to-dos of the whole makerspace, the inside check (a caller outside the group gets 404, as if the to-do did not exist), the to-do read
// again under the lock, the change with its audit event and the reloaded to-do.
func (s *Service) changeTodo(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	change func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTodoCoreRow) error,
) (result TodoDetail, err error) {
	if err := requireRead(p); err != nil {
		return TodoDetail{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		core, err := q.GetWorkingGroupTodoCore(ctx, id)
		if err != nil {
			return noRows(err)
		}
		if core.GroupID == nil {
			if err := q.LockMakerspaceTodos(ctx); err != nil {
				return err
			}
		} else {
			if _, err := q.LockWorkingGroup(ctx, *core.GroupID); err != nil {
				return noRows(err)
			}
			inside, err := isInside(ctx, q, p, *core.GroupID)
			if err != nil {
				return err
			}
			if !inside {
				return apperror.NotFound
			}
		}
		core, err = q.GetWorkingGroupTodoCore(ctx, id)
		if err != nil {
			return noRows(err)
		}
		if err := change(q, tx, core); err != nil {
			return err
		}
		result, err = loadTodoDetail(ctx, q, p, id)
		if apperror.IsCode(err, "not_found") {
			// Deleted by this very change.
			return nil
		}
		return err
	})
	return result, err
}

func loadTodoDetail(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (TodoDetail, error) {
	rows, err := q.ListWorkingGroupTodos(ctx, workinggroupsdb.ListWorkingGroupTodosParams{
		CallerPersonID: &p.PersonID, CallerManage: p.Has(authorization.WorkingGroupsManage), CallerFinance: seesEveryGroupsMoney(p), ID: &id, RowLimit: 1,
	})
	if err != nil {
		return TodoDetail{}, err
	}
	if len(rows) == 0 {
		return TodoDetail{}, apperror.NotFound
	}
	comments, err := q.ListWorkingGroupTodoComments(ctx, &id)
	if err != nil {
		return TodoDetail{}, err
	}
	detail := TodoDetail{Todo: todoFromRow(rows[0]), Comments: make([]Comment, 0, len(comments))}
	for _, c := range comments {
		detail.Comments = append(detail.Comments, Comment{
			ID: c.ID, Author: personRef(c.AuthorPersonID, c.AuthorName), Text: c.Text, Internal: c.Internal, CreatedAt: c.CreatedAt,
		})
	}
	return detail, nil
}

func todoFromRow(row workinggroupsdb.ListWorkingGroupTodosRow) Todo {
	var repeat *int
	if row.RepeatEveryDays != nil {
		value := int(*row.RepeatEveryDays)
		repeat = &value
	}
	return Todo{
		ID: row.ID, GroupID: row.GroupID, GroupName: row.GroupName, Title: row.Title,
		MachineID: row.MachineID, MachineName: row.MachineName,
		Assignee: personRef(row.AssigneePersonID, row.AssigneeName), CreatedBy: personRef(row.CreatedByPersonID, row.CreatorName),
		DueOn: dateValue(row.DueOn), ColumnID: row.ColumnID, RepeatEveryDays: repeat, Done: row.DoneAt.Valid, DoneAt: timeValue(row.DoneAt),
		IsMine: row.IsMine, CommentCount: row.CommentCount, Version: row.Version, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		Link: taskLink(row.LinkKind, row.LinkID, row.LinkTitle, row.LinkStatus),
	}
}

// requireGroupMachine checks that a to-do's machine, if any, belongs to the group.
func requireGroupMachine(ctx context.Context, q *workinggroupsdb.Queries, groupID, machineID *uuid.UUID) error {
	if machineID == nil {
		return nil
	}
	if groupID == nil {
		return machineNotInGroup(*machineID)
	}
	belongs, err := q.MachineBelongsToWorkingGroup(ctx, workinggroupsdb.MachineBelongsToWorkingGroupParams{
		GroupID: *groupID, MachineID: *machineID,
	})
	if err != nil {
		return err
	}
	if !belongs {
		return machineNotInGroup(*machineID)
	}
	return nil
}

// requireTodoColumn checks that the column belongs to the to-do's group; without a group there are no columns.
func requireTodoColumn(ctx context.Context, q *workinggroupsdb.Queries, groupID *uuid.UUID, columnID uuid.UUID) error {
	if groupID == nil {
		return apperror.InvalidField("columnId")
	}
	return requireColumn(ctx, q, *groupID, columnID)
}

// requireTodoAssignee allows a member of the group. Everybody may take a to-do of the whole makerspace; giving it to
// somebody else is for those who may look up people: management and the leads of groups.
func requireTodoAssignee(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	groupID *uuid.UUID,
	personID uuid.UUID,
) error {
	if groupID != nil {
		return requireAssignee(ctx, q, *groupID, personID)
	}
	if personID == p.PersonID {
		return nil
	}
	if err := requireManageOrLeadOfAny(ctx, q, p); err != nil {
		return err
	}
	return requirePerson(ctx, q, personID)
}

// validateTodoDue requires a date for the to-do of a group and for one that repeats.
func validateTodoDue(groupID *uuid.UUID, due *time.Time, repeats bool) error {
	if (due == nil && (groupID != nil || repeats)) || (due != nil && due.IsZero()) {
		return apperror.InvalidField("dueOn")
	}
	return nil
}

func firstColumn(ctx context.Context, q *workinggroupsdb.Queries, groupID uuid.UUID) (uuid.UUID, error) {
	columns, err := q.ListWorkingGroupColumns(ctx, groupID)
	if err != nil {
		return uuid.Nil, err
	}
	if len(columns) == 0 {
		return uuid.Nil, apperror.New(http.StatusUnprocessableEntity, "working_group_column_required", "The group has no column")
	}
	return columns[0].ID, nil
}

func validateRepeat(days *int) error {
	if days != nil && (*days < 1 || *days > MaxRepeatDays) {
		return apperror.InvalidField("repeatEveryDays")
	}
	return nil
}

// createdTodoFields are the fields a new to-do sets, for its audit event.
var createdTodoFields = []string{
	"groupId", "title", "assigneePersonId", "dueOn", "columnId", "repeatEveryDays", "machineId",
}

func intPtr32(value *int) *int32 {
	if value == nil {
		return nil
	}
	result := int32(*value)
	return &result
}

const (
	// repeatingTodoLeadDays is how long before its date a repeating to-do comes back on the screens.
	repeatingTodoLeadDays = 2
	maxScreenTodos        = 50
)

// ScreenTodo is a to-do of the whole makerspace as a screen shows it: without any name.
type ScreenTodo struct {
	ID     uuid.UUID
	Title  string
	DueOn  *time.Time
	DoneAt *time.Time
	Taken  bool
}

// ScreenTodos lists what the screens in the makerspace show: the open to-dos without a group, soonest first, a repeating
// one from two days before its date, and those ticked off since doneSince. The display is authorized by the caller.
func (s *Service) ScreenTodos(ctx context.Context, now, doneSince time.Time) ([]ScreenTodo, error) {
	local := now.In(s.location)
	until := time.Date(local.Year(), local.Month(), local.Day()+repeatingTodoLeadDays, 0, 0, 0, 0, time.UTC)
	rows, err := workinggroupsdb.New(s.pool).ListMakerspaceTodosForSignage(ctx, workinggroupsdb.ListMakerspaceTodosForSignageParams{
		RepeatingDueUntil: dateParam(&until), DoneSince: doneSince, RowLimit: maxScreenTodos,
	})
	if err != nil {
		return nil, err
	}
	items := make([]ScreenTodo, 0, len(rows))
	for _, row := range rows {
		items = append(items, ScreenTodo{
			ID: row.ID, Title: row.Title, DueOn: dateValue(row.DueOn), DoneAt: timeValue(row.DoneAt), Taken: row.Taken,
		})
	}
	return items, nil
}

func sameInt(a, b *int) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
