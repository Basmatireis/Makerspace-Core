package workinggroups

import (
	"context"
	"errors"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func ptr[T any](v T) *T { return &v }

func checklistOpen(open []string) error {
	err := apperror.Conflicting("project_checklist_open", "The project cannot be handed in yet")
	err.Details["open"] = open
	return err
}

func (s *Service) setStatus(
	ctx context.Context,
	tx pgx.Tx,
	pc *projectCtx,
	p authorization.Principal,
	id uuid.UUID,
	status, reason, action string,
	requestID *uuid.UUID,
) error {
	if err := pc.q.SetWorkingGroupProjectStatus(ctx, workinggroupsdb.SetWorkingGroupProjectStatusParams{ID: id, Status: status}); err != nil {
		return err
	}
	if err := addProjectHistory(ctx, pc.q, p, id, status, reason); err != nil {
		return err
	}
	fields := []string{"status"}
	if reason != "" {
		fields = append(fields, "reason")
	}
	return writeTaskAudit(ctx, tx, p, action, "working_group_project", id, requestID, fields)
}

// startRunning turns the planned purchases of a project that starts into approved ones, in the period open today.
func (s *Service) startRunning(ctx context.Context, pc *projectCtx, id uuid.UUID) error {
	purchases, err := pc.q.ListWorkingGroupProjectPurchases(ctx, &id)
	if err != nil {
		return err
	}
	planned := false
	for _, pu := range purchases {
		planned = planned || pu.Status == PurchasePlanned
	}
	if !planned {
		return nil
	}
	today := s.today()
	periodID, err := pc.q.CurrentWorkingGroupBudgetPeriod(ctx, dateParam(&today))
	if err != nil {
		if errors.Is(noRows(err), apperror.NotFound) {
			return errNoPeriod
		}
		return err
	}
	if _, err := pc.q.ShareLockWorkingGroupBudgetPeriod(ctx, periodID); err != nil {
		return err
	}
	return pc.q.StartWorkingGroupProjectPurchases(ctx, workinggroupsdb.StartWorkingGroupProjectPurchasesParams{ProjectID: &id, PeriodID: periodID})
}

// SubmitProject hands a draft or returned project in. It is refused (409 project_checklist_open) while the checklist
// has open points.
func (s *Service) SubmitProject(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if expected < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	err := s.changeProject(ctx, p, id, projectChange{
		role: roleFields, state: func(pc *projectCtx) bool { return pc.editFields() }, version: expected, keepVersion: true,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			project, err := s.loadProject(ctx, pc.q, p, id)
			if err != nil {
				return nil, err
			}
			if !project.Checklist.Complete {
				return nil, checklistOpen(project.Checklist.Open)
			}
			return nil, s.setStatus(ctx, tx, pc, p, id, ProjectSubmitted, "", "working_group_project.submitted", requestID)
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}

func (s *Service) decide(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason, status, action string,
	requestID *uuid.UUID,
) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if expected < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	err := s.changeProject(ctx, p, id, projectChange{
		role: roleFinanceP, state: projectIs(ProjectSubmitted), version: expected, keepVersion: true,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(reason, "reason", MaxProjectReasonRunes, true)
			if err != nil {
				return nil, err
			}
			var discard []*uuid.UUID
			if status == ProjectDeclined {
				// Nothing needs the account number of its advance any more.
				if discard, err = pc.q.DeleteWorkingGroupProjectUnsentAdvance(ctx, &id); err != nil {
					return nil, err
				}
			}
			return discard, s.setStatus(ctx, tx, pc, p, id, status, clean, action, requestID)
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}

// ReturnProject sends a submitted project back for changes with a reason.
func (s *Service) ReturnProject(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason string,
	requestID *uuid.UUID,
) (Project, error) {
	return s.decide(ctx, p, id, expected, reason, ProjectReturned, "working_group_project.returned", requestID)
}

// DeclineProject declines a submitted project with a reason.
func (s *Service) DeclineProject(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason string,
	requestID *uuid.UUID,
) (Project, error) {
	return s.decide(ctx, p, id, expected, reason, ProjectDeclined, "working_group_project.declined", requestID)
}

// createRequestForm puts the Projektantrag of a project up for signature.
func (s *Service) createRequestForm(ctx context.Context, tx pgx.Tx, pc *projectCtx, p authorization.Principal, id uuid.UUID, requestID *uuid.UUID) error {
	formID, person := ids.New(), p.PersonID
	if err := pc.q.CreateWorkingGroupForm(ctx, workinggroupsdb.CreateWorkingGroupFormParams{
		ID: formID, Kind: FormProjectRequest, GroupID: pc.core.GroupID, ProjectID: &id, Title: pc.core.Title, CreatedByPersonID: &person,
	}); err != nil {
		return err
	}
	return writeTaskAudit(ctx, tx, p, "working_group_form.created", "working_group_form", formID, requestID, []string{"kind", "projectId"})
}

// reopenAdvance puts an advance HTU sent back with the Projektantrag up for signature again.
func reopenAdvance(ctx context.Context, q *workinggroupsdb.Queries, projectID uuid.UUID) ([]*uuid.UUID, error) {
	advance, err := q.LockWorkingGroupProjectAdvance(ctx, &projectID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && advance.Status != FormReturned) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return []*uuid.UUID{advance.SignedFileID}, q.UnsignWorkingGroupForm(ctx, advance.ID)
}

// changeBudget moves a project to another budget. Who pays decides whose figures its purchases count in, and those of
// a closed period must not change afterwards.
func (s *Service) changeBudget(ctx context.Context, pc *projectCtx, p authorization.Principal, id uuid.UUID, choice BudgetChoice, reason string) error {
	choice, err := validateBudget(ctx, pc.q, choice)
	if err != nil {
		return err
	}
	sameGroup := (choice.GroupID == nil) == (pc.core.BudgetGroupID == nil) && (choice.GroupID == nil || *choice.GroupID == *pc.core.BudgetGroupID)
	if choice.Source == pc.core.BudgetSource && sameGroup {
		return nil
	}
	closed, err := pc.q.WorkingGroupProjectHasPurchasesInClosedPeriod(ctx, &id)
	if err != nil {
		return err
	}
	if closed {
		return periodClosedError()
	}
	if err := pc.q.SetWorkingGroupProjectBudget(ctx, workinggroupsdb.SetWorkingGroupProjectBudgetParams{
		ID: id, BudgetSource: choice.Source, BudgetGroupID: choice.GroupID,
	}); err != nil {
		return err
	}
	pc.core.BudgetSource, pc.core.BudgetGroupID = choice.Source, choice.GroupID
	return addProjectHistory(ctx, pc.q, p, id, "budget_changed", reason)
}

// ApproveProject approves a submitted project. When HTU has to decide, the project waits in `wiref` and gets a
// Projektantrag to sign and send; otherwise it runs and its planned purchases are approved.
func (s *Service) ApproveProject(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input ApproveProjectInput,
	requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, input.ExpectedVersion, projectChange{
		role: roleFinanceP, state: projectIs(ProjectSubmitted),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			if input.Budget != nil {
				if err := s.changeBudget(ctx, pc, p, id, *input.Budget, ""); err != nil {
					return nil, err
				}
			}
			status, discard := ProjectRunning, []*uuid.UUID(nil)
			if wirefNeeded(pc.core.BudgetSource, dbMoney(pc.core.PlannedTotal), dbMoney(pc.rules.ProjectThreshold)) {
				status = ProjectWiRef
				if err := s.createRequestForm(ctx, tx, pc, p, id, requestID); err != nil {
					return nil, err
				}
				var err error
				if discard, err = reopenAdvance(ctx, pc.q, id); err != nil {
					return nil, err
				}
			} else {
				if err := s.startRunning(ctx, pc, id); err != nil {
					return nil, err
				}
				// HTU does not decide this project, so it gives no advance for it either.
				var err error
				if discard, err = pc.q.DeleteWorkingGroupProjectUnsentAdvance(ctx, &id); err != nil {
					return nil, err
				}
			}
			return discard, s.setStatus(ctx, tx, pc, p, id, status, "", "working_group_project.approved", requestID)
		},
	})
}

// CreateProjectRequestForm prepares the Projektantrag of a project that runs without one although HTU has to decide,
// because its budget or its plan changed.
func (s *Service) CreateProjectRequestForm(
	ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role: roleFinanceP, state: projectIs(ProjectRunning),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			project, err := s.loadProject(ctx, pc.q, p, id)
			if err != nil {
				return nil, err
			}
			if !project.RequestMissing {
				return nil, projectStateConflict()
			}
			if err := s.createRequestForm(ctx, tx, pc, p, id, requestID); err != nil {
				return nil, err
			}
			return nil, pc.q.TouchWorkingGroupProject(ctx, id)
		},
	})
}

