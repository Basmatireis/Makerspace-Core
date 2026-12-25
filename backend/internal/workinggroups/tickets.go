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

// ListTickets lists the tickets of every group, open ones first and then the newest closed ones up to the cap (the
// second result says whether more matched), optionally of one group or one status. Everybody with
// working_groups.read sees every ticket; Inside says whether the caller may also work on it.
func (s *Service) ListTickets(ctx context.Context, p authorization.Principal, filter TicketFilter) ([]Ticket, bool, error) {
	if err := requireRead(p); err != nil {
		return nil, false, err
	}
	var status *string
	if filter.Status != nil {
		if !validStatus(*filter.Status) {
			return nil, false, apperror.InvalidField("status")
		}
		value := string(*filter.Status)
		status = &value
	}
	rows, err := workinggroupsdb.New(s.pool).ListWorkingGroupTickets(ctx, workinggroupsdb.ListWorkingGroupTicketsParams{
		CallerPersonID: p.PersonID,
		CallerManage:   p.Has(authorization.WorkingGroupsManage),
		CallerFinance:  seesEveryGroupsMoney(p),
		GroupID:        filter.GroupID,
		Status:         status,
		RowLimit:       MaxTicketListRows + 1,
	})
	if err != nil {
		return nil, false, err
	}
	truncated := len(rows) > MaxTicketListRows
	if truncated {
		rows = rows[:MaxTicketListRows]
	}
	items := make([]Ticket, 0, len(rows))
	for _, row := range rows {
		items = append(items, ticketFromRow(row))
	}
	if err := attachLatestComments(ctx, workinggroupsdb.New(s.pool), p, items, nil); err != nil {
		return nil, false, err
	}
	return items, truncated, nil
}

// GetTicket returns one ticket with its followers and the comments the caller may see.
func (s *Service) GetTicket(ctx context.Context, p authorization.Principal, id uuid.UUID) (TicketDetail, error) {
	if err := requireRead(p); err != nil {
		return TicketDetail{}, err
	}
	return loadTicketDetail(ctx, workinggroupsdb.New(s.pool), p, id)
}

// CreateTicket writes a ticket for a group. Everybody with working_groups.read may. A ticket about a machine goes to the
// group that looks after it, or to management when nobody does. A problem report can also say that the machine or place
// is limited or out of order: then it sets the status in the same transaction, unless that is already as bad or worse.
// Giving a machine free again stays with the people who may set its status.
func (s *Service) CreateTicket(
	ctx context.Context,
	p authorization.Principal,
	input CreateTicketInput,
	requestID *uuid.UUID,
) (result TicketDetail, err error) {
	if err := requireRead(p); err != nil {
		return TicketDetail{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		item, err := lockTicketItem(ctx, q, input)
		if err != nil {
			return err
		}
		if !validKind(input.Kind) {
			return apperror.InvalidField("kind")
		}
		subject, err := validateText(input.Subject, "subject", MaxSubjectRunes, true)
		if err != nil {
			return err
		}
		body, err := validateText(input.Body, "body", MaxBodyRunes, false)
		if err != nil {
			return err
		}
		if input.UseStatus != nil && (input.Kind != KindProblem || item.id == uuid.Nil ||
			(*input.UseStatus != UsageLimited && *input.UseStatus != UsageOutOfOrder)) {
			return apperror.InvalidField("useStatus")
		}
		id := ids.New()
		author := p.PersonID
		var useStatus *string
		if input.UseStatus != nil {
			value := string(*input.UseStatus)
			useStatus = &value
		}
		if err := q.CreateWorkingGroupTicket(ctx, workinggroupsdb.CreateWorkingGroupTicketParams{
			ID: id, GroupID: item.groupID, MachineID: input.MachineID, PlaceID: input.PlaceID, Kind: string(input.Kind),
			Subject: subject, Body: body, UseStatus: useStatus, AuthorPersonID: &author,
		}); err != nil {
			return err
		}
		if err := writeTaskAudit(ctx, tx, p, "working_group_ticket.created", "working_group_ticket", id, requestID,
			[]string{"groupId", "machineId", "placeId", "kind", "subject", "body", "useStatus"}); err != nil {
			return err
		}
		if input.UseStatus != nil && !item.retired && worse(*input.UseStatus, Usage(item.before.status)) {
			status := StatusInput{Usage: *input.UseStatus, Note: &subject}
			if input.MachineID != nil {
				err = setMachineCondition(ctx, tx, q, p, *input.MachineID, item.before, status, requestID)
			} else {
				err = setPlaceStatus(ctx, tx, q, p, *item.groupID, *input.PlaceID, item.before, status, requestID)
			}
			if err != nil {
				return err
			}
		}
		if input.UseStatus != nil && *input.UseStatus == UsageLimited && input.MachineID != nil {
			if err := q.LimitHeldCondition(ctx, workinggroupsdb.LimitHeldConditionParams{Note: subject, MachineID: *input.MachineID}); err != nil {
				return err
			}
		}
		result, err = loadTicketDetail(ctx, q, p, id)
		return err
	})
	return result, err
}

