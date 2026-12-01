package integration_test

import (
	"net/http"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
)

type priceCatalogueEnv struct {
	*kioskStaffEnv
	logbook                   *machinelogbook.Service
	url                       string
	process                   machinelogbook.Process
	machine                   machinelogbook.Machine
	members, guests, retired  machinelogbook.PricingGroup
	typeRate, stock, unpriced machinelogbook.Material
}

func newPriceCatalogueEnv(t *testing.T) *priceCatalogueEnv {
	t.Helper()
	env := &priceCatalogueEnv{kioskStaffEnv: newKioskStaffEnv(t)}
	ctx, master := env.ctx, env.principal
	env.logbook = machinelogbook.NewService(env.pool, notifyrules.NewSystemEvents(nil))
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	var err error
	env.members, err = env.logbook.CreatePricingGroup(ctx, master, "Price members", nil, true, nil)
	must(err)
	env.guests, err = env.logbook.CreatePricingGroup(ctx, master, "Price guests", nil, false, nil)
	must(err)
	env.retired, err = env.logbook.CreatePricingGroup(ctx, master, "Price retired", nil, false, nil)
	must(err)
	env.process, err = env.logbook.CreateProcess(ctx, master, "Price printing", machinelogbook.IntegrationFDMPrinter, nil, nil)
	must(err)
	env.machine, err = env.logbook.CreateMachine(ctx, master, env.process.ID, "Price printer", "active", nil, false, nil)
	must(err)
	pla, err := env.logbook.CreateMaterialType(
		ctx, master, "Price PLA", machinelogbook.KindFilament, "g", []uuid.UUID{env.process.ID}, nil,
	)
	must(err)
	env.typeRate, err = env.logbook.CreateMaterial(ctx, master, machinelogbook.MaterialInput{
		Name: "Price PLA blue", MaterialTypeID: pla.ID,
	}, nil)
	must(err)
	env.stock, err = env.logbook.CreateMaterial(ctx, master, machinelogbook.MaterialInput{
		Name: "Price PLA red", MaterialTypeID: pla.ID,
	}, nil)
	must(err)
	// No group prices anything of this type, so the article never reaches the lookup.
	other, err := env.logbook.CreateMaterialType(ctx, master, "Price glue", machinelogbook.KindConsumable, "ml", []uuid.UUID{env.process.ID}, nil)
	must(err)
	env.unpriced, err = env.logbook.CreateMaterial(ctx, master, machinelogbook.MaterialInput{
		Name: "Price glue stick", MaterialTypeID: other.ID,
	}, nil)
	must(err)

	for _, group := range []machinelogbook.PricingGroup{env.members, env.retired} {
		_, err = env.logbook.CreatePricingRule(
			ctx, master, group.ID, "machine_runtime", &env.process.ID, nil, nil, "12", nil,
		)
		must(err)
		_, err = env.logbook.CreatePricingRule(ctx, master, group.ID, "material", nil, &pla.ID, nil, "0.05", nil)
		must(err)
	}
	_, err = env.logbook.CreatePricingRule(ctx, master, env.guests.ID, "machine_runtime", &env.process.ID, nil, nil, "20", nil)
	must(err)
	_, err = env.logbook.CreateStockArticlePricingRule(ctx, master, env.guests.ID, env.stock.ID, "0.2", nil)
	must(err)
	_, err = env.pool.Exec(ctx, `UPDATE pricing_groups SET active = false WHERE id = $1`, env.retired.ID)
	must(err)
	return env
}

func (env *priceCatalogueEnv) get(client *http.Client, token string) *http.Response {
	env.t.Helper()
	return doJSONWithDevice(env.t, client, http.MethodGet, env.url+"/api/v1/terminal/price-catalogue", "", "", token, nil)
}

