package notifyrules

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ConsentRequired says whether the person still has to answer a consent category (or answer it again after its text
// changed). The frontend shows the consent form after sign-in while it is true.
func (s *Service) ConsentRequired(ctx context.Context, p authorization.Principal) (bool, error) {
	pending, err := notifyrulesdb.New(s.pool).CountPendingConsents(ctx, p.PersonID)
	if err != nil {
		return false, fmt.Errorf("count pending consents: %w", err)
	}
	return pending > 0, nil
}

// Settings returns the principal's consents, channel choices and the central rules that reach them.
func (s *Service) Settings(ctx context.Context, p authorization.Principal) (Settings, error) {
	return s.settings(ctx, notifyrulesdb.New(s.pool), ownTarget(p))
}

// settings reads a person's settings. Channel choices belong to an account, so a person without one has no rules.
func (s *Service) settings(ctx context.Context, queries *notifyrulesdb.Queries, p settingsTarget) (Settings, error) {
	categories, err := s.categories(ctx, queries)
	if err != nil {
		return Settings{}, fmt.Errorf("list categories: %w", err)
	}
	consents, err := queries.ListConsentsOfPerson(ctx, p.personID)
	if err != nil {
		return Settings{}, fmt.Errorf("list consents: %w", err)
	}
	answers := make(map[uuid.UUID]notifyrulesdb.NotificationConsent, len(consents))
	for _, consent := range consents {
		answers[consent.CategoryID] = consent
	}
	result := Settings{}
	for _, category := range categories {
		entry := ConsentEntry{Category: category}
		if answer, ok := answers[category.ID]; ok {
			granted, answered := answer.Granted, answer.AnsweredAt.UTC()
			entry.Granted, entry.AnsweredAt = &granted, &answered
			entry.Current = int(answer.TextVersion) == category.TextVersion
		}
		if category.Basis == BasisRequired {
			granted := true
			entry.Granted, entry.Current = &granted, true
		}
		if category.Basis == BasisConsent && !entry.Current {
			result.ConsentPending = true
		}
		result.Consents = append(result.Consents, entry)
	}
	if p.accountID == nil {
		return result, nil
	}
	if result.Rules, err = s.reachingRules(ctx, queries, p, result.Consents); err != nil {
		return Settings{}, err
	}
	return result, nil
}

// AnswerConsents records the principal's answers. Only consent categories can be answered; an answer identical to the
// stored one at the current text is ignored. Each real change writes an audit event that names the category, never
// any text, and a call that changed something raises notification_settings_changed once.
func (s *Service) AnswerConsents(
	ctx context.Context,
	p authorization.Principal,
	answers []ConsentAnswer,
	place ConsentPlace,
	deviceID *uuid.UUID,
	requestID *uuid.UUID,
) (Settings, error) {
	if len(answers) == 0 {
		return Settings{}, apperror.InvalidField("answers: between 1 and 50 answers")
	}
	var result Settings
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		changes, err := s.answerConsentsTx(ctx, tx, p, answers, place, deviceID, requestID)
		if err != nil {
			return err
		}
		if err := s.settingsChanged(ctx, tx, p, p.PersonID, changes, true); err != nil {
			return err
		}
		result, err = s.settings(ctx, notifyrulesdb.New(tx), ownTarget(p))
		return err
	})
	return result, err
}

// AnswerConsentsTx records consent answers inside the caller's transaction, so that visitor enrollment stores them
// with the new person. No answers is valid and changes nothing; the rules are those of AnswerConsents. It writes for
// whichever principal it is given: the caller decides that the answers are that person's own. Unlike AnswerConsents it
// raises no notification_settings_changed: its caller is the enrolment, where the answers are the new person's first
// ones and not a change of their settings.
func (s *Service) AnswerConsentsTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	answers []ConsentAnswer,
	place ConsentPlace,
	deviceID *uuid.UUID,
	requestID *uuid.UUID,
) error {
	_, err := s.answerConsentsTx(ctx, tx, p, answers, place, deviceID, requestID)
	return err
}

