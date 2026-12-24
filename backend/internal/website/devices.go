package website

import (
	"context"
	"errors"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const maxDeviceEntries = 12

// Spec is one technical figure of a device ("Build volume", "256 × 256 × 256 mm").
type Spec struct {
	Label Text `json:"label"`
	Value Text `json:"value"`
}

// DeviceInput is the description of a device or workplace. Without Slug a new one gets it from the name, an existing one
// keeps its own.
type DeviceInput struct {
	Slug                                   *string
	Name                                   string
	Category, Kind, Summary                Text
	Specs                                  []Spec
	Ideas, Steps                           []Text
	ImageID, SceneImageID, MaterialGroupID *uuid.UUID
	MachineIDs                             []uuid.UUID
	Published, ShowLive                    bool
	// OnStartPage lists the machines on the website's home page while ShowLive is on. Nil keeps the stored value, off for
	// a new device.
	OnStartPage *bool
	Position    int
}

// Device is a stored description; Slug is always set.
type Device struct {
	DeviceInput
	ID      uuid.UUID
	Version int64
}

// Machine is a machine of the logbook a device may link.
type Machine struct {
	ID   uuid.UUID
	Name string
}

func deviceFrom(row websitedb.WebsiteDevice) (Device, error) {
	category, categoryErr := decode[Text](row.Category)
	kind, kindErr := decode[Text](row.Kind)
	summary, summaryErr := decode[Text](row.Summary)
	specs, specsErr := decode[[]Spec](row.Specs)
	ideas, ideasErr := decode[[]Text](row.Ideas)
	steps, stepsErr := decode[[]Text](row.Steps)
	return Device{ID: row.ID, Version: row.Version, DeviceInput: DeviceInput{
		Slug: &row.Slug, Name: row.Name, Category: category, Kind: kind, Summary: summary, Specs: specs, Ideas: ideas,
		Steps: steps, ImageID: row.ImageID, SceneImageID: row.SceneImageID, MaterialGroupID: row.MaterialGroupID,
		MachineIDs: []uuid.UUID{}, Published: row.Published, ShowLive: row.ShowLive, OnStartPage: &row.OnStartPage,
		Position: int(row.Position),
	}}, errors.Join(categoryErr, kindErr, summaryErr, specsErr, ideasErr, stepsErr)
}

func cleanTexts(texts []Text, label string, max int) ([]Text, error) {
	if len(texts) > maxDeviceEntries {
		return nil, validation("%s are limited to %d", label, maxDeviceEntries)
	}
	result := make([]Text, 0, len(texts))
	for _, text := range texts {
		clean, err := cleanText(text, label, max, false)
		if err != nil {
			return nil, err
		}
		result = append(result, clean)
	}
	return result, nil
}

func (input *DeviceInput) clean() error {
	var err error
	if input.Name, err = cleanLine(input.Name, "name", maxTitle, false); err != nil {
		return err
	}
	if input.Name == "" {
		return validation("the device needs a name")
	}
	if input.Category, err = cleanText(input.Category, "area", maxShort, false); err != nil {
		return err
	}
	if input.Kind, err = cleanText(input.Kind, "kind of device", maxShort, false); err != nil {
		return err
	}
	if input.Summary, err = cleanText(input.Summary, "description", maxDescription, true); err != nil {
		return err
	}
	if input.Ideas, err = cleanTexts(input.Ideas, "ideas", maxShort); err != nil {
		return err
	}
	if input.Steps, err = cleanTexts(input.Steps, "steps", maxSummary); err != nil {
		return err
	}
	if len(input.Specs) > maxDeviceEntries {
		return validation("technical data are limited to %d entries", maxDeviceEntries)
	}
	specs := make([]Spec, 0, len(input.Specs))
	for _, spec := range input.Specs {
		label, err := cleanText(spec.Label, "technical data", maxShort, false)
		if err != nil {
			return err
		}
		value, err := cleanText(spec.Value, "technical data", maxTitle, false)
		if err != nil {
			return err
		}
		specs = append(specs, Spec{Label: label, Value: value})
	}
	input.Specs = specs
	if input.Slug != nil {
		return checkSlug(*input.Slug)
	}
	return nil
}

func listDevices(ctx context.Context, q *websitedb.Queries, onlyPublished bool) ([]Device, error) {
	rows, err := q.ListWebsiteDevices(ctx, onlyPublished)
	if err != nil {
		return nil, err
	}
	devices, err := mapRows(rows, deviceFrom)
	if err != nil {
		return nil, err
	}
	links, err := q.ListWebsiteDeviceMachines(ctx)
	if err != nil {
		return nil, err
	}
	for index := range devices {
		for _, link := range links {
			if link.DeviceID == devices[index].ID {
				devices[index].MachineIDs = append(devices[index].MachineIDs, link.MachineID)
			}
		}
	}
	return devices, nil
}

// ListDevices lists every description and the machines they may link.
func (s *Service) ListDevices(ctx context.Context, principal authorization.Principal) ([]Device, []Machine, error) {
	if err := requireRead(principal); err != nil {
		return nil, nil, err
	}
	q := websitedb.New(s.pool)
	devices, err := listDevices(ctx, q, false)
	if err != nil {
		return nil, nil, err
	}
	rows, err := q.ListWebsiteMachineChoices(ctx)
	if err != nil {
		return nil, nil, err
	}
	machines := make([]Machine, 0, len(rows))
	for _, row := range rows {
		machines = append(machines, Machine{ID: row.ID, Name: row.Name})
	}
	return devices, machines, nil
}

func setDeviceMachines(ctx context.Context, q *websitedb.Queries, id uuid.UUID, machines []uuid.UUID) error {
	if err := q.DeleteWebsiteDeviceMachines(ctx, id); err != nil {
		return err
	}
	for _, machine := range machines {
		if err := q.AddWebsiteDeviceMachine(ctx, websitedb.AddWebsiteDeviceMachineParams{MachineID: machine, DeviceID: id}); err != nil {
			return err
		}
	}
	return nil
}

// CreateDevice adds a description; a published one needs the right to publish.
func (s *Service) CreateDevice(
	ctx context.Context,
	principal authorization.Principal,
	input DeviceInput,
	requestID *uuid.UUID,
) (Device, error) {
	if err := requireManage(principal, input.Published); err != nil {
		return Device{}, err
	}
	if err := input.clean(); err != nil {
		return Device{}, err
	}
	id := ids.New()
	var result Device
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		slug := optional.Value(input.Slug)
		if input.Slug == nil {
			var err error
			if slug, err = freeSlug(ctx, q, "device", input.Name); err != nil {
				return audit.Event{}, err
			}
		}
		row, err := q.CreateWebsiteDevice(ctx, websitedb.CreateWebsiteDeviceParams{
			ID: id, Slug: slug, Name: input.Name, Category: encode(input.Category), Kind: encode(input.Kind),
			Summary: encode(input.Summary), Specs: encode(input.Specs), Ideas: encode(input.Ideas), Steps: encode(input.Steps),
			ImageID: input.ImageID, SceneImageID: input.SceneImageID, MaterialGroupID: input.MaterialGroupID,
			Published: input.Published, ShowLive: input.ShowLive, OnStartPage: optional.Value(input.OnStartPage),
			Position: int32(input.Position),
		})
		if err != nil {
			return audit.Event{}, err
		}
		if err := setDeviceMachines(ctx, q, id, input.MachineIDs); err != nil {
			return audit.Event{}, err
		}
		result, err = deviceFrom(row)
		result.MachineIDs = append(result.MachineIDs, input.MachineIDs...)
		return auditEvent("website_device.created", "website_device", id, "name", "published", "showLive", "onStartPage", "machineIds"), err
	})
	return result, err
}

