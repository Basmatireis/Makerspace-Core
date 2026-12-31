package workinggroups

import (
	"context"
	"errors"
	"io"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

const (
	MaxPurchaseItemRunes   = 160
	MaxPurchaseLinkRunes   = 300
	MaxDeclineReasonRunes  = 500
	MaxPurchasesPerRequest = 50
	MaxPurchaseQuantity    = 100000
	MaxPurchaseListRows    = 500
)

// purchaseAccess is what the caller is to one purchase.
type purchaseAccess struct {
	finance, member, lead, requester bool
}

// purchaseState is the part of a purchase that decides what can be done with it.
type purchaseState struct {
	status, how string
	estimated   decimal.Decimal
	closed      bool
	// planLocked: a planned purchase of a project that was handed in; only finance managers change it then.
	planLocked bool
	// projectOver: its project was declined, stopped or completed, so nothing more can be asked for.
	projectOver bool
	hasInvoice  bool
}

func projectOver(status string) bool {
	return status == ProjectDeclined || status == ProjectStopped || status == ProjectCompleted
}

func planLocked(status, projectStatus string) bool {
	return status == PurchasePlanned && projectStatus != ProjectDraft && projectStatus != ProjectReturned
}

func flagsFor(st purchaseState, a purchaseAccess, threshold decimal.Decimal) (bool, PurchaseFlags) {
	open := !st.closed
	needs := st.estimated.GreaterThanOrEqual(threshold)
	return needs, PurchaseFlags{
		CanApprove:       open && a.finance && st.status == PurchaseWanted && !needs,
		CanDecline:       open && a.finance && st.status == PurchaseWanted,
		CanHandInReceipt: open && st.handInBy(a),
		CanMarkArrived:   open && st.how == HowCentral && st.status == PurchaseOrdered && (a.member || a.finance),
		CanMarkRefunded:  open && a.finance && st.how == HowSelf && st.status == PurchaseBought && !st.hasInvoice,
		CanDelete:        open && st.deletableBy(a),
		CanEdit:          open && st.editableBy(a),
	}
}

func purchaseFromRow(row workinggroupsdb.ListWorkingGroupPurchasesRow, p authorization.Principal, threshold decimal.Decimal) Purchase {
	if row.ProjectRunning {
		// A project that runs is what the project threshold asks for.
		threshold = decimal.NewFromInt(maxMoney).Add(decimal.NewFromInt(1))
	}
	requester := isCaller(p, row.RequesterPersonID)
	// Without a group whoever runs the project leads it.
	runs := row.GroupID == nil && isCaller(p, row.ProjectRequesterPersonID)
	needs, flags := flagsFor(
		purchaseState{
			status: row.Status, how: row.How, estimated: dbMoney(row.EstimatedTotal), closed: row.PeriodClosed,
			planLocked: planLocked(row.Status, row.ProjectStatus), projectOver: projectOver(row.ProjectStatus), hasInvoice: row.InvoiceID != nil,
		},
		purchaseAccess{
			finance: isFinance(p), member: row.CallerIsMember || isManager(p) || runs, lead: row.CallerIsLead || isManager(p) || runs, requester: requester,
		},
		threshold,
	)
	if p.RoomAccessWithdrawn {
		flags = PurchaseFlags{}
	}
	result := Purchase{
		ID: row.ID, GroupID: row.GroupID, GroupName: row.GroupName, PeriodID: row.PeriodID, PeriodName: row.PeriodName,
		PeriodClosed: row.PeriodClosed, Item: row.Item, Link: row.Link, Quantity: row.Quantity,
		UnitPrice: moneyText(dbMoney(row.UnitPrice)), EstimatedTotal: moneyText(dbMoney(row.EstimatedTotal)),
		How: row.How, Status: row.Status, DeclineReason: row.DeclineReason,
		Requester: personRef(row.RequesterPersonID, row.RequesterDisplayName),
		// A purchase that already belongs to a project does not need one any more.
		NeedsProject: needs && row.ProjectID == nil, HasAttachment: row.HasAttachment, HasReceipt: row.HasReceipt, OrderID: row.OrderID,
		CreatedAt: row.CreatedAt, ApprovedAt: timeValue(row.ApprovedAt), DeclinedAt: timeValue(row.DeclinedAt),
		OrderedAt: timeValue(row.OrderedAt), ReceivedAt: timeValue(row.ReceivedAt), BoughtAt: timeValue(row.BoughtAt),
		RefundedAt: timeValue(row.RefundedAt), ProjectID: row.ProjectID, ProjectTitle: row.ProjectTitle, ProjectItemID: row.ProjectItemID,
		PurchaseFlags: flags, Version: row.Version,
	}
	if row.ReceiptAmount != "" {
		actual := moneyText(dbMoney(row.ReceiptAmount))
		result.ActualTotal = &actual
	}
	return result
}

func (s *Service) queryPurchases(
	ctx context.Context,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	filter PurchaseFilter,
	id *uuid.UUID,
	limit int32,
) ([]Purchase, error) {
	rules, err := q.GetWorkingGroupFinanceRules(ctx)
	if err != nil {
		return nil, err
	}
	threshold := dbMoney(rules.ProjectThreshold)
	rows, err := q.ListWorkingGroupPurchases(ctx, workinggroupsdb.ListWorkingGroupPurchasesParams{
		CallerFinance: seesEveryGroupsMoney(p), CallerPersonID: p.PersonID, PurchaseID: id, GroupID: filter.GroupID,
		PeriodID: filter.PeriodID, Status: filter.Status, RowLimit: limit,
	})
	if err != nil {
		return nil, err
	}
	items := make([]Purchase, 0, len(rows))
	var formIDs []uuid.UUID
	for _, row := range rows {
		items = append(items, purchaseFromRow(row, p, threshold))
		if row.FormID != nil {
			formIDs = append(formIDs, *row.FormID)
		}
	}
	forms, err := queryForms(ctx, q, p, formIDs, nil)
	if err != nil {
		return nil, err
	}
	for i, row := range rows {
		if row.FormID != nil {
			items[i].Form = findForm(forms, *row.FormID)
		}
	}
	if err := attachPurchaseTasks(ctx, q, p, items); err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) loadPurchase(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, id uuid.UUID) (Purchase, error) {
	items, err := s.queryPurchases(ctx, q, p, PurchaseFilter{}, &id, 1)
	if err != nil {
		return Purchase{}, err
	}
	if len(items) == 0 {
		return Purchase{}, apperror.NotFound
	}
	return items[0], nil
}

func validPurchaseStatus(value string) bool {
	switch value {
	case PurchasePlanned, PurchaseWanted, PurchaseReturned, PurchaseApproved, PurchaseDeclined,
		PurchaseOrdered, PurchaseReceived, PurchaseBought, PurchaseRefunded:
		return true
	}
	return false
}

// ListPurchases lists the purchases the caller may see, newest first; truncated tells when more matched.
func (s *Service) ListPurchases(ctx context.Context, p authorization.Principal, filter PurchaseFilter) ([]Purchase, bool, error) {
	if err := requireRead(p); err != nil {
		return nil, false, err
	}
	if filter.Status != nil && !validPurchaseStatus(*filter.Status) {
		return nil, false, apperror.InvalidField("status")
	}
	items, err := s.queryPurchases(ctx, workinggroupsdb.New(s.pool), p, filter, nil, MaxPurchaseListRows+1)
	if err != nil {
		return nil, false, err
	}
	truncated := len(items) > MaxPurchaseListRows
	if truncated {
		items = items[:MaxPurchaseListRows]
	}
	return items, truncated, nil
}

// GetPurchase returns one purchase; for people who may not see it, it does not exist.
func (s *Service) GetPurchase(ctx context.Context, p authorization.Principal, id uuid.UUID) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.loadPurchase(ctx, workinggroupsdb.New(s.pool), p, id)
}