// projectStep runs a change that raises the version itself and returns the project as it is afterwards.
func (s *Service) projectStep(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, change projectChange) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if expected < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	change.version, change.keepVersion = expected, true
	if err := s.changeProject(ctx, p, id, change); err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}

// RecordWiRefDecision stores the number and the offers HTU chose, finishes the sent Projektantrag and starts the
// project if it does not run yet.
func (s *Service) RecordWiRefDecision(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input WiRefDecisionInput,
	requestID *uuid.UUID,
) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if input.ExpectedVersion < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	err := s.changeProject(ctx, p, id, projectChange{
		role: roleFinanceP, state: projectIs(ProjectWiRef, ProjectRunning), version: input.ExpectedVersion, keepVersion: true,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			number, err := validateShortText(input.Number, "number", MaxProjectNumberRunes)
			if err != nil {
				return nil, err
			}
			form, err := pc.q.OpenWorkingGroupFormOfProject(ctx, workinggroupsdb.OpenWorkingGroupFormOfProjectParams{ProjectID: &id, Kind: FormProjectRequest})
			if errors.Is(noRows(err), apperror.NotFound) || (err == nil && form.Status != FormSent) {
				return nil, projectStateConflict()
			}
			if err != nil {
				return nil, err
			}
			items, err := pc.q.ListWorkingGroupProjectItems(ctx, id)
			if err != nil {
				return nil, err
			}
			offers, err := pc.q.ListWorkingGroupProjectOffers(ctx, id)
			if err != nil {
				return nil, err
			}
			itemOffers := map[uuid.UUID]map[uuid.UUID]bool{}
			for _, o := range offers {
				if itemOffers[o.ItemID] == nil {
					itemOffers[o.ItemID] = map[uuid.UUID]bool{}
				}
				itemOffers[o.ItemID][o.ID] = true
			}
			chosen := map[uuid.UUID]uuid.UUID{}
			for _, c := range input.ChosenOffers {
				if !itemOffers[c.ItemID][c.OfferID] {
					return nil, apperror.InvalidField("chosenOffers")
				}
				if _, dup := chosen[c.ItemID]; dup {
					return nil, apperror.InvalidField("chosenOffers")
				}
				chosen[c.ItemID] = c.OfferID
			}
			offersThreshold := dbMoney(pc.rules.OffersThreshold)
			for _, it := range items {
				needs := !it.OffersWaived && unitPrice(it.PlannedAmount, it.Quantity).GreaterThanOrEqual(offersThreshold)
				if _, ok := chosen[it.ID]; !ok && needs && len(itemOffers[it.ID]) > 0 {
					return nil, apperror.InvalidField("chosenOffers")
				}
			}
			for itemID, offerID := range chosen {
				params := workinggroupsdb.ChooseWorkingGroupProjectOfferParams{ItemID: itemID, OfferID: &offerID}
				if err := pc.q.ChooseWorkingGroupProjectOffer(ctx, params); err != nil {
					return nil, err
				}
			}
			if err := pc.q.SetWorkingGroupProjectWiRef(ctx, workinggroupsdb.SetWorkingGroupProjectWiRefParams{ID: id, Number: &number}); err != nil {
				return nil, err
			}
			if err := pc.q.AnswerWorkingGroupForm(ctx, workinggroupsdb.AnswerWorkingGroupFormParams{ID: form.ID, Status: FormDone}); err != nil {
				return nil, err
			}
			if pc.status() == ProjectWiRef {
				if err := s.startRunning(ctx, pc, id); err != nil {
					return nil, err
				}
			}
			if err := addProjectHistory(ctx, pc.q, p, id, "htu_approved", number); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.wiref_decided", "working_group_project", id, requestID,
				[]string{"status", "wirefNumber", "chosenOffers", "plannedAmount"})
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}