func (s *Service) lockDevice(
	ctx context.Context,
	q *websitedb.Queries,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
) (websitedb.WebsiteDevice, error) {
	row, err := q.GetWebsiteDeviceForUpdate(ctx, id)
	if err != nil {
		return row, notFound(err)
	}
	if err := requireManage(principal, row.Published); err != nil {
		return row, err
	}
	if row.Version != expected {
		return row, apperror.StaleWrite
	}
	return row, nil
}

// UpdateDevice changes a description; it needs the right to publish when it was or becomes published.
func (s *Service) UpdateDevice(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	input DeviceInput,
	requestID *uuid.UUID,
) (Device, error) {
	if err := requireManage(principal, input.Published); err != nil {
		return Device{}, err
	}
	if err := input.clean(); err != nil {
		return Device{}, err
	}
	var result Device
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		current, err := s.lockDevice(ctx, q, principal, id, expected)
		if err != nil {
			return audit.Event{}, err
		}
		slug := current.Slug
		if input.Slug != nil {
			slug = *input.Slug
		}
		onStartPage := current.OnStartPage
		if input.OnStartPage != nil {
			onStartPage = *input.OnStartPage
		}
		row, err := q.UpdateWebsiteDevice(ctx, websitedb.UpdateWebsiteDeviceParams{
			ID: id, Slug: slug, Name: input.Name, Category: encode(input.Category), Kind: encode(input.Kind),
			Summary: encode(input.Summary), Specs: encode(input.Specs), Ideas: encode(input.Ideas), Steps: encode(input.Steps),
			ImageID: input.ImageID, SceneImageID: input.SceneImageID, MaterialGroupID: input.MaterialGroupID,
			Published: input.Published, ShowLive: input.ShowLive, OnStartPage: onStartPage,
			Position: int32(input.Position),
		})
		if err != nil {
			return audit.Event{}, err
		}
		if err := setDeviceMachines(ctx, q, id, input.MachineIDs); err != nil {
			return audit.Event{}, err
		}
		result, err = deviceFrom(row)
		result.MachineIDs = append(result.MachineIDs, input.MachineIDs...)
		return auditEvent(
			"website_device.updated", "website_device", id, "slug", "name", "content", "images", "published", "showLive", "onStartPage",
			"machineIds",
		), err
	})
	return result, err
}

// DeleteDevice removes a description; the machines stay as they are.
func (s *Service) DeleteDevice(
	ctx context.Context,
	principal authorization.Principal,
	id uuid.UUID,
	expected int64,
	requestID *uuid.UUID,
) error {
	if err := requireManage(principal, false); err != nil {
		return err
	}
	return s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		q := websitedb.New(tx)
		if _, err := s.lockDevice(ctx, q, principal, id, expected); err != nil {
			return audit.Event{}, err
		}
		return auditEvent("website_device.deleted", "website_device", id), q.DeleteWebsiteDevice(ctx, id)
	})
}