func validatePurchaseItem(in PurchaseItemInput) (string, *string, decimal.Decimal, error) {
	item, err := validateShortText(in.Item, "item", MaxPurchaseItemRunes)
	if err == nil {
		err = noControl(item, "item")
	}
	if err != nil {
		return "", nil, decimal.Zero, err
	}
	link, err := validateLink(in.Link)
	if err != nil {
		return "", nil, decimal.Zero, err
	}
	if in.Quantity < 1 || in.Quantity > MaxPurchaseQuantity {
		return "", nil, decimal.Zero, apperror.InvalidField("quantity")
	}
	price, err := parseMoney(in.UnitPrice, "unitPrice")
	if err != nil {
		return "", nil, decimal.Zero, err
	}
	return item, link, price, nil
}

func validHow(how string) error {
	switch how {
	case HowSelf, HowDirect, HowCentral:
		return nil
	}
	return apperror.InvalidField("how")
}

func (s *Service) currentPeriod(ctx context.Context, q *workinggroupsdb.Queries) (uuid.UUID, error) {
	today := s.today()
	id, err := q.CurrentWorkingGroupBudgetPeriod(ctx, dateParam(&today))
	if errors.Is(noRows(err), apperror.NotFound) {
		return id, errNoPeriod
	}
	return id, err
}

