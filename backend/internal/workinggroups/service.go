package workinggroups

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	MaxNameRunes        = 80
	MaxDescriptionRunes = 500
	MaxChatURLRunes     = 300
	MaxMachines         = 200
	maxSearchRunes      = 200
	personPageLimit     = 50
)

// Service owns working groups, their members, machines and places.
type Service struct {
	pool     *pgxpool.Pool
	location *time.Location
	files    *files.Service
	mailer   WiRefMailer
	// sending holds the forms that are being mailed right now.
	sending sync.Map
	// notifier tells ticket authors and followers about changes; nil sends nothing.
	notifier TicketNotifier
	// pdf renders the cost plan with the effective template.
	pdf PDFRenderer
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, location: time.UTC, pdf: pdftemplates.BuiltinRenderer{}}
}

// WithLocation sets the makerspace time zone that decides what "today" is for repeating to-dos. The default is UTC.
func (s *Service) WithLocation(location *time.Location) *Service {
	if location != nil {
		s.location = location
	}
	return s
}

// requireRead is the first check of every operation: nobody without working_groups.read sees or changes anything.
func requireRead(p authorization.Principal) error {
	if !p.Has(authorization.WorkingGroupsRead) {
		return apperror.PermissionDenied
	}
	return nil
}

func (s *Service) List(ctx context.Context, p authorization.Principal) ([]Summary, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	rows, err := workinggroupsdb.New(s.pool).ListWorkingGroups(ctx, p.PersonID)
	if err != nil {
		return nil, err
	}
	items := make([]Summary, 0, len(rows))
	for _, row := range rows {
		items = append(items, summaryFromRow(
			row.ID, row.Name, row.Description, row.LeadPersonID, row.LeadDisplayName,
			row.MemberCount, row.MachineCount, row.IsMember, row.IsLead,
		))
		withOpenCounts(&items[len(items)-1], row.OpenTicketCount, row.OpenTodoCount, p)
	}
	return items, nil
}

func (s *Service) Get(ctx context.Context, p authorization.Principal, id uuid.UUID) (Group, error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	return loadGroup(ctx, s.pool, p, id)
}

// Create makes a group. A lead is optional; when given, the lead is its first member.
func (s *Service) Create(
	ctx context.Context,
	p authorization.Principal,
	input CreateInput,
	requestID *uuid.UUID,
) (result Group, err error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	if !p.Has(authorization.WorkingGroupsManage) {
		return Group{}, apperror.PermissionDenied
	}
	name, err := validateName(input.Name)
	if err != nil {
		return Group{}, err
	}
	description, err := validateDescription(input.Description)
	if err != nil {
		return Group{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if input.LeadPersonID != nil {
			if err := requirePerson(ctx, q, *input.LeadPersonID); err != nil {
				return err
			}
		}
		id := ids.New()
		if err := q.CreateWorkingGroup(ctx, workinggroupsdb.CreateWorkingGroupParams{
			ID: id, Name: name, Description: description,
		}); err != nil {
			return uniqueConflict(err, "working_group_exists", "A working group with this name already exists")
		}
		if input.LeadPersonID != nil {
			if err := q.AddWorkingGroupMember(ctx, workinggroupsdb.AddWorkingGroupMemberParams{
				GroupID: id, PersonID: *input.LeadPersonID, IsLead: true, JoinedAt: time.Now().UTC(),
			}); err != nil {
				return err
			}
		}
		for position, name := range defaultColumns {
			if err := q.InsertWorkingGroupColumn(ctx, workinggroupsdb.InsertWorkingGroupColumnParams{
				ID: ids.New(), GroupID: id, Name: name, Position: int32(position),
			}); err != nil {
				return err
			}
		}
		fields := []string{"name", "description"}
		if input.LeadPersonID != nil {
			fields = append(fields, "leadPersonId")
		}
		if err := writeAudit(ctx, tx, p, "working_group.created", id, requestID, fields); err != nil {
			return err
		}
		result, err = loadGroup(ctx, tx, p, id)
		return err
	})
	return result, err
}

