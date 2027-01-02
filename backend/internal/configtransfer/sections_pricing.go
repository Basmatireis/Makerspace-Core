package configtransfer

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	configtransferdb "github.com/Basmatireis/Makerspace-Core/backend/internal/configtransfer/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Pricing: groups by name, listed in the order they are checked; their active rules by kind and target (process or
// material type by name, and the measure); the roles and kinds of organization in them. An overwrite deactivates groups
// and rules missing from the file instead of deleting them. Files of releases before the normal prices (migration
// 00199) list the groups by name and give each role a priority, from which the order is derived.

type pricingRuleEntry struct {
	Kind         string  `json:"kind"`
	Process      *string `json:"process"`
	MaterialType *string `json:"materialType"`
	// Variant is the name of one of the material type's variants (kind material only); absent prices the whole type.
	// It is left out when empty so files without variant rules stay readable by releases that predate variants.
	Variant *string `json:"variant,omitempty"`
	Measure *string `json:"measure"`
	Rate    string  `json:"rate"`
}

type pricingGroupEntry struct {
	Name        string             `json:"name"`
	Description *string            `json:"description"`
	Active      bool               `json:"active"`
	IsDefault   bool               `json:"isDefault"`
	Rules       []pricingRuleEntry `json:"rules"`
}

type rolePricingEntry struct {
	Role         string `json:"role"`
	PricingGroup string `json:"pricingGroup"`
	// Priority is read from older files only.
	Priority *int32 `json:"priority,omitempty"`
}

type kindPricingEntry struct {
	OrganizationKind string `json:"organizationKind"`
	PricingGroup     string `json:"pricingGroup"`
}

type pricingData struct {
	Groups            []pricingGroupEntry `json:"groups"`
	RolePricingGroups []rolePricingEntry  `json:"rolePricingGroups"`
	// OrganizationKinds is absent in older files.
	OrganizationKinds []kindPricingEntry `json:"organizationKinds,omitempty"`
}

func pricingSection() section {
	return define(
		SectionPricing,
		permissions(authorization.PricingRead),
		permissions(authorization.PricingManage),
		exportPricing,
		validatePricing,
		applyPricing,
	)
}

func ruleKey(rule pricingRuleEntry) string {
	target := ""
	if rule.Process != nil {
		target = nameKey(*rule.Process)
	}
	material := ""
	if rule.MaterialType != nil {
		material = nameKey(*rule.MaterialType)
	}
	variant := ""
	if rule.Variant != nil {
		variant = nameKey(*rule.Variant)
	}
	measure := ""
	if rule.Measure != nil {
		measure = *rule.Measure
	}
	return rule.Kind + "\x00" + target + "\x00" + material + "\x00" + variant + "\x00" + measure
}