// CreatePurchases adds purchases to the open period that contains today. Only members of the group and management may;
// a finance manager who is neither is refused (403), anybody else does not see the group (404). In a running project
// everything that fits into its plan is approved at once: the project was approved.
func (s *Service) CreatePurchases(
	ctx context.Context,
	p authorization.Principal,
	input CreatePurchasesInput,
	requestID *uuid.UUID,
) (result []Purchase, err error) {
	if err := requireRead(p); err != nil {
		return nil, err
	}
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := workinggroupsdb.New(tx)
		groupID, project, err := lockForNewPurchases(ctx, tx, q, p, input)
		if err != nil {
			return err
		}
		if err := validHow(input.How); err != nil {
			return err
		}
		if len(input.Items) == 0 || len(input.Items) > MaxPurchasesPerRequest {
			return apperror.InvalidField("items")
		}
		type clean struct {
			item  string
			link  *string
			price decimal.Decimal
			qty   int
		}
		cleaned := make([]clean, 0, len(input.Items))
		sum := decimal.Zero
		for _, in := range input.Items {
			item, link, price, err := validatePurchaseItem(in)
			if err != nil {
				return err
			}
			cleaned = append(cleaned, clean{item, link, price, in.Quantity})
			sum = sum.Add(price.Mul(decimal.NewFromInt(int64(in.Quantity))))
		}
		// The threshold counts for the sum of a request. A single item that reaches it may be turned into a project later.
		if project == nil && len(cleaned) > 1 {
			rules, err := q.GetWorkingGroupFinanceRules(ctx)
			if err != nil {
				return err
			}
			if sum.GreaterThanOrEqual(dbMoney(rules.ProjectThreshold)) {
				return apperror.Conflicting("purchase_needs_project", "Together these purchases need a project request")
			}
		}
		periodID, err := s.currentPeriod(ctx, q)
		if err != nil {
			return err
		}
		created := make([]uuid.UUID, 0, len(cleaned))
		requester := p.PersonID
		free := decimal.Zero
		if project != nil {
			free = project.free()
		}
		for _, c := range cleaned {
			id := ids.New()
			total := c.price.Mul(decimal.NewFromInt(int64(c.qty)))
			fields := []string{"groupId", "item", "link", "quantity", "unitPrice", "how"}
			params := workinggroupsdb.CreateWorkingGroupPurchaseParams{
				ID: id, GroupID: groupID, PeriodID: periodID, Item: c.item, Link: c.link, Quantity: int32(c.qty),
				UnitPrice: moneyText(c.price), How: input.How, RequesterPersonID: &requester,
			}
			switch {
			case project == nil:
				err = q.CreateWorkingGroupPurchase(ctx, params)
			case project.status() == ProjectRunning:
				fields = append(fields, "projectId", "projectItemId")
				if err = q.CreateWorkingGroupPurchase(ctx, params); err != nil {
					return err
				}
				if err = q.LinkWorkingGroupRunningPurchase(ctx, workinggroupsdb.LinkWorkingGroupRunningPurchaseParams{
					ID: id, ProjectID: input.ProjectID, ProjectItemID: input.ProjectItemID,
				}); err != nil {
					return err
				}
				if total.LessThanOrEqual(free) {
					free = free.Sub(total)
					fields = append(fields, "status")
					err = q.ApproveWorkingGroupPurchase(ctx, id)
				}
			default:
				fields = append(fields, "projectId", "projectItemId")
				itemID := input.ProjectItemID
				if itemID == nil {
					// A purchase planned without a cost plan line brings its own line, so the plan is never empty
					// while purchases are planned.
					if itemID, err = addPlanItemForPurchase(ctx, tx, q, p, *input.ProjectID, c.item, int32(c.qty), total, c.link, requestID); err != nil {
						return err
					}
				}
				err = q.CreateWorkingGroupPlannedPurchase(ctx, workinggroupsdb.CreateWorkingGroupPlannedPurchaseParams{
					ID: params.ID, GroupID: params.GroupID, PeriodID: params.PeriodID, Item: params.Item, Link: params.Link,
					Quantity: params.Quantity, UnitPrice: params.UnitPrice, How: params.How, RequesterPersonID: params.RequesterPersonID,
					ProjectID: input.ProjectID, ProjectItemID: itemID,
				})
			}
			if err != nil {
				return err
			}
			if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.created", "working_group_purchase", id, requestID, fields); err != nil {
				return err
			}
			created = append(created, id)
		}
		result = make([]Purchase, 0, len(created))
		for _, id := range created {
			purchase, err := s.loadPurchase(ctx, q, p, id)
			if err != nil {
				return err
			}
			result = append(result, purchase)
		}
		return nil
	})
	return result, err
}

