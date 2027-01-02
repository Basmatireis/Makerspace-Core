package machinelogbook

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pricelist"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// PriceListLayout is how the price list is laid out.
type PriceListLayout string

// The layouts: a notice for the wall and the list of every article.
const (
	PriceListNotice PriceListLayout = "notice"
	PriceListFull   PriceListLayout = "full"
)

// PriceListInput chooses what the price list shows. Without GroupIDs it lists the normal price.
type PriceListInput struct {
	Layout   PriceListLayout
	Language pricelist.Language
	GroupIDs []uuid.UUID
}

// PriceListBrand is the makerspace at the top of the list.
type PriceListBrand struct {
	Organization, Name string
	// Logo is PNG or JPEG data, or nil.
	Logo []byte
}

// PriceListFile is the finished PDF.
type PriceListFile struct {
	Filename string
	Data     []byte
}

// PriceListPDF draws the price list. The rates come from the same rules as QuotePrice.
func (s *Service) PriceListPDF(
	ctx context.Context,
	p authorization.Principal,
	in PriceListInput,
	brand PriceListBrand,
) (PriceListFile, error) {
	for _, permission := range []authorization.Permission{authorization.PricingRead, authorization.InventoryRead} {
		if err := require(p, permission); err != nil {
			return PriceListFile{}, err
		}
	}
	draw, most := pricelist.Notice, pricelist.MaxNoticeGroups
	switch in.Layout {
	case PriceListNotice:
	case PriceListFull:
		draw, most = pricelist.Full, pricelist.MaxFullGroups
	default:
		return PriceListFile{}, apperror.Invalid("unknown layout")
	}
	if in.Language != pricelist.German && in.Language != pricelist.English {
		return PriceListFile{}, apperror.Invalid("unknown language")
	}
	if len(in.GroupIDs) > most {
		return PriceListFile{}, apperror.Invalid(fmt.Sprintf("this layout has room for %d price groups", most))
	}
	list, err := s.priceList(ctx, p, in)
	if err != nil {
		return PriceListFile{}, err
	}
	list.Organization, list.Name, list.Logo = brand.Organization, brand.Name, brand.Logo
	data, err := draw(list)
	if err != nil {
		return PriceListFile{}, err
	}
	name := "price-list-%s.pdf"
	if in.Layout == PriceListNotice {
		name = "price-list-notice-%s.pdf"
	}
	return PriceListFile{Filename: fmt.Sprintf(name, list.Date.Format("2006-01-02")), Data: data}, nil
}

func (s *Service) priceList(ctx context.Context, p authorization.Principal, in PriceListInput) (pricelist.List, error) {
	q := machinelogbookdb.New(s.pool)
	location, err := time.LoadLocation(s.timeZone)
	if err != nil {
		return pricelist.List{}, err
	}
	list := pricelist.List{Language: in.Language, Date: s.now().In(location)}
	groups, err := priceListGroups(ctx, q, in.GroupIDs)
	if err != nil {
		return list, err
	}
	rules := make([][]machinelogbookdb.PricingRule, len(groups))
	for i, group := range groups {
		list.Groups = append(list.Groups, group.Name)
		if rules[i], err = q.GetActivePricingRulesByGroup(ctx, group.ID); err != nil {
			return list, err
		}
	}
	articles, err := q.ListPriceListArticles(ctx)
	if err != nil {
		return list, err
	}
	var last uuid.UUID
	for _, row := range articles {
		unit, factor := priceListUnit(row.Unit, row.CountLabel, in.Language)
		rates := make(pricelist.Rates, len(groups))
		priced := false
		for i := range groups {
			if rule, _ := articleRuleFor(rules[i], &row.ID, &row.MaterialTypeID, row.VariantID, row.Unit); rule != nil {
				rate := ruleRateIn(rule, row.Unit).Mul(factor)
				rates[i], priced = &rate, true
			}
		}
		if !priced {
			continue
		}
		words, err := priceListWords(row, in.Language)
		if err != nil {
			return list, err
		}
		if row.MaterialTypeID != last {
			last = row.MaterialTypeID
			list.Types = append(list.Types, pricelist.Type{Section: words.section, Name: words.typeName})
		}
		current := &list.Types[len(list.Types)-1]
		current.Articles = append(current.Articles, pricelist.Article{
			Number: row.DisplayID, Name: words.article, Variant: words.variant, Hex: deref(row.ColorHex), Unit: unit, Rates: rates,
		})
	}
	// The names of the processes need the same permission as everywhere else.
	if p.Has(authorization.MachinesRead) {
		err = addMachinePrices(ctx, q, &list, rules)
	}
	return list, err
}

