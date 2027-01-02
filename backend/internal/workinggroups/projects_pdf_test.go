package workinggroups

import (
	"bytes"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates/engine"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates/pdftest"
	"github.com/google/uuid"
)

func sampleProject() Project {
	link, note, chosen := "https://shop.example/panels", "Cut to size", uuid.New()
	return Project{
		Title: "Printer enclosure", GroupName: "Resin", Goal: "An enclosure", PlannedIncome: "0.00", WiRefNumber: "PA-1",
		Budget: BudgetChoice{Source: BudgetGroup}, BudgetName: "Resin", Totals: ProjectTotals{Planned: "1420.00"},
		Items: []ProjectItem{
			{
				Text: "Acrylic panels", Quantity: 2, UnitPrice: "620.00", PlannedAmount: "1240.00", Link: &link, Note: &note,
				NeedsOffers: true, ChosenOfferID: &chosen,
				Offers: []ProjectOffer{{ID: chosen, Shop: "Plastics A", Price: "620.00", HasFile: true}},
			},
			{Text: "Fan", Quantity: 1, UnitPrice: "180.00", PlannedAmount: "180.00"},
		},
	}
}

func TestCostPlanDataMatchesTheTemplateSchema(t *testing.T) {
	data := costPlanData(sampleProject())
	pdftest.AssertData(t, engine.KindProjektantrag, data)
	items := data["items"].([]map[string]any)
	if items[0]["chosenOffer"] != "Plastics A" || items[0]["quantity"] != 2 || items[1]["position"] != 2 || items[1]["link"] != "" {
		t.Fatalf("items %+v", items)
	}
	if project := data["project"].(map[string]any); project["budget"] != "Budget Resin" {
		t.Fatalf("project %+v", project)
	}
}

func TestRenderCostPlanUsesTheBuiltinTemplateByDefault(t *testing.T) {
	s := NewService(nil)
	pdf, name, err := s.renderCostPlan(t.Context(), sampleProject())
	if err != nil || name != "Kostenaufstellung.pdf" || !bytes.HasPrefix(pdf, []byte("%PDF")) {
		t.Fatalf("render: %q %v", name, err)
	}
	// A nil renderer keeps the built-in one.
	if s.WithPDFTemplates(nil).pdf != (pdftemplates.BuiltinRenderer{}) {
		t.Fatal("renderer replaced by nil")
	}
}