// lockForNewPurchases locks the group and the project new purchases go to and checks that the caller may add them.
// Membership is decided under the group lock so a member removed meanwhile cannot still ask.
func lockForNewPurchases(
	ctx context.Context,
	tx pgx.Tx,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	input CreatePurchasesInput,
) (*uuid.UUID, *projectCtx, error) {
	if input.ProjectID == nil {
		if input.ProjectItemID != nil {
			return nil, nil, apperror.InvalidField("projectItemId")
		}
		if input.GroupID == nil {
			return nil, nil, apperror.InvalidField("groupId")
		}
		if _, err := q.LockWorkingGroup(ctx, *input.GroupID); err != nil {
			return nil, nil, noRows(err)
		}
		member, err := callerIsMember(ctx, q, p, *input.GroupID)
		if err != nil {
			return nil, nil, err
		}
		if !member {
			if isFinance(p) {
				return nil, nil, apperror.PermissionDenied
			}
			return nil, nil, apperror.NotFound
		}
		return input.GroupID, nil, nil
	}
	project, err := lockProject(ctx, tx, p, *input.ProjectID)
	if err != nil {
		return nil, nil, err
	}
	if input.GroupID != nil && (project.core.GroupID == nil || *project.core.GroupID != *input.GroupID) {
		return nil, nil, apperror.InvalidField("projectId")
	}
	if !project.member && !project.requester {
		return nil, nil, apperror.PermissionDenied
	}
	if input.ProjectItemID != nil {
		owner, err := q.GetWorkingGroupProjectItemProject(ctx, *input.ProjectItemID)
		if err != nil || owner != *input.ProjectID {
			return nil, nil, apperror.InvalidField("projectItemId")
		}
	}
	switch project.status() {
	case ProjectDraft, ProjectReturned:
		// Planned purchases belong to the plan: only the lead or the requester add them.
		if !project.lead && !project.requester {
			return nil, nil, apperror.PermissionDenied
		}
	case ProjectRunning:
	default:
		return nil, nil, projectStateConflict()
	}
	return project.core.GroupID, project, nil
}