// ticketItem is what a new ticket is about: its group and, for a machine or place, the status it has.
type ticketItem struct {
	id      uuid.UUID
	groupID *uuid.UUID
	before  current
	retired bool
}

// lockTicketItem finds and locks the group, machine or place of a new ticket. Like every status change it locks the
// machine before its group.
func lockTicketItem(ctx context.Context, q *workinggroupsdb.Queries, input CreateTicketInput) (ticketItem, error) {
	if input.MachineID != nil && input.PlaceID != nil {
		return ticketItem{}, apperror.InvalidField("placeId")
	}
	if input.MachineID != nil {
		row, err := q.LockMachineCondition(ctx, *input.MachineID)
		if err != nil {
			return ticketItem{}, noRows(err)
		}
		if input.GroupID != nil && !sameID(input.GroupID, row.GroupID) {
			if _, err := q.LockWorkingGroup(ctx, *input.GroupID); err != nil {
				return ticketItem{}, noRows(err)
			}
			return ticketItem{}, machineNotInGroup(*input.MachineID)
		}
		if row.GroupID != nil {
			if _, err := q.LockWorkingGroup(ctx, *row.GroupID); err != nil {
				return ticketItem{}, noRows(err)
			}
		}
		return ticketItem{
			id: *input.MachineID, groupID: row.GroupID, before: current{row.Status, row.StatusNote, dateValue(row.StatusUntil)},
			retired: row.MachineStatus == "retired",
		}, nil
	}
	if input.GroupID == nil {
		return ticketItem{}, apperror.InvalidField("groupId")
	}
	if _, err := q.LockWorkingGroup(ctx, *input.GroupID); err != nil {
		return ticketItem{}, noRows(err)
	}
	if input.PlaceID == nil {
		return ticketItem{groupID: input.GroupID}, nil
	}
	row, err := q.GetWorkingGroupPlaceStatus(ctx, workinggroupsdb.GetWorkingGroupPlaceStatusParams{
		GroupID: *input.GroupID, PlaceID: *input.PlaceID,
	})
	if err != nil {
		return ticketItem{}, noRows(err)
	}
	return ticketItem{
		id: *input.PlaceID, groupID: input.GroupID, before: current{row.Status, row.StatusNote, dateValue(row.StatusUntil)},
	}, nil
}

func machineNotInGroup(machineID uuid.UUID) error {
	return withDetail(
		apperror.New(http.StatusUnprocessableEntity, "machine_not_in_working_group", "The machine does not belong to this group"),
		"machineId", machineID,
	)
}

