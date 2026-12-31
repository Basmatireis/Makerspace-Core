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

// posterJSON is a valid poster with one change applied to its decoded form.
func posterJSON(t *testing.T, change func(poster map[string]any)) string {
	t.Helper()
	text := map[string]any{"de": "Hallo", "en": "Hello"}
	poster := map[string]any{
		"type": "poster", "name": "Makerspace", "logoMediaId": nil,
		"colors":    map[string]any{"primary": "#534ea6", "secondary": "#e87724", "accent": "#ffbf00"},
		"languages": "both", "languageSeconds": 30, "appearance": "schedule", "darkFrom": "17:00", "darkUntil": "08:00",
		"scenes": []any{map[string]any{"kind": "machines", "seconds": 14}},
		"texts": map[string]any{
			"closedHeadline": map[string]any{"de": "Einfach\nmal\nmachen.", "en": "Just\nstart\nmaking."},
			"openHeadline":   text, "subline": text, "photosIntro": text, "timelapseTitle": text, "calendarTitle": text,
		},
		"photos": []any{}, "drawings": []any{"printer", "laser"}, "machineIds": []any{},
		"timelapseCount": 5, "timelapseMaxAgeDays": 30, "qrUrl": "",
	}
	if change != nil {
		change(poster)
	}
	encoded, err := json.Marshal(poster)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

func posterScenes(kinds ...string) []any {
	scenes := []any{}
	for _, kind := range kinds {
		scenes = append(scenes, map[string]any{"kind": kind, "seconds": 10})
	}
	return scenes
}

func TestPosterCollectsItsReferences(t *testing.T) {
	logo, photo, machine := ids.New(), ids.New(), ids.New()
	block, refs, err := parseWidget(posterJSON(t, func(poster map[string]any) {
		poster["logoMediaId"] = logo
		poster["photos"] = []any{map[string]any{"mediaId": photo, "caption": map[string]any{"de": "Sticken.", "en": "Stitch."}}}
		poster["machineIds"] = []any{machine}
		poster["qrUrl"] = "https://makerspace.example"
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(refs.ImageAssets, logo) || !slices.Contains(refs.ImageAssets, photo) ||
		!slices.Equal(refs.Machines, []uuid.UUID{machine}) {
		t.Fatalf("refs = %#v", refs)
	}
	if !strings.Contains(string(block.Widget), "Sticken.") {
		t.Fatalf("canonical widget %s lacks the caption", block.Widget)
	}
}

func TestPosterTakesItsPhotosFromAFolder(t *testing.T) {
	folder, image := ids.New(), ids.New()
	_, refs, err := parseWidget(posterJSON(t, func(poster map[string]any) { poster["photoFolderId"] = folder }))
	if err != nil || !slices.Equal(refs.Folders, []uuid.UUID{folder}) {
		t.Fatalf("refs = %#v, error %v", refs, err)
	}
	photos := []any{map[string]any{"mediaId": image, "caption": map[string]any{"de": "", "en": ""}}}
	if _, _, err := parseWidget(posterJSON(t, func(poster map[string]any) {
		poster["photoFolderId"], poster["photos"] = folder, photos
	})); !apperror.IsCode(err, "validation_failed") {
		t.Fatalf("a folder and single photos: error = %v", err)
	}
	// A publication carries the folder with its images, more than a scene may list by itself.
	many := posterJSON(t, func(poster map[string]any) {
		poster["photoFolderId"], poster["photos"] = folder, slices.Repeat(photos, maxFolderImages)
	})
	if _, refs, err := ValidateWidget("main", []byte(many)); err != nil || len(refs.ImageAssets) != maxFolderImages {
		t.Fatalf("published poster: %d images, error %v", len(refs.ImageAssets), err)
	}
}

func TestPosterFillsAbsentLists(t *testing.T) {
	block, _, err := parseWidget(posterJSON(t, func(poster map[string]any) {
		delete(poster, "photos")
		delete(poster, "drawings")
		delete(poster, "machineIds")
	}))
	if err != nil {
		t.Fatal(err)
	}
	for _, list := range []string{`"photos":[]`, `"drawings":[]`, `"machineIds":[]`} {
		if !strings.Contains(string(block.Widget), list) {
			t.Fatalf("canonical widget %s lacks %s", block.Widget, list)
		}
	}
}

func TestPosterRejectsInvalidSettings(t *testing.T) {
	id := ids.New()
	text := func(field, value string) func(map[string]any) {
		return func(poster map[string]any) {
			poster["texts"].(map[string]any)[field] = map[string]any{"de": value, "en": ""}
		}
	}
	set := func(field string, value any) func(map[string]any) {
		return func(poster map[string]any) { poster[field] = value }
	}
	cases := map[string]func(map[string]any){
		"empty name":          set("name", " "),
		"long name":           set("name", strings.Repeat("a", 41)),
		"missing colours":     func(poster map[string]any) { delete(poster, "colors") },
		"missing texts":       func(poster map[string]any) { delete(poster, "texts") },
		"bad colour":          set("colors", map[string]any{"primary": "red", "secondary": "#e87724", "accent": "#ffbf00"}),
		"unknown language":    set("languages", "fr"),
		"hasty languages":     set("languageSeconds", 9),
		"slow languages":      set("languageSeconds", 601),
		"unknown appearance":  set("appearance", "auto"),
		"bad time":            set("darkFrom", "24:00"),
		"empty dark hours":    set("darkUntil", "17:00"),
		"no scenes":           set("scenes", []any{}),
		"too many scenes":     set("scenes", posterScenes(slices.Repeat([]string{"photos"}, 13)...)),
		"unknown scene":       set("scenes", posterScenes("weather")),
		"scene too short":     set("scenes", []any{map[string]any{"kind": "live", "seconds": 4}}),
		"scene too long":      set("scenes", []any{map[string]any{"kind": "live", "seconds": 301}}),
		"four headline lines": text("openHeadline", "a\nb\nc\nd"),
		"two subline lines":   text("subline", "a\nb"),
		"long text":           text("calendarTitle", strings.Repeat("a", 81)),
		"two caption lines": set("photos", []any{
			map[string]any{"mediaId": id, "caption": map[string]any{"de": "a\nb", "en": ""}},
		}),
		"unknown drawing":   set("drawings", []any{"robot"}),
		"repeated drawing":  set("drawings", []any{"laser", "laser"}),
		"repeated machine":  set("machineIds", []any{id, id}),
		"no timelapses":     set("timelapseCount", 0),
		"negative clip age": set("timelapseMaxAgeDays", -1),
		"address over http": set("qrUrl", "http://makerspace.example"),
		"unknown field":     set("html", "<b>"),
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			if _, _, err := parseWidget(posterJSON(t, change)); !apperror.IsCode(err, "validation_failed") {
				t.Fatalf("error = %v, want validation_failed", err)
			}
		})
	}
}

// The live data offers a poster only what its scenes show.
func TestPosterScenesDecideWhatLiveDataOffers(t *testing.T) {
	machine := ids.New()
	manifest := func(machines []any, kinds ...string) Manifest {
		return manifestWith(posterJSON(t, func(poster map[string]any) {
			poster["machineIds"] = machines
			poster["scenes"] = posterScenes(kinds...)
		}))
	}
	chosen := []any{machine}

	other := manifest(chosen, "machines", "photos")
	if cameras, all := ManifestCameraMachineIDs(other); all || len(cameras) != 0 || len(ManifestMachineIDs(other)) != 0 {
		t.Fatalf("poster without livestream offers cameras %v (all %v)", cameras, all)
	}
	if _, present := calendarCategoriesOf(other); present {
		t.Fatal("poster without calendar scene asks for the calendar")
	}
	if needs, present := timelapseNeedsOf(other); present || len(needs) != 0 {
		t.Fatalf("poster without timelapse scene needs %v", needs)
	}

	live := manifest(chosen, "live")
	if cameras, all := ManifestCameraMachineIDs(live); all || !slices.Equal(cameras, []uuid.UUID{machine}) {
		t.Fatalf("cameras = %v (all %v)", cameras, all)
	}
	if _, all := ManifestCameraMachineIDs(manifest([]any{}, "live")); !all {
		t.Fatal("poster without chosen machines does not offer every camera")
	}

	categories, present := calendarCategoriesOf(manifest(chosen, "calendar"))
	if !present || !categories.holidays || !categories.breaks || !categories.openDays || categories.events {
		t.Fatalf("calendar = %+v (present %v)", categories, present)
	}

	needs, present := timelapseNeedsOf(manifest(chosen, "timelapse"))
	if !present || len(needs) != 1 || needs[0].all || needs[0].count != 5 || needs[0].maxAgeDays != 30 {
		t.Fatalf("needs = %+v (present %v)", needs, present)
	}
}