// addPlanItemForPurchase adds a cost plan line for a purchase of the project: its text, estimated total and link.
func addPlanItemForPurchase(
	ctx context.Context,
	tx pgx.Tx,
	q *workinggroupsdb.Queries,
	p authorization.Principal,
	projectID uuid.UUID,
	text string,
	quantity int32,
	amount decimal.Decimal,
	link *string,
	requestID *uuid.UUID,
) (*uuid.UUID, error) {
	count, err := q.CountWorkingGroupProjectItems(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if count >= MaxProjectItems {
		return nil, apperror.Invalid("a project has at most 100 items")
	}
	id := ids.New()
	if err := q.CreateWorkingGroupProjectItem(ctx, workinggroupsdb.CreateWorkingGroupProjectItemParams{
		ID: id, ProjectID: projectID, Text: text, Quantity: quantity, PlannedAmount: moneyText(amount), Link: link,
	}); err != nil {
		return nil, err
	}
	if err := q.TouchWorkingGroupProject(ctx, projectID); err != nil {
		return nil, err
	}
	if err := writeTaskAudit(ctx, tx, p, "working_group_project_item.created", "working_group_project", projectID, requestID,
		[]string{"itemId", "text", "quantity", "plannedAmount", "link"}); err != nil {
		return nil, err
	}
	return &id, nil
}

// AddPurchaseToPlan puts a purchase of the project that belongs to no cost plan item into the plan: a new item with
// its text, estimated total and link, and the purchase linked to it. Same rights and states as adding an item.
func (s *Service) AddPurchaseToPlan(
	ctx context.Context,
	p authorization.Principal,
	projectID, purchaseID uuid.UUID,
	requestID *uuid.UUID,
) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	err := s.changeProject(ctx, p, projectID, projectChange{
		role: rolePlan, state: planState,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			purchase, err := pc.q.GetWorkingGroupPurchaseForProject(ctx, purchaseID)
			if err != nil {
				return nil, noRows(err)
			}
			if purchase.ProjectID == nil || *purchase.ProjectID != projectID {
				return nil, apperror.NotFound
			}
			total, err := decimal.NewFromString(purchase.Total)
			if err != nil {
				return nil, err
			}
			var link *string
			if purchase.Link != "" {
				link = &purchase.Link
			}
			itemID, err := addPlanItemForPurchase(ctx, tx, pc.q, p, projectID, purchase.Item, purchase.Quantity, total, link, requestID)
			if err != nil {
				return nil, err
			}
			linked, err := pc.q.SetWorkingGroupPurchasePlanItem(ctx, workinggroupsdb.SetWorkingGroupPurchasePlanItemParams{
				ID: purchaseID, ProjectID: &projectID, ProjectItemID: itemID,
			})
			if err != nil {
				return nil, err
			}
			if linked == 0 {
				return nil, projectStateConflict()
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase.planned", "working_group_purchase", purchaseID, requestID,
				[]string{"projectItemId"})
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, projectID)
}

// purchaseCtx is a purchase locked for a change, with what the caller is to it.
type purchaseCtx struct {
	q         *workinggroupsdb.Queries
	core      workinggroupsdb.LockWorkingGroupPurchaseRow
	access    purchaseAccess
	closed    bool
	threshold decimal.Decimal
}

func (pc *purchaseCtx) state() purchaseState {
	return purchaseState{
		status: pc.core.Status, how: pc.core.How, estimated: dbMoney(pc.core.EstimatedTotal), closed: pc.closed,
		planLocked: planLocked(pc.core.Status, pc.core.ProjectStatus), projectOver: projectOver(pc.core.ProjectStatus),
		hasInvoice: pc.core.InvoiceID != nil,
	}
}

// isCaller says whether a person reference is the caller.
func isCaller(p authorization.Principal, id *uuid.UUID) bool { return id != nil && *id == p.PersonID }

// lockOwner takes the locks above a purchase or a form: the group, and without one the project.
func lockOwner(ctx context.Context, q *workinggroupsdb.Queries, groupID, projectID *uuid.UUID) error {
	if groupID != nil {
		_, err := q.LockWorkingGroup(ctx, *groupID)
		return noRows(err)
	}
	if projectID != nil {
		_, err := q.LockWorkingGroupProject(ctx, *projectID)
		return noRows(err)
	}
	return nil
}

// roleInGroup says whether the caller is a member and a lead of a group; without a group only management is.
func roleInGroup(ctx context.Context, q *workinggroupsdb.Queries, p authorization.Principal, groupID *uuid.UUID) (member, lead bool, err error) {
	if groupID == nil {
		return isManager(p), isManager(p), nil
	}
	if member, err = callerIsMember(ctx, q, p, *groupID); err != nil {
		return false, false, err
	}
	lead, err = callerIsLead(ctx, q, p, *groupID)
	return member, lead, err
}

// lockPurchase takes the group lock (or that of its project), the purchase lock and a share lock on its period, then
// decides what the caller is to the purchase. Whoever may not see it gets 404.
func lockPurchase(ctx context.Context, tx pgx.Tx, p authorization.Principal, id uuid.UUID) (*purchaseCtx, error) {
	q := workinggroupsdb.New(tx)
	owner, err := q.GetWorkingGroupPurchaseGroup(ctx, id)
	if err != nil {
		return nil, noRows(err)
	}
	if err := lockOwner(ctx, q, owner.GroupID, owner.ProjectID); err != nil {
		return nil, err
	}
	core, err := q.LockWorkingGroupPurchase(ctx, id)
	if err != nil {
		return nil, noRows(err)
	}
	period, err := q.ShareLockWorkingGroupBudgetPeriod(ctx, core.PeriodID)
	if err != nil {
		return nil, err
	}
	member, lead, err := roleInGroup(ctx, q, p, core.GroupID)
	if err != nil {
		return nil, err
	}
	requester := isCaller(p, core.RequesterPersonID)
	if core.GroupID == nil && isCaller(p, core.ProjectRequesterPersonID) {
		member, lead = true, true
	}
	finance := isFinance(p)
	if !member && !finance && (core.GroupID != nil || !requester) {
		return nil, apperror.NotFound
	}
	rules, err := q.GetWorkingGroupFinanceRules(ctx)
	if err != nil {
		return nil, err
	}
	return &purchaseCtx{
		q: q, core: core, closed: period.ClosedAt.Valid, threshold: dbMoney(rules.ProjectThreshold),
		access: purchaseAccess{finance: finance, member: member, lead: lead, requester: requester},
	}, nil
}

func purchaseStateConflict() error {
	return apperror.Conflicting("working_group_purchase_state", "The purchase cannot be changed this way in its current state")
}

// purchaseChange describes one change of a purchase: who may do it, in which states, and what it does.
type purchaseChange struct {
	role   func(a purchaseAccess) bool
	state  func(pc *purchaseCtx) bool
	change func(tx pgx.Tx, pc *purchaseCtx) (discard []*uuid.UUID, err error)
	reload bool
	// noVersion skips the optimistic lock for a change that only replaces a file.
	noVersion bool
	// allowClosed lets a change through in a closed period (redaction touches no figures).
	allowClosed bool
}

// changePurchase runs a change in one transaction. The order of refusals: unknown or invisible (404), not allowed to
// (403), invalid version (422), closed period (409 budget_period_closed), stale version (409 stale_write), wrong
// state (409). The change and its audit event commit together; replaced files are deleted afterwards.
func (s *Service) changePurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	c purchaseChange,
) (result Purchase, err error) {
	var discard []*uuid.UUID
	err = database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		pc, err := lockPurchase(ctx, tx, p, id)
		if err != nil {
			return err
		}
		if !c.role(pc.access) {
			return apperror.PermissionDenied
		}
		if expected < 1 && !c.noVersion {
			return apperror.Invalid("expectedVersion must be positive")
		}
		if pc.closed && !c.allowClosed {
			return periodClosedError()
		}
		if pc.core.Version != expected && !c.noVersion {
			return apperror.StaleWrite
		}
		if !c.state(pc) {
			return purchaseStateConflict()
		}
		if discard, err = c.change(tx, pc); err != nil {
			return err
		}
		if c.reload {
			result, err = s.loadPurchase(ctx, pc.q, p, id)
		}
		return err
	})
	if err == nil {
		s.discardFiles(discard...)
	}
	return result, err
}

