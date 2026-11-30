package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors"
	"github.com/oapi-codegen/nullable"
)

// Machines & spools of a kiosk's unlocked staff area: the printers with their slots, mounting and unmounting, keeping
// a mounted spool against the printer's report, and registering a new spool. Like Jobs & runs, every operation runs as
// the kiosk's staff principal and the responses carry no prices.

func (s *Server) ListTerminalStaffPrinters(
	ctx context.Context,
	_ openapi.ListTerminalStaffPrintersRequestObject,
) (openapi.ListTerminalStaffPrintersResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	printers, err := s.printerConnectors.KioskPrinters(ctx, p)
	if err != nil {
		return nil, err
	}
	body := openapi.TerminalStaffPrinterList{Printers: make([]openapi.TerminalStaffPrinter, 0, len(printers))}
	for _, printer := range printers {
		item := openapi.TerminalStaffPrinter{
			Id:               printer.ID,
			Name:             printer.Name,
			State:            openapi.TerminalStaffPrinterState(printer.State),
			ProgressPercent:  nullableInt(printer.ProgressPercent),
			RemainingMinutes: nullableInt(printer.RemainingMinutes),
			ErrorText:        nullableString(printer.ErrorText),
			Slots:            make([]openapi.TerminalStaffPrinterSlot, 0, len(printer.Slots)),
		}
		for _, slot := range printer.Slots {
			item.Slots = append(item.Slots, kioskPrinterSlotDTO(slot))
		}
		body.Printers = append(body.Printers, item)
	}
	return openapi.ListTerminalStaffPrinters200JSONResponse{
		Body:    body,
		Headers: openapi.ListTerminalStaffPrinters200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func kioskPrinterSlotDTO(slot printerconnectors.KioskPrinterSlot) openapi.TerminalStaffPrinterSlot {
	item := openapi.TerminalStaffPrinterSlot{
		Id:            slot.ID,
		InputUnitName: slot.InputUnitName,
		Name:          slot.Name,
		Condition:     openapi.TerminalStaffSlotCondition(slot.Condition),
		Spool:         nullable.NewNullNullable[openapi.TerminalStaffSlotSpool](),
		OwnFilament:   nullable.NewNullNullable[openapi.TerminalStaffOwnFilament](),
		Report:        nullable.NewNullNullable[openapi.TerminalStaffTrayReport](),
	}
	if slot.Spool != nil {
		item.Spool = nullable.NewNullableWithValue(kioskSlotSpoolDTO(*slot.Spool))
	}
	if slot.OwnFilament != nil {
		item.OwnFilament = nullable.NewNullableWithValue(openapi.TerminalStaffOwnFilament{
			Label:            nullableString(slot.OwnFilament.Label),
			MaterialTypeName: nullableString(slot.OwnFilament.MaterialTypeName),
		})
	}
	if report := slot.Report; report != nil {
		value := openapi.TerminalStaffTrayReport{
			Key:           report.Key,
			Tagged:        report.Tagged,
			MaterialType:  nullableString(report.MaterialType),
			SubBrand:      nullableString(report.SubBrand),
			ColorHex:      nullableString(report.ColorHex),
			RemainPercent: nullableInt(report.RemainPercent),
			Spool:         nullable.NewNullNullable[openapi.TerminalStaffSlotSpool](),
		}
		if report.Spool != nil {
			value.Spool = nullable.NewNullableWithValue(kioskSlotSpoolDTO(*report.Spool))
		}
		item.Report = nullable.NewNullableWithValue(value)
	}
	return item
}

func kioskSlotSpoolDTO(spool printerconnectors.KioskSlotSpool) openapi.TerminalStaffSlotSpool {
	return openapi.TerminalStaffSlotSpool{
		Id:               spool.ID,
		DisplayId:        spool.DisplayID,
		MaterialName:     spool.MaterialName,
		MaterialTypeName: spool.MaterialTypeName,
		Variant:          nullableString(spool.Variant),
		Manufacturer:     nullableString(spool.Manufacturer),
		ColorName:        nullableString(spool.ColorName),
		ColorHex:         nullableString(spool.ColorHex),
		RemainingG:       spool.RemainingG,
		InitialG:         spool.InitialG,
	}
}

func (s *Server) ListTerminalStaffSlotSpools(
	ctx context.Context,
	request openapi.ListTerminalStaffSlotSpoolsRequestObject,
) (openapi.ListTerminalStaffSlotSpoolsResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	spools, err := s.printerConnectors.KioskSlotSpools(ctx, p, request.SlotId)
	if err != nil {
		return nil, err
	}
	body := openapi.TerminalStaffFreeSpoolList{Spools: make([]openapi.TerminalStaffFreeSpool, 0, len(spools))}
	for _, spool := range spools {
		body.Spools = append(body.Spools, openapi.TerminalStaffFreeSpool{
			Id:               spool.ID,
			DisplayId:        spool.DisplayID,
			MaterialName:     spool.MaterialName,
			MaterialTypeName: spool.MaterialTypeName,
			Variant:          nullableString(spool.Variant),
			Manufacturer:     nullableString(spool.Manufacturer),
			ColorName:        nullableString(spool.ColorName),
			ColorHex:         nullableString(spool.ColorHex),
			RemainingG:       spool.RemainingG,
			InitialG:         spool.InitialG,
			MatchesReport:    spool.MatchesReport,
		})
	}
	return openapi.ListTerminalStaffSlotSpools200JSONResponse{
		Body:    body,
		Headers: openapi.ListTerminalStaffSlotSpools200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) MountTerminalStaffSpool(
	ctx context.Context,
	request openapi.MountTerminalStaffSpoolRequestObject,
) (openapi.MountTerminalStaffSpoolResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	err = s.printing.KioskMount(ctx, p, request.SlotId, request.Body.SpoolId, request.Body.Replace, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.MountTerminalStaffSpool204Response{}, nil
}

func (s *Server) MountTerminalStaffOwnFilament(
	ctx context.Context,
	request openapi.MountTerminalStaffOwnFilamentRequestObject,
) (openapi.MountTerminalStaffOwnFilamentResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	if err = s.printing.KioskMountOwnFilament(
		ctx,
		p,
		request.SlotId,
		nullableToPointer(request.Body.Label),
		nullableToPointer(request.Body.MaterialTypeId),
		requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.MountTerminalStaffOwnFilament204Response{}, nil
}

func (s *Server) UnmountTerminalStaffSlot(
	ctx context.Context,
	request openapi.UnmountTerminalStaffSlotRequestObject,
) (openapi.UnmountTerminalStaffSlotResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err = s.printing.KioskUnmount(ctx, p, request.SlotId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.UnmountTerminalStaffSlot204Response{}, nil
}

func (s *Server) KeepTerminalStaffSlotSpool(
	ctx context.Context,
	request openapi.KeepTerminalStaffSlotSpoolRequestObject,
) (openapi.KeepTerminalStaffSlotSpoolResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	err = s.printerConnectors.KioskKeepSlotSpool(ctx, p, request.SlotId, request.Body.ReportKey, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.KeepTerminalStaffSlotSpool204Response{}, nil
}

func (s *Server) ListTerminalStaffFilamentArticles(
	ctx context.Context,
	_ openapi.ListTerminalStaffFilamentArticlesRequestObject,
) (openapi.ListTerminalStaffFilamentArticlesResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	catalog, err := s.machineLogbook.KioskFilamentArticles(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListTerminalStaffFilamentArticles200JSONResponse{
		Body:    kioskMaterialCatalogDTO(catalog),
		Headers: openapi.ListTerminalStaffFilamentArticles200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) CreateTerminalStaffSpool(
	ctx context.Context,
	request openapi.CreateTerminalStaffSpoolRequestObject,
) (openapi.CreateTerminalStaffSpoolResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	body := request.Body
	spool, err := s.printerConnectors.KioskCreateSpool(ctx, p, printerconnectors.KioskNewSpool{
		MaterialID:      body.MaterialId,
		SlotID:          body.SlotId,
		NetWeightG:      body.NetWeightG,
		WithDetectedTag: body.WithDetectedTag,
		Replace:         body.Replace,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateTerminalStaffSpool201JSONResponse{
		Body:    openapi.TerminalStaffSpoolCreated{Id: spool.ID, DisplayId: spool.DisplayID},
		Headers: openapi.CreateTerminalStaffSpool201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}