// validatePricing checks the pricing section on its own. Whether a variant exists in its material type cannot be
// decided here: sections validate independently, and a pricing-only file refers to the importing instance's types. The
// apply step resolves the type and variant names and reports an unknown variant as a pricing_target_missing conflict,
// which includes the variants the same import adds through the materialTypes section before it.
func validatePricing(data *pricingData) error {
	if data.Groups == nil {
		data.Groups = []pricingGroupEntry{}
	}
	if data.RolePricingGroups == nil {
		data.RolePricingGroups = []rolePricingEntry{}
	}
	names := make([]*string, len(data.Groups))
	defaults := 0
	for i := range data.Groups {
		group := &data.Groups[i]
		names[i] = &group.Name
		group.Description = trimmed(group.Description)
		if group.IsDefault {
			defaults++
			if !group.Active {
				return fmt.Errorf("the default pricing group %q must be active", group.Name)
			}
		}
		if group.Rules == nil {
			group.Rules = []pricingRuleEntry{}
		}
		if len(group.Rules) > maxEntriesPerSection {
			return fmt.Errorf("pricing group %q has too many rules", group.Name)
		}
		seen := map[string]bool{}
		for j := range group.Rules {
			rule := &group.Rules[j]
			rule.Process, rule.MaterialType, rule.Measure = trimmed(rule.Process), trimmed(rule.MaterialType),
				trimmed(rule.Measure)
			rule.Variant = trimmed(rule.Variant)
			if rule.Variant != nil && (rule.Kind != string(machinelogbook.PricingRuleMaterial) || rule.MaterialType == nil) {
				return fmt.Errorf("a rule of pricing group %q names a variant but is not a material rule", group.Name)
			}
			if rule.Variant != nil && utf8.RuneCountInString(*rule.Variant) > 80 {
				return fmt.Errorf("a variant name of pricing group %q is longer than 80 characters", group.Name)
			}
			rate, err := normalizeDecimal(&rule.Rate)
			if err != nil || rate == nil {
				return fmt.Errorf("a rule of pricing group %q has an invalid rate", group.Name)
			}
			rule.Rate = *rate
			if seen[ruleKey(*rule)] {
				return fmt.Errorf("pricing group %q prices the same target twice", group.Name)
			}
			seen[ruleKey(*rule)] = true
		}
	}
	if defaults > 1 {
		return errors.New("at most one pricing group can be the default")
	}
	if err := checkNames("pricing group", names, 120); err != nil {
		return err
	}
	roles, priorities := map[string]bool{}, map[int32]bool{}
	for i := range data.RolePricingGroups {
		entry := &data.RolePricingGroups[i]
		entry.Role, entry.PricingGroup = strings.TrimSpace(entry.Role), strings.TrimSpace(entry.PricingGroup)
		if roles[nameKey(entry.Role)] {
			return errors.New("each role can appear once in the role pricing groups")
		}
		roles[nameKey(entry.Role)] = true
		if entry.Priority != nil {
			if priorities[*entry.Priority] {
				return errors.New("each priority can appear once in the role pricing groups")
			}
			priorities[*entry.Priority] = true
		}
	}
	kinds := map[string]bool{}
	for i := range data.OrganizationKinds {
		entry := &data.OrganizationKinds[i]
		entry.PricingGroup = strings.TrimSpace(entry.PricingGroup)
		if kinds[entry.OrganizationKind] {
			return errors.New("each organization kind can appear once in the pricing section")
		}
		if !slices.Contains([]string{"company", "institute", "association", "other"}, entry.OrganizationKind) {
			return fmt.Errorf("%q is not an organization kind", entry.OrganizationKind)
		}
		kinds[entry.OrganizationKind] = true
	}
	return nil
}

type storedGroup struct {
	row   configtransferdb.ListPricingGroupsRow
	rules []configtransferdb.ListActivePricingRulesRow
}

func loadPricing(ctx context.Context, q *configtransferdb.Queries) ([]storedGroup, error) {
	groups, err := q.ListPricingGroups(ctx)
	if err != nil {
		return nil, err
	}
	rules, err := q.ListActivePricingRules(ctx)
	if err != nil {
		return nil, err
	}
	byGroup := map[uuid.UUID][]configtransferdb.ListActivePricingRulesRow{}
	for _, rule := range rules {
		byGroup[rule.PricingGroupID] = append(byGroup[rule.PricingGroupID], rule)
	}
	result := make([]storedGroup, 0, len(groups))
	for _, group := range groups {
		result = append(result, storedGroup{row: group, rules: byGroup[group.ID]})
	}
	return result, nil
}

func ruleEntry(row configtransferdb.ListActivePricingRulesRow) pricingRuleEntry {
	rate := ""
	if text := numericText(row.Rate); text != nil {
		rate = *text
	}
	return pricingRuleEntry{
		Kind:         row.Kind,
		Process:      row.ProcessName,
		MaterialType: row.MaterialTypeName,
		Variant:      row.VariantName,
		Measure:      row.Measure,
		Rate:         rate,
	}
}