// SetProjectBudget changes who pays, as long as none of the project's purchases is in a closed budget period.
func (s *Service) SetProjectBudget(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	choice BudgetChoice,
	reason string,
	requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role: roleFinanceP, state: func(*projectCtx) bool { return true },
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(reason, "reason", MaxProjectReasonRunes, false)
			if err != nil {
				return nil, err
			}
			if err := s.changeBudget(ctx, pc, p, id, choice, clean); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.budget_changed", "working_group_project", id, requestID, []string{"budget", "reason"})
		},
	})
}

// ReopenProject takes a submitted or declined project back to a draft (the lead or the requester), or a completed one
// back to running (a finance manager).
func (s *Service) ReopenProject(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role: func(pc *projectCtx) bool {
			if pc.status() == ProjectCompleted {
				return pc.finance
			}
			return pc.lead || pc.requester
		},
		state: projectIs(ProjectSubmitted, ProjectDeclined, ProjectCompleted),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			status := ProjectDraft
			if pc.status() == ProjectCompleted {
				status = ProjectRunning
			}
			if err := pc.q.SetWorkingGroupProjectStatus(ctx, workinggroupsdb.SetWorkingGroupProjectStatusParams{ID: id, Status: status}); err != nil {
				return nil, err
			}
			if err := addProjectHistory(ctx, pc.q, p, id, "reopened", ""); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.reopened", "working_group_project", id, requestID, []string{"status"})
		},
	})
}

