package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/announcements"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/oapi-codegen/nullable"
)

func announcementDTO(item announcements.Announcement) openapi.Announcement {
	result := openapi.Announcement{
		Id: item.ID, Title: websiteTextDTO(item.Title), Text: websiteTextNullable(item.Text), LinkUrl: nullableValue(item.LinkURL),
		LinkLabel: websiteTextNullable(item.LinkLabel), Tone: openapi.SignageTone(item.Tone), Color: nullableValue(item.Color),
		ImageId: nullableUUIDValue(item.ImageID), StartsAt: item.StartsAt, EndsAt: nullableTimeValue(item.EndsAt),
		Website: item.Website, Screens: nullable.NewNullNullable[openapi.AnnouncementOnScreens](),
		Kiosk: nullable.NewNullNullable[openapi.AnnouncementOnKiosk](), App: nullable.NewNullNullable[openapi.AnnouncementOnApp](),
		Reach: nullable.NewNullNullable[openapi.AnnouncementReach](), CanEdit: item.CanEdit, Version: item.Version,
	}
	if screens := item.Screens; screens != nil {
		displays := nullable.NewNullNullable[[]openapi.UUIDv7]()
		if screens.DisplayIDs != nil {
			displays = nullable.NewNullableWithValue(screens.DisplayIDs)
		}
		result.Screens = nullable.NewNullableWithValue(openapi.AnnouncementOnScreens{
			Style: openapi.AnnouncementOnScreensStyle(screens.Style), DisplayIds: displays,
		})
	}
	if kiosk := item.Kiosk; kiosk != nil {
		result.Kiosk = nullable.NewNullableWithValue(openapi.AnnouncementOnKiosk{
			Style: openapi.AnnouncementOnKioskStyle(kiosk.Style), MustTap: kiosk.MustTap,
		})
	}
	if app := item.App; app != nil {
		result.App = nullable.NewNullableWithValue(openapi.AnnouncementOnApp{
			Style: openapi.AnnouncementOnAppStyle(app.Style), AllowLater: app.AllowLater, RoleIds: app.RoleIDs,
		})
	}
	if item.Reach != nil {
		result.Reach = nullable.NewNullableWithValue(openapi.AnnouncementReach{Recipients: item.Reach.Recipients, Read: item.Reach.Read})
	}
	return result
}

func announcementInput(body openapi.AnnouncementInput) announcements.Input {
	input := announcements.Input{
		StartsAt: optionalValue(body.StartsAt),
		Content: announcements.Content{
			Title: websiteText(body.Title), LinkURL: optionalValue(body.LinkUrl), Tone: string(body.Tone), Color: optionalValue(body.Color),
			ImageID: optionalValue(body.ImageId), EndsAt: optionalValue(body.EndsAt), Website: body.Website,
		},
	}
	if text := optionalValue(body.Text); text != nil {
		value := websiteText(*text)
		input.Text = &value
	}
	if label := optionalValue(body.LinkLabel); label != nil {
		value := websiteText(*label)
		input.LinkLabel = &value
	}
	if screens := optionalValue(body.Screens); screens != nil {
		input.Screens = &announcements.OnScreens{Style: string(screens.Style)}
		if displays := optionalValue(screens.DisplayIds); displays != nil {
			input.Screens.DisplayIDs = append([]openapi.UUIDv7{}, *displays...)
		}
	}
	if kiosk := optionalValue(body.Kiosk); kiosk != nil {
		input.Kiosk = &announcements.OnKiosk{Style: string(kiosk.Style), MustTap: kiosk.MustTap}
	}
	if app := optionalValue(body.App); app != nil {
		input.App = &announcements.OnApp{Style: string(app.Style), AllowLater: app.AllowLater, RoleIDs: app.RoleIds}
	}
	return input
}

func announcementSourceDTO(source announcements.Source) openapi.AnnouncementSourceSetting {
	return openapi.AnnouncementSourceSetting{
		Source: openapi.AnnouncementSource(source.ID), Website: source.Website, Screens: source.Screens, Kiosk: source.Kiosk,
	}
}

func (s *Server) ListAnnouncements(
	ctx context.Context,
	_ openapi.ListAnnouncementsRequestObject,
) (openapi.ListAnnouncementsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	overview, err := s.announcements.List(ctx, p)
	if err != nil {
		return nil, err
	}
	choice := func(item announcements.Choice) openapi.AnnouncementChoice {
		return openapi.AnnouncementChoice{Id: item.ID, Name: item.Name}
	}
	return openapi.ListAnnouncements200JSONResponse{
		Items:   convertAll(overview.Items, announcementDTO),
		Sources: convertAll(overview.Sources, announcementSourceDTO),
		Automatic: convertAll(overview.Automatic, func(item announcements.Automatic) openapi.AutomaticAnnouncement {
			return openapi.AutomaticAnnouncement{
				Id: item.ID, Source: openapi.AnnouncementSource(item.Source), Title: websiteTextDTO(item.Title),
				Text: websiteTextNullable(item.Text), StartsAt: item.StartsAt, EndsAt: item.EndsAt,
			}
		}),
		Displays: convertAll(overview.Displays, choice),
		Roles:    convertAll(overview.Roles, choice),
		Places: convertAll(overview.Places, func(place announcements.Place) openapi.AnnouncementListPlaces {
			return openapi.AnnouncementListPlaces(place)
		}),
	}, nil
}

func (s *Server) CreateAnnouncement(
	ctx context.Context,
	r openapi.CreateAnnouncementRequestObject,
) (openapi.CreateAnnouncementResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.announcements.Create(ctx, p, announcementInput(*r.Body), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateAnnouncement201JSONResponse(announcementDTO(item)), nil
}

func (s *Server) UpdateAnnouncement(
	ctx context.Context,
	r openapi.UpdateAnnouncementRequestObject,
) (openapi.UpdateAnnouncementResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	body := r.Body
	item, err := s.announcements.Update(ctx, p, r.AnnouncementId, body.ExpectedVersion, announcementInput(openapi.AnnouncementInput{
		Title: body.Title, Text: body.Text, LinkUrl: body.LinkUrl, LinkLabel: body.LinkLabel, Tone: body.Tone, Color: body.Color,
		ImageId: body.ImageId, StartsAt: body.StartsAt, EndsAt: body.EndsAt, Website: body.Website, Screens: body.Screens,
		Kiosk: body.Kiosk, App: body.App,
	}), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateAnnouncement200JSONResponse(announcementDTO(item)), nil
}

func (s *Server) StopAnnouncement(
	ctx context.Context,
	r openapi.StopAnnouncementRequestObject,
) (openapi.StopAnnouncementResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.announcements.Stop(ctx, p, r.AnnouncementId, r.Body.ExpectedVersion, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.StopAnnouncement200JSONResponse(announcementDTO(item)), nil
}

func (s *Server) DeleteAnnouncement(
	ctx context.Context,
	r openapi.DeleteAnnouncementRequestObject,
) (openapi.DeleteAnnouncementResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.announcements.Delete(ctx, p, r.AnnouncementId, r.Params.ExpectedVersion, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteAnnouncement204Response{}, nil
}

func (s *Server) UpdateAnnouncementSource(
	ctx context.Context,
	r openapi.UpdateAnnouncementSourceRequestObject,
) (openapi.UpdateAnnouncementSourceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	source, err := s.announcements.SetSource(ctx, p, announcements.SourceID(r.Source), announcements.SourcePlaces{
		Website: r.Body.Website, Screens: r.Body.Screens, Kiosk: r.Body.Kiosk,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateAnnouncementSource200JSONResponse(announcementSourceDTO(source)), nil
}