// Update changes name (manage only), description and chat link (manage or lead) under optimistic locking.
func (s *Service) Update(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input UpdateInput,
	requestID *uuid.UUID,
) (result Group, err error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		current, err := q.LockWorkingGroup(ctx, id)
		if err != nil {
			return noRows(err)
		}
		canManage := p.Has(authorization.WorkingGroupsManage)
		if input.Name != nil && !canManage {
			return apperror.PermissionDenied
		}
		if err := authorizeEdit(ctx, q, p, id); err != nil {
			return err
		}
		// Validation follows authorization so a caller without rights gets 403, never 422.
		if input.ExpectedVersion < 1 {
			return apperror.Invalid("expectedVersion must be positive")
		}
		var name, description *string
		if input.Name != nil {
			clean, err := validateName(*input.Name)
			if err != nil {
				return err
			}
			name = &clean
		}
		if input.Description != nil {
			clean, err := validateDescription(*input.Description)
			if err != nil {
				return err
			}
			description = &clean
		}
		chat := input.ChatURL
		if chat.Set && chat.Value != nil {
			clean, err := validateChatURL(*chat.Value)
			if err != nil {
				return err
			}
			chat.Value = clean
		}
		if current.Version != input.ExpectedVersion {
			return apperror.StaleWrite
		}
		var changed []string
		if name != nil && *name != current.Name {
			changed = append(changed, "name")
		}
		if description != nil && *description != current.Description {
			changed = append(changed, "description")
		}
		if chat.Set && !sameText(chat.Value, current.ChatUrl) {
			changed = append(changed, "chatUrl")
		}
		if len(changed) > 0 {
			if _, err := q.UpdateWorkingGroup(ctx, workinggroupsdb.UpdateWorkingGroupParams{
				Name: name, Description: description, SetChatUrl: chat.Set, ChatUrl: chat.Value,
				ID: id, ExpectedVersion: input.ExpectedVersion,
			}); err != nil {
				return uniqueConflict(err, "working_group_exists", "A working group with this name already exists")
			}
			if err := writeAudit(ctx, tx, p, "working_group.updated", id, requestID, changed); err != nil {
				return err
			}
		}
		result, err = loadGroup(ctx, tx, p, id)
		return err
	})
	return result, err
}

// Delete removes a group with its memberships, machine assignments and places.
func (s *Service) Delete(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	if err := requireRead(p); err != nil {
		return err
	}
	if !p.Has(authorization.WorkingGroupsManage) {
		return apperror.PermissionDenied
	}
	var stored []uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := q.LockWorkingGroup(ctx, id); err != nil {
			return noRows(err)
		}
		// Records of the budget are kept: only a finance manager deletes a group with records, and never one whose
		// records lie in a closed period.
		records, err := q.CountWorkingGroupFinanceRecords(ctx, id)
		if err != nil {
			return err
		}
		if records.InClosed > 0 || (records.Total > 0 && !isFinance(p)) {
			return apperror.Conflicting("working_group_has_finances", "The group has budget records and cannot be deleted")
		}
		// The purchases of the group go with it; so do their offers and receipts.
		fileIDs, err := q.ListWorkingGroupFileIDs(ctx, id)
		if err != nil {
			return err
		}
		stored = fileIDs
		if err := q.ClearGroupPlanAssignees(ctx, id); err != nil {
			return err
		}
		// What the group pays for others falls back to the shared budget.
		if err := q.ReleaseWorkingGroupBudgetFromProjects(ctx, id); err != nil {
			return err
		}
		if err := q.ReleaseWorkingGroupBudgetFromEvents(ctx, id); err != nil {
			return err
		}
		if _, err := q.DeleteWorkingGroup(ctx, id); err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "working_group.deleted", id, requestID, nil)
	})
	if err == nil {
		for i := range stored {
			s.discardFiles(&stored[i])
		}
	}
	return err
}

