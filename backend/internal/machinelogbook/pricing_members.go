package machinelogbook

import (
	"context"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
)

// PricingMembers is who pays as which pricing group. A nil group means the normal prices of the default group.
type PricingMembers struct {
	Roles         []RolePricingGroup
	Kinds         []OrganizationKindPricingGroup
	Organizations []OrganizationPricingException
}

type RolePricingGroup struct {
	RoleID         uuid.UUID
	RoleName       string
	PricingGroupID *uuid.UUID
}

type OrganizationKindPricingGroup struct {
	Kind           OrganizationKind
	PricingGroupID *uuid.UUID
}

// OrganizationPricingException is an organization entered by name: it does not pay what its kind pays.
type OrganizationPricingException struct {
	OrganizationID uuid.UUID
	Name           string
	Kind           OrganizationKind
	PricingGroupID uuid.UUID
	Version        int64
}

// PricingMemberInput moves one role or one kind of organization into a group; exactly one of RoleID and Kind is set.
type PricingMemberInput struct {
	RoleID         *uuid.UUID
	Kind           *OrganizationKind
	PricingGroupID *uuid.UUID
}

var organizationKinds = []OrganizationKind{
	OrganizationCompany, OrganizationInstitute, OrganizationAssociation, OrganizationOther,
}

func (s *Service) ListPricingMembers(ctx context.Context, p authorization.Principal) (PricingMembers, error) {
	if err := require(p, authorization.PricingRead); err != nil {
		return PricingMembers{}, err
	}
	return listPricingMembers(ctx, machinelogbookdb.New(s.pool))
}

func listPricingMembers(ctx context.Context, q *machinelogbookdb.Queries) (PricingMembers, error) {
	roles, err := q.ListRolePricingGroups(ctx)
	if err != nil {
		return PricingMembers{}, err
	}
	kinds, err := q.ListOrganizationKindPricingGroups(ctx)
	if err != nil {
		return PricingMembers{}, err
	}
	organizations, err := q.ListOrganizationPricingExceptions(ctx)
	if err != nil {
		return PricingMembers{}, err
	}
	members := PricingMembers{
		Roles:         make([]RolePricingGroup, 0, len(roles)),
		Kinds:         make([]OrganizationKindPricingGroup, 0, len(organizationKinds)),
		Organizations: make([]OrganizationPricingException, 0, len(organizations)),
	}
	for _, row := range roles {
		members.Roles = append(members.Roles, RolePricingGroup(row))
	}
	for _, kind := range organizationKinds {
		item := OrganizationKindPricingGroup{Kind: kind}
		for _, row := range kinds {
			if row.OrganizationKind == string(kind) {
				item.PricingGroupID = &row.PricingGroupID
			}
		}
		members.Kinds = append(members.Kinds, item)
	}
	for _, row := range organizations {
		members.Organizations = append(members.Organizations, OrganizationPricingException{
			OrganizationID: row.OrganizationID, Name: row.OrganizationName, Kind: OrganizationKind(row.OrganizationKind),
			PricingGroupID: row.PricingGroupID, Version: row.Version,
		})
	}
	return members, nil
}

// SetPricingMember moves a role or a kind of organization into a pricing group, or back to the normal prices.
func (s *Service) SetPricingMember(
	ctx context.Context,
	p authorization.Principal,
	input PricingMemberInput,
	requestID *uuid.UUID,
) (PricingMembers, error) {
	if err := require(p, authorization.PricingManage); err != nil {
		return PricingMembers{}, err
	}
	var members PricingMembers
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) (err error) {
		if err = s.SetPricingMemberTx(ctx, tx, p, input, requestID); err != nil {
			return err
		}
		members, err = listPricingMembers(ctx, machinelogbookdb.New(tx))
		return err
	})
	return members, err
}

