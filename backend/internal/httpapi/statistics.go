package httpapi

import (
	"context"
	"encoding/json"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/statistics"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func statisticsDay(day time.Time) openapi_types.Date { return openapi_types.Date{Time: day} }

func statisticsRows[From, To any](rows []From, convert func(From) To) []To {
	result := make([]To, 0, len(rows))
	for _, row := range rows {
		result = append(result, convert(row))
	}
	return result
}

func statisticsJobDTO(job statistics.Job) openapi.StatisticsJob {
	return openapi.StatisticsJob{
		Reference: job.Reference, Day: statisticsDay(job.Start.Day), Start: job.Start.Hour, Hours: job.Hours, MachineId: job.MachineID,
		Outcome: openapi.StatisticsOutcome(job.Outcome), PricingGroup: nullableValue(job.PricingGroup), Customer: nullableValue(job.Customer),
		ListPrice: job.ListPrice, Charged: job.Charged, Billing: openapi.StatisticsJobBilling(job.Billing),
		Materials: statisticsRows(job.Materials, func(use statistics.Use) openapi.StatisticsUse {
			return openapi.StatisticsUse{
				ArticleId: use.ArticleID, Quantity: use.Quantity, Cost: use.Cost, Lost: use.Lost, LostCost: use.LostCost, Charge: use.Charge,
			}
		}),
	}
}

func statisticsOpenDayDTO(day statistics.OpenDay) openapi.StatisticsOpenDay {
	result := openapi.StatisticsOpenDay{
		Day: statisticsDay(day.Day), From: day.From, To: day.To, Staff: day.Staff, Visits: nullableValue(day.Visits),
		People: nullable.NewNullNullable[[]float64](),
	}
	if day.People != nil {
		result.People = nullable.NewNullableWithValue(day.People)
	}
	return result
}

func (s *Server) GetStatisticsActivity(
	ctx context.Context, r openapi.GetStatisticsActivityRequestObject,
) (openapi.GetStatisticsActivityResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.statistics.Activity(ctx, p, r.Params.From.Time, r.Params.To.Time)
	if err != nil {
		return nil, err
	}
	return openapi.GetStatisticsActivity200JSONResponse{
		FirstDay: statisticsDay(item.FirstDay),
		Machines: statisticsRows(item.Machines, func(m statistics.Machine) openapi.StatisticsMachine {
			return openapi.StatisticsMachine{
				Id: m.ID, Name: m.Name, ProcessId: m.ProcessID, ProcessName: m.ProcessName, Printer: m.Printer, Retired: m.Retired,
				Since: statisticsDay(m.Since),
			}
		}),
		MaterialTypes: statisticsRows(item.MaterialTypes, func(t statistics.MaterialType) openapi.StatisticsMaterialType {
			return openapi.StatisticsMaterialType{Id: t.ID, Name: t.Name, Unit: openapi.MaterialUnit(t.Unit)}
		}),
		Articles: statisticsRows(item.Articles, func(a statistics.Article) openapi.StatisticsArticle {
			return openapi.StatisticsArticle{
				Id: a.ID, TypeId: a.TypeID, Variant: nullableValue(a.Variant), Name: a.Name, Active: a.Active, Stock: a.Stock,
				Minimum: nullableValue(a.Minimum), UsedPerWeek: a.UsedPerWeek, UnitCost: a.UnitCost,
			}
		}),
		Jobs: statisticsRows(item.Jobs, statisticsJobDTO),
		Runs: statisticsRows(item.Runs, func(run statistics.Run) openapi.StatisticsRun {
			return openapi.StatisticsRun{
				Job: nullableValue(run.Job), MachineId: run.MachineID, Day: statisticsDay(run.Start.Day), Start: run.Start.Hour,
				Hours: run.Hours, Outcome: openapi.StatisticsOutcome(run.Outcome),
			}
		}),
		OpenDays: statisticsRows(item.OpenDays, statisticsOpenDayDTO),
		Sales: statisticsRows(item.Sales, func(sale statistics.Sale) openapi.StatisticsSale {
			return openapi.StatisticsSale{
				Day: statisticsDay(sale.Day), ArticleId: nullableUUIDValue(sale.ArticleID), Quantity: sale.Quantity, Charged: sale.Charged, Cost: sale.Cost,
			}
		}),
		Purchases: statisticsRows(item.Purchases, func(buy statistics.Purchase) openapi.StatisticsPurchase {
			return openapi.StatisticsPurchase{
				Day: statisticsDay(buy.Day), Kind: openapi.StatisticsPurchaseKind(buy.Kind), ArticleId: nullableUUIDValue(buy.ArticleID),
				What: nullableValue(buy.What), From: nullableValue(buy.From), Amount: buy.Amount,
			}
		}),
		Outages: statisticsRows(item.Outages, func(outage statistics.Outage) openapi.StatisticsOutage {
			return openapi.StatisticsOutage{
				MachineId: outage.MachineID, From: statisticsDay(outage.From), To: statisticsDay(outage.To),
				Maintenance: outage.Maintenance, Note: nullableValue(outage.Note),
			}
		}),
		Breaks: statisticsRows(item.Breaks, func(pause statistics.Break) openapi.StatisticsBreak {
			return openapi.StatisticsBreak{From: statisticsDay(pause.From), To: statisticsDay(pause.To), Name: pause.Name}
		}),
		Events: statisticsRows(item.Events, func(event statistics.Event) openapi.StatisticsEvent {
			return openapi.StatisticsEvent{Day: statisticsDay(event.Day), Name: event.Name}
		}),
	}, nil
}

func (s *Server) GetStatisticsTrainings(
	ctx context.Context, r openapi.GetStatisticsTrainingsRequestObject,
) (openapi.GetStatisticsTrainingsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.statistics.Trainings(ctx, p, r.Params.From.Time, r.Params.To.Time)
	if err != nil {
		return nil, err
	}
	return openapi.GetStatisticsTrainings200JSONResponse{
		Items: statisticsRows(items, func(t statistics.Training) openapi.StatisticsTraining {
			return openapi.StatisticsTraining{Id: t.ID, Name: t.Name, Trained: t.Trained, Added: t.Added, Used: t.Used, Recent: t.Recent}
		}),
	}, nil
}

func statisticsTemplateDTO(item statistics.Template) (openapi.StatisticsReportTemplate, error) {
	result := openapi.StatisticsReportTemplate{Id: item.ID, Name: item.Name, Version: item.Version, UpdatedAt: item.UpdatedAt}
	err := json.Unmarshal(item.Document, &result.Document)
	return result, err
}

func (s *Server) ListStatisticsReportTemplates(
	ctx context.Context, _ openapi.ListStatisticsReportTemplatesRequestObject,
) (openapi.ListStatisticsReportTemplatesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.statistics.Templates(ctx, p)
	if err != nil {
		return nil, err
	}
	result := openapi.ListStatisticsReportTemplates200JSONResponse{Items: make([]openapi.StatisticsReportTemplate, 0, len(items))}
	for _, item := range items {
		dto, err := statisticsTemplateDTO(item)
		if err != nil {
			return nil, err
		}
		result.Items = append(result.Items, dto)
	}
	return result, nil
}

func (s *Server) CreateStatisticsReportTemplate(
	ctx context.Context, r openapi.CreateStatisticsReportTemplateRequestObject,
) (openapi.CreateStatisticsReportTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	document, err := json.Marshal(r.Body.Document)
	if err != nil {
		return nil, err
	}
	item, err := s.statistics.CreateTemplate(ctx, p, requestIDPointer(ctx), r.Body.Name, document)
	if err != nil {
		return nil, err
	}
	dto, err := statisticsTemplateDTO(item)
	return openapi.CreateStatisticsReportTemplate201JSONResponse(dto), err
}

func (s *Server) UpdateStatisticsReportTemplate(
	ctx context.Context, r openapi.UpdateStatisticsReportTemplateRequestObject,
) (openapi.UpdateStatisticsReportTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	document, err := json.Marshal(r.Body.Document)
	if err != nil {
		return nil, err
	}
	item, err := s.statistics.UpdateTemplate(ctx, p, requestIDPointer(ctx), r.TemplateId, r.Body.ExpectedVersion, r.Body.Name, document)
	if err != nil {
		return nil, err
	}
	dto, err := statisticsTemplateDTO(item)
	return openapi.UpdateStatisticsReportTemplate200JSONResponse(dto), err
}

func (s *Server) DeleteStatisticsReportTemplate(
	ctx context.Context, r openapi.DeleteStatisticsReportTemplateRequestObject,
) (openapi.DeleteStatisticsReportTemplateResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.statistics.DeleteTemplate(ctx, p, requestIDPointer(ctx), r.TemplateId, r.Params.ExpectedVersion); err != nil {
		return nil, err
	}
	return openapi.DeleteStatisticsReportTemplate204Response{}, nil
}
