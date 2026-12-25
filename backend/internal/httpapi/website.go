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

// Material ----------------------------------------------------------------------------------------------------

func websiteMaterialGroupDTO(group website.MaterialGroup) openapi.WebsiteMaterialGroup {
	return openapi.WebsiteMaterialGroup{
		Id: group.ID, Slug: group.Slug, Name: websiteTextDTO(group.Name), Description: websiteTextNullable(group.Description),
		Shape: openapi.WebsiteMaterialShape(group.Shape), Position: group.Position, Version: group.Version,
	}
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
		Groups: convertAll(material.Groups, websiteMaterialGroupDTO),
		Types: convertAll(material.Types, func(item website.MaterialType) openapi.WebsiteMaterialType {
			return openapi.WebsiteMaterialType{
				Id: item.ID, Name: item.Name, GroupId: nullableUUIDValue(item.GroupID), ShowAll: item.ShowAll,
				PublicName: websiteTextNullable(item.PublicName),
				Variants: convertAll(item.Variants, func(variant website.MaterialVariant) openapi.WebsiteMaterialVariant {
					return openapi.WebsiteMaterialVariant{
						Id: variant.ID, Name: variant.Name, PublicName: websiteTextNullable(variant.PublicName),
					}
				}),
			}
		}),
		Articles: convertAll(material.Articles, func(item website.MaterialArticle) openapi.WebsiteMaterialArticle {
			return openapi.WebsiteMaterialArticle{
				Id: item.ID, MaterialTypeId: item.MaterialTypeID, Name: item.Name, ColorName: nullableValue(item.ColorName),
				ColorHex: nullableValue(item.ColorHex), Variant: nullableValue(item.Variant), Manufacturer: nullableValue(item.Manufacturer),
				Available: item.Available, Shown: nullableValue(item.Shown), PublicName: websiteTextNullable(item.PublicName), Public: item.Public,
			}
		}),
	}, nil
}