// AddMember adds a person to the group; a person already in it answers 409.
func (s *Service) AddMember(
	ctx context.Context,
	p authorization.Principal,
	groupID, personID uuid.UUID,
	requestID *uuid.UUID,
) (Group, error) {
	return s.mutate(ctx, p, groupID, false, func(q *workinggroupsdb.Queries, tx pgx.Tx) error {
		if err := requirePerson(ctx, q, personID); err != nil {
			return err
		}
		_, err := q.GetWorkingGroupMember(ctx, workinggroupsdb.GetWorkingGroupMemberParams{
			GroupID: groupID, PersonID: personID,
		})
		switch {
		case err == nil:
			return apperror.Conflicting("working_group_member_exists", "This person is already a member of the group")
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		if err := q.AddWorkingGroupMember(ctx, workinggroupsdb.AddWorkingGroupMemberParams{
			GroupID: groupID, PersonID: personID, JoinedAt: time.Now().UTC(),
		}); err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "working_group_member.added", groupID, requestID, []string{"memberPersonId"})
	})
}

// RemoveMember removes a person from the group. The lead cannot be removed; choose another lead first.
func (s *Service) RemoveMember(
	ctx context.Context,
	p authorization.Principal,
	groupID, personID uuid.UUID,
	requestID *uuid.UUID,
) (Group, error) {
	return s.mutate(ctx, p, groupID, false, func(q *workinggroupsdb.Queries, tx pgx.Tx) error {
		member, err := q.GetWorkingGroupMember(ctx, workinggroupsdb.GetWorkingGroupMemberParams{
			GroupID: groupID, PersonID: personID,
		})
		if err != nil {
			return noRows(err)
		}
		if member.IsLead {
			return apperror.Conflicting(
				"working_group_lead_required", "The lead cannot be removed; choose another lead first",
			)
		}
		if _, err := q.DeleteWorkingGroupMember(ctx, workinggroupsdb.DeleteWorkingGroupMemberParams{
			GroupID: groupID, PersonID: personID,
		}); err != nil {
			return err
		}
		// Tickets and to-dos assigned to the person go back to nobody.
		if err := q.ClearWorkingGroupTicketAssignments(ctx, workinggroupsdb.ClearWorkingGroupTicketAssignmentsParams{
			GroupID: &groupID, PersonID: &personID,
		}); err != nil {
			return err
		}
		if err := q.ClearWorkingGroupTodoAssignments(ctx, workinggroupsdb.ClearWorkingGroupTodoAssignmentsParams{
			GroupID: &groupID, PersonID: &personID,
		}); err != nil {
			return err
		}
		if err := q.ClearWorkingGroupPlanAssignments(ctx, workinggroupsdb.ClearWorkingGroupPlanAssignmentsParams{
			GroupID: groupID, PersonID: &personID,
		}); err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "working_group_member.removed", groupID, requestID, []string{"memberPersonId"})
	})
}

// SetLead makes a person the lead, adding them as a member if needed. The previous lead stays a normal member.
func (s *Service) SetLead(
	ctx context.Context,
	p authorization.Principal,
	groupID, personID uuid.UUID,
	requestID *uuid.UUID,
) (Group, error) {
	return s.mutate(ctx, p, groupID, true, func(q *workinggroupsdb.Queries, tx pgx.Tx) error {
		if err := requirePerson(ctx, q, personID); err != nil {
			return err
		}
		member, err := q.GetWorkingGroupMember(ctx, workinggroupsdb.GetWorkingGroupMemberParams{
			GroupID: groupID, PersonID: personID,
		})
		isMember := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if isMember && member.IsLead {
			return nil
		}
		if err := q.ClearWorkingGroupLead(ctx, groupID); err != nil {
			return err
		}
		if isMember {
			err = q.MarkWorkingGroupLead(ctx, workinggroupsdb.MarkWorkingGroupLeadParams{
				GroupID: groupID, PersonID: personID,
			})
		} else {
			err = q.AddWorkingGroupMember(ctx, workinggroupsdb.AddWorkingGroupMemberParams{
				GroupID: groupID, PersonID: personID, IsLead: true, JoinedAt: time.Now().UTC(),
			})
		}
		if err != nil {
			return err
		}
		return writeAudit(ctx, tx, p, "working_group_lead.changed", groupID, requestID, []string{"leadPersonId"})
	})
}

