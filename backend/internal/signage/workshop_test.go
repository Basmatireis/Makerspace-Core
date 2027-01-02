package signage

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

// workshopJSON is a valid workshop screen with one change applied to its decoded form.
func workshopJSON(t *testing.T, change func(workshop map[string]any)) string {
	t.Helper()
	workshop := map[string]any{
		"type": "workshop", "name": "Makerspace", "logoMediaId": nil,
		"colors":     map[string]any{"primary": "#534ea6", "secondary": "#e87724", "accent": "#ffbf00"},
		"appearance": "schedule", "darkFrom": "17:00", "darkUntil": "08:00", "machines": []any{},
	}
	if change != nil {
		change(workshop)
	}
	encoded, err := json.Marshal(workshop)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

func workshopPrinter(id uuid.UUID, drawing string) any {
	return map[string]any{"machineId": id, "drawing": drawing}
}

func TestWorkshopCollectsItsReferences(t *testing.T) {
	logo, first, second := ids.New(), ids.New(), ids.New()
	_, refs, err := parseWidget(workshopJSON(t, func(workshop map[string]any) {
		workshop["logoMediaId"] = logo
		workshop["machines"] = []any{workshopPrinter(first, "x1c"), workshopPrinter(second, "h2d")}
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(refs.ImageAssets, []uuid.UUID{logo}) || !slices.Equal(refs.Machines, []uuid.UUID{first, second}) {
		t.Fatalf("refs = %#v", refs)
	}
}

func TestWorkshopRejectsInvalidSettings(t *testing.T) {
	id := ids.New()
	set := func(field string, value any) func(map[string]any) {
		return func(workshop map[string]any) { workshop[field] = value }
	}
	cases := map[string]func(map[string]any){
		"empty name":         set("name", " "),
		"long name":          set("name", strings.Repeat("a", 41)),
		"missing colours":    func(workshop map[string]any) { delete(workshop, "colors") },
		"bad colour":         set("colors", map[string]any{"primary": "red", "secondary": "#e87724", "accent": "#ffbf00"}),
		"unknown appearance": set("appearance", "auto"),
		"bad time":           set("darkFrom", "24:00"),
		"empty dark hours":   set("darkUntil", "17:00"),
		"unknown drawing":    set("machines", []any{workshopPrinter(id, "robot")}),
		"missing drawing":    set("machines", []any{map[string]any{"machineId": id}}),
		"repeated machine":   set("machines", []any{workshopPrinter(id, "x1c"), workshopPrinter(id, "h2d")}),
		"too many machines": set("machines", []any{
			workshopPrinter(ids.New(), "x1c"), workshopPrinter(ids.New(), "x1c"),
			workshopPrinter(ids.New(), "h2d"), workshopPrinter(ids.New(), "printer"),
		}),
		"unknown field": set("todos", []any{}),
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			if _, _, err := parseWidget(workshopJSON(t, change)); !apperror.IsCode(err, "validation_failed") {
				t.Fatalf("error = %v", err)
			}
		})
	}
}

// The live data offers a workshop screen its printers with their cameras and the calendar, nothing else.
func TestWorkshopDecidesWhatLiveDataOffers(t *testing.T) {
	machine := ids.New()
	manifest := manifestWith(workshopJSON(t, func(workshop map[string]any) {
		workshop["machines"] = []any{workshopPrinter(machine, "x1c")}
	}))
	if cameras, all := ManifestCameraMachineIDs(manifest); all || !slices.Equal(cameras, []uuid.UUID{machine}) {
		t.Fatalf("cameras = %v (all %v)", cameras, all)
	}
	if machines := ManifestMachineIDs(manifest); !slices.Equal(machines, []uuid.UUID{machine}) {
		t.Fatalf("machines = %v", machines)
	}
	categories, present := calendarCategoriesOf(manifest)
	if !present || !categories.holidays || !categories.breaks || !categories.openDays || categories.events {
		t.Fatalf("calendar = %+v (present %v)", categories, present)
	}
	if needs, present := timelapseNeedsOf(manifest); present || len(needs) != 0 {
		t.Fatalf("needs = %+v", needs)
	}
	// A screen without printers must not fall back to every camera, as a poster does.
	if cameras, all := ManifestCameraMachineIDs(manifestWith(workshopJSON(t, nil))); all || len(cameras) != 0 {
		t.Fatalf("empty workshop offers cameras %v (all %v)", cameras, all)
	}
}
