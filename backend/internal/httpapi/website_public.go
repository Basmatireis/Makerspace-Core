package httpapi

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

// The public website API is limited per client address. A website that renders on its server fetches for all its visitors
// from one address, so the limit is generous.
const (
	websiteRequestsPerWindow = 1200
	websiteWindow            = time.Minute

	// websiteCalendarMaxDays bounds the range of one calendar request, websiteCalendarMaxEvents its events.
	websiteCalendarMaxDays   = 400
	websiteCalendarMaxEvents = 200
	websiteNewsPageSize      = 20
	websiteEventsPageSize    = 20
)

func (s *Server) allowWebsiteRequest(ctx context.Context) error {
	if !s.websiteReads.Take(ratelimit.KeyForIP(sourceAddress(ctx)), time.Now().UTC()) {
		return apperror.RateLimited("rate_limited", "Too many requests, try again shortly", websiteWindow)
	}
	return nil
}

func publicWebsiteImage(image *website.Image) nullable.Nullable[openapi.PublicWebsiteImage] {
	if image == nil {
		return nullable.NewNullNullable[openapi.PublicWebsiteImage]()
	}
	return nullable.NewNullableWithValue(openapi.PublicWebsiteImage{
		Url:   apiBasePath + "/public/website/images/" + image.ID.String() + "/" + image.SHA256,
		Width: image.Width, Height: image.Height, Alt: websiteTextNullable(image.Alt), Credit: nullableValue(image.Credit),
		CreditUrl: nullableValue(image.CreditURL), License: nullableValue(image.License), LicenseUrl: nullableValue(image.LicenseURL),
	})
}