// SetPricingMemberTx is SetPricingMember inside the caller's transaction; the configuration import uses it.
func (s *Service) SetPricingMemberTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	input PricingMemberInput,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.PricingManage); err != nil {
		return err
	}
	if (input.RoleID == nil) == (input.Kind == nil) {
		return apperror.Invalid("either a role or an organization kind is required")
	}
	if input.Kind != nil && !slices.Contains(organizationKinds, *input.Kind) {
		return apperror.Invalid("invalid organization kind")
	}
	q := machinelogbookdb.New(tx)
	if err := q.LockPricingMembers(ctx); err != nil {
		return err
	}
	group := input.PricingGroupID
	if group != nil {
		row, err := q.GetPricingGroup(ctx, *group)
		if err != nil {
			return noRows(err)
		}
		if !row.Active {
			return apperror.Conflicting("pricing_group_inactive", "Pricing group is inactive")
		}
		if row.IsDefault {
			// Whoever is in no other group pays the normal prices, so there is nothing to store.
			group = nil
		}
	}
	event := audit.Event{
		ActorAccountID: accountPointer(p),
		Action:         "pricing.member_updated",
		ResourceType:   "pricing_member",
		RequestID:      requestID,
		ChangedFields:  []string{"pricingGroupId"},
	}
	actor := p.AccountID
	if input.RoleID != nil {
		ok, err := q.RoleExists(ctx, *input.RoleID)
		if err != nil {
			return err
		}
		if !ok {
			return apperror.NotFound
		}
		if group == nil {
			err = q.DeleteRolePricingGroup(ctx, *input.RoleID)
		} else {
			err = q.UpsertRolePricingGroup(ctx, machinelogbookdb.UpsertRolePricingGroupParams{
				RoleID: *input.RoleID, PricingGroupID: *group, UpdatedByAccountID: &actor,
			})
		}
		if err != nil {
			return databaseError(err)
		}
		event.ResourceID = input.RoleID
		return audit.Write(ctx, tx, event)
	}
	var err error
	if group == nil {
		err = q.DeleteOrganizationKindPricingGroup(ctx, string(*input.Kind))
	} else {
		err = q.UpsertOrganizationKindPricingGroup(ctx, machinelogbookdb.UpsertOrganizationKindPricingGroupParams{
			OrganizationKind: string(*input.Kind), PricingGroupID: *group, UpdatedByAccountID: &actor,
		})
	}
	if err != nil {
		return databaseError(err)
	}
	event.Metadata = map[string]any{"organizationKind": string(*input.Kind)}
	return audit.Write(ctx, tx, event)
}

// OrderPricingGroups sets the order in which the groups are checked. The list names every group but the default one,
// which always comes last.
func (s *Service) OrderPricingGroups(
	ctx context.Context,
	p authorization.Principal,
	order []uuid.UUID,
	requestID *uuid.UUID,
) ([]PricingGroup, error) {
	if err := require(p, authorization.PricingManage); err != nil {
		return nil, err
	}
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		return s.OrderPricingGroupsTx(ctx, tx, p, order, requestID)
	})
	if err != nil {
		return nil, err
	}
	return s.listPricingGroups(ctx)
}

// OrderPricingGroupsTx is OrderPricingGroups inside the caller's transaction; the configuration import uses it.
func (s *Service) OrderPricingGroupsTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	order []uuid.UUID,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.PricingManage); err != nil {
		return err
	}
	q := machinelogbookdb.New(tx)
	if err := q.LockPricingMembers(ctx); err != nil {
		return err
	}
	groups, err := q.ListPricingGroups(ctx)
	if err != nil {
		return err
	}
	known := map[uuid.UUID]bool{}
	for _, group := range groups {
		if !group.IsDefault {
			known[group.ID] = true
		}
	}
	if len(order) != len(known) {
		return apperror.Conflicting("pricing_groups_changed", "The order must name every group except the default one")
	}
	for i, id := range order {
		if !known[id] {
			return apperror.Conflicting("pricing_groups_changed", "The order must name every group except the default one once")
		}
		delete(known, id)
		if err = q.SetPricingGroupPosition(ctx, machinelogbookdb.SetPricingGroupPositionParams{
			ID: id, Position: int32(i + 1), //nolint:gosec // bounded by the number of groups
		}); err != nil {
			return err
		}
	}
	return audit.Write(ctx, tx, audit.Event{
		ActorAccountID: accountPointer(p),
		Action:         "pricing_group.reordered",
		ResourceType:   "pricing_group",
		RequestID:      requestID,
		ChangedFields:  []string{"position"},
	})
}

// DeletePricingGroup removes a group with its rates. Whoever was in it pays the normal prices; what already has a price
// keeps it, because pricing snapshots hold copies.
func (s *Service) DeletePricingGroup(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) error {
	if err := require(p, authorization.PricingManage); err != nil {
		return err
	}
	if expected < 1 {
		return apperror.Invalid("expectedVersion must be positive")
	}
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := machinelogbookdb.New(tx)
		if err := q.LockPricingMembers(ctx); err != nil {
			return err
		}
		group, err := q.GetPricingGroupForUpdate(ctx, id)
		if err != nil {
			return noRows(err)
		}
		if group.Version != expected {
			return apperror.StaleWrite
		}
		if group.IsDefault {
			return apperror.Conflicting("pricing_group_default", "The default pricing group holds the normal prices")
		}
		if err = q.ClearPricingGroupMembers(ctx, id); err != nil {
			return err
		}
		rows, err := q.DeletePricingGroup(ctx, machinelogbookdb.DeletePricingGroupParams{ID: id, ExpectedVersion: expected})
		if err != nil {
			return databaseError(err)
		}
		if rows == 0 {
			return apperror.StaleWrite
		}
		return writeAudit(ctx, tx, p, "pricing_group.deleted", "pricing_group", id, requestID, []string{"name", "rules", "members"})
	})
}