// answerConsentsTx stores the answers and returns one readable line per answer that changed something.
func (s *Service) answerConsentsTx(
	ctx context.Context,
	tx pgx.Tx,
	p authorization.Principal,
	answers []ConsentAnswer,
	place ConsentPlace,
	deviceID *uuid.UUID,
	requestID *uuid.UUID,
) ([]string, error) {
	if place != PlaceApp && place != PlaceKiosk && place != PlaceProfile && place != PlaceWebsite {
		return nil, apperror.InvalidField("place: must be app, kiosk or profile")
	}
	if len(answers) > MaxCategories {
		return nil, apperror.InvalidField("answers: between 1 and 50 answers")
	}
	if len(answers) == 0 {
		return nil, nil
	}
	now := s.now()
	queries := notifyrulesdb.New(tx)
	existing, err := queries.ListConsentsOfPerson(ctx, p.PersonID)
	if err != nil {
		return nil, err
	}
	stored := make(map[uuid.UUID]notifyrulesdb.NotificationConsent, len(existing))
	for _, consent := range existing {
		stored[consent.CategoryID] = consent
	}
	seen := map[uuid.UUID]bool{}
	var changes []string
	for _, answer := range answers {
		if seen[answer.CategoryID] {
			return nil, apperror.InvalidField("answers: a category is answered twice")
		}
		seen[answer.CategoryID] = true
		category, err := queries.GetCategory(ctx, answer.CategoryID)
		if err != nil {
			if noRows(err) == apperror.NotFound { //nolint:errorlint // sentinel returned by noRows
				return nil, apperror.InvalidField("answers: unknown category")
			}
			return nil, err
		}
		if Basis(category.Basis) != BasisConsent {
			return nil, apperror.New(
				http.StatusUnprocessableEntity, "category_needs_no_consent", "This category needs no consent.",
			)
		}
		if previous, ok := stored[answer.CategoryID]; ok && previous.Granted == answer.Granted &&
			previous.TextVersion == category.TextVersion {
			continue
		}
		if err := queries.UpsertConsent(ctx, notifyrulesdb.UpsertConsentParams{
			PersonID: p.PersonID, CategoryID: answer.CategoryID, Granted: answer.Granted,
			TextVersion: category.TextVersion, AnsweredAt: now, Place: string(place), DeviceID: deviceID,
		}); err != nil {
			return nil, err
		}
		event := auditEvent(p, "notification_consent.answered", "notification_consent", answer.CategoryID, requestID,
			[]string{"granted"})
		if err := audit.Write(ctx, tx, event); err != nil {
			return nil, err
		}
		changes = append(changes, consentChangeLine(category.Name, answer.Granted))
	}
	return changes, nil
}

// ConsentCategories lists the categories that need consent, as a new person is asked them. Their names and
// descriptions are the text shown at the tablet, so no permission is needed.
func (s *Service) ConsentCategories(ctx context.Context) ([]Category, error) {
	all, err := s.categories(ctx, notifyrulesdb.New(s.pool))
	if err != nil {
		return nil, err
	}
	items := make([]Category, 0, len(all))
	for _, category := range all {
		if category.Basis == BasisConsent {
			items = append(items, category)
		}
	}
	return items, nil
}

// SetRulePreference stores the principal's channel choice for a central rule. Switching every channel off mutes the
// rule, which a mandatory rule does not allow.
func (s *Service) SetRulePreference(
	ctx context.Context,
	p authorization.Principal,
	ruleID uuid.UUID,
	preference Preference,
	requestID *uuid.UUID,
) error {
	return s.setRulePreference(ctx, p, ownTargetLoader(p), ruleID, preference, requestID)
}

// membershipKeys lists the dynamic recipient keys that only make sense for people with a staffing membership.
var membershipKeys = map[string][]string{
	"staffing_people":  {"supervisor", "trainee"},
	"free_supervisors": {"supervisor"},
	"supervisors_on":   {"supervisor"},
	"on_duty":          {"supervisor"},
	"day_team":         {"supervisor", "trainee"},
	"team":             {"supervisor", "trainee"},
}