func (s *Server) GetPublicWebsiteNews(
	ctx context.Context,
	r openapi.GetPublicWebsiteNewsRequestObject,
) (openapi.GetPublicWebsiteNewsResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	limit, offset := websiteNewsPageSize, 0
	if r.Params.Limit != nil {
		limit = *r.Params.Limit
	}
	if r.Params.Offset != nil {
		offset = *r.Params.Offset
	}
	posts, total, err := s.website.PublicNews(ctx, limit, offset)
	if err != nil {
		return nil, err
	}
	notice, err := s.publicWebsiteNotice(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicWebsiteNews200JSONResponse{
		Notice: nullableValue(notice), Total: total,
		Posts: convertAll(posts, func(post website.PublicPost) openapi.PublicWebsitePostSummary {
			return openapi.PublicWebsitePostSummary{
				Slug: post.Slug, Title: websiteTextDTO(post.Title), Summary: websiteTextDTO(post.Summary), Color: post.Color,
				CoverImage: publicWebsiteImage(post.Cover), Pattern: websitePatternDTO(post.Pattern),
				PublishedAt: *post.PublishedAt,
			}
		}),
	}, nil
}

// publicWebsiteNotice is the one announcement the website shows now, or nil.
func (s *Server) publicWebsiteNotice(ctx context.Context) (*openapi.PublicWebsiteNotice, error) {
	shown, err := s.announcements.ForWebsite(ctx)
	if err != nil || shown == nil {
		return nil, err
	}
	notice := &openapi.PublicWebsiteNotice{
		Title: websiteTextDTO(shown.Title), LinkLabel: websiteTextNullable(shown.LinkLabel), LinkUrl: nullableValue(shown.LinkURL),
		Color: shown.Color, BannerImage: publicWebsiteImage(nil), StartsAt: shown.StartsAt, EndsAt: nullableTimeValue(shown.EndsAt),
	}
	notice.Description.En = nullable.NewNullNullable[string]()
	if shown.Text != nil {
		notice.Description.De, notice.Description.En = shown.Text.De, nullableValue(shown.Text.En)
	}
	if shown.ImageID != nil {
		image, err := s.website.AnnouncementImage(ctx, *shown.ImageID)
		if err != nil {
			return nil, err
		}
		notice.BannerImage = publicWebsiteImage(&image)
	}
	return notice, nil
}

func (s *Server) GetPublicWebsitePost(
	ctx context.Context,
	r openapi.GetPublicWebsitePostRequestObject,
) (openapi.GetPublicWebsitePostResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	post, err := s.website.PublicPost(ctx, r.Slug)
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicWebsitePost200JSONResponse{
		Slug: post.Slug, Title: websiteTextDTO(post.Title), Summary: websiteTextDTO(post.Summary), Body: websiteTextDTO(post.Body),
		LinkLabel: websiteTextNullable(post.LinkLabel), LinkUrl: nullableValue(post.LinkURL), Color: post.Color,
		BannerImage: publicWebsiteImage(post.Banner), CoverImage: publicWebsiteImage(post.Cover), Pattern: websitePatternDTO(post.Pattern),
		PublishedAt: *post.PublishedAt,
		UpdatedAt:   post.UpdatedAt,
	}, nil
}

func (s *Server) GetPublicWebsiteMaterial(
	ctx context.Context,
	_ openapi.GetPublicWebsiteMaterialRequestObject,
) (openapi.GetPublicWebsiteMaterialResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	groups, err := s.website.PublicMaterial(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicWebsiteMaterial200JSONResponse{
		Groups: convertAll(groups, func(group website.PublicMaterialGroup) openapi.PublicWebsiteMaterialGroup {
			return openapi.PublicWebsiteMaterialGroup{
				Slug: group.Slug, Name: websiteTextDTO(group.Name), Description: websiteTextNullable(group.Description),
				Shape: openapi.WebsiteMaterialShape(group.Shape),
				Items: convertAll(group.Items, func(item website.PublicMaterialItem) openapi.PublicWebsiteMaterialItem {
					return openapi.PublicWebsiteMaterialItem{
						Name: websiteTextDTO(item.Name), Type: item.Type, Variant: nullableValue(item.Variant),
						ColorHex: nullableValue(item.ColorHex), Available: item.Available,
						TypeName: websiteTextDTO(item.TypeName), VariantName: websiteTextNullable(item.VariantName),
					}
				}),
			}
		}),
	}, nil
}

func (s *Server) GetPublicWebsiteDevices(
	ctx context.Context,
	_ openapi.GetPublicWebsiteDevicesRequestObject,
) (openapi.GetPublicWebsiteDevicesResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	devices, err := s.website.PublicDevices(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicWebsiteDevices200JSONResponse{
		Items: convertAll(devices, func(device website.PublicDevice) openapi.PublicWebsiteDevice {
			return openapi.PublicWebsiteDevice{
				Slug: *device.Slug, Name: device.Name, Category: websiteTextDTO(device.Category), Kind: websiteTextDTO(device.Kind),
				Summary: websiteTextDTO(device.Summary), Specs: convertAll(device.Specs, websiteSpecDTO),
				Ideas: convertAll(device.Ideas, websiteTextDTO), Steps: convertAll(device.Steps, websiteTextDTO),
				Image: publicWebsiteImage(device.Image), SceneImage: publicWebsiteImage(device.SceneImage),
				MaterialGroup: nullableValue(device.MaterialGroup),
			}
		}),
	}, nil
}

func (s *Server) GetPublicWebsiteMachines(
	ctx context.Context,
	_ openapi.GetPublicWebsiteMachinesRequestObject,
) (openapi.GetPublicWebsiteMachinesResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	shown, err := s.website.PublicLiveMachines(ctx)
	if err != nil {
		return nil, err
	}
	machines := make(map[uuid.UUID]website.LiveMachine, len(shown))
	for _, machine := range shown {
		machines[machine.MachineID] = machine
	}
	states, err := s.signage.PublicMachineStates(ctx, convertAll(shown, func(machine website.LiveMachine) uuid.UUID {
		return machine.MachineID
	}))
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicWebsiteMachines200JSONResponse{
		Items: convertAll(states, func(state signage.LiveMachine) openapi.PublicWebsiteMachine {
			machine := machines[state.MachineID]
			status := machine.Status
			if state.Printing() {
				status = machine.WhilePrinting()
			}
			return openapi.PublicWebsiteMachine{
				Name: state.Name, Device: machine.Device, OnStartPage: machine.OnStartPage,
				Status: openapi.PublicWebsiteMachineStatus(status), Limited: machine.Limited,
				AvailableFrom: dateNullable(machine.AvailableFrom), State: openapi.SignagePlayerMachineState(state.State),
				ProgressPercent: nullableValue(state.ProgressPercent), RemainingMinutes: nullableValue(state.RemainingMinutes),
			}
		}),
	}, nil
}

func (s *Server) GetPublicWebsiteCalendar(
	ctx context.Context,
	r openapi.GetPublicWebsiteCalendarRequestObject,
) (openapi.GetPublicWebsiteCalendarResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	from, to := r.Params.From.Time, r.Params.To.Time
	if to.Before(from) || to.After(from.AddDate(0, 0, websiteCalendarMaxDays)) {
		return nil, apperror.Invalid("the range must end after it starts and cover at most 400 days")
	}
	calendar := publicCalendar{openDays: s.opendays, events: s.events}
	breaks, err := calendar.BreaksBetween(ctx, from, to)
	if err != nil {
		return nil, err
	}
	holidays, err := calendar.HolidaysBetween(ctx, from, to)
	if err != nil {
		return nil, err
	}
	location, err := time.LoadLocation(s.config.MakerspaceTimeZone)
	if err != nil {
		return nil, err
	}
	start := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, location)
	end := time.Date(to.Year(), to.Month(), to.Day()+1, 0, 0, 0, 0, location)
	events, err := s.events.ListPublicBetween(ctx, start, end, websiteCalendarMaxEvents)
	if err != nil {
		return nil, err
	}
	competencies, err := s.trainings.WebsiteCompetencies(ctx)
	if err != nil {
		return nil, err
	}
	result := openapi.GetPublicWebsiteCalendar200JSONResponse{
		Competencies: competencyDTOs(competencies),
		Breaks: convertAll(breaks, func(item signage.CalendarBreak) openapi.PublicWebsiteBreak {
			return openapi.PublicWebsiteBreak{
				Name: item.Name, StartsOn: openapi_types.Date{Time: item.StartsOn}, EndsOn: openapi_types.Date{Time: item.EndsOn},
			}
		}),
		Holidays: convertAll(holidays, func(item signage.CalendarHoliday) openapi.PublicWebsiteHoliday {
			return openapi.PublicWebsiteHoliday{Name: item.Name, Date: openapi_types.Date{Time: item.Date}}
		}),
		Events: make([]openapi.PublicWebsiteEvent, 0, len(events)),
	}
	for _, event := range events {
		result.Events = append(result.Events, openapi.PublicWebsiteEvent{
			PublicId: event.PublicID, Title: event.Title, TitleEn: nullableValue(event.TitleEn), Color: event.Color,
			StartsAt: event.StartsAt, EndsAt: event.EndsAt, Location: event.Location, LocationEn: nullableValue(event.LocationEn),
		})
	}
	return result, nil
}

func (s *Server) ListPublicWebsiteEvents(
	ctx context.Context,
	r openapi.ListPublicWebsiteEventsRequestObject,
) (openapi.ListPublicWebsiteEventsResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	limit, offset := websiteEventsPageSize, 0
	if r.Params.Limit != nil {
		limit = *r.Params.Limit
	}
	if r.Params.Offset != nil {
		offset = *r.Params.Offset
	}
	past := r.Params.Scope != nil && *r.Params.Scope == openapi.PublicWebsiteEventsPast
	items, more, err := s.events.ListPublic(ctx, past, limit, offset)
	if err != nil {
		return nil, err
	}
	return openapi.ListPublicWebsiteEvents200JSONResponse{
		Items: convertAll(items, publicWebsiteEventListItem), HasMore: more,
	}, nil
}

func optionalWebsiteText(de, en *string) nullable.Nullable[openapi.WebsiteText] {
	if de == nil {
		return nullable.NewNullNullable[openapi.WebsiteText]()
	}
	return nullable.NewNullableWithValue(openapi.WebsiteText{De: *de, En: nullableValue(en)})
}

func publicWebsiteEventListItem(item events.PublicListItem) openapi.PublicWebsiteEventListItem {
	result := openapi.PublicWebsiteEventListItem{
		PublicId: item.PublicID, Title: openapi.WebsiteText{De: item.Title, En: nullableValue(item.TitleEn)},
		Description: optionalWebsiteText(item.Description, item.DescriptionEn),
		Location:    optionalWebsiteText(item.Location, item.LocationEn),
		Color:       item.Color, HasBanner: item.HasBanner, Drawing: eventDrawingDTO(item.Drawing),
		Status: openapi.EventStatus(item.Status), StartsAt: item.StartsAt, EndsAt: item.EndsAt,
		Registration: nullable.NewNullNullable[openapi.PublicWebsiteEventRegistration](),
	}
	if item.Registration != nil {
		result.Registration = nullable.NewNullableWithValue(openapi.PublicWebsiteEventRegistration{
			State:      openapi.PublicWebsiteEventRegistrationState(item.Registration.State),
			FreePlaces: nullableValue(item.Registration.FreePlaces),
		})
	}
	return result
}

func (s *Server) GetPublicWebsiteImage(
	ctx context.Context,
	r openapi.GetPublicWebsiteImageRequestObject,
) (openapi.GetPublicWebsiteImageResponseObject, error) {
	if err := s.allowWebsiteRequest(ctx); err != nil {
		return nil, err
	}
	opened, err := s.website.PublicImage(ctx, r.ImageId, r.Sha256)
	if err != nil {
		return nil, err
	}
	headers := openapi.GetPublicWebsiteImage200ResponseHeaders{
		CacheControl: "public, max-age=31536000, immutable", XContentTypeOptions: "nosniff", ContentSecurityPolicy: signageAssetCSP,
	}
	switch opened.Image.ContentType {
	case "image/png":
		return openapi.GetPublicWebsiteImage200ImagepngResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	case "image/jpeg":
		return openapi.GetPublicWebsiteImage200ImagejpegResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	case "image/webp":
		return openapi.GetPublicWebsiteImage200ImagewebpResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	}
	_ = opened.Reader.Close()
	return nil, errWebsiteImageType
}