// PlanTicket moves a new ticket into a column with an assignee and a due date. Inside people only.
func (s *Service) PlanTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input PlanTicketInput,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if err := requireInsideTicket(ctx, q, p, core.GroupID); err != nil {
			return err
		}
		if core.Status != string(StatusNew) {
			return stateConflict("Only a new ticket can be planned")
		}
		column, err := ticketColumn(ctx, q, core.GroupID, input.ColumnID)
		if err != nil {
			return err
		}
		if input.AssigneePersonID != nil {
			if err := requireTicketAssignee(ctx, q, p, core.GroupID, *input.AssigneePersonID); err != nil {
				return err
			}
		}
		if err := setTicketState(ctx, q, id, StatusPlanned, input.AssigneePersonID, input.DueOn, column); err != nil {
			return err
		}
		if err := writeTaskAudit(ctx, tx, p, "working_group_ticket.planned", "working_group_ticket", id, requestID,
			[]string{"status", "assigneePersonId", "dueOn", "columnId"}); err != nil {
			return err
		}
		return s.notifyTicket(ctx, q, tx, p, core, "planned", false)
	})
}

// UpdateTicket changes assignee, due date and column of a planned ticket under optimistic locking. Inside people only.
func (s *Service) UpdateTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input UpdateTicketInput,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if err := requireInsideTicket(ctx, q, p, core.GroupID); err != nil {
			return err
		}
		if input.ExpectedVersion < 1 {
			return apperror.Invalid("expectedVersion must be positive")
		}
		if core.Version != input.ExpectedVersion {
			return apperror.StaleWrite
		}
		if core.Status != string(StatusPlanned) {
			return stateConflict("Only a planned ticket can be changed")
		}
		var err error
		assignee, due, column := core.AssigneePersonID, dateValue(core.DueOn), core.ColumnID
		var changed []string
		if input.Assignee.Set && !sameID(input.Assignee.Value, assignee) {
			if input.Assignee.Value != nil {
				if err := requireTicketAssignee(ctx, q, p, core.GroupID, *input.Assignee.Value); err != nil {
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
		if input.ColumnID != nil && (column == nil || *column != *input.ColumnID) {
			if column, err = ticketColumn(ctx, q, core.GroupID, input.ColumnID); err != nil {
				return err
			}
			changed = append(changed, "columnId")
		}
		if len(changed) == 0 {
			return nil
		}
		if err := setTicketState(ctx, q, id, StatusPlanned, assignee, due, column); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_ticket.updated", "working_group_ticket", id, requestID, changed)
	})
}

// CloseTicket closes a ticket as done or declined. The answer becomes a public comment in the same transaction and is
// required when declining. Inside people only.
func (s *Service) CloseTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input CloseTicketInput,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if err := requireInsideTicket(ctx, q, p, core.GroupID); err != nil {
			return err
		}
		if input.Outcome != StatusDone && input.Outcome != StatusDeclined {
			return apperror.InvalidField("outcome")
		}
		answer, err := validateText(input.Answer, "answer", MaxCommentRunes, input.Outcome == StatusDeclined)
		if err != nil {
			return err
		}
		if core.Status != string(StatusNew) && core.Status != string(StatusPlanned) {
			return stateConflict("The ticket is already closed")
		}
		if err := setTicketState(ctx, q, id, input.Outcome, nil, nil, nil); err != nil {
			return err
		}
		fields := []string{"status"}
		if answer != "" {
			author := p.PersonID
			if err := q.AddWorkingGroupComment(ctx, workinggroupsdb.AddWorkingGroupCommentParams{
				ID: ids.New(), TicketID: &id, AuthorPersonID: &author, Text: answer, Internal: false,
			}); err != nil {
				return err
			}
			fields = append(fields, "comments")
		}
		if err := writeTaskAudit(ctx, tx, p, "working_group_ticket.closed", "working_group_ticket", id, requestID, fields); err != nil {
			return err
		}
		return s.notifyTicket(ctx, q, tx, p, core, string(input.Outcome), false)
	})
}