// AddPlace adds a free-text place. Only working_groups.manage may, like assigning a machine.
func (s *Service) AddPlace(
	ctx context.Context,
	p authorization.Principal,
	groupID uuid.UUID,
	input PlaceInput,
	requestID *uuid.UUID,
) (Group, error) {
	return s.mutate(ctx, p, groupID, true, func(q *workinggroupsdb.Queries, tx pgx.Tx) error {
		clean, err := validateName(input.Name)
		if err != nil {
			return err
		}
		if err := q.AddWorkingGroupPlace(ctx, workinggroupsdb.AddWorkingGroupPlaceParams{
			ID: ids.New(), GroupID: groupID, Name: clean, Icon: input.Icon,
		}); err != nil {
			return uniqueConflict(err, "working_group_place_exists", "The group already has a place with this name")
		}
		return writeAudit(ctx, tx, p, "working_group_place.added", groupID, requestID, []string{"places"})
	})
}

// UpdatePlace changes name, icon and group of a place; only working_groups.manage may. Status and history move to the new
// group, tickets stay with the group they were written to. The result is the group that looks after the place now.
func (s *Service) UpdatePlace(
	ctx context.Context,
	p authorization.Principal,
	groupID, placeID, newGroupID uuid.UUID,
	input PlaceInput,
	requestID *uuid.UUID,
) (result Group, err error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	if !p.Has(authorization.WorkingGroupsManage) {
		return Group{}, apperror.PermissionDenied
	}
	name, err := validateName(input.Name)
	if err != nil {
		return Group{}, err
	}
	groups := uniqueIDs([]uuid.UUID{groupID, newGroupID})
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if err := lockGroups(ctx, q, groups); err != nil {
			return err
		}
		changed, err := q.UpdateWorkingGroupPlace(ctx, workinggroupsdb.UpdateWorkingGroupPlaceParams{
			NewGroupID: newGroupID, Name: name, Icon: input.Icon, ID: placeID, GroupID: groupID,
		})
		if err != nil {
			return uniqueConflict(err, "working_group_place_exists", "The group already has a place with this name")
		}
		if changed == 0 {
			return apperror.NotFound
		}
		if newGroupID != groupID {
			if err := q.MovePlaceStatusHistory(ctx, workinggroupsdb.MovePlaceStatusHistoryParams{
				GroupID: &newGroupID, PlaceID: &placeID,
			}); err != nil {
				return err
			}
		}
		for _, id := range groups {
			if err := writeAudit(ctx, tx, p, "working_group_place.changed", id, requestID, []string{"places"}); err != nil {
				return err
			}
		}
		result, err = loadGroup(ctx, tx, p, newGroupID)
		return err
	})
	return result, err
}

// RemovePlace removes a place of the group. Only working_groups.manage may.
func (s *Service) RemovePlace(
	ctx context.Context,
	p authorization.Principal,
	groupID, placeID uuid.UUID,
	requestID *uuid.UUID,
) (Group, error) {
	return s.mutate(ctx, p, groupID, true, func(q *workinggroupsdb.Queries, tx pgx.Tx) error {
		removed, err := q.DeleteWorkingGroupPlace(ctx, workinggroupsdb.DeleteWorkingGroupPlaceParams{
			ID: placeID, GroupID: groupID,
		})
		if err != nil {
			return err
		}
		if removed == 0 {
			return apperror.NotFound
		}
		return writeAudit(ctx, tx, p, "working_group_place.removed", groupID, requestID, []string{"places"})
	})
}