// StopProject ends a project early. What nobody bought yet is declined and a request or advance that was not sent yet
// is removed; what was bought is still paid.
func (s *Service) StopProject(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	reason string,
	requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role: roleCloses, state: projectIs(ProjectWiRef, ProjectRunning),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(reason, "reason", MaxProjectReasonRunes, true)
			if err != nil {
				return nil, err
			}
			stopped, err := pc.q.StopWorkingGroupProjectPurchases(ctx, workinggroupsdb.StopWorkingGroupProjectPurchasesParams{ProjectID: &id, Reason: &clean})
			if err != nil {
				return nil, err
			}
			for _, purchaseID := range stopped {
				if err := writeTaskAudit(ctx, tx, p, "working_group_purchase.declined", "working_group_purchase", purchaseID, requestID, []string{"status", "reason"}); err != nil {
					return nil, err
				}
			}
			discard, err := pc.q.DeleteWorkingGroupProjectUnsentForms(ctx, &id)
			if err != nil {
				return nil, err
			}
			return discard, s.setStatus(ctx, tx, pc, p, id, ProjectStopped, clean, "working_group_project.stopped", requestID)
		},
	})
}

// SetProjectEvent links the project to an event, or removes the link. It also needs the permission to manage events.
func (s *Service) SetProjectEvent(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	eventID *uuid.UUID,
	requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role:  func(pc *projectCtx) bool { return rolePlan(pc) && p.Has(authorization.EventsManage) },
		state: func(*projectCtx) bool { return true },
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			if err := pc.q.LinkWorkingGroupProjectToEvent(ctx, workinggroupsdb.LinkWorkingGroupProjectToEventParams{ID: id, EventID: eventID}); err != nil {
				return nil, eventHasProject(err)
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.event_changed", "working_group_project", id, requestID, []string{"eventId"})
		},
	})
}

// SetProjectItemOffersWaiver exempts one cost plan item from the three-offers rule, or lifts the exemption. Finance
// managers only, in any state before the project ends.
func (s *Service) SetProjectItemOffersWaiver(
	ctx context.Context,
	p authorization.Principal,
	projectID, itemID uuid.UUID,
	expected int64,
	waived bool,
	requestID *uuid.UUID,
) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if expected < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	err := s.changeProject(ctx, p, projectID, projectChange{
		role: roleFinanceP, version: expected,
		state: projectIs(ProjectDraft, ProjectSubmitted, ProjectReturned, ProjectWiRef, ProjectRunning),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			item, err := itemOfProject(ctx, pc, projectID, itemID)
			if err != nil {
				return nil, err
			}
			if item.OffersWaived == waived {
				return nil, nil
			}
			params := workinggroupsdb.SetWorkingGroupProjectItemOffersWaivedParams{ID: itemID, OffersWaived: waived}
			if err := pc.q.SetWorkingGroupProjectItemOffersWaived(ctx, params); err != nil {
				return nil, err
			}
			status := "offers_required"
			if waived {
				status = "offers_waived"
			}
			if err := addProjectHistory(ctx, pc.q, p, projectID, status, item.Text); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project_item.offers_waiver_changed", "working_group_project", projectID,
				requestID, []string{"itemId", "waived"})
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, projectID)
}