func roleFinance(a purchaseAccess) bool         { return a.finance }
func roleMemberOrFinance(a purchaseAccess) bool { return a.member || a.finance }
func roleRequesterLeadFinance(a purchaseAccess) bool {
	return a.requester || a.lead || a.finance
}

func stateIs(status string) func(pc *purchaseCtx) bool {
	return func(pc *purchaseCtx) bool { return pc.core.Status == status }
}

// ApprovePurchase approves a wanted purchase; one that reaches the project threshold cannot be approved.
func (s *Service) ApprovePurchase(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, expected, purchaseChange{
		role: roleFinance, state: stateIs(PurchaseWanted), reload: true,
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			if !pc.core.ProjectRunning && dbMoney(pc.core.EstimatedTotal).GreaterThanOrEqual(pc.threshold) {
				return nil, apperror.Conflicting("purchase_needs_project", "This purchase needs a project request and cannot be approved")
			}
			if err := pc.q.ApproveWorkingGroupPurchase(ctx, id); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase.approved", "working_group_purchase", id, requestID, []string{"status"})
		},
	})
}

// DeclinePurchase declines a wanted purchase with an optional reason.
func (s *Service) DeclinePurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason *string,
	requestID *uuid.UUID,
) (Purchase, error) {
	text := ""
	if reason != nil {
		text = *reason
	}
	return s.refusePurchase(ctx, p, id, expected, PurchaseDeclined, text, false, requestID)
}

// ReturnPurchase sends a wanted purchase back to its requester, who changes it and asks again.
func (s *Service) ReturnPurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason string,
	requestID *uuid.UUID,
) (Purchase, error) {
	return s.refusePurchase(ctx, p, id, expected, PurchaseReturned, reason, true, requestID)
}

func (s *Service) refusePurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	status, reason string,
	required bool,
	requestID *uuid.UUID,
) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, expected, purchaseChange{
		role: roleFinance, state: stateIs(PurchaseWanted), reload: true,
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(reason, "reason", MaxDeclineReasonRunes, required)
			if err != nil {
				return nil, err
			}
			if err := pc.q.DeclineWorkingGroupPurchase(ctx, workinggroupsdb.DeclineWorkingGroupPurchaseParams{
				ID: id, Status: status, Reason: optionalMoney(clean),
			}); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase."+status, "working_group_purchase", id, requestID, []string{"status", "reason"})
		},
	})
}

// UpdatePurchase changes what was asked for, as long as nothing was bought. What was sent back or declined is asked for
// again. So is an approved purchase that became something else or costs more, unless a finance manager changes it or
// the plan of its running project covers it.
func (s *Service) UpdatePurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input UpdatePurchaseInput,
	requestID *uuid.UUID,
) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, input.ExpectedVersion, purchaseChange{
		role: roleRequesterLeadFinance, reload: true,
		state: func(pc *purchaseCtx) bool { return pc.state().editableBy(pc.access) },
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			if err := validHow(input.How); err != nil {
				return nil, err
			}
			item, link, price, err := validatePurchaseItem(input.PurchaseItemInput)
			if err != nil {
				return nil, err
			}
			before, total := dbMoney(pc.core.EstimatedTotal), price.Mul(decimal.NewFromInt(int64(input.Quantity)))
			status := PurchaseWanted
			switch pc.core.Status {
			case PurchasePlanned:
				status = PurchasePlanned
			case PurchaseApproved:
				covered := pc.access.finance || (item == pc.core.Item && total.LessThanOrEqual(before))
				if pc.core.ProjectRunning && !covered {
					project, err := pc.q.LockWorkingGroupProject(ctx, *pc.core.ProjectID)
					if err != nil {
						return nil, err
					}
					covered = total.LessThanOrEqual(freeOf(project).Add(before))
				}
				if covered && (pc.core.ProjectRunning || total.LessThan(pc.threshold)) {
					status = PurchaseApproved
				}
			}
			if err := pc.q.UpdateWorkingGroupPurchase(ctx, workinggroupsdb.UpdateWorkingGroupPurchaseParams{
				ID: id, Item: item, Link: link, Quantity: int32(input.Quantity), UnitPrice: moneyText(price), How: input.How, Status: status,
			}); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase.updated", "working_group_purchase", id, requestID,
				[]string{"item", "link", "quantity", "unitPrice", "how", "status"})
		},
	})
}