// ReopenTicket sends a planned, done or declined ticket back to the inbox and clears assignee, due date and column.
func (s *Service) ReopenTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if err := requireInsideTicket(ctx, q, p, core.GroupID); err != nil {
			return err
		}
		if core.Status == string(StatusNew) {
			return stateConflict("The ticket is already in the inbox")
		}
		if err := setTicketState(ctx, q, id, StatusNew, nil, nil, nil); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_ticket.reopened", "working_group_ticket", id, requestID,
			[]string{"status", "assigneePersonId", "dueOn", "columnId"})
	})
}

// FollowTicket marks "I have this too". Following twice is idempotent; the author cannot follow their own ticket
// (409 working_group_ticket_own).
func (s *Service) FollowTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if core.AuthorPersonID != nil && *core.AuthorPersonID == p.PersonID {
			return apperror.Conflicting("working_group_ticket_own", "You cannot follow your own ticket")
		}
		added, err := q.AddWorkingGroupTicketFollower(ctx, workinggroupsdb.AddWorkingGroupTicketFollowerParams{
			TicketID: id, PersonID: p.PersonID,
		})
		if err != nil || added == 0 {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_ticket.followed", "working_group_ticket", id, requestID, []string{"followers"})
	})
}

// UnfollowTicket withdraws "I have this too"; not following is not an error.
func (s *Service) UnfollowTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, _ workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		removed, err := q.DeleteWorkingGroupTicketFollower(ctx, workinggroupsdb.DeleteWorkingGroupTicketFollowerParams{
			TicketID: id, PersonID: p.PersonID,
		})
		if err != nil || removed == 0 {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_ticket.unfollowed", "working_group_ticket", id, requestID, []string{"followers"})
	})
}

// AddTicketComment adds a comment. Everybody with working_groups.read may write a public one; internal comments are
// for people inside the group.
func (s *Service) AddTicketComment(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input CommentInput,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if input.Internal {
			if err := requireInsideTicket(ctx, q, p, core.GroupID); err != nil {
				return err
			}
		}
		text, err := validateText(input.Text, "text", MaxCommentRunes, true)
		if err != nil {
			return err
		}
		author := p.PersonID
		if err := q.AddWorkingGroupComment(ctx, workinggroupsdb.AddWorkingGroupCommentParams{
			ID: ids.New(), TicketID: &id, AuthorPersonID: &author, Text: text, Internal: input.Internal,
		}); err != nil {
			return err
		}
		if err := writeTaskAudit(ctx, tx, p, "working_group_ticket.commented", "working_group_ticket", id, requestID,
			[]string{"comments", "internal"}); err != nil {
			return err
		}
		return s.notifyTicket(ctx, q, tx, p, core, "comment", input.Internal)
	})
}

// DeleteTicket removes a ticket with its followers and comments for good. Only working_groups.manage may.
func (s *Service) DeleteTicket(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	_, err := s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if !p.Has(authorization.WorkingGroupsManage) {
			return apperror.PermissionDenied
		}
		if err := q.ClearTicketStatusNotes(ctx, workinggroupsdb.ClearTicketStatusNotesParams{
			Subject: core.Subject, MachineID: core.MachineID, PlaceID: core.PlaceID,
		}); err != nil {
			return err
		}
		if _, err := q.DeleteWorkingGroupTicket(ctx, id); err != nil {
			return err
		}
		return writeTaskAudit(ctx, tx, p, "working_group_ticket.deleted", "working_group_ticket", id, requestID, nil)
	})
	return err
}

// DeleteTicketComment removes one comment of a ticket for good. Only working_groups.manage may.
func (s *Service) DeleteTicketComment(
	ctx context.Context,
	p authorization.Principal,
	id, commentID uuid.UUID,
	requestID *uuid.UUID,
) (TicketDetail, error) {
	return s.changeTicket(ctx, p, id, func(q *workinggroupsdb.Queries, tx pgx.Tx, _ workinggroupsdb.GetWorkingGroupTicketCoreRow) error {
		if !p.Has(authorization.WorkingGroupsManage) {
			return apperror.PermissionDenied
		}
		removed, err := q.DeleteWorkingGroupTicketComment(ctx, workinggroupsdb.DeleteWorkingGroupTicketCommentParams{ID: commentID, TicketID: &id})
		if err != nil {
			return err
		}
		if removed == 0 {
			return apperror.NotFound
		}
		return writeTaskAudit(ctx, tx, p, "working_group_comment.deleted", "working_group_comment", commentID, requestID, nil)
	})
}