func exportPricing(ctx context.Context, q *configtransferdb.Queries) (pricingData, error) {
	groups, err := loadPricing(ctx, q)
	if err != nil {
		return pricingData{}, err
	}
	data := pricingData{Groups: make([]pricingGroupEntry, 0, len(groups)), RolePricingGroups: []rolePricingEntry{}}
	for _, group := range groups {
		entry := pricingGroupEntry{
			Name:        group.row.Name,
			Description: group.row.Description,
			Active:      group.row.Active,
			IsDefault:   group.row.IsDefault,
			Rules:       make([]pricingRuleEntry, 0, len(group.rules)),
		}
		for _, rule := range group.rules {
			entry.Rules = append(entry.Rules, ruleEntry(rule))
		}
		data.Groups = append(data.Groups, entry)
	}
	mapping, err := q.ListRolePricingGroups(ctx)
	if err != nil {
		return pricingData{}, err
	}
	for _, row := range mapping {
		data.RolePricingGroups = append(data.RolePricingGroups, rolePricingEntry{
			Role:         row.RoleName,
			PricingGroup: row.PricingGroupName,
		})
	}
	kinds, err := q.ListOrganizationKindPricingGroups(ctx)
	if err != nil {
		return pricingData{}, err
	}
	for _, row := range kinds {
		data.OrganizationKinds = append(data.OrganizationKinds, kindPricingEntry{
			OrganizationKind: row.OrganizationKind,
			PricingGroup:     row.PricingGroupName,
		})
	}
	return data, nil
}

// ruleChange is one write needed to make a group's active rules equal the file.
type ruleChange struct {
	create     *pricingRuleEntry
	update     *configtransferdb.ListActivePricingRulesRow
	deactivate *configtransferdb.ListActivePricingRulesRow
	rate       string
}

func planRules(current []configtransferdb.ListActivePricingRulesRow, desired []pricingRuleEntry) []ruleChange {
	byKey := map[string]configtransferdb.ListActivePricingRulesRow{}
	for _, row := range current {
		byKey[ruleKey(ruleEntry(row))] = row
	}
	changes := []ruleChange{}
	wanted := map[string]bool{}
	for i := range desired {
		rule := desired[i]
		key := ruleKey(rule)
		wanted[key] = true
		row, found := byKey[key]
		switch {
		case !found:
			changes = append(changes, ruleChange{create: &rule})
		case ruleEntry(row).Rate != rule.Rate:
			changes = append(changes, ruleChange{update: &row, rate: rule.Rate})
		}
	}
	for _, row := range current {
		if !wanted[ruleKey(ruleEntry(row))] {
			changes = append(changes, ruleChange{deactivate: &row})
		}
	}
	return changes
}

func summarizeRules(changes []ruleChange) string {
	var created, updated, deactivated int
	for _, change := range changes {
		switch {
		case change.create != nil:
			created++
		case change.update != nil:
			updated++
		default:
			deactivated++
		}
	}
	if created+updated+deactivated == 0 {
		return ""
	}
	return fmt.Sprintf("Rules: %d created, %d updated, %d deactivated.", created, updated, deactivated)
}

type targetIDs struct {
	processes, materialTypes map[string]uuid.UUID
	// variants maps a material type id and a variant name to the variant's id.
	variants map[variantRef]uuid.UUID
}

type variantRef struct {
	materialType uuid.UUID
	name         string
}

func (t targetIDs) resolve(rule pricingRuleEntry) (processID, materialTypeID, variantID *uuid.UUID, problem string) {
	if rule.Process != nil {
		id, ok := t.processes[nameKey(*rule.Process)]
		if !ok {
			return nil, nil, nil, fmt.Sprintf("The process %q does not exist.", *rule.Process)
		}
		processID = &id
	}
	if rule.MaterialType != nil {
		id, ok := t.materialTypes[nameKey(*rule.MaterialType)]
		if !ok {
			return nil, nil, nil, fmt.Sprintf("The material type %q does not exist.", *rule.MaterialType)
		}
		materialTypeID = &id
		if rule.Variant != nil {
			variant, ok := t.variants[variantRef{id, nameKey(*rule.Variant)}]
			if !ok {
				return nil, nil, nil, fmt.Sprintf("The material type %q has no variant %q.", *rule.MaterialType, *rule.Variant)
			}
			variantID = &variant
		}
	}
	return processID, materialTypeID, variantID, ""
}

func variantIDs(ctx context.Context, q *configtransferdb.Queries) (map[variantRef]uuid.UUID, error) {
	rows, err := q.ListMaterialTypeVariants(ctx)
	if err != nil {
		return nil, err
	}
	result := make(map[variantRef]uuid.UUID, len(rows))
	for _, row := range rows {
		result[variantRef{row.MaterialTypeID, nameKey(row.Name)}] = row.ID
	}
	return result, nil
}