// priceListGroups are the chosen active groups in their order, the normal one first.
func priceListGroups(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	chosen []uuid.UUID,
) ([]machinelogbookdb.PricingGroup, error) {
	rows, err := q.ListPricingGroups(ctx)
	if err != nil {
		return nil, err
	}
	groups := []machinelogbookdb.PricingGroup{}
	for _, group := range defaultGroupFirst(rows) {
		if group.Active && (slices.Contains(chosen, group.ID) || (len(chosen) == 0 && group.IsDefault)) {
			groups = append(groups, group)
		}
	}
	if len(groups) == 0 || (len(chosen) > 0 && len(groups) != len(chosen)) {
		return nil, apperror.Invalid("choose active price groups, each once")
	}
	return groups, nil
}

// priceListUnit is the amount a price is given for, in words, and how many of the article's units that is. Prices per
// gram or millilitre are too small to read, so they are given per 100.
func priceListUnit(unit string, countLabel *string, language pricelist.Language) (string, decimal.Decimal) {
	word := func(de, en string) string {
		if language == pricelist.English {
			return "per " + en
		}
		return "je " + de
	}
	dimension, _ := DimensionOf(unit)
	switch dimension {
	case DimensionMass:
		return word("100 g", "100 g"), decimal.NewFromInt(100).Mul(unitRatio(string(UnitGram), unit))
	case DimensionVolume:
		return word("100 ml", "100 ml"), decimal.NewFromInt(100).Mul(unitRatio(string(UnitMilliliter), unit))
	case DimensionLength:
		return word("Meter", "metre"), unitRatio(string(UnitMeter), unit)
	case DimensionArea:
		return word("m²", "m²"), unitRatio(string(UnitSquareMeter), unit)
	}
	if label := strings.TrimSpace(deref(countLabel)); label != "" {
		return word(label, label), decimal.NewFromInt(1)
	}
	return word("Stück", "piece"), decimal.NewFromInt(1)
}

type priceListNames struct{ section, typeName, variant, article string }

// priceListWords names an article in the chosen language. Only the website has names in two languages; what it does
// not name keeps the name of the inventory.
func priceListWords(row machinelogbookdb.ListPriceListArticlesRow, language pricelist.Language) (priceListNames, error) {
	var failed error
	public := func(raw []byte) string {
		if raw == nil || failed != nil {
			return ""
		}
		var text struct {
			De string `json:"de"`
			En string `json:"en"`
		}
		failed = json.Unmarshal(raw, &text)
		if language == pricelist.English && text.En != "" {
			return text.En
		}
		return text.De
	}
	first := func(values ...string) string {
		for _, value := range values {
			if value != "" {
				return value
			}
		}
		return ""
	}
	fallback := map[MaterialKind][2]string{
		KindFilament: {"Filament", "Filament"}, KindConsumable: {"Verbrauchsmaterial", "Consumables"}, KindPart: {"Teile", "Parts"},
	}[MaterialKind(row.TypeKind)]
	if fallback[0] == "" {
		fallback = [2]string{"Weiteres", "Other"}
	}
	section := fallback[0]
	if language == pricelist.English {
		section = fallback[1]
	}
	names := priceListNames{
		section:  first(public(row.SectionName), section),
		typeName: first(public(row.TypePublicName), row.TypeName),
		variant:  first(public(row.VariantPublicName), deref(row.Variant)),
		article:  row.Name,
	}
	color := public(row.ColorPublicName)
	label := first(public(row.PublicName), color)
	switch {
	case label == "":
	case row.ColorName == nil:
		names.article = label
	default:
		// A name of the website stands below its type there, so a colour alone would not tell what it is.
		names.article = strings.Join(slices.DeleteFunc([]string{names.typeName, names.variant, label}, func(s string) bool { return s == "" }), " ")
	}
	return names, failed
}