// FindPeople lists minimal candidates for the member and lead pickers: the name and what tells two equal names apart.
func (s *Service) FindPeople(ctx context.Context, p authorization.Principal, search string) ([]PersonOption, error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	q := workinggroupsdb.New(s.pool)
	if err := requireManageOrLeadOfAny(ctx, q, p); err != nil {
		return nil, err
	}
	search = strings.TrimSpace(search)
	if utf8.RuneCountInString(search) > maxSearchRunes {
		return nil, apperror.Invalid("search is too long")
	}
	rows, err := q.FindWorkingGroupPeople(ctx, workinggroupsdb.FindWorkingGroupPeopleParams{
		Search: search, MatchEmailPart: p.Has(authorization.PeopleReadAll), PageLimit: personPageLimit,
	})
	if err != nil {
		return nil, err
	}
	personIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		personIDs = append(personIDs, row.ID)
	}
	details, err := identity.Search(ctx, s.pool, p, search, personIDs)
	if err != nil {
		return nil, err
	}
	items := make([]PersonOption, 0, len(rows))
	for _, row := range rows {
		items = append(items, PersonOption{ID: row.ID, DisplayName: row.DisplayName, Details: details[row.ID]})
	}
	return items, nil
}

// mutate runs one change of a group in a transaction: read permission, group lock (404), authorization (manage only
// or manage-or-lead), the change with its audit event, and the reloaded group for the caller.
func (s *Service) mutate(
	ctx context.Context,
	p authorization.Principal,
	groupID uuid.UUID,
	manageOnly bool,
	change func(q *workinggroupsdb.Queries, tx pgx.Tx) error,
) (result Group, err error) {
	if err := requireRead(p); err != nil {
		return Group{}, err
	}
	if manageOnly && !p.Has(authorization.WorkingGroupsManage) {
		return Group{}, apperror.PermissionDenied
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		if _, err := q.LockWorkingGroup(ctx, groupID); err != nil {
			return noRows(err)
		}
		if err := authorizeEdit(ctx, q, p, groupID); err != nil {
			return err
		}
		if err := change(q, tx); err != nil {
			return err
		}
		result, err = loadGroup(ctx, tx, p, groupID)
		return err
	})
	return result, err
}

// authorizeEdit allows working_groups.manage or the lead of this very group.
func authorizeEdit(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID uuid.UUID) error {
	if p.Has(authorization.WorkingGroupsManage) {
		return nil
	}
	lead, err := q.IsWorkingGroupLead(ctx, workinggroupsdb.IsWorkingGroupLeadParams{
		GroupID: groupID, PersonID: p.PersonID,
	})
	if err != nil {
		return err
	}
	if !lead {
		return apperror.PermissionDenied
	}
	return nil
}

// isManager tells whether the caller holds working_groups.manage. Management acts as the lead of every group: it may
// do in each group what the group's lead may, including the money side (purchases, projects, bookings, budget).
func isManager(p authorization.Principal) bool {
	return p.Has(authorization.WorkingGroupsManage)
}

// callerIsLead tells whether the caller leads the group or acts as its lead through working_groups.manage.
func callerIsLead(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID uuid.UUID) (bool, error) {
	if isManager(p) {
		return true, nil
	}
	return q.IsWorkingGroupLead(ctx, workinggroupsdb.IsWorkingGroupLeadParams{GroupID: groupID, PersonID: p.PersonID})
}

// callerIsMember tells whether the caller is a member of the group or acts as its lead through working_groups.manage.
func callerIsMember(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID uuid.UUID) (bool, error) {
	if isManager(p) {
		return true, nil
	}
	return q.IsWorkingGroupMember(ctx, workinggroupsdb.IsWorkingGroupMemberParams{GroupID: groupID, PersonID: p.PersonID})
}