func pricingGroupRow(ctx context.Context, tx pgx.Tx, id uuid.UUID) (configtransferdb.ListPricingGroupsRow, error) {
	rows, err := configtransferdb.New(tx).ListPricingGroups(ctx)
	if err != nil {
		return configtransferdb.ListPricingGroupsRow{}, err
	}
	for _, row := range rows {
		if row.ID == id {
			return row, nil
		}
	}
	return configtransferdb.ListPricingGroupsRow{}, fmt.Errorf("pricing group %s disappeared", id)
}

func (r *run) applyRuleChanges(tx pgx.Tx, groupID uuid.UUID, changes []ruleChange, targets targetIDs) error {
	logbook := r.svc.MachineLogbook
	for _, change := range changes {
		var err error
		switch {
		case change.create != nil:
			processID, materialTypeID, variantID, _ := targets.resolve(*change.create)
			_, err = logbook.CreatePricingRuleTx(
				r.ctx, tx, r.p, groupID, machinelogbook.PricingRuleKind(change.create.Kind), processID,
				materialTypeID, variantID, change.create.Measure, change.create.Rate, r.requestID,
			)
		case change.update != nil:
			row := change.update
			_, err = logbook.UpdatePricingRuleTx(
				r.ctx, tx, r.p, row.ID, row.Version, machinelogbook.PricingRuleKind(row.Kind), row.ProcessID,
				row.MaterialTypeID, row.MaterialTypeVariantID, row.Measure, change.rate, true, r.requestID,
			)
		default:
			row := change.deactivate
			_, err = logbook.UpdatePricingRuleTx(
				r.ctx, tx, r.p, row.ID, row.Version, machinelogbook.PricingRuleKind(row.Kind), row.ProcessID,
				row.MaterialTypeID, row.MaterialTypeVariantID, row.Measure, ruleEntry(*row).Rate, false, r.requestID,
			)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func applyPricing(r *run, data *pricingData) (func() error, error) {
	groups, err := loadPricing(r.ctx, r.q)
	if err != nil {
		return nil, err
	}
	var targets targetIDs
	if targets.processes, err = processIDsByName(r.ctx, r.q); err != nil {
		return nil, err
	}
	if targets.materialTypes, err = materialTypeIDs(r.ctx, r.q); err != nil {
		return nil, err
	}
	if targets.variants, err = variantIDs(r.ctx, r.q); err != nil {
		return nil, err
	}
	existing := map[string]storedGroup{}
	for _, group := range groups {
		existing[nameKey(group.row.Name)] = group
	}
	fileHasDefault := slices.ContainsFunc(data.Groups, func(g pricingGroupEntry) bool { return g.IsDefault })
	inFile := map[string]bool{}
	for _, item := range data.Groups {
		inFile[nameKey(item.Name)] = true
		current, found := existing[nameKey(item.Name)]
		if found && r.mode == ModeInsert {
			r.skip(item.Name, reasonExists)
			continue
		}
		problem := ""
		for _, rule := range item.Rules {
			if _, _, _, problem = targets.resolve(rule); problem != "" {
				break
			}
		}
		if problem != "" {
			r.conflict(item.Name, "pricing_target_missing", problem)
			continue
		}
		isDefault := item.IsDefault
		if found && !fileHasDefault {
			isDefault = current.row.IsDefault && item.Active
		}
		if !found {
			changes := planRules(nil, item.Rules)
			_, err = r.attempt(item.Name, ActionCreate, summarizeRules(changes), func(tx pgx.Tx) error {
				created, err := r.svc.MachineLogbook.CreatePricingGroupTx(
					r.ctx, tx, r.p, item.Name, item.Description, isDefault, r.requestID,
				)
				if err != nil {
					return err
				}
				if err := r.applyRuleChanges(tx, created.ID, changes, targets); err != nil {
					return err
				}
				if item.Active {
					return nil
				}
				_, err = r.svc.MachineLogbook.UpdatePricingGroupTx(
					r.ctx, tx, r.p, created.ID, created.Version, item.Name, item.Description, false, false, r.requestID,
				)
				return err
			})
			if err != nil {
				return nil, err
			}
			continue
		}
		changes := planRules(current.rules, item.Rules)
		groupChanged := current.row.Name != item.Name || !sameText(current.row.Description, item.Description) ||
			current.row.Active != item.Active || current.row.IsDefault != isDefault
		if !groupChanged && len(changes) == 0 {
			r.skip(item.Name, reasonUnchanged)
			continue
		}
		_, err = r.attempt(item.Name, ActionUpdate, summarizeRules(changes), func(tx pgx.Tx) error {
			logbook := r.svc.MachineLogbook
			if len(changes) > 0 && !current.row.Active {
				// New rules need an active group; the final state is set below.
				if _, err := logbook.UpdatePricingGroupTx(
					r.ctx, tx, r.p, current.row.ID, current.row.Version, current.row.Name, current.row.Description,
					true, false, r.requestID,
				); err != nil {
					return err
				}
			}
			if err := r.applyRuleChanges(tx, current.row.ID, changes, targets); err != nil {
				return err
			}
			fresh, err := pricingGroupRow(r.ctx, tx, current.row.ID)
			if err != nil {
				return err
			}
			if fresh.Name == item.Name && sameText(fresh.Description, item.Description) && fresh.Active == item.Active &&
				fresh.IsDefault == isDefault {
				return nil
			}
			_, err = logbook.UpdatePricingGroupTx(
				r.ctx, tx, r.p, fresh.ID, fresh.Version, item.Name, item.Description, item.Active, isDefault, r.requestID,
			)
			return err
		})
		if err != nil {
			return nil, err
		}
	}
	if r.mode == ModeOverwrite {
		if err := applyGroupOrder(r, data); err != nil {
			return nil, err
		}
	}
	if err := applyPricingMembers(r, data); err != nil {
		return nil, err
	}
	return func() error {
		for _, group := range groups {
			if inFile[nameKey(group.row.Name)] {
				continue
			}
			fresh, err := pricingGroupRow(r.ctx, r.tx, group.row.ID)
			if err != nil {
				return err
			}
			if !fresh.Active {
				r.keep(fresh.Name, "Pricing groups cannot be deleted; it stays inactive.")
				continue
			}
			if _, err := r.attempt(fresh.Name, ActionDeactivate, "Pricing groups cannot be deleted.", func(tx pgx.Tx) error {
				_, err := r.svc.MachineLogbook.UpdatePricingGroupTx(
					r.ctx, tx, r.p, fresh.ID, fresh.Version, fresh.Name, fresh.Description, false, false, r.requestID,
				)
				return err
			}); err != nil {
				return err
			}
		}
		return nil
	}, nil
}

const groupOrderItem = "Order of the pricing groups"

// fileGroupOrder is the order in which the file wants its groups checked.
func fileGroupOrder(data *pricingData) []string {
	priority := map[string]int32{}
	for _, entry := range data.RolePricingGroups {
		if entry.Priority != nil {
			key := nameKey(entry.PricingGroup)
			priority[key] = max(priority[key], *entry.Priority)
		}
	}
	order := make([]string, 0, len(data.Groups))
	for _, group := range data.Groups {
		order = append(order, nameKey(group.Name))
	}
	slices.SortStableFunc(order, func(a, b string) int { return int(priority[b]) - int(priority[a]) })
	return order
}

// applyGroupOrder checks the groups in the order of the file; groups the file does not name come after them.
func applyGroupOrder(r *run, data *pricingData) error {
	rows, err := r.q.ListPricingGroups(r.ctx)
	if err != nil {
		return err
	}
	current := make([]uuid.UUID, 0, len(rows))
	byName := map[string]uuid.UUID{}
	for _, row := range rows {
		if !row.IsDefault {
			current = append(current, row.ID)
			byName[nameKey(row.Name)] = row.ID
		}
	}
	desired := make([]uuid.UUID, 0, len(current))
	for _, name := range fileGroupOrder(data) {
		if id, ok := byName[name]; ok {
			desired = append(desired, id)
		}
	}
	for _, id := range current {
		if !slices.Contains(desired, id) {
			desired = append(desired, id)
		}
	}
	if slices.Equal(current, desired) {
		return nil
	}
	_, err = r.attempt(groupOrderItem, ActionUpdate, "", func(tx pgx.Tx) error {
		return r.svc.MachineLogbook.OrderPricingGroupsTx(r.ctx, tx, r.p, desired, r.requestID)
	})
	return err
}

// pricingMember is a role or a kind of organization together with the group it is in and the one the file wants.
type pricingMember struct {
	name             string
	input            machinelogbook.PricingMemberInput
	current, desired *uuid.UUID
	inFile, resolved bool
}

func applyPricingMembers(r *run, data *pricingData) error {
	groupRows, err := r.q.ListPricingGroups(r.ctx)
	if err != nil {
		return err
	}
	groups := map[string]configtransferdb.ListPricingGroupsRow{}
	for _, row := range groupRows {
		groups[nameKey(row.Name)] = row
	}
	want := func(member *pricingMember, name string) {
		group, found := groups[nameKey(name)]
		member.name, member.inFile, member.resolved = member.name+" → "+name, true, found
		// Members of the default group are not stored: whoever is in no other group pays the normal prices.
		if found && !group.IsDefault {
			member.desired = &group.ID
		}
	}
	roleRows, err := r.q.ListRoles(r.ctx)
	if err != nil {
		return err
	}
	mapped, err := r.q.ListRolePricingGroups(r.ctx)
	if err != nil {
		return err
	}
	members := []*pricingMember{}
	roles := map[string]*pricingMember{}
	for _, row := range roleRows {
		member := &pricingMember{name: row.Name, input: machinelogbook.PricingMemberInput{RoleID: &row.ID}}
		for _, m := range mapped {
			if m.RoleID == row.ID {
				member.current = &m.PricingGroupID
			}
		}
		members = append(members, member)
		roles[nameKey(row.Name)] = member
	}
	for _, entry := range data.RolePricingGroups {
		member, found := roles[nameKey(entry.Role)]
		if !found {
			member = &pricingMember{name: entry.Role}
			members = append(members, member)
		}
		want(member, entry.PricingGroup)
		member.resolved = member.resolved && found
	}
	kindRows, err := r.q.ListOrganizationKindPricingGroups(r.ctx)
	if err != nil {
		return err
	}
	kinds := map[string]*pricingMember{}
	kindMember := func(name string) *pricingMember {
		if kinds[name] == nil {
			kind := machinelogbook.OrganizationKind(name)
			kinds[name] = &pricingMember{name: name, input: machinelogbook.PricingMemberInput{Kind: &kind}}
			members = append(members, kinds[name])
		}
		return kinds[name]
	}
	for _, row := range kindRows {
		kindMember(row.OrganizationKind).current = &row.PricingGroupID
	}
	for _, entry := range data.OrganizationKinds {
		want(kindMember(entry.OrganizationKind), entry.PricingGroup)
	}
	for _, member := range members {
		if err := applyPricingMember(r, member); err != nil {
			return err
		}
	}
	return nil
}

func applyPricingMember(r *run, member *pricingMember) error {
	action := ActionUpdate
	switch {
	case !member.inFile && (r.mode == ModeInsert || member.current == nil):
		return nil
	case member.inFile && !member.resolved:
		r.conflict(member.name, "pricing_mapping_unresolved", "The role or the pricing group does not exist.")
		return nil
	case member.inFile && r.mode == ModeInsert && member.current != nil:
		r.skip(member.name, reasonExists)
		return nil
	case member.current == nil && member.desired == nil,
		member.current != nil && member.desired != nil && *member.current == *member.desired:
		r.skip(member.name, reasonUnchanged)
		return nil
	case member.current == nil:
		action = ActionCreate
	case member.desired == nil:
		action = ActionDelete
	}
	input := member.input
	input.PricingGroupID = member.desired
	_, err := r.attempt(member.name, action, "", func(tx pgx.Tx) error {
		return r.svc.MachineLogbook.SetPricingMemberTx(r.ctx, tx, r.p, input, r.requestID)
	})
	return err
}