func TestKioskPriceCatalogueMatchesThePriceQuoteForEveryActiveGroup(t *testing.T) {
	env := newPriceCatalogueEnv(t)
	server := env.server()
	defer server.Close()
	env.url = server.URL
	kiosk := env.createKiosk("Price tablet")

	response := env.get(newCookieClient(t), kiosk.Token)
	assertStatus(t, response, http.StatusOK)
	if got := response.Header.Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control=%q", got)
	}
	var catalogue openapi.TerminalPriceCatalogue
	decodeResponse(t, response, &catalogue)

	groups := map[uuid.UUID]string{}
	for _, group := range catalogue.Groups {
		groups[group.Id] = group.Name
	}
	if len(catalogue.Groups) != 2 || groups[env.members.ID] == "" || groups[env.guests.ID] == "" ||
		catalogue.Groups[0].Id != env.members.ID {
		t.Fatalf("only the active groups, default first: %+v", catalogue.Groups)
	}

	// The numbers are those of the price quote, group by group.
	ctx, master := env.ctx, env.principal
	var machines, articles int
	for _, machine := range catalogue.Machines {
		if machine.Id != env.machine.ID {
			continue
		}
		machines++
		hours := "1"
		quote, err := env.logbook.QuotePrice(ctx, master, machinelogbook.PriceQuoteInput{MachineID: &machine.Id, Hours: &hours})
		if err != nil {
			t.Fatal(err)
		}
		expectRates(t, "machine", machine.Rates, quote, func(g machinelogbook.PriceQuoteGroup) *string { return g.MachineRate })
	}
	for _, material := range catalogue.Materials {
		switch material.Id {
		case env.unpriced.ID:
			t.Fatal("an article without any rate must not be listed")
		case env.typeRate.ID, env.stock.ID:
			articles++
			quantity := "1"
			quote, err := env.logbook.QuotePrice(
				ctx, master, machinelogbook.PriceQuoteInput{MaterialID: &material.Id, Quantity: &quantity},
			)
			if err != nil {
				t.Fatal(err)
			}
			expectRates(t, material.Name, material.Rates, quote, func(g machinelogbook.PriceQuoteGroup) *string { return g.MaterialRate })
			if material.Category != "Price PLA" || len(material.ProcessIds) != 1 || material.ProcessIds[0] != env.process.ID {
				t.Fatalf("category and processes: %+v", material)
			}
		}
	}
	if machines != 1 || articles != 2 {
		t.Fatalf("machines=%d articles=%d in %+v", machines, articles, catalogue)
	}
	if len(catalogue.Processes) != 1 || catalogue.Processes[0].Id != env.process.ID {
		t.Fatalf("processes: %+v", catalogue.Processes)
	}
}

func expectRates(
	t *testing.T,
	label string,
	rates []openapi.TerminalPriceRate,
	quote machinelogbook.PriceQuote,
	pick func(machinelogbook.PriceQuoteGroup) *string,
) {
	t.Helper()
	got := map[uuid.UUID]string{}
	for _, rate := range rates {
		got[rate.GroupId] = rate.Rate
	}
	for _, group := range quote.Groups {
		want := pick(group)
		have, listed := got[group.PricingGroupID]
		if (want != nil) != listed || (want != nil && *want != have) {
			t.Fatalf("%s group %s: lookup %q (listed %v), quote %v", label, group.Name, have, listed, want)
		}
		delete(got, group.PricingGroupID)
	}
	if len(got) != 0 {
		t.Fatalf("%s: rates of groups the quote does not know: %v", label, got)
	}
}

func TestKioskPriceCatalogueNeedsTheDeviceCredentialOfAKiosk(t *testing.T) {
	env := newPriceCatalogueEnv(t)
	server := env.server()
	defer server.Close()
	env.url = server.URL

	// No credential: the browser is unregistered.
	response := env.get(newCookieClient(t), "")
	expectResponse(t, response, http.StatusNotFound, "not_found")

	// A device that is registered, but not as an entrance kiosk.
	office, err := env.devices.Create(env.ctx, env.principal, "Price office laptop", env.typeID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	expectResponse(t, env.get(newCookieClient(t), office.Token), http.StatusForbidden, "device_not_kiosk")

	// A staff session alone does not open the catalogue.
	sessionToken, csrfToken := insertTestSession(t, env.pool, env.admin)
	elevateMasterSessions(t, env.pool)
	staff := clientWithSession(t, server.URL, sessionToken, csrfToken)
	response = env.get(staff, "")
	if response.StatusCode == http.StatusOK {
		t.Fatal("a staff session without a device credential must not read the price catalogue")
	}
	_ = response.Body.Close()
}