func (s *Server) CreateWebsiteMaterialGroup(
	ctx context.Context,
	r openapi.CreateWebsiteMaterialGroupRequestObject,
) (openapi.CreateWebsiteMaterialGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	group, err := s.website.CreateMaterialGroup(ctx, p, website.MaterialGroupInput{
		Slug: r.Body.Slug, Name: websiteText(r.Body.Name), Description: websiteTextPointer(r.Body.Description),
		Shape: string(r.Body.Shape), Position: r.Body.Position,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteMaterialGroup201JSONResponse(websiteMaterialGroupDTO(group)), nil
}

func (s *Server) UpdateWebsiteMaterialGroup(
	ctx context.Context,
	r openapi.UpdateWebsiteMaterialGroupRequestObject,
) (openapi.UpdateWebsiteMaterialGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	group, err := s.website.UpdateMaterialGroup(ctx, p, r.GroupId, r.Body.ExpectedVersion, website.MaterialGroupInput{
		Slug: r.Body.Slug, Name: websiteText(r.Body.Name), Description: websiteTextPointer(r.Body.Description),
		Shape: string(r.Body.Shape), Position: r.Body.Position,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteMaterialGroup200JSONResponse(websiteMaterialGroupDTO(group)), nil
}

func (s *Server) DeleteWebsiteMaterialGroup(
	ctx context.Context,
	r openapi.DeleteWebsiteMaterialGroupRequestObject,
) (openapi.DeleteWebsiteMaterialGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteMaterialGroup(ctx, p, r.GroupId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteMaterialGroup204Response{}, nil
}

func (s *Server) SetWebsiteMaterialType(
	ctx context.Context,
	r openapi.SetWebsiteMaterialTypeRequestObject,
) (openapi.SetWebsiteMaterialTypeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	err = s.website.SetMaterialType(ctx, p, r.MaterialTypeId, uuidNullable(r.Body.GroupId), r.Body.ShowAll, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMaterialType204Response{}, nil
}

func (s *Server) SetWebsiteMaterialTypeNames(
	ctx context.Context,
	r openapi.SetWebsiteMaterialTypeNamesRequestObject,
) (openapi.SetWebsiteMaterialTypeNamesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	variants := convertAll(r.Body.Variants, func(item openapi.WebsiteMaterialVariantName) website.VariantName {
		return website.VariantName{ID: item.Id, Name: websiteTextPointer(item.PublicName)}
	})
	err = s.website.SetMaterialNames(
		ctx, p, r.MaterialTypeId, websiteTextPointer(r.Body.PublicName), variants, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMaterialTypeNames204Response{}, nil
}

func (s *Server) SetWebsiteMaterialArticle(
	ctx context.Context,
	r openapi.SetWebsiteMaterialArticleRequestObject,
) (openapi.SetWebsiteMaterialArticleResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	err = s.website.SetMaterialArticle(
		ctx, p, r.MaterialId, optionalValue(r.Body.Shown), websiteTextPointer(r.Body.PublicName), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetWebsiteMaterialArticle204Response{}, nil
}

// Devices -----------------------------------------------------------------------------------------------------

func websiteSpecDTO(spec website.Spec) openapi.WebsiteDeviceSpec {
	return openapi.WebsiteDeviceSpec{Label: websiteTextDTO(spec.Label), Value: websiteTextDTO(spec.Value)}
}

func websiteSpec(spec openapi.WebsiteDeviceSpec) website.Spec {
	return website.Spec{Label: websiteText(spec.Label), Value: websiteText(spec.Value)}
}

func websiteDeviceDTO(device website.Device) openapi.WebsiteDevice {
	return openapi.WebsiteDevice{
		Id: device.ID, Slug: *device.Slug, Name: device.Name, Category: websiteTextDTO(device.Category), Kind: websiteTextDTO(device.Kind),
		Summary: websiteTextDTO(device.Summary), Specs: convertAll(device.Specs, websiteSpecDTO), Ideas: convertAll(device.Ideas, websiteTextDTO),
		Steps: convertAll(device.Steps, websiteTextDTO), ImageId: nullableUUIDValue(device.ImageID),
		SceneImageId: nullableUUIDValue(device.SceneImageID), MaterialGroupId: nullableUUIDValue(device.MaterialGroupID),
		MachineIds: device.MachineIDs, Published: device.Published, ShowLive: device.ShowLive, OnStartPage: *device.OnStartPage,
		Position: device.Position, Version: device.Version,
	}
}

func websiteDeviceInput(body openapi.WebsiteDeviceInput) website.DeviceInput {
	return website.DeviceInput{
		Slug: body.Slug, Name: body.Name, Category: websiteText(body.Category), Kind: websiteText(body.Kind), Summary: websiteText(body.Summary),
		Specs: convertAll(body.Specs, websiteSpec), Ideas: convertAll(body.Ideas, websiteText), Steps: convertAll(body.Steps, websiteText),
		ImageID: uuidNullable(body.ImageId), SceneImageID: uuidNullable(body.SceneImageId), MaterialGroupID: uuidNullable(body.MaterialGroupId),
		MachineIDs: body.MachineIds, Published: body.Published, ShowLive: body.ShowLive, OnStartPage: body.OnStartPage, Position: body.Position,
	}
}

func (s *Server) ListWebsiteDevices(
	ctx context.Context,
	_ openapi.ListWebsiteDevicesRequestObject,
) (openapi.ListWebsiteDevicesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	devices, machines, err := s.website.ListDevices(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteDevices200JSONResponse{
		Items: convertAll(devices, websiteDeviceDTO),
		Machines: convertAll(machines, func(machine website.Machine) openapi.WebsiteMachineChoice {
			return openapi.WebsiteMachineChoice{Id: machine.ID, Name: machine.Name}
		}),
	}, nil
}

func (s *Server) CreateWebsiteDevice(
	ctx context.Context,
	r openapi.CreateWebsiteDeviceRequestObject,
) (openapi.CreateWebsiteDeviceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	device, err := s.website.CreateDevice(ctx, p, websiteDeviceInput(*r.Body), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteDevice201JSONResponse(websiteDeviceDTO(device)), nil
}

func (s *Server) UpdateWebsiteDevice(
	ctx context.Context,
	r openapi.UpdateWebsiteDeviceRequestObject,
) (openapi.UpdateWebsiteDeviceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	b := r.Body
	device, err := s.website.UpdateDevice(ctx, p, r.DeviceId, b.ExpectedVersion, websiteDeviceInput(openapi.WebsiteDeviceInput{
		Slug: b.Slug, Name: b.Name, Category: b.Category, Kind: b.Kind, Summary: b.Summary, Specs: b.Specs, Ideas: b.Ideas, Steps: b.Steps,
		ImageId: b.ImageId, SceneImageId: b.SceneImageId, MaterialGroupId: b.MaterialGroupId, MachineIds: b.MachineIds,
		Published: b.Published, ShowLive: b.ShowLive, OnStartPage: b.OnStartPage, Position: b.Position,
	}), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteDevice200JSONResponse(websiteDeviceDTO(device)), nil
}

func (s *Server) DeleteWebsiteDevice(
	ctx context.Context,
	r openapi.DeleteWebsiteDeviceRequestObject,
) (openapi.DeleteWebsiteDeviceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteDevice(ctx, p, r.DeviceId, r.Params.ExpectedVersion, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteDevice204Response{}, nil
}
