package httpapi

import (
	"context"
	"net/http"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/oapi-codegen/nullable"
)

// optionalValue returns the value of a request field, or nil when it is null or absent.
func optionalValue[T any](value nullable.Nullable[T]) *T {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	result := value.MustGet()
	return &result
}

func websiteTextDTO(text website.Text) openapi.WebsiteText {
	return openapi.WebsiteText{De: text.De, En: nullableValue(text.En)}
}

func websiteText(text openapi.WebsiteText) website.Text {
	return website.Text{De: text.De, En: optionalValue(text.En)}
}

func websiteTextNullable(text *website.Text) nullable.Nullable[openapi.WebsiteText] {
	if text == nil {
		return nullable.NewNullNullable[openapi.WebsiteText]()
	}
	return nullable.NewNullableWithValue(websiteTextDTO(*text))
}

func websiteTextPointer(value nullable.Nullable[openapi.WebsiteText]) *website.Text {
	text := optionalValue(value)
	if text == nil {
		return nil
	}
	result := websiteText(*text)
	return &result
}

// convertAll converts a list; the result is never nil, so it encodes as an array.
func convertAll[From, To any](values []From, convert func(From) To) []To {
	result := make([]To, 0, len(values))
	for _, value := range values {
		result = append(result, convert(value))
	}
	return result
}

// Images ------------------------------------------------------------------------------------------------------

func websiteImageDTO(image website.Image) openapi.WebsiteImage {
	return openapi.WebsiteImage{
		Id: image.ID, Name: image.Name, Width: image.Width, Height: image.Height, ContentType: image.ContentType,
		SizeBytes: image.SizeBytes, Sha256: image.SHA256, Alt: websiteTextNullable(image.Alt),
		Credit: nullableValue(image.Credit), CreditUrl: nullableValue(image.CreditURL), License: nullableValue(image.License),
		LicenseUrl: nullableValue(image.LicenseURL), Version: image.Version, CreatedAt: image.CreatedAt,
	}
}

