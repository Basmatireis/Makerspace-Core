package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
)

// GetTerminalPriceCatalogue serves the price lookup of the entrance kiosk. Like the terminal context it needs the
// device credential and nothing else: the lookup is open to everybody at the tablet.
func (s *Server) GetTerminalPriceCatalogue(
	ctx context.Context,
	_ openapi.GetTerminalPriceCatalogueRequestObject,
) (openapi.GetTerminalPriceCatalogueResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	catalogue, err := s.machineLogbook.KioskPriceCatalogue(ctx, device)
	if err != nil {
		return nil, err
	}
	body := openapi.TerminalPriceCatalogue{
		Groups:    make([]openapi.TerminalPriceGroup, len(catalogue.Groups)),
		Processes: make([]openapi.TerminalPriceProcess, len(catalogue.Processes)),
		Machines:  make([]openapi.TerminalPriceMachine, len(catalogue.Machines)),
		Materials: make([]openapi.TerminalPriceMaterial, len(catalogue.Materials)),
	}
	for i, group := range catalogue.Groups {
		body.Groups[i] = openapi.TerminalPriceGroup{Id: group.ID, Name: group.Name}
	}
	for i, process := range catalogue.Processes {
		body.Processes[i] = openapi.TerminalPriceProcess{Id: process.ID, Name: process.Name}
	}
	for i, machine := range catalogue.Machines {
		body.Machines[i] = openapi.TerminalPriceMachine{
			Id: machine.ID, Name: machine.Name, ProcessId: machine.ProcessID, Rates: kioskPriceRates(machine.Rates),
		}
	}
	for i, material := range catalogue.Materials {
		body.Materials[i] = openapi.TerminalPriceMaterial{
			Id:         material.ID,
			Name:       material.Name,
			Category:   material.Category,
			Unit:       openapi.MaterialUnit(material.Unit),
			CountLabel: nullableString(material.CountLabel),
			ColorName:  nullableString(material.ColorName),
			ColorHex:   nullableString(material.Hex),
			ProcessIds: kioskPriceIDs(material.ProcessIDs),
			Rates:      kioskPriceRates(material.Rates),
		}
	}
	return openapi.GetTerminalPriceCatalogue200JSONResponse{
		Body:    body,
		Headers: openapi.GetTerminalPriceCatalogue200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func kioskPriceRates(rates []machinelogbook.KioskPriceRate) []openapi.TerminalPriceRate {
	result := make([]openapi.TerminalPriceRate, len(rates))
	for i, rate := range rates {
		result[i] = openapi.TerminalPriceRate{GroupId: rate.GroupID, Rate: rate.Rate}
	}
	return result
}

func kioskPriceIDs(ids []uuid.UUID) []openapi.UUIDv7 {
	result := make([]openapi.UUIDv7, len(ids))
	copy(result, ids)
	return result
}