// seesEveryGroupsMoney: finance managers and management see the purchases, projects, bookings and budget figures of
// every group; everybody else only those of their own groups.
func seesEveryGroupsMoney(p authorization.Principal) bool {
	return isFinance(p) || isManager(p)
}

func requireManageOrLeadOfAny(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal) error {
	if p.Has(authorization.WorkingGroupsManage) {
		return nil
	}
	lead, err := q.LeadsAnyWorkingGroup(ctx, p.PersonID)
	if err != nil {
		return err
	}
	if !lead {
		return apperror.PermissionDenied
	}
	return nil
}

func requirePerson(ctx context.Context, q *workinggroupsdb.Queries, personID uuid.UUID) error {
	exists, err := q.PersonExists(ctx, personID)
	if err != nil {
		return err
	}
	if exists {
		// Guests (the Visitor membership role) are never working group members.
		visitor, err := q.IsVisitorPerson(ctx, personID)
		if err != nil {
			return err
		}
		if visitor {
			return withDetail(
				apperror.New(http.StatusUnprocessableEntity, "person_not_eligible", "This person cannot join a working group"),
				"personId", personID,
			)
		}
	}
	if !exists {
		return withDetail(
			apperror.New(http.StatusUnprocessableEntity, "person_not_found", "The person does not exist"),
			"personId", personID,
		)
	}
	return nil
}

// loadGroup reads a group as the caller may see it: the chat link only for members and managers.
func loadGroup(ctx context.Context, db workinggroupsdb.DBTX, p authorization.Principal, id uuid.UUID) (Group, error) {
	q := workinggroupsdb.New(db)
	row, err := q.GetWorkingGroup(ctx, workinggroupsdb.GetWorkingGroupParams{CallerPersonID: p.PersonID, ID: id})
	if err != nil {
		return Group{}, noRows(err)
	}
	members, err := q.ListWorkingGroupMembers(ctx, id)
	if err != nil {
		return Group{}, err
	}
	memberIDs := make([]uuid.UUID, 0, len(members))
	for _, m := range members {
		memberIDs = append(memberIDs, m.PersonID)
	}
	details, err := identity.Describe(ctx, db, p, memberIDs)
	if err != nil {
		return Group{}, err
	}
	machines, err := q.ListWorkingGroupMachines(ctx, id)
	if err != nil {
		return Group{}, err
	}
	places, err := q.ListWorkingGroupPlaces(ctx, id)
	if err != nil {
		return Group{}, err
	}
	columns, err := q.ListWorkingGroupColumns(ctx, id)
	if err != nil {
		return Group{}, err
	}
	canManage := p.Has(authorization.WorkingGroupsManage)
	group := Group{
		Summary: summaryFromRow(
			row.ID, row.Name, row.Description, row.LeadPersonID, row.LeadDisplayName,
			row.MemberCount, row.MachineCount, row.IsMember, row.IsLead,
		),
		Version:   row.Version,
		Members:   make([]Member, 0, len(members)),
		Machines:  make([]Machine, 0, len(machines)),
		Places:    make([]Place, 0, len(places)),
		Columns:   make([]Column, 0, len(columns)),
		CanEdit:   canManage || (row.IsLead && !p.RoomAccessWithdrawn),
		CanManage: canManage,
	}
	withOpenCounts(&group.Summary, row.OpenTicketCount, row.OpenTodoCount, p)
	if row.IsMember || canManage {
		group.ChatURL = row.ChatUrl
	}
	for _, m := range members {
		group.Members = append(group.Members, Member{
			PersonID: m.PersonID, DisplayName: m.DisplayName, IsLead: m.IsLead, JoinedAt: m.JoinedAt,
			Details: details[m.PersonID],
		})
	}
	for _, m := range machines {
		group.Machines = append(group.Machines, Machine{
			ID: m.ID, Name: m.Name,
			ItemState: itemState(m.Status, m.StatusNote, m.StatusUntil, m.StatusChangedAt, m.ChangedByPersonID, m.ChangedByDisplayName),
		})
	}
	for _, place := range places {
		group.Places = append(group.Places, Place{
			ID: place.ID, Name: place.Name, Icon: place.Icon,
			ItemState: itemState(place.Status, place.StatusNote, place.StatusUntil, place.StatusChangedAt, place.ChangedByPersonID, place.ChangedByDisplayName),
		})
	}
	for _, column := range columns {
		group.Columns = append(group.Columns, Column{ID: column.ID, Name: column.Name})
	}
	return group, nil
}

