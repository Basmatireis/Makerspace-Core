package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

// The jobs and runs of a kiosk's unlocked staff area. Every operation runs as the kiosk's staff principal; the
// responses carry only what the kiosk screens show and never a price.

func kioskStaffPrincipal(ctx context.Context) (authorization.Principal, error) {
	session, err := kioskStaffSession(ctx)
	if err != nil {
		return authorization.Principal{}, err
	}
	return session.Principal, nil
}

func (s *Server) ListTerminalStaffJobs(
	ctx context.Context,
	_ openapi.ListTerminalStaffJobsRequestObject,
) (openapi.ListTerminalStaffJobsResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.machineLogbook.KioskJobs(ctx, p)
	if err != nil {
		return nil, err
	}
	body := openapi.TerminalStaffJobList{
		Jobs:          make([]openapi.TerminalStaffJobSummary, 0, len(result.Jobs)),
		ClaimableRuns: make([]openapi.TerminalStaffClaimableRun, 0, len(result.ClaimableRuns)),
	}
	for _, job := range result.Jobs {
		summary := openapi.TerminalStaffJobSummary{
			Id:            job.ID,
			DisplayId:     job.DisplayID,
			Title:         nullableString(job.Title),
			RecipientName: nullable.NewNullNullable[string](),
			MachineName:   job.Machine.Name,
			RunCount:      kioskRunCount(job.Runs),
			CreatedAt:     job.CreatedAt,
		}
		if job.Customer != nil {
			summary.RecipientName = nullable.NewNullableWithValue(job.Customer.DisplayName)
		}
		body.Jobs = append(body.Jobs, summary)
	}
	for _, run := range result.ClaimableRuns {
		body.ClaimableRuns = append(body.ClaimableRuns, openapi.TerminalStaffClaimableRun{
			Id:          run.ID,
			DisplayId:   run.DisplayID,
			FileName:    nullableString(run.FileName),
			MachineName: run.MachineName,
			State:       openapi.MachineRunState(run.State),
			StartedAt:   run.StartedAt,
			EndedAt:     nullableValue(run.EndedAt),
			Version:     run.Version,
		})
	}
	return openapi.ListTerminalStaffJobs200JSONResponse{
		Body:    body,
		Headers: openapi.ListTerminalStaffJobs200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) CreateTerminalStaffJob(
	ctx context.Context,
	request openapi.CreateTerminalStaffJobRequestObject,
) (openapi.CreateTerminalStaffJobResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	body := request.Body
	job, err := s.machineLogbook.KioskCreateJob(ctx, p, machinelogbook.KioskJobInput{
		MachineID:         body.MachineId,
		Title:             body.Title,
		Notes:             body.Notes,
		RecipientPersonID: body.RecipientPersonId,
		OperatorPersonID:  body.OperatorPersonId,
		Run:               kioskRunInput(body.Run),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateTerminalStaffJob201JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.CreateTerminalStaffJob201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) GetTerminalStaffJob(
	ctx context.Context,
	request openapi.GetTerminalStaffJobRequestObject,
) (openapi.GetTerminalStaffJobResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	job, err := s.machineLogbook.KioskJob(ctx, p, request.JobId)
	if err != nil {
		return nil, err
	}
	return openapi.GetTerminalStaffJob200JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.GetTerminalStaffJob200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) UpdateTerminalStaffJob(
	ctx context.Context,
	request openapi.UpdateTerminalStaffJobRequestObject,
) (openapi.UpdateTerminalStaffJobResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	body := request.Body
	job, err := s.machineLogbook.KioskUpdateJob(ctx, p, request.JobId, body.ExpectedVersion, machinelogbook.KioskJobUpdate{
		Title:             body.Title,
		Notes:             nullableStringPointer(body.Notes),
		RecipientPersonID: body.RecipientPersonId,
		OperatorPersonID:  body.OperatorPersonId,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateTerminalStaffJob200JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.UpdateTerminalStaffJob200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) AddTerminalStaffRun(
	ctx context.Context,
	request openapi.AddTerminalStaffRunRequestObject,
) (openapi.AddTerminalStaffRunResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	job, err := s.machineLogbook.KioskAddRun(
		ctx, p, request.JobId, request.Body.ExpectedJobVersion, kioskRunInput(request.Body.Run), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.AddTerminalStaffRun200JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.AddTerminalStaffRun200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) UpdateTerminalStaffRun(
	ctx context.Context,
	request openapi.UpdateTerminalStaffRunRequestObject,
) (openapi.UpdateTerminalStaffRunResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	job, err := s.machineLogbook.KioskUpdateRun(
		ctx, p, request.JobId, request.RunId, request.Body.ExpectedVersion, kioskRunInput(request.Body.Run),
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateTerminalStaffRun200JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.UpdateTerminalStaffRun200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) DeleteTerminalStaffRun(
	ctx context.Context,
	request openapi.DeleteTerminalStaffRunRequestObject,
) (openapi.DeleteTerminalStaffRunResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	job, err := s.machineLogbook.KioskDeleteRun(
		ctx, p, request.JobId, request.RunId, request.Params.ExpectedVersion, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.DeleteTerminalStaffRun200JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.DeleteTerminalStaffRun200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) ClaimTerminalStaffRun(
	ctx context.Context,
	request openapi.ClaimTerminalStaffRunRequestObject,
) (openapi.ClaimTerminalStaffRunResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("body is required")
	}
	job, err := s.machineLogbook.KioskClaimRun(
		ctx, p, request.RunId, request.Body.RecipientPersonId, request.Body.OperatorPersonId, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.ClaimTerminalStaffRun201JSONResponse{
		Body:    kioskStaffJobDTO(job),
		Headers: openapi.ClaimTerminalStaffRun201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) ListTerminalStaffPeople(
	ctx context.Context,
	request openapi.ListTerminalStaffPeopleRequestObject,
) (openapi.ListTerminalStaffPeopleResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	search := ""
	if request.Params.Search != nil {
		search = *request.Params.Search
	}
	people, err := s.machineLogbook.KioskPeople(
		ctx, p, search, machinelogbook.KioskPersonPurpose(request.Params.Purpose),
	)
	if err != nil {
		return nil, err
	}
	items := make([]openapi.TerminalStaffPerson, 0, len(people))
	for _, person := range people {
		item := openapi.TerminalStaffPerson{
			PersonId: person.PersonID, DisplayName: person.DisplayName, CheckedInAt: person.CheckedInAt,
		}
		if person.HasProfileImage {
			url := apiBasePath + "/terminal/staff/people/" + person.PersonID.String() + "/profile-image"
			item.ProfileImageUrl = &url
		}
		if person.LastVisitOn != nil {
			item.LastVisitOn = &openapi_types.Date{Time: *person.LastVisitOn}
		}
		items = append(items, item)
	}
	return openapi.ListTerminalStaffPeople200JSONResponse{
		Body:    openapi.TerminalStaffPersonList{Items: items},
		Headers: openapi.ListTerminalStaffPeople200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) GetTerminalStaffPersonProfileImage(
	ctx context.Context,
	request openapi.GetTerminalStaffPersonProfileImageRequestObject,
) (openapi.GetTerminalStaffPersonProfileImageResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, reader, err := s.people.OpenProfileImage(ctx, p, request.PersonId)
	if err != nil {
		return nil, err
	}
	return openapi.GetTerminalStaffPersonProfileImage200ImagejpegResponse{
		Body: reader, ContentLength: file.Size,
		Headers: openapi.GetTerminalStaffPersonProfileImage200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) ListTerminalStaffMachines(
	ctx context.Context,
	_ openapi.ListTerminalStaffMachinesRequestObject,
) (openapi.ListTerminalStaffMachinesResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	machines, err := s.machineLogbook.KioskMachines(ctx, p)
	if err != nil {
		return nil, err
	}
	items := make([]openapi.TerminalStaffMachine, 0, len(machines))
	for _, machine := range machines {
		items = append(items, openapi.TerminalStaffMachine{
			Id:           machine.ID,
			Name:         machine.Name,
			ProcessId:    machine.ProcessID,
			ProcessName:  machine.ProcessName,
			Availability: openapi.MachineAvailability(machine.Availability),
		})
	}
	return openapi.ListTerminalStaffMachines200JSONResponse{
		Body:    openapi.TerminalStaffMachineList{Items: items},
		Headers: openapi.ListTerminalStaffMachines200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) ListTerminalStaffMaterials(
	ctx context.Context,
	request openapi.ListTerminalStaffMaterialsRequestObject,
) (openapi.ListTerminalStaffMaterialsResponseObject, error) {
	p, err := kioskStaffPrincipal(ctx)
	if err != nil {
		return nil, err
	}
	catalog, err := s.machineLogbook.KioskMaterials(ctx, p, request.MachineId)
	if err != nil {
		return nil, err
	}
	return openapi.ListTerminalStaffMaterials200JSONResponse{
		Body:    kioskMaterialCatalogDTO(catalog),
		Headers: openapi.ListTerminalStaffMaterials200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func kioskRunInput(input openapi.TerminalStaffRunInput) machinelogbook.KioskRunInput {
	run := machinelogbook.KioskRunInput{
		StartsAt:        input.StartsAt,
		DurationMinutes: input.DurationMinutes,
		Usage: machinelogbook.KioskUsageInput{
			Own:            input.Usage.Source == openapi.Own,
			MaterialID:     uuidPointer(input.Usage.MaterialId),
			SpoolID:        uuidPointer(input.Usage.SpoolId),
			MaterialTypeID: uuidPointer(input.Usage.MaterialTypeId),
			Label:          input.Usage.Label,
			Quantity:       input.Usage.Quantity,
		},
	}
	if input.Outcome != nil {
		outcome := machinelogbook.RunOutcome(*input.Outcome)
		run.Outcome = &outcome
	}
	return run
}

func uuidPointer(value *openapi.UUIDv7) *uuid.UUID {
	if value == nil {
		return nil
	}
	id := *value
	return &id
}

// kioskRunCount counts the runs that make up the job; replaced manual runs are history.
func kioskRunCount(runs []machinelogbook.MachineRun) int {
	count := 0
	for _, run := range runs {
		if run.State != machinelogbook.RunStateReplaced {
			count++
		}
	}
	return count
}

func kioskStaffJobDTO(job machinelogbook.MachineJob) openapi.TerminalStaffJob {
	result := openapi.TerminalStaffJob{
		Id:              job.ID,
		DisplayId:       job.DisplayID,
		Title:           nullableString(job.Title),
		Notes:           nullableString(job.Notes),
		Status:          openapi.MachineJobStatus(job.Status),
		Outcome:         openapi.MachineJobOutcome(job.Outcome),
		Version:         job.Version,
		CreatedAt:       job.CreatedAt,
		StartedAt:       nullableValue(job.StartedAt),
		DurationSeconds: job.DurationSeconds,
		Recipient:       nullable.NewNullNullable[openapi.TerminalStaffPersonRef](),
		Operator:        nullable.NewNullNullable[openapi.TerminalStaffPersonRef](),
		Machine: openapi.TerminalStaffMachineRef{
			Id:          job.Machine.ID,
			Name:        job.Machine.Name,
			ProcessId:   job.Machine.Process.ID,
			ProcessName: job.Machine.Process.Name,
		},
		Runs: make([]openapi.TerminalStaffRun, 0, len(job.Runs)),
	}
	// An organization as recipient was set in the app; the kiosk shows its name but only ever sets people.
	if job.Customer != nil {
		result.Recipient = nullable.NewNullableWithValue(openapi.TerminalStaffPersonRef{
			PersonId: job.Customer.ID, DisplayName: job.Customer.DisplayName,
		})
	}
	if job.Operator != nil {
		result.Operator = nullable.NewNullableWithValue(openapi.TerminalStaffPersonRef{
			PersonId: job.Operator.PersonID, DisplayName: job.Operator.DisplayName,
		})
	}
	for _, run := range job.Runs {
		item := openapi.TerminalStaffRun{
			Id:              run.ID,
			DisplayId:       run.DisplayID,
			Source:          openapi.TerminalStaffRunSource(run.Source),
			State:           openapi.MachineRunState(run.State),
			StartedAt:       run.StartedAt,
			EndedAt:         nullableValue(run.EndedAt),
			DurationSeconds: run.DurationSeconds,
			Outcome:         nullable.NewNullNullable[openapi.MachineRunOutcome](),
			FileName:        nullableString(run.FileName),
			Version:         run.Version,
			Usages:          make([]openapi.TerminalStaffUsage, 0, len(run.Usages)),
		}
		if run.Outcome != nil {
			item.Outcome = nullable.NewNullableWithValue(openapi.MachineRunOutcome(*run.Outcome))
		}
		for _, usage := range run.Usages {
			name := usage.MaterialName
			if usage.Label != nil {
				name = *usage.Label
			}
			item.Usages = append(item.Usages, openapi.TerminalStaffUsage{
				MaterialId:       nullableUUIDValue(usage.MaterialID),
				MaterialTypeId:   nullableUUIDValue(usage.MaterialTypeID),
				Name:             name,
				MaterialTypeName: usage.MaterialTypeName,
				Ownership:        openapi.TerminalStaffUsageOwnership(usage.Ownership),
				Quantity:         usage.Quantity,
				Unit:             usage.Unit,
				SpoolId:          nullableUUIDValue(usage.SpoolID),
				SpoolDisplayId:   nullableString(usage.SpoolDisplayID),
			})
		}
		result.Runs = append(result.Runs, item)
	}
	return result
}

// kioskMaterialCatalogDTO is a kiosk's material catalog. Articles carry their prices in the domain; the kiosk gets none
// of them.
func kioskMaterialCatalogDTO(catalog machinelogbook.KioskMaterialCatalog) openapi.TerminalStaffMaterialCatalog {
	body := openapi.TerminalStaffMaterialCatalog{
		Materials:     make([]openapi.TerminalStaffMaterial, 0, len(catalog.Materials)),
		Spools:        make([]openapi.TerminalStaffSpool, 0, len(catalog.Spools)),
		MaterialTypes: make([]openapi.TerminalStaffMaterialType, 0, len(catalog.MaterialTypes)),
	}
	for _, material := range catalog.Materials {
		body.Materials = append(body.Materials, openapi.TerminalStaffMaterial{
			Id:               material.ID,
			Name:             material.Name,
			Kind:             openapi.MaterialKind(material.Kind),
			MaterialTypeId:   material.MaterialTypeID,
			MaterialTypeName: material.MaterialTypeName,
			Manufacturer:     nullableString(material.Manufacturer),
			ColorName:        nullableString(material.ColorName),
			ColorHex:         nullableString(material.ColorHex),
			StorageLocation:  nullableString(material.StorageLocation),
			Unit:             openapi.MaterialUnit(material.Unit),
			CountLabel:       nullableString(material.CountLabel),
			Quantity:         material.Quantity,
			StockState:       openapi.StockState(material.StockState),
			PackageSize:      nullableString(material.PackageSize),
		})
	}
	for _, spool := range catalog.Spools {
		body.Spools = append(body.Spools, openapi.TerminalStaffSpool{
			Id:                spool.ID,
			DisplayId:         spool.DisplayID,
			MaterialId:        spool.MaterialID,
			RemainingQuantity: spool.RemainingQuantity,
		})
	}
	for _, item := range catalog.MaterialTypes {
		body.MaterialTypes = append(body.MaterialTypes, openapi.TerminalStaffMaterialType{
			Id: item.ID, Name: item.Name, Unit: openapi.MaterialUnit(item.Unit),
		})
	}
	return body
}