// staffKeys lists the dynamic recipient keys that point to people who work in the makerspace. They are listed for
// supervisors, trainees and everybody else who holds the trigger's permission, not for an ordinary visitor.
var staffKeys = []string{"operator", "author", "followers"}

// permissionLookup says whether the person holds a permission through a role.
type permissionLookup func(authorization.Permission) (bool, error)

func heldPermissions(ctx context.Context, queries *notifyrulesdb.Queries, personID uuid.UUID) permissionLookup {
	known := map[authorization.Permission]bool{}
	return func(permission authorization.Permission) (bool, error) {
		if held, ok := known[permission]; ok {
			return held, nil
		}
		people, err := queries.ListPeopleWithPermission(ctx, notifyrulesdb.ListPeopleWithPermissionParams{
			PersonIds: uuidStrings([]uuid.UUID{personID}), PermissionID: string(permission),
		})
		if err != nil {
			return false, fmt.Errorf("check permission of person: %w", err)
		}
		known[permission] = len(people) > 0
		return known[permission], nil
	}
}

// canBe says whether a dynamic recipient of an event trigger can point to a person at all.
func canBe(recipient, membership string, trigger Trigger, holds permissionLookup) (bool, error) {
	if allowed, restricted := membershipKeys[recipient]; restricted && !slices.Contains(allowed, membership) {
		return false, nil
	}
	staff := slices.Contains(membershipKeys["staffing_people"], membership)
	switch {
	case recipient == "self" && trigger.SelfStaffs:
		return staff, nil
	case recipient == "self" && trigger.SelfNeedsPermission:
		return holds(trigger.Permission)
	case slices.Contains(staffKeys, recipient) && !staff && trigger.Permission != "":
		return holds(trigger.Permission)
	}
	return true, nil
}

// reachingRules computes the central rules that notify the person, who has an account (p.accountID is set). A rule
// reaches a person when one of its in-app, push or e-mail actions (or escalation steps) names them directly, names a role
// they hold, or names a dynamic recipient such as "operator of the print" that can point to them; dynamic recipients that only apply to a
// staffing membership the person lacks are left out. Signage and tablet actions never reach a person. The result is
// an explanation for the screen, not the delivery decision, which the dispatcher makes per event.
func (s *Service) reachingRules(
	ctx context.Context,
	queries *notifyrulesdb.Queries,
	p settingsTarget,
	consents []ConsentEntry,
) ([]ReachingRule, error) {
	rules, err := queries.ListEnabledCentralRules(ctx)
	if err != nil {
		return nil, fmt.Errorf("list rules: %w", err)
	}
	held, err := queries.ListHeldRoles(ctx, p.personID)
	if err != nil {
		return nil, fmt.Errorf("list roles: %w", err)
	}
	roleNames := map[uuid.UUID]string{}
	membership := ""
	for _, role := range held {
		roleNames[role.ID] = role.Name
		if role.SystemKey != nil && slices.Contains([]string{"supervisor", "trainee", "visitor"}, *role.SystemKey) {
			membership = *role.SystemKey
		}
	}
	preferences, err := queries.ListPreferencesOfAccount(ctx, *p.accountID)
	if err != nil {
		return nil, fmt.Errorf("list preferences: %w", err)
	}
	chosen := map[uuid.UUID]notifyrulesdb.NotificationRulePreference{}
	for _, preference := range preferences {
		chosen[preference.RuleID] = preference
	}
	granted := map[uuid.UUID]bool{}
	for _, consent := range consents {
		granted[consent.Category.ID] = consent.Category.Basis == BasisRequired ||
			(consent.Granted != nil && *consent.Granted && consent.Current)
	}
	holds := heldPermissions(ctx, queries, p.personID)
	team, err := holds(authorization.WebSignIn)
	if err != nil {
		return nil, err
	}
	var result []ReachingRule
	for _, row := range rules {
		definition, err := ParseDefinition(row.Definition)
		if err != nil {
			return nil, fmt.Errorf("rule %s: %w", row.ID, err)
		}
		var why []string
		var channels []Channel
		trigger, _ := LookupTrigger(definition.Trigger.Event)
		for _, action := range definition.AllActions() {
			channel := action.Channel
			if !channel.AddressesPeople() {
				continue
			}
			// Push notifications belong to the application, so other people get such an action by e-mail or not at all.
			if channel == ChannelPush && !team {
				if action.Push == nil || !action.Push.EmailWithoutDevice {
					continue
				}
				channel = ChannelEmail
			}
			reasons, err := reachReasons(action.Recipients, p.personID, roleNames, membership, trigger, definition, holds)
			if err != nil {
				return nil, err
			}
			if len(reasons) == 0 {
				continue
			}
			for _, reason := range reasons {
				if !slices.Contains(why, reason) {
					why = append(why, reason)
				}
			}
			if !slices.Contains(channels, channel) {
				channels = append(channels, channel)
			}
		}
		if len(channels) == 0 || row.CategoryID == nil {
			continue
		}
		effective := channels
		if preference, ok := chosen[row.ID]; ok {
			effective = nil
			if preference.InApp {
				effective = append(effective, ChannelInApp)
			}
			if preference.Email {
				effective = append(effective, ChannelEmail)
			}
			choice := Preference{InApp: preference.InApp, Email: preference.Email, Push: preference.Push}
			if team && choice.wants(ChannelPush) && (preference.Push != nil || slices.Contains(channels, ChannelPush)) {
				effective = append(effective, ChannelPush)
			}
		}
		result = append(result, ReachingRule{
			RuleID: row.ID, Name: row.Name, Description: row.Description, CategoryID: *row.CategoryID,
			CategoryName: row.CategoryName, Mandatory: row.Mandatory, Why: why, DefaultChannels: channels,
			EffectiveChannels: effective, BlockedByConsent: !granted[*row.CategoryID],
			TriggerSummary: TriggerSummary(definition),
		})
	}
	return result, nil
}