// RequestProjectAdvance fills in a Vorschussantrag. The money goes to the caller, who signs first. Asked for before the
// Projektantrag left, it goes to HTU together with that, and nobody signs it before the project is approved.
func (s *Service) RequestProjectAdvance(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	input AdvanceInput,
	requestID *uuid.UUID,
) (Project, error) {
	return s.projectStep(ctx, p, id, input.ExpectedVersion, projectChange{
		role: rolePlan, state: projectIs(ProjectDraft, ProjectReturned, ProjectWiRef, ProjectRunning),
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			project, err := s.loadProject(ctx, pc.q, p, id)
			if err != nil {
				return nil, err
			}
			if project.Advance != nil {
				return nil, apperror.Conflicting("advance_open", "The project already has an advance")
			}
			if !project.CanAskAdvance {
				return nil, projectStateConflict()
			}
			amount, err := parsePositive(input.Amount, "amount")
			if err != nil {
				return nil, err
			}
			if amount.GreaterThan(dbMoney(pc.core.PlannedTotal)) {
				return nil, apperror.InvalidField("amount")
			}
			iban, err := parseIBAN(input.IBAN)
			if err != nil {
				return nil, err
			}
			if input.NeededOn.IsZero() || day(input.NeededOn).Before(s.today()) {
				return nil, apperror.InvalidField("neededOn")
			}
			transfer := transferDay(day(input.NeededOn), s.today())
			formID, person, text := ids.New(), p.PersonID, moneyText(amount)
			if err := pc.q.CreateWorkingGroupForm(ctx, workinggroupsdb.CreateWorkingGroupFormParams{
				ID: formID, Kind: FormAdvance, GroupID: pc.core.GroupID, ProjectID: &id, Title: pc.core.Title, PayeePersonID: &person,
				Iban: &iban, AdvanceAmount: &text, TransferOn: dateParam(&transfer), CreatedByPersonID: &person,
			}); err != nil {
				return nil, uniqueConflict(err, "advance_open", "The project already has an advance")
			}
			unsigned, err := setAdvanceRequested(ctx, pc.q, id, true)
			if err != nil {
				return nil, err
			}
			if err := addProjectHistory(ctx, pc.q, p, id, "advance_asked", ""); err != nil {
				return nil, err
			}
			return []*uuid.UUID{unsigned}, writeTaskAudit(ctx, tx, p, "working_group_form.created", "working_group_form", formID, requestID, []string{"kind", "projectId", "amount", "iban"})
		},
	})
}

// transferDay is three working days before the money is needed, but not in the past.
func transferDay(needed, today time.Time) time.Time {
	for left := 3; left > 0; {
		needed = needed.AddDate(0, 0, -1)
		if wd := needed.Weekday(); wd != time.Saturday && wd != time.Sunday {
			left--
		}
	}
	if needed.Before(today) {
		return today
	}
	return needed
}

// ReturnProjectAdvance records that the rest of an advance went back to HTU.
func (s *Service) ReturnProjectAdvance(ctx context.Context, p authorization.Principal, id uuid.UUID, expected int64, requestID *uuid.UUID) (Project, error) {
	return s.projectStep(ctx, p, id, expected, projectChange{
		role: roleFinanceP, state: func(pc *projectCtx) bool { return !pc.core.AdvanceReturnedAt.Valid },
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			project, err := s.loadProject(ctx, pc.q, p, id)
			if err != nil {
				return nil, err
			}
			if project.Advance == nil || project.Advance.Status != AdvanceReceived {
				return nil, projectStateConflict()
			}
			if err := pc.q.ReturnWorkingGroupProjectAdvance(ctx, id); err != nil {
				return nil, err
			}
			if err := addProjectHistory(ctx, pc.q, p, id, "advance_returned", ""); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.advance_returned", "working_group_project", id, requestID, []string{"advance"})
		},
	})
}

func roleCloses(pc *projectCtx) bool { return pc.lead || pc.finance }

// CompleteProject closes a running project with an optional report: a finance manager, or the lead of the group once
// everything is paid.
func (s *Service) CompleteProject(
	ctx context.Context,
	p authorization.Principal,
	id uuid.UUID,
	expected int64,
	report string,
	requestID *uuid.UUID,
) (Project, error) {
	if err := requireRead(p); err != nil {
		return Project{}, err
	}
	if expected < 1 {
		return Project{}, apperror.Invalid("expectedVersion must be positive")
	}
	err := s.changeProject(ctx, p, id, projectChange{
		role: roleCloses, state: projectIs(ProjectRunning), version: expected, keepVersion: true,
		change: func(tx pgx.Tx, pc *projectCtx) ([]*uuid.UUID, error) {
			clean, err := validateText(report, "report", MaxProjectReportRunes, false)
			if err != nil {
				return nil, err
			}
			if !pc.finance {
				project, err := s.loadProject(ctx, pc.q, p, id)
				if err != nil {
					return nil, err
				}
				if !project.Settled {
					return nil, apperror.Conflicting("project_unsettled", "Not everything of this project is paid yet")
				}
			}
			var text *string
			if clean != "" {
				text = &clean
			}
			if err := pc.q.CompleteWorkingGroupProject(ctx, workinggroupsdb.CompleteWorkingGroupProjectParams{ID: id, Report: text}); err != nil {
				return nil, err
			}
			if err := addProjectHistory(ctx, pc.q, p, id, ProjectCompleted, ""); err != nil {
				return nil, err
			}
			return nil, writeTaskAudit(ctx, tx, p, "working_group_project.completed", "working_group_project", id, requestID, []string{"status", "report"})
		},
	})
	if err != nil {
		return Project{}, err
	}
	return s.reloaded(ctx, p, id)
}