// MarkPurchaseArrived records that a collectively ordered purchase arrived.
func (s *Service) MarkPurchaseArrived(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, expected, purchaseChange{
		role: roleMemberOrFinance, reload: true,
		state: func(pc *purchaseCtx) bool { return pc.core.Status == PurchaseOrdered && pc.core.How == HowCentral },
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			if err := pc.q.ReceiveWorkingGroupPurchase(ctx, id); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase.received", "working_group_purchase", id, requestID, []string{"status"})
		},
	})
}

// MarkPurchaseRefunded records that the money of a receipt that was handed in without a form was returned.
func (s *Service) MarkPurchaseRefunded(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, expected, purchaseChange{
		role: roleFinance, reload: true,
		state: func(pc *purchaseCtx) bool { return pc.core.Status == PurchaseBought && pc.core.InvoiceID == nil },
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			if err := pc.q.RefundWorkingGroupPurchase(ctx, id); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_purchase.refunded", "working_group_purchase", id, requestID, []string{"status"})
		},
	})
}

// DeletePurchase deletes a purchase with its files as long as nothing was bought: its requester or a finance manager.
func (s *Service) DeletePurchase(ctx context.Context, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	if err := requireRead(p); err != nil {
		return err
	}
	var discard []*uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		pc, err := lockPurchase(ctx, tx, p, id)
		if err != nil {
			return err
		}
		if !pc.access.requester && !pc.access.finance {
			return apperror.PermissionDenied
		}
		if pc.closed {
			return periodClosedError()
		}
		if !pc.state().deletableBy(pc.access) {
			return purchaseStateConflict()
		}
		removed, err := pc.q.DeleteWorkingGroupPurchase(ctx, id)
		if err != nil {
			return err
		}
		discard = []*uuid.UUID{removed.AttachmentFileID, removed.ReceiptFileID}
		return writeTaskAudit(ctx, tx, p, "working_group_purchase.deleted", "working_group_purchase", id, requestID, []string{"groupId"})
	})
	if err == nil {
		s.discardFiles(discard...)
	}
	return err
}

// open: nothing was bought yet.
func (st purchaseState) open() bool {
	switch st.status {
	case PurchasePlanned, PurchaseWanted, PurchaseReturned, PurchaseDeclined, PurchaseApproved:
		return true
	}
	return false
}

func (st purchaseState) deletableBy(a purchaseAccess) bool {
	return st.open() && (a.finance || (a.requester && !st.planLocked))
}

func (st purchaseState) editableBy(a purchaseAccess) bool {
	return st.open() && !st.projectOver && (a.finance || ((a.requester || a.lead) && !st.planLocked))
}

// handInBy: what a member bought needs its invoice, what the management ordered needs it from the management.
func (st purchaseState) handInBy(a purchaseAccess) bool {
	if st.hasInvoice {
		return false
	}
	if st.how == HowCentral {
		return a.finance && (st.status == PurchaseOrdered || st.status == PurchaseReceived)
	}
	return st.status == PurchaseApproved && roleRequesterLeadFinance(a)
}

// precheck refuses, before a file is stored, a caller who may not see the purchase (404) or may not hand in files
// for it (403). The real decision is taken again under the locks.
func (s *Service) precheck(ctx context.Context, p authorization.Principal, id uuid.UUID, allowed func(a purchaseAccess) bool) error {
	row, err := workinggroupsdb.New(s.pool).ListWorkingGroupPurchases(ctx, workinggroupsdb.ListWorkingGroupPurchasesParams{
		CallerFinance: seesEveryGroupsMoney(p), CallerPersonID: p.PersonID, PurchaseID: &id, RowLimit: 1,
	})
	if err != nil {
		return err
	}
	if len(row) == 0 {
		return apperror.NotFound
	}
	runs := isManager(p) || (row[0].GroupID == nil && isCaller(p, row[0].ProjectRequesterPersonID))
	access := purchaseAccess{
		finance: isFinance(p), member: row[0].CallerIsMember || runs, lead: row[0].CallerIsLead || runs,
		requester: isCaller(p, row[0].RequesterPersonID),
	}
	if !allowed(access) {
		return apperror.PermissionDenied
	}
	return nil
}

