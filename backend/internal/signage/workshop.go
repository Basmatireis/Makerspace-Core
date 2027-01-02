package signage

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	maxWorkshopMachines = 3
	maxWorkshopTodos    = 50
	// workshopDoneFor is how long a to-do stays in the live data after it was ticked off, so every screen sees it once.
	workshopDoneFor = 25 * time.Second
)

// workshopW is the workshop screen: a whole picture over two monitors for the people working in the makerspace, with
// the clock, up to three printers, the next open day, the to-dos of the makerspace and the calendar.
type workshopW struct {
	Type        WidgetType       `json:"type"`
	Name        string           `json:"name"`
	LogoMediaID *uuid.UUID       `json:"logoMediaId"`
	Colors      *posterColors    `json:"colors"`
	Appearance  PosterAppearance `json:"appearance"`
	// DarkFrom and DarkUntil are as in a poster.
	DarkFrom  string            `json:"darkFrom"`
	DarkUntil string            `json:"darkUntil"`
	Machines  []workshopMachine `json:"machines"`
}

// workshopMachine is a printer and the line drawing that stands for it while there is no camera picture.
type workshopMachine struct {
	MachineID uuid.UUID       `json:"machineId"`
	Drawing   WorkshopDrawing `json:"drawing"`
}

// validate checks the widget and adds what it refers to.
func (w *workshopW) validate(block string, refs *WidgetRefs) error {
	if strings.TrimSpace(w.Name) == "" || !plainText(w.Name, maxPosterNameRunes, false) {
		return blockError(block, "a workshop screen needs a name of at most %d characters", maxPosterNameRunes)
	}
	if w.Colors == nil {
		return blockError(block, "a workshop screen needs colors")
	}
	if err := w.Colors.validate(block); err != nil {
		return err
	}
	if err := validateAppearance(block, w.Appearance, w.DarkFrom, w.DarkUntil); err != nil {
		return err
	}
	if w.LogoMediaID != nil {
		refs.ImageAssets = append(refs.ImageAssets, *w.LogoMediaID)
	}
	if len(w.Machines) > maxWorkshopMachines || len(distinct(w.machineIDs())) != len(w.Machines) {
		return blockError(block, "a workshop screen shows at most %d distinct machines", maxWorkshopMachines)
	}
	for _, machine := range w.Machines {
		if !inSet(machine.Drawing, WorkshopDrawingX1C, WorkshopDrawingH2D, WorkshopDrawingPrinter) {
			return blockError(block, "unknown workshop drawing")
		}
	}
	refs.Machines = append(refs.Machines, w.machineIDs()...)
	if w.Machines == nil {
		w.Machines = []workshopMachine{}
	}
	return nil
}

func (w *workshopW) machineIDs() []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(w.Machines))
	for _, machine := range w.Machines {
		ids = append(ids, machine.MachineID)
	}
	return ids
}

// manifestWorkshops decodes the workshop screens of a publication; the live data scans them for the machines, the
// calendar and the to-dos they show.
func manifestWorkshops(manifest Manifest) []workshopW {
	workshops := []workshopW{}
	for _, raw := range manifestWidgets(manifest) {
		var head widgetType
		if json.Unmarshal(raw, &head) != nil || head.Type != WidgetWorkshop {
			continue
		}
		var workshop workshopW
		if json.Unmarshal(raw, &workshop) == nil {
			workshops = append(workshops, workshop)
		}
	}
	return workshops
}

// LiveTodo is a to-do of the whole makerspace on a screen. It never names a person.
type LiveTodo struct {
	ID     uuid.UUID
	Title  string
	DueOn  *time.Time
	DoneAt *time.Time
	Taken  bool
}

// TodoSource supplies the to-dos of the whole makerspace (package workinggroups): those a screen shows now and those
// ticked off since doneSince.
type TodoSource interface {
	ScreenTodos(ctx context.Context, now, doneSince time.Time) ([]LiveTodo, error)
}

// buildTodos loads the to-dos for a display that shows a workshop screen; nil for every other display.
func (s *Service) buildTodos(ctx context.Context, manifest Manifest, now time.Time) ([]LiveTodo, error) {
	if len(manifestWorkshops(manifest)) == 0 {
		return nil, nil
	}
	if s.todos == nil {
		return []LiveTodo{}, nil
	}
	todos, err := s.todos.ScreenTodos(ctx, now, now.Add(-workshopDoneFor))
	if err != nil {
		return nil, err
	}
	return append([]LiveTodo{}, todos[:min(len(todos), maxWorkshopTodos)]...), nil
}
