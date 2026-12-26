package workinggroups

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates/engine"
)

// costPlanFileName is the name of the cost plan when the template gives none.
const costPlanFileName = "Kostenaufstellung.pdf"

// PDFRenderer renders the effective template of an export (the published version, or the built-in default). The
// PDF template service implements it; without one the built-in default is used.
type PDFRenderer interface {
	RenderEffective(
		ctx context.Context,
		kind engine.Kind,
		data engine.Data,
		can func(permission string) bool,
	) (pdf []byte, filename string, err error)
}

// WithPDFTemplates makes the cost plan follow the published template and show the branding logo.
func (s *Service) WithPDFTemplates(renderer PDFRenderer) *Service {
	if renderer != nil {
		s.pdf = renderer
	}
	return s
}

// renderCostPlan renders the cost plan of a project, the attachment of its Projektantrag. It is a system rendering:
// the export has no fields that need a permission.
func (s *Service) renderCostPlan(ctx context.Context, project Project) ([]byte, string, error) {
	pdf, name, err := s.pdf.RenderEffective(ctx, engine.KindProjektantrag, costPlanData(project), nil)
	if err != nil {
		return nil, "", err
	}
	if name == "" {
		name = costPlanFileName
	}
	return pdf, name, nil
}

func yesNo(v bool) string {
	if v {
		return "Ja"
	}
	return "Nein"
}

func budgetLabel(project Project) string {
	switch project.Budget.Source {
	case BudgetGroup:
		return "Budget " + project.BudgetName
	case BudgetExternal:
		return "Externe Quelle"
	}
	return "Gemeinsames Budget"
}

func optionalText(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

// costPlanData is the data of the cost plan template (engine.Schema(engine.KindProjektantrag)). Amounts are the decimal
// strings of the project.
func costPlanData(project Project) engine.Data {
	items := make([]map[string]any, 0, len(project.Items))
	for i, item := range project.Items {
		chosen := ""
		offers := make([]map[string]any, 0, len(item.Offers))
		for _, o := range item.Offers {
			isChosen := item.ChosenOfferID != nil && *item.ChosenOfferID == o.ID
			if isChosen {
				chosen = o.Shop
			}
			offers = append(offers, map[string]any{
				"shop": o.Shop, "price": o.Price, "chosen": yesNo(isChosen),
				// The mail carries the offer files of the items that need offers or were exempted from them.
				"attached": yesNo(o.HasFile && (item.NeedsOffers || item.OffersWaived)),
			})
		}
		items = append(items, map[string]any{
			"position": i + 1, "text": item.Text, "link": optionalText(item.Link), "note": optionalText(item.Note),
			"quantity": int(item.Quantity), "unitPrice": item.UnitPrice, "plannedAmount": item.PlannedAmount, "needsOffers": yesNo(item.NeedsOffers), "chosenOffer": chosen,
			"offers": offers,
		})
	}
	return engine.Data{
		"project": map[string]any{
			"title": project.Title, "group": project.GroupName, "goal": project.Goal, "budget": budgetLabel(project),
			"wirefNumber": project.WiRefNumber, "plannedTotal": project.Totals.Planned, "plannedIncome": project.PlannedIncome,
		},
		"items": items,
	}
}