// changeTicket runs one change of a ticket: read permission, ticket lookup (404), the group lock, the ticket read
// again under the lock, the change with its audit event, and the reloaded ticket for the caller.
func (s *Service) changeTicket(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	change func(q *workinggroupsdb.Queries, tx pgx.Tx, core workinggroupsdb.GetWorkingGroupTicketCoreRow) error,
) (result TicketDetail, err error) {
	if err := requireRead(p); err != nil {
		return TicketDetail{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		core, err := q.GetWorkingGroupTicketCore(ctx, id)
		if err != nil {
			return noRows(err)
		}
		group := core.GroupID
		if group != nil {
			if _, err := q.LockWorkingGroup(ctx, *group); err != nil {
				return noRows(err)
			}
		}
		if err := q.LockWorkingGroupTicket(ctx, id); err != nil {
			return err
		}
		core, err = q.GetWorkingGroupTicketCore(ctx, id)
		if err != nil {
			return noRows(err)
		}
		if !sameID(group, core.GroupID) {
			// The machine got a group between the two reads and the ticket went with it.
			return apperror.StaleWrite
		}
		if err := change(q, tx, core); err != nil {
			return err
		}
		result, err = loadTicketDetail(ctx, q, p, id)
		if apperror.IsCode(err, "not_found") {
			// Deleted by this very change.
			return nil
		}
		return err
	})
	return result, err
}

// ticketColumn is the column a planned ticket goes to: the given one, or the first of the group. Without a group there
// are no columns.
func ticketColumn(ctx context.Context, q *workinggroupsdb.Queries, groupID, columnID *uuid.UUID) (*uuid.UUID, error) {
	if groupID == nil {
		if columnID != nil {
			return nil, apperror.InvalidField("columnId")
		}
		return nil, nil
	}
	if columnID != nil {
		return columnID, requireColumn(ctx, q, *groupID, *columnID)
	}
	first, err := firstColumn(ctx, q, *groupID)
	return &first, err
}

func setTicketState(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	id uuid.UUID,
	status TicketStatus,
	assignee *uuid.UUID,
	due *time.Time,
	column *uuid.UUID,
) error {
	_, err := q.SetWorkingGroupTicketState(ctx, workinggroupsdb.SetWorkingGroupTicketStateParams{
		ID: id, Status: string(status), AssigneePersonID: assignee, DueOn: dateParam(due), ColumnID: column,
	})
	return err
}