// addMachinePrices lists what using the machines costs. Time that is free everywhere is one statement instead of a row
// per process.
func addMachinePrices(
	ctx context.Context,
	q *machinelogbookdb.Queries,
	list *pricelist.List,
	rules [][]machinelogbookdb.PricingRule,
) error {
	machines, err := q.ListKioskPriceMachines(ctx)
	if err != nil {
		return err
	}
	rows, err := q.ListKioskPriceProcesses(ctx)
	if err != nil {
		return err
	}
	rows = slices.DeleteFunc(rows, func(process machinelogbookdb.ListKioskPriceProcessesRow) bool {
		return !slices.ContainsFunc(machines, func(m machinelogbookdb.ListKioskPriceMachinesRow) bool { return m.ProcessID == process.ID })
	})
	ids := make([]uuid.UUID, len(rows))
	for i, process := range rows {
		ids[i] = process.ID
	}
	measures, err := q.ListProcessMeasures(ctx, uuidStrings(ids))
	if err != nil {
		return err
	}
	each, hour := "je ", "Stunde"
	if list.Language == pricelist.English {
		each, hour = "per ", "hour"
	}
	ratesOf := func(pick func([]machinelogbookdb.PricingRule) *machinelogbookdb.PricingRule) (rates pricelist.Rates, priced, free bool) {
		rates, free = make(pricelist.Rates, len(rules)), true
		for i := range rules {
			rule := pick(rules[i])
			if rule == nil {
				free = false
				continue
			}
			rate := decimalFromNumeric(rule.Rate)
			rates[i], priced = &rate, true
			free = free && rate.IsZero()
		}
		return rates, priced, free
	}
	type price struct {
		pricelist.Machine
		time bool
	}
	prices := []price{}
	list.FreeTime = len(rows) > 0
	for _, process := range rows {
		rates, priced, free := ratesOf(func(rules []machinelogbookdb.PricingRule) *machinelogbookdb.PricingRule {
			return runtimeRuleFor(rules, process.ID)
		})
		list.FreeTime = list.FreeTime && free
		if priced {
			prices = append(prices, price{pricelist.Machine{Name: process.Name, Unit: each + hour, Rates: rates}, true})
		}
		for _, measure := range measures {
			if measure.ProcessID != process.ID {
				continue
			}
			rates, priced, free := ratesOf(func(rules []machinelogbookdb.PricingRule) *machinelogbookdb.PricingRule {
				return measureRuleFor(rules, process.ID, measure.Key)
			})
			if priced && !free {
				block := measure.BlockSize
				for _, group := range rules {
					// The rule keeps the block it was priced for, as on a job.
					if rule := measureRuleFor(group, process.ID, measure.Key); rule != nil && rule.BlockSize != nil {
						block = *rule.BlockSize
						break
					}
				}
				unit := each + measure.Unit
				if block > 1 {
					unit = fmt.Sprintf("%s%d %s", each, block, measure.Unit)
				}
				prices = append(prices, price{pricelist.Machine{Name: process.Name, Unit: unit, Rates: rates}, false})
			}
		}
	}
	for _, price := range prices {
		if !price.time || !list.FreeTime {
			list.Machines = append(list.Machines, price.Machine)
		}
	}
	return nil
}

func measureRuleFor(rules []machinelogbookdb.PricingRule, processID uuid.UUID, measure string) *machinelogbookdb.PricingRule {
	for i := range rules {
		rule := &rules[i]
		if PricingRuleKind(rule.Kind) == PricingRuleMachineMeasure && sameUUID(rule.ProcessID, &processID) &&
			rule.Measure != nil && *rule.Measure == measure {
			return rule
		}
	}
	return nil
}