func reachReasons(
	recipients []string,
	personID uuid.UUID,
	roleNames map[uuid.UUID]string,
	membership string,
	trigger Trigger,
	definition Definition,
	holds permissionLookup,
) ([]string, error) {
	var reasons []string
	for _, recipient := range recipients {
		kind, rest, _ := strings.Cut(recipient, ":")
		switch kind {
		case "person":
			if id, err := uuid.Parse(rest); err == nil && id == personID {
				reasons = append(reasons, "The rule names you")
			}
		case "role":
			if id, err := uuid.Parse(rest); err == nil {
				if name, ok := roleNames[id]; ok {
					reasons = append(reasons, "Because you hold the role "+name)
				}
			}
		case "item":
			if allowed, restricted := membershipKeys[rest]; restricted && !slices.Contains(allowed, membership) {
				continue
			}
			if definition.Loop != nil {
				collection, _ := LookupCollection(definition.Loop.Collection)
				for _, choice := range collection.Recipients {
					if choice.Key == rest {
						reasons = append(reasons, "When you are: "+lowerFirst(choice.Label))
					}
				}
			}
		default:
			possible, err := canBe(recipient, membership, trigger, holds)
			if err != nil {
				return nil, err
			}
			if !possible {
				continue
			}
			label := recipient
			choices := trigger.Recipients
			if definition.Trigger.Type == TriggerSchedule {
				choices = OpenDayRecipients()
			}
			for _, choice := range choices {
				if choice.Key == recipient {
					label = choice.Label
				}
			}
			reasons = append(reasons, "When you are: "+lowerFirst(label))
		}
	}
	return reasons, nil
}

// PendingConsents lists the consent categories a person has not answered at the category's current text. The entrance
// tablet shows them right after a check-in.
func (s *Service) PendingConsents(ctx context.Context, personID uuid.UUID) ([]Category, error) {
	rows, err := notifyrulesdb.New(s.pool).ListPendingConsentCategories(ctx, personID)
	if err != nil {
		return nil, fmt.Errorf("list pending consents: %w", err)
	}
	items := make([]Category, 0, len(rows))
	for _, row := range rows {
		items = append(items, categoryFromRow(notifyrulesdb.GetCategoryRow(row)))
	}
	return items, nil
}
