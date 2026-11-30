package machinelogbook

import (
	"context"
	"net/http"

	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
)

// KioskPriceGroup is an active pricing group of the price lookup.
type KioskPriceGroup struct {
	ID   uuid.UUID
	Name string
}

// KioskPriceProcess names a process the lookup filters by.
type KioskPriceProcess struct {
	ID   uuid.UUID
	Name string
}

// KioskPriceRate is the rate of one pricing group; groups without a rate have no entry.
type KioskPriceRate struct {
	GroupID uuid.UUID
	Rate    string
}

// KioskPriceMachine is a machine with a runtime rate, priced per hour.
type KioskPriceMachine struct {
	ID        uuid.UUID
	Name      string
	ProcessID uuid.UUID
	Rates     []KioskPriceRate
}

// KioskPriceMaterial is an inventory article with a rate, priced per unit of the article.
type KioskPriceMaterial struct {
	ID                         uuid.UUID
	Name, Category, Unit       string
	CountLabel, ColorName, Hex *string
	ProcessIDs                 []uuid.UUID
	Rates                      []KioskPriceRate
}

// KioskPriceCatalogue is everything the kiosk's price lookup shows: no stock, no costs.
type KioskPriceCatalogue struct {
	Groups    []KioskPriceGroup
	Processes []KioskPriceProcess
	Machines  []KioskPriceMachine
	Materials []KioskPriceMaterial
}

// KioskPriceCatalogue answers the price lookup of an entrance kiosk. The lookup is open to everybody at the tablet,
// so the only authorization is the device itself: it must be an entrance kiosk, and a staff session or any other
// principal is not consulted. The rates come from the same rules as QuotePrice (runtimeRuleFor, articleRuleFor and
// ruleRateIn), for every active pricing group.
func (s *Service) KioskPriceCatalogue(
	ctx context.Context,
	device manageddevices.DeviceContext,
) (KioskPriceCatalogue, error) {
	if !device.KioskEnabled {
		return KioskPriceCatalogue{}, apperror.New(
			http.StatusForbidden, "device_not_kiosk", "This managed device is not configured as an entrance kiosk",
		)
	}
	q := machinelogbookdb.New(s.pool)
	groups, err := q.ListPricingGroups(ctx)
	if err != nil {
		return KioskPriceCatalogue{}, err
	}
	machines, err := q.ListKioskPriceMachines(ctx)
	if err != nil {
		return KioskPriceCatalogue{}, err
	}
	materials, err := q.ListKioskPriceMaterials(ctx)
	if err != nil {
		return KioskPriceCatalogue{}, err
	}
	processes, err := q.ListKioskPriceProcesses(ctx)
	if err != nil {
		return KioskPriceCatalogue{}, err
	}
	typeProcesses, err := q.ListKioskPriceTypeProcesses(ctx)
	if err != nil {
		return KioskPriceCatalogue{}, err
	}
	processesOfType := map[uuid.UUID][]uuid.UUID{}
	for _, row := range typeProcesses {
		processesOfType[row.MaterialTypeID] = append(processesOfType[row.MaterialTypeID], row.ProcessID)
	}

	catalogue := KioskPriceCatalogue{
		Groups:    []KioskPriceGroup{},
		Processes: []KioskPriceProcess{},
		Machines:  make([]KioskPriceMachine, len(machines)),
		Materials: make([]KioskPriceMaterial, len(materials)),
	}
	for i, machine := range machines {
		catalogue.Machines[i] = KioskPriceMachine{
			ID: machine.ID, Name: machine.Name, ProcessID: machine.ProcessID, Rates: []KioskPriceRate{},
		}
	}
	for i, material := range materials {
		ids := processesOfType[material.MaterialTypeID]
		if !material.MachineUse || ids == nil {
			ids = []uuid.UUID{}
		}
		catalogue.Materials[i] = KioskPriceMaterial{
			ID: material.ID, Name: material.Name, Category: material.MaterialTypeName, Unit: material.Unit,
			CountLabel: material.CountLabel, ColorName: material.ColorName, Hex: material.ColorHex,
			ProcessIDs: ids, Rates: []KioskPriceRate{},
		}
	}
	for _, group := range groups {
		if !group.Active {
			continue
		}
		catalogue.Groups = append(catalogue.Groups, KioskPriceGroup{ID: group.ID, Name: group.Name})
		rules, err := q.GetActivePricingRulesByGroup(ctx, group.ID)
		if err != nil {
			return KioskPriceCatalogue{}, err
		}
		for i, machine := range machines {
			if rule := runtimeRuleFor(rules, machine.ProcessID); rule != nil {
				catalogue.Machines[i].Rates = append(catalogue.Machines[i].Rates, KioskPriceRate{
					GroupID: group.ID, Rate: *decimalPointer(decimalFromNumeric(rule.Rate)),
				})
			}
		}
		for i, material := range materials {
			typeID, id := material.MaterialTypeID, material.ID
			rule, _ := articleRuleFor(rules, &id, &typeID, material.VariantID, material.Unit, material.MachineUse)
			if rule != nil {
				catalogue.Materials[i].Rates = append(catalogue.Materials[i].Rates, KioskPriceRate{
					GroupID: group.ID, Rate: *decimalPointer(ruleRateIn(rule, material.Unit)),
				})
			}
		}
	}

	// Without any rate there is nothing to look up; only processes that remain in use are offered.
	usedProcesses := map[uuid.UUID]bool{}
	priced := catalogue.Machines[:0]
	for _, machine := range catalogue.Machines {
		if len(machine.Rates) > 0 {
			priced = append(priced, machine)
			usedProcesses[machine.ProcessID] = true
		}
	}
	catalogue.Machines = priced
	pricedMaterials := catalogue.Materials[:0]
	for _, material := range catalogue.Materials {
		if len(material.Rates) > 0 {
			pricedMaterials = append(pricedMaterials, material)
			for _, id := range material.ProcessIDs {
				usedProcesses[id] = true
			}
		}
	}
	catalogue.Materials = pricedMaterials
	for _, process := range processes {
		if usedProcesses[process.ID] {
			catalogue.Processes = append(catalogue.Processes, KioskPriceProcess{ID: process.ID, Name: process.Name})
		}
	}
	return catalogue, nil
}