func (s *Server) ListWebsiteImages(
	ctx context.Context,
	_ openapi.ListWebsiteImagesRequestObject,
) (openapi.ListWebsiteImagesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	images, err := s.website.ListImages(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteImages200JSONResponse{Items: convertAll(images, websiteImageDTO)}, nil
}

func (s *Server) UploadWebsiteImage(
	ctx context.Context,
	r openapi.UploadWebsiteImageRequestObject,
) (openapi.UploadWebsiteImageResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("image body is required")
	}
	name, err := decodeUploadFileName(r.Params.XFileName)
	if err != nil {
		return nil, err
	}
	image, err := s.website.UploadImage(ctx, p, name, string(r.Params.XFileContentType), r.Body, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadWebsiteImage201JSONResponse(websiteImageDTO(image)), nil
}

func (s *Server) UpdateWebsiteImage(
	ctx context.Context,
	r openapi.UpdateWebsiteImageRequestObject,
) (openapi.UpdateWebsiteImageResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	image, err := s.website.UpdateImage(ctx, p, r.ImageId, r.Body.ExpectedVersion, website.ImageInput{
		Name: r.Body.Name, Alt: websiteTextPointer(r.Body.Alt), Credit: optionalValue(r.Body.Credit),
		CreditURL: optionalValue(r.Body.CreditUrl), License: optionalValue(r.Body.License),
		LicenseURL: optionalValue(r.Body.LicenseUrl),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteImage200JSONResponse(websiteImageDTO(image)), nil
}

func (s *Server) DeleteWebsiteImage(
	ctx context.Context,
	r openapi.DeleteWebsiteImageRequestObject,
) (openapi.DeleteWebsiteImageResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteImage(ctx, p, r.ImageId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteImage204Response{}, nil
}

func (s *Server) DownloadWebsiteImage(
	ctx context.Context,
	r openapi.DownloadWebsiteImageRequestObject,
) (openapi.DownloadWebsiteImageResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	opened, err := s.website.OpenImage(ctx, p, r.ImageId)
	if err != nil {
		return nil, err
	}
	headers := openapi.DownloadWebsiteImage200ResponseHeaders{
		CacheControl: "private, max-age=86400", XContentTypeOptions: "nosniff", ContentSecurityPolicy: signageAssetCSP,
	}
	switch opened.Image.ContentType {
	case "image/png":
		return openapi.DownloadWebsiteImage200ImagepngResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	case "image/jpeg":
		return openapi.DownloadWebsiteImage200ImagejpegResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	case "image/webp":
		return openapi.DownloadWebsiteImage200ImagewebpResponse{Body: opened.Reader, ContentLength: opened.Image.SizeBytes, Headers: headers}, nil
	}
	_ = opened.Reader.Close()
	return nil, errWebsiteImageType
}

var errWebsiteImageType = apperror.New(http.StatusInternalServerError, "internal_error", "Stored image content type is invalid")

// Colours -----------------------------------------------------------------------------------------------------

func websiteColorDTO(color website.Color) openapi.WebsiteColor {
	return openapi.WebsiteColor{
		Id: color.ID, Name: color.Name, Hex: color.Hex, DefaultImageId: nullableUUIDValue(color.DefaultImageID), Version: color.Version,
	}
}

func (s *Server) ListWebsiteColors(
	ctx context.Context,
	_ openapi.ListWebsiteColorsRequestObject,
) (openapi.ListWebsiteColorsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	colors, err := s.website.ListColors(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteColors200JSONResponse{Items: convertAll(colors, websiteColorDTO)}, nil
}

func (s *Server) CreateWebsiteColor(
	ctx context.Context,
	r openapi.CreateWebsiteColorRequestObject,
) (openapi.CreateWebsiteColorResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	color, err := s.website.CreateColor(ctx, p, website.ColorInput{
		Name: r.Body.Name, Hex: r.Body.Hex, DefaultImageID: uuidNullable(r.Body.DefaultImageId),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteColor201JSONResponse(websiteColorDTO(color)), nil
}

func (s *Server) UpdateWebsiteColor(
	ctx context.Context,
	r openapi.UpdateWebsiteColorRequestObject,
) (openapi.UpdateWebsiteColorResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	color, err := s.website.UpdateColor(ctx, p, r.ColorId, r.Body.ExpectedVersion, website.ColorInput{
		Name: r.Body.Name, Hex: r.Body.Hex, DefaultImageID: uuidNullable(r.Body.DefaultImageId),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteColor200JSONResponse(websiteColorDTO(color)), nil
}

func (s *Server) DeleteWebsiteColor(
	ctx context.Context,
	r openapi.DeleteWebsiteColorRequestObject,
) (openapi.DeleteWebsiteColorResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteColor(ctx, p, r.ColorId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteColor204Response{}, nil
}

// Posts -------------------------------------------------------------------------------------------------------

func websitePostDTO(post website.Post) openapi.WebsitePost {
	return openapi.WebsitePost{
		Id: post.ID, Slug: post.Slug, Title: websiteTextDTO(post.Title), Summary: websiteTextDTO(post.Summary),
		Body: websiteTextDTO(post.Body), LinkLabel: websiteTextNullable(post.LinkLabel), LinkUrl: nullableValue(post.LinkURL),
		ColorId: post.ColorID, BannerImageId: nullableUUIDValue(post.BannerImageID), CoverImageId: nullableUUIDValue(post.CoverImageID),
		Pattern:     websitePatternDTO(post.Pattern),
		PublishedAt: nullableValue(post.PublishedAt), Version: post.Version, CreatedAt: post.CreatedAt, UpdatedAt: post.UpdatedAt,
	}
}

func (s *Server) ListWebsitePosts(
	ctx context.Context,
	_ openapi.ListWebsitePostsRequestObject,
) (openapi.ListWebsitePostsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	posts, err := s.website.ListPosts(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsitePosts200JSONResponse{Items: convertAll(posts, websitePostDTO)}, nil
}

func (s *Server) GetWebsitePost(
	ctx context.Context,
	r openapi.GetWebsitePostRequestObject,
) (openapi.GetWebsitePostResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	post, err := s.website.GetPost(ctx, p, r.PostId)
	if err != nil {
		return nil, err
	}
	return openapi.GetWebsitePost200JSONResponse(websitePostDTO(post)), nil
}

func websitePatternDTO(value *string) nullable.Nullable[openapi.WebsitePostPattern] {
	if value == nil {
		return nullable.NewNullNullable[openapi.WebsitePostPattern]()
	}
	return nullable.NewNullableWithValue(openapi.WebsitePostPattern(*value))
}

func websitePattern(value nullable.Nullable[openapi.WebsitePostPattern]) *string {
	pattern, err := value.Get()
	if err != nil {
		return nil
	}
	name := string(pattern)
	return &name
}

func (s *Server) CreateWebsitePost(
	ctx context.Context,
	r openapi.CreateWebsitePostRequestObject,
) (openapi.CreateWebsitePostResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	post, err := s.website.CreatePost(ctx, p, website.PostInput{
		Slug: r.Body.Slug, Title: websiteText(r.Body.Title), Summary: websiteText(r.Body.Summary), Body: websiteText(r.Body.Body),
		LinkLabel: websiteTextPointer(r.Body.LinkLabel), LinkURL: optionalValue(r.Body.LinkUrl), ColorID: r.Body.ColorId,
		BannerImageID: uuidNullable(r.Body.BannerImageId), CoverImageID: uuidNullable(r.Body.CoverImageId),
		Pattern: websitePattern(r.Body.Pattern),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsitePost201JSONResponse(websitePostDTO(post)), nil
}

func (s *Server) UpdateWebsitePost(
	ctx context.Context,
	r openapi.UpdateWebsitePostRequestObject,
) (openapi.UpdateWebsitePostResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	post, err := s.website.UpdatePost(ctx, p, r.PostId, r.Body.ExpectedVersion, website.PostInput{
		Slug: r.Body.Slug, Title: websiteText(r.Body.Title), Summary: websiteText(r.Body.Summary), Body: websiteText(r.Body.Body),
		LinkLabel: websiteTextPointer(r.Body.LinkLabel), LinkURL: optionalValue(r.Body.LinkUrl), ColorID: r.Body.ColorId,
		BannerImageID: uuidNullable(r.Body.BannerImageId), CoverImageID: uuidNullable(r.Body.CoverImageId),
		Pattern: websitePattern(r.Body.Pattern),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsitePost200JSONResponse(websitePostDTO(post)), nil
}

func (s *Server) SetWebsitePostPublication(
	ctx context.Context,
	r openapi.SetWebsitePostPublicationRequestObject,
) (openapi.SetWebsitePostPublicationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	post, err := s.website.SetPostPublication(
		ctx, p, r.PostId, r.Body.ExpectedVersion, optionalValue(r.Body.PublishedAt), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsitePostPublication200JSONResponse(websitePostDTO(post)), nil
}

func (s *Server) DeleteWebsitePost(
	ctx context.Context,
	r openapi.DeleteWebsitePostRequestObject,
) (openapi.DeleteWebsitePostResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeletePost(ctx, p, r.PostId, r.Params.ExpectedVersion, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsitePost204Response{}, nil
}

// Notices -----------------------------------------------------------------------------------------------------

func websiteNoticeDTO(notice website.Notice) openapi.WebsiteNotice {
	return openapi.WebsiteNotice{
		Id: notice.ID, Title: websiteTextDTO(notice.Title), Description: websiteTextDTO(notice.Description),
		LinkLabel: websiteTextNullable(notice.LinkLabel), LinkUrl: nullableValue(notice.LinkURL), ColorId: notice.ColorID,
		BannerImageId: nullableUUIDValue(notice.BannerImageID), Published: notice.Published, StartsAt: notice.StartsAt,
		EndsAt: notice.EndsAt, Version: notice.Version,
	}
}

func (s *Server) ListWebsiteNotices(
	ctx context.Context,
	_ openapi.ListWebsiteNoticesRequestObject,
) (openapi.ListWebsiteNoticesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	notices, err := s.website.ListNotices(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteNotices200JSONResponse{Items: convertAll(notices, websiteNoticeDTO)}, nil
}

func (s *Server) CreateWebsiteNotice(
	ctx context.Context,
	r openapi.CreateWebsiteNoticeRequestObject,
) (openapi.CreateWebsiteNoticeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	notice, err := s.website.CreateNotice(ctx, p, website.NoticeInput{
		Title: websiteText(r.Body.Title), Description: websiteText(r.Body.Description),
		LinkLabel: websiteTextPointer(r.Body.LinkLabel), LinkURL: optionalValue(r.Body.LinkUrl), ColorID: r.Body.ColorId,
		BannerImageID: uuidNullable(r.Body.BannerImageId), Published: r.Body.Published, StartsAt: r.Body.StartsAt, EndsAt: r.Body.EndsAt,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteNotice201JSONResponse(websiteNoticeDTO(notice)), nil
}

func (s *Server) UpdateWebsiteNotice(
	ctx context.Context,
	r openapi.UpdateWebsiteNoticeRequestObject,
) (openapi.UpdateWebsiteNoticeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	notice, err := s.website.UpdateNotice(ctx, p, r.NoticeId, r.Body.ExpectedVersion, website.NoticeInput{
		Title: websiteText(r.Body.Title), Description: websiteText(r.Body.Description),
		LinkLabel: websiteTextPointer(r.Body.LinkLabel), LinkURL: optionalValue(r.Body.LinkUrl), ColorID: r.Body.ColorId,
		BannerImageID: uuidNullable(r.Body.BannerImageId), Published: r.Body.Published, StartsAt: r.Body.StartsAt, EndsAt: r.Body.EndsAt,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteNotice200JSONResponse(websiteNoticeDTO(notice)), nil
}

func (s *Server) DeleteWebsiteNotice(
	ctx context.Context,
	r openapi.DeleteWebsiteNoticeRequestObject,
) (openapi.DeleteWebsiteNoticeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteNotice(ctx, p, r.NoticeId, r.Params.ExpectedVersion, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteNotice204Response{}, nil
}

// Places, material and machines --------------------------------------------------------------------------------

func websitePlaceDTO(place website.Place) openapi.WebsitePlace {
	return openapi.WebsitePlace{Slug: place.Slug, Name: websiteTextDTO(place.Name)}
}

func websitePlace(place openapi.WebsitePlace) website.Place {
	return website.Place{Slug: place.Slug, Name: websiteText(place.Name)}
}

func (s *Server) SetWebsitePlaces(
	ctx context.Context,
	r openapi.SetWebsitePlacesRequestObject,
) (openapi.SetWebsitePlacesResponseObject, error) {
	err := s.website.SetPlaces(
		ctx, convertAll(r.Body.Devices, websitePlace), convertAll(r.Body.MaterialGroups, websitePlace), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsitePlaces204Response{}, nil
}

func (s *Server) GetWebsiteMaterial(
	ctx context.Context,
	_ openapi.GetWebsiteMaterialRequestObject,
) (openapi.GetWebsiteMaterialResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	material, err := s.website.ReadMaterial(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.GetWebsiteMaterial200JSONResponse{
		Groups: convertAll(material.Groups, websitePlaceDTO),
		Types: convertAll(material.Types, func(item website.MaterialType) openapi.WebsiteMaterialType {
			return openapi.WebsiteMaterialType{
				Id: item.ID, Name: item.Name, Group: nullableValue(item.Group), PublicName: websiteTextNullable(item.PublicName),
				Variants: convertAll(item.Variants, func(variant website.MaterialVariant) openapi.WebsiteMaterialVariant {
					return openapi.WebsiteMaterialVariant{
						Id: variant.ID, Name: variant.Name, PublicName: websiteTextNullable(variant.PublicName),
					}
				}),
			}
		}),
		Colors: convertAll(material.Colors, func(item website.ColorName) openapi.WebsiteColorName {
			return openapi.WebsiteColorName{Color: item.Color, PublicName: websiteTextNullable(&item.Name)}
		}),
		Articles: convertAll(material.Articles, func(item website.ArticleName) openapi.WebsiteArticleName {
			return openapi.WebsiteArticleName{Id: item.ID, PublicName: websiteTextDTO(item.Name)}
		}),
	}, nil
}

func (s *Server) SetWebsiteMaterialType(
	ctx context.Context,
	r openapi.SetWebsiteMaterialTypeRequestObject,
) (openapi.SetWebsiteMaterialTypeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	variants := convertAll(r.Body.Variants, func(item openapi.WebsiteMaterialVariantName) website.VariantName {
		return website.VariantName{ID: item.Id, Name: websiteTextPointer(item.PublicName)}
	})
	err = s.website.SetMaterialType(
		ctx, p, r.MaterialTypeId, optionalValue(r.Body.Group), websiteTextPointer(r.Body.PublicName), variants, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMaterialType204Response{}, nil
}

func (s *Server) SetWebsiteColorName(
	ctx context.Context,
	r openapi.SetWebsiteColorNameRequestObject,
) (openapi.SetWebsiteColorNameResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.SetColorName(ctx, p, r.Body.Color, websiteTextPointer(r.Body.PublicName), requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.SetWebsiteColorName204Response{}, nil
}

func (s *Server) SetWebsiteMaterialArticle(
	ctx context.Context,
	r openapi.SetWebsiteMaterialArticleRequestObject,
) (openapi.SetWebsiteMaterialArticleResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	err = s.website.SetMaterialArticle(ctx, p, r.MaterialId, websiteTextPointer(r.Body.PublicName), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMaterialArticle204Response{}, nil
}

func (s *Server) GetWebsiteMachines(
	ctx context.Context,
	_ openapi.GetWebsiteMachinesRequestObject,
) (openapi.GetWebsiteMachinesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	devices, machines, err := s.website.ReadMachines(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.GetWebsiteMachines200JSONResponse{
		Devices: convertAll(devices, websitePlaceDTO),
		Machines: convertAll(machines, func(machine website.LiveMachine) openapi.WebsiteMachine {
			return openapi.WebsiteMachine{
				Id: machine.MachineID, Name: machine.Name, Device: machine.Device,
				Status: openapi.PublicWebsiteMachineStatus(machine.Status),
			}
		}),
	}, nil
}

func (s *Server) SetWebsiteMachine(
	ctx context.Context,
	r openapi.SetWebsiteMachineRequestObject,
) (openapi.SetWebsiteMachineResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.SetMachine(ctx, p, r.MachineId, optionalValue(r.Body.Device), requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMachine204Response{}, nil
}