func loadTicketDetail(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (TicketDetail, error) {
	rows, err := q.ListWorkingGroupTickets(ctx, workinggroupsdb.ListWorkingGroupTicketsParams{
		CallerPersonID: p.PersonID, CallerManage: p.Has(authorization.WorkingGroupsManage), CallerFinance: seesEveryGroupsMoney(p), ID: &id, RowLimit: 1,
	})
	if err != nil {
		return TicketDetail{}, err
	}
	if len(rows) == 0 {
		return TicketDetail{}, apperror.NotFound
	}
	ticket := ticketFromRow(rows[0])
	followers, err := q.ListWorkingGroupTicketFollowers(ctx, id)
	if err != nil {
		return TicketDetail{}, err
	}
	comments, err := q.ListWorkingGroupTicketComments(ctx, workinggroupsdb.ListWorkingGroupTicketCommentsParams{
		TicketID: &id, IncludeInternal: ticket.Inside,
	})
	if err != nil {
		return TicketDetail{}, err
	}
	detail := TicketDetail{Ticket: ticket, Followers: make([]Person, 0, len(followers)), Comments: make([]Comment, 0, len(comments))}
	for _, f := range followers {
		detail.Followers = append(detail.Followers, Person{ID: f.PersonID, DisplayName: f.DisplayName})
	}
	for _, c := range comments {
		detail.Comments = append(detail.Comments, Comment{
			ID: c.ID, Author: personRef(c.AuthorPersonID, c.AuthorName), Text: c.Text, Internal: c.Internal, CreatedAt: c.CreatedAt,
		})
	}
	return detail, nil
}

func ticketFromRow(row workinggroupsdb.ListWorkingGroupTicketsRow) Ticket {
	return Ticket{
		ID: row.ID, GroupID: row.GroupID, GroupName: row.GroupName, MachineID: row.MachineID, MachineName: row.MachineName,
		PlaceID: row.PlaceID, PlaceName: row.PlaceName,
		Kind: TicketKind(row.Kind), Subject: row.Subject, Body: row.Body, UseStatus: usagePtr(row.UseStatus),
		Status: TicketStatus(row.Status), Author: personRef(row.AuthorPersonID, row.AuthorName),
		Assignee: personRef(row.AssigneePersonID, row.AssigneeName), DueOn: dateValue(row.DueOn), ColumnID: row.ColumnID,
		FollowerCount: row.FollowerCount, IsFollowing: row.IsFollowing, IsMine: row.IsMine,
		CommentCount: row.CommentCount, Inside: row.Inside, Version: row.Version,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, ClosedAt: timeValue(row.ClosedAt),
		Link: taskLink(row.LinkKind, row.LinkID, row.LinkTitle, row.LinkStatus),
	}
}

func usagePtr(value *string) *Usage {
	if value == nil {
		return nil
	}
	usage := Usage(*value)
	return &usage
}

func validKind(kind TicketKind) bool {
	return kind == KindProblem || kind == KindRequest || kind == KindQuestion
}

func validStatus(status TicketStatus) bool {
	return status == StatusNew || status == StatusPlanned || status == StatusDone || status == StatusDeclined
}

func sameID(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func sameDate(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return dateParam(a) == dateParam(b)
}

// attachLatestComments fills LatestComments of the listed tickets and to-dos with one query for the whole list; it shows
// what the detail shows (internal ticket comments only to people inside the group).
func attachLatestComments(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	tickets []Ticket,
	todos []Todo,
) error {
	if len(tickets) == 0 && len(todos) == 0 {
		return nil
	}
	ticketIDs := make([]uuid.UUID, 0, len(tickets))
	for _, ticket := range tickets {
		ticketIDs = append(ticketIDs, ticket.ID)
	}
	todoIDs := make([]uuid.UUID, 0, len(todos))
	for _, todo := range todos {
		todoIDs = append(todoIDs, todo.ID)
	}
	rows, err := q.ListWorkingGroupLatestComments(ctx, workinggroupsdb.ListWorkingGroupLatestCommentsParams{
		TicketIds: ticketIDs, TodoIds: todoIDs, CallerManage: p.Has(authorization.WorkingGroupsManage), CallerPersonID: p.PersonID,
	})
	if err != nil {
		return err
	}
	byTicket := map[uuid.UUID][]Comment{}
	byTodo := map[uuid.UUID][]Comment{}
	for _, c := range rows {
		comment := Comment{
			ID: c.ID, Author: personRef(c.AuthorPersonID, c.AuthorName), Text: c.Text, Internal: c.Internal, CreatedAt: c.CreatedAt,
		}
		switch {
		case c.TicketID != nil:
			byTicket[*c.TicketID] = append(byTicket[*c.TicketID], comment)
		case c.TodoID != nil:
			byTodo[*c.TodoID] = append(byTodo[*c.TodoID], comment)
		}
	}
	for i := range tickets {
		tickets[i].LatestComments = append([]Comment{}, byTicket[tickets[i].ID]...)
	}
	for i := range todos {
		todos[i].LatestComments = append([]Comment{}, byTodo[todos[i].ID]...)
	}
	return nil
}
