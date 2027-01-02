package integration_test

import (
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pricelist"
	"github.com/google/uuid"
)

func TestPriceListPDFShowsTheRatesOfTheChosenGroups(t *testing.T) {
	env := newPriceCatalogueEnv(t)
	input := func(layout machinelogbook.PriceListLayout, groups ...uuid.UUID) machinelogbook.PriceListInput {
		return machinelogbook.PriceListInput{Layout: layout, Language: pricelist.German, GroupIDs: groups}
	}
	brand := machinelogbook.PriceListBrand{Organization: "Verein", Name: "Werkstatt"}
	// The reader drops the spaces of these fonts.
	squeeze := func(text string) string { return strings.ReplaceAll(text, " ", "") }
	contains := func(data []byte, wanted ...string) {
		t.Helper()
		text := squeeze(pdfText(t, data))
		for _, want := range wanted {
			if !strings.Contains(text, squeeze(want)) {
				t.Fatalf("%q is missing in %q", want, text)
			}
		}
		if strings.Contains(text, squeeze(env.unpriced.Name)) || strings.Contains(text, env.unpriced.DisplayID) {
			t.Fatalf("an article without a price is listed: %q", text)
		}
	}

	// 0.05 and 0.20 per gram are listed per 100 g, machine time per hour.
	both := input(machinelogbook.PriceListFull, env.guests.ID, env.members.ID)
	file, err := env.logbook.PriceListPDF(env.ctx, env.principal, both, brand)
	if err != nil {
		t.Fatal(err)
	}
	contains(file.Data, "Werkstatt", env.members.Name, env.guests.Name, env.typeRate.DisplayID, env.stock.DisplayID, "je 100 g", "5,00", "20,00", "12,00")
	if !strings.HasPrefix(file.Filename, "price-list-2") {
		t.Fatalf("file name %q", file.Filename)
	}

	// Without a choice the notice has the normal price only.
	file, err = env.logbook.PriceListPDF(env.ctx, env.principal, input(machinelogbook.PriceListNotice), brand)
	if err != nil {
		t.Fatal(err)
	}
	contains(file.Data, "Preisliste", "Price PLA", "5,00", "12,00")
	if text := squeeze(pdfText(t, file.Data)); strings.Contains(text, squeeze(env.guests.Name)) || strings.Contains(text, "20,00") {
		t.Fatalf("the notice shows another group: %q", text)
	}

	for name, in := range map[string]machinelogbook.PriceListInput{
		"retired group":   input(machinelogbook.PriceListFull, env.retired.ID),
		"unknown group":   input(machinelogbook.PriceListFull, uuid.New()),
		"group twice":     input(machinelogbook.PriceListFull, env.guests.ID, env.guests.ID),
		"too many groups": input(machinelogbook.PriceListNotice, uuid.New(), uuid.New(), uuid.New(), uuid.New()),
		"unknown layout":  input("poster"),
	} {
		_, err = env.logbook.PriceListPDF(env.ctx, env.principal, in, brand)
		var invalid *apperror.Error
		if !errors.As(err, &invalid) || invalid.Code != "validation_failed" {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestPriceListPDFNeedsPricesAndInventory(t *testing.T) {
	env := newPriceCatalogueEnv(t)
	in := machinelogbook.PriceListInput{Layout: machinelogbook.PriceListNotice, Language: pricelist.English}
	for name, test := range map[string]struct {
		permissions []authorization.Permission
		allowed     bool
	}{
		"nothing":        {nil, false},
		"only-prices":    {[]authorization.Permission{authorization.PricingRead}, false},
		"only-inventory": {[]authorization.Permission{authorization.InventoryRead}, false},
		"both":           {[]authorization.Permission{authorization.PricingRead, authorization.InventoryRead}, true},
	} {
		permissions := make([]string, len(test.permissions))
		for i, permission := range test.permissions {
			permissions[i] = string(permission)
		}
		principal, _ := principalWithPermissions(t, env.pool, "price-list-"+name, permissions...)
		file, err := env.logbook.PriceListPDF(env.ctx, principal, in, machinelogbook.PriceListBrand{Name: "Werkstatt"})
		var denied *apperror.Error
		if test.allowed && err != nil || !test.allowed && (!errors.As(err, &denied) || denied.HTTPStatus != http.StatusForbidden) {
			t.Errorf("%s: %v", name, err)
		}
		// Machine prices need machines.read, as in the price quote.
		if err == nil {
			if text := strings.ReplaceAll(pdfText(t, file.Data), " ", ""); !strings.Contains(text, "PricePLA") || strings.Contains(text, "Priceprinting") {
				t.Errorf("%s: %q", name, text)
			}
		}
	}
}