// withOpenCounts adds the open ticket count for every reader and the open to-do count for people inside the group.
func withOpenCounts(summary *Summary, tickets, todos int64, p authorization.Principal) {
	summary.OpenTicketCount = tickets
	if summary.IsMember || p.Has(authorization.WorkingGroupsManage) {
		summary.OpenTodoCount = &todos
	}
}

func itemState(
	status string,
	note *string,
	until pgtype.Date,
	changedAt pgtype.Timestamptz,
	changedBy *uuid.UUID,
	changedByName string,
) ItemState {
	return ItemState{
		Usage: Usage(status), Note: note, Until: dateValue(until), ChangedAt: timeValue(changedAt),
		ChangedBy: personRef(changedBy, changedByName),
	}
}

func summaryFromRow(
	id uuid.UUID,
	name, description string,
	leadID *uuid.UUID,
	leadName string,
	memberCount, machineCount int64,
	isMember, isLead bool,
) Summary {
	summary := Summary{
		ID: id, Name: name, Description: description, MemberCount: memberCount, MachineCount: machineCount,
		IsMember: isMember, IsLead: isLead,
	}
	if leadID != nil {
		summary.Lead = &Person{ID: *leadID, DisplayName: leadName}
	}
	return summary
}

// validateName trims a group or place name and checks its length.
func validateName(value string) (string, error) {
	clean := strings.TrimSpace(value)
	if clean == "" || utf8.RuneCountInString(clean) > MaxNameRunes {
		return "", apperror.InvalidField("name")
	}
	return clean, nil
}

func validateDescription(value string) (string, error) {
	clean := strings.TrimSpace(value)
	if utf8.RuneCountInString(clean) > MaxDescriptionRunes {
		return "", apperror.InvalidField("description")
	}
	return clean, nil
}

// validateChatURL accepts an absolute https URL with a host; a blank value clears the link.
func validateChatURL(value string) (*string, error) {
	clean := strings.TrimSpace(value)
	if clean == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(clean) > MaxChatURLRunes || strings.IndexFunc(clean, unicode.IsSpace) >= 0 {
		return nil, apperror.InvalidField("chatUrl")
	}
	parsed, err := url.Parse(clean)
	if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" || !strings.HasPrefix(clean, "https://") {
		return nil, apperror.InvalidField("chatUrl")
	}
	return &clean, nil
}

func sameText(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func withDetail(err *apperror.Error, key string, id uuid.UUID) *apperror.Error {
	err.Details[key] = id.String()
	return err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func uniqueConflict(err error, code, message string) error {
	if isUniqueViolation(err) {
		return apperror.Conflicting(code, message)
	}
	return err
}

func noRows(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	return err
}

// writeAudit records a change by group id and changed field names; names of people, places and the chat link are
// never written.
func writeAudit(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	action string,
	groupID uuid.UUID,
	requestID *uuid.UUID,
	fields []string,
) error {
	account := p.AccountID
	return audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &account,
		Action:         action,
		ResourceType:   "working_group",
		ResourceID:     &groupID,
		RequestID:      requestID,
		ChangedFields:  fields,
	})
}

func isForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503"
}