// SetAttachment attaches the offer or cart to a purchase that is not approved yet, replacing an earlier file.
func (s *Service) SetAttachment(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	upload FileUpload,
	requestID *uuid.UUID,
) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	if err := s.precheck(ctx, p, id, roleRequesterLeadFinance); err != nil {
		return Purchase{}, err
	}
	stored, err := s.storeFile(ctx, p, upload, requestID)
	if err != nil {
		return Purchase{}, err
	}
	result, err := s.changePurchase(ctx, p, id, 0, purchaseChange{
		noVersion: true,
		role:      roleRequesterLeadFinance, reload: true,
		state: func(pc *purchaseCtx) bool {
			return pc.core.Status != PurchaseApproved && pc.state().editableBy(pc.access)
		},
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			fileID := stored.ID
			if err := pc.q.SetWorkingGroupPurchaseAttachment(
				ctx, workinggroupsdb.SetWorkingGroupPurchaseAttachmentParams{ID: id, FileID: &fileID},
			); err != nil {
				return nil, err
			}
			if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.attachment_set", "working_group_purchase", id, requestID, []string{"attachment"}); err != nil {
				return nil, err
			}
			return []*uuid.UUID{pc.core.AttachmentFileID}, nil
		},
	})
	if err != nil {
		s.discardFiles(&stored.ID)
	}
	return result, err
}

// OpenPurchaseFile opens the offer or cart (receipt false) or the receipt of a purchase for whoever may see it.
func (s *Service) OpenPurchaseFile(ctx context.Context, p authorization.Principal, id uuid.UUID, receipt bool) (files.File, io.ReadCloser, error) {
	if err := requireRead(p); err != nil {
		return files.File{}, nil, err
	}
	q := workinggroupsdb.New(s.pool)
	if _, err := s.loadPurchase(ctx, q, p, id); err != nil {
		return files.File{}, nil, err
	}
	core, err := q.GetWorkingGroupPurchaseFiles(ctx, id)
	if err != nil {
		return files.File{}, nil, noRows(err)
	}
	if receipt {
		return s.openFile(ctx, core.ReceiptFileID)
	}
	return s.openFile(ctx, core.AttachmentFileID)
}

// CheckPurchaseUpload is the refusal an upload handler runs before it reads the body: unknown or invisible purchase
// (404), a caller who may not hand in files for it (403).
func (s *Service) CheckPurchaseUpload(ctx context.Context, p authorization.Principal, id uuid.UUID) error {
	if err := requireRead(p); err != nil {
		return err
	}
	return s.precheck(ctx, p, id, roleRequesterLeadFinance)
}

// RedactPurchase removes personal data from a purchase of any status, also in a closed period: the texts become
// "Removed" (link and decline reason are cleared) and/or the offer and receipt files are deleted. The receipt amount
// stays, so no figure changes. Finance managers only.
func (s *Service) RedactPurchase(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	text, files bool,
	requestID *uuid.UUID,
) (Purchase, error) {
	if err := requireRead(p); err != nil {
		return Purchase{}, err
	}
	return s.changePurchase(ctx, p, id, expected, purchaseChange{
		role: roleFinance, allowClosed: true, reload: true,
		state: func(*purchaseCtx) bool { return true },
		change: func(tx pgx.Tx, pc *purchaseCtx) ([]*uuid.UUID, error) {
			if !text && !files {
				return nil, apperror.InvalidField("text")
			}
			var invoice workinggroupsdb.GetWorkingGroupInvoiceFilesRow
			if pc.core.InvoiceID != nil {
				var err error
				if invoice, err = pc.q.GetWorkingGroupInvoiceFiles(ctx, *pc.core.InvoiceID); err != nil {
					return nil, err
				}
				// A form that is on its way needs its texts and files: finish or withdraw it first.
				if invoice.Status != FormDone && invoice.Status != FormDeclined {
					return nil, purchaseStateConflict()
				}
			}
			if err := pc.q.RedactWorkingGroupPurchase(ctx, workinggroupsdb.RedactWorkingGroupPurchaseParams{
				ID: id, RedactText: text, RedactFiles: files,
			}); err != nil {
				return nil, err
			}
			var fields []string
			var discard []*uuid.UUID
			if text {
				fields = append(fields, "item", "link", "declineReason")
				if pc.core.InvoiceID != nil {
					if err := pc.q.RedactWorkingGroupInvoiceText(ctx, *pc.core.InvoiceID); err != nil {
						return nil, err
					}
				}
			}
			if files {
				fields = append(fields, "attachment", "receiptFile")
				if pc.core.InvoiceID != nil {
					if err := pc.q.ClearWorkingGroupInvoiceFiles(ctx, *pc.core.InvoiceID); err != nil {
						return nil, err
					}
				}
				discard = []*uuid.UUID{pc.core.AttachmentFileID, pc.core.ReceiptFileID, invoice.FileID, invoice.SignedFileID}
			}
			return discard, writeTaskAudit(ctx, tx, p, "working_group_purchase.redacted", "working_group_purchase", id, requestID, fields)
		},
	})
}
