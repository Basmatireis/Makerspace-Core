package httpapi

import (
	"context"
	"net/http"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/media"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

func mediaUseDTO(use media.Use) openapi.MediaUse {
	return openapi.MediaUse{Kind: openapi.MediaUseKind(use.Kind), Id: use.ID, Name: use.Name}
}

func mediaItemDTO(item media.Item) openapi.MediaItem {
	return openapi.MediaItem{
		Id: item.ID, Kind: openapi.MediaKind(item.Kind), Name: item.Name, FolderId: nullableUUIDValue(item.FolderID),
		Width: nullableValue(item.Width), Height: nullableValue(item.Height), DurationMs: nullableValue(item.DurationMs),
		ContentType: item.ContentType, SizeBytes: item.SizeBytes, Sha256: item.SHA256,
		Caption: openapi.MediaCaption{De: item.Caption.De, En: item.Caption.En}, Alt: websiteTextNullable(item.Alt),
		Credit: nullableValue(item.Credit), CreditUrl: nullableValue(item.CreditURL), License: nullableValue(item.License),
		LicenseUrl: nullableValue(item.LicenseURL), Version: item.Version, CreatedAt: item.CreatedAt,
		CreatedByName: nullableValue(item.CreatedByName), Uses: convertAll(item.Uses, mediaUseDTO),
	}
}

func mediaFolderDTO(folder media.Folder) openapi.MediaFolder {
	return openapi.MediaFolder{
		Id: folder.ID, Name: folder.Name, ParentId: nullableUUIDValue(folder.ParentID), Uses: convertAll(folder.Uses, mediaUseDTO),
	}
}

// ListMedia returns the whole library.
func (s *Server) ListMedia(ctx context.Context, _ openapi.ListMediaRequestObject) (openapi.ListMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	library, err := s.media.List(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListMedia200JSONResponse{
		Items: convertAll(library.Items, mediaItemDTO), Folders: convertAll(library.Folders, mediaFolderDTO),
	}, nil
}

// UploadMedia stores an image, video or font.
func (s *Server) UploadMedia(ctx context.Context, r openapi.UploadMediaRequestObject) (openapi.UploadMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("a file is required")
	}
	name, err := decodeUploadFileName(r.Params.XFileName)
	if err != nil {
		return nil, err
	}
	item, err := s.media.Upload(ctx, p, media.UploadInput{
		Name: name, ContentType: string(r.Params.XFileContentType), FolderID: r.Params.FolderId,
		Width: r.Params.XAssetWidth, Height: r.Params.XAssetHeight, DurationMs: r.Params.XAssetDurationMs, Body: r.Body,
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadMedia201JSONResponse(mediaItemDTO(item)), nil
}

// UpdateMedia changes the name, caption, description and credit of an item.
func (s *Server) UpdateMedia(ctx context.Context, r openapi.UpdateMediaRequestObject) (openapi.UpdateMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	item, err := s.media.Update(ctx, p, r.MediaId, r.Body.ExpectedVersion, media.ItemInput{
		Name: r.Body.Name, Caption: media.Caption{De: r.Body.Caption.De, En: r.Body.Caption.En},
		Alt: websiteTextPointer(r.Body.Alt), Credit: optionalValue(r.Body.Credit),
		CreditURL: optionalValue(r.Body.CreditUrl), License: optionalValue(r.Body.License),
		LicenseURL: optionalValue(r.Body.LicenseUrl),
	}, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UpdateMedia200JSONResponse(mediaItemDTO(item)), nil
}

// MoveMedia puts items into a folder.
func (s *Server) MoveMedia(ctx context.Context, r openapi.MoveMediaRequestObject) (openapi.MoveMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.media.Move(ctx, p, r.Body.Ids, optionalValue(r.Body.FolderId), requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.MoveMedia204Response{}, nil
}

// DeleteMedia removes an item that nothing uses.
func (s *Server) DeleteMedia(ctx context.Context, r openapi.DeleteMediaRequestObject) (openapi.DeleteMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.media.Delete(ctx, p, r.MediaId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteMedia204Response{}, nil
}

// CreateMediaFolder adds a folder.
func (s *Server) CreateMediaFolder(
	ctx context.Context,
	r openapi.CreateMediaFolderRequestObject,
) (openapi.CreateMediaFolderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	folder, err := s.media.CreateFolder(ctx, p, r.Body.Name, optionalValue(r.Body.ParentId), requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateMediaFolder201JSONResponse(mediaFolderDTO(folder)), nil
}

// RenameMediaFolder changes the name of a folder.
func (s *Server) RenameMediaFolder(
	ctx context.Context,
	r openapi.RenameMediaFolderRequestObject,
) (openapi.RenameMediaFolderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	folder, err := s.media.RenameFolder(ctx, p, r.FolderId, r.Body.Name, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.RenameMediaFolder200JSONResponse(mediaFolderDTO(folder)), nil
}

// DeleteMediaFolder removes a folder and keeps what is in it.
func (s *Server) DeleteMediaFolder(
	ctx context.Context,
	r openapi.DeleteMediaFolderRequestObject,
) (openapi.DeleteMediaFolderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.media.DeleteFolder(ctx, p, r.FolderId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteMediaFolder204Response{}, nil
}

// DownloadMedia sends the bytes of an item.
func (s *Server) DownloadMedia(ctx context.Context, r openapi.DownloadMediaRequestObject) (openapi.DownloadMediaResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	opened, err := s.media.Open(ctx, p, r.MediaId)
	if err != nil {
		return nil, err
	}
	// The URL is content-addressed when the caller passes the current digest, so the bytes never change under it.
	cacheControl := "private, no-store"
	if r.Params.V != nil && *r.Params.V == opened.Item.SHA256 {
		cacheControl = "private, max-age=31536000, immutable"
	}
	headers := openapi.DownloadMedia200ResponseHeaders{
		CacheControl: cacheControl, XContentTypeOptions: "nosniff", ContentSecurityPolicy: signageAssetCSP,
	}
	body, size := opened.Reader, opened.Item.SizeBytes
	switch opened.Item.ContentType {
	case "image/png":
		return openapi.DownloadMedia200ImagepngResponse{Body: body, ContentLength: size, Headers: headers}, nil
	case "image/jpeg":
		return openapi.DownloadMedia200ImagejpegResponse{Body: body, ContentLength: size, Headers: headers}, nil
	case "image/webp":
		return openapi.DownloadMedia200ImagewebpResponse{Body: body, ContentLength: size, Headers: headers}, nil
	case "video/mp4":
		return openapi.DownloadMedia200Videomp4Response{Body: body, ContentLength: size, Headers: headers}, nil
	case "font/woff2":
		return openapi.DownloadMedia200Fontwoff2Response{Body: body, ContentLength: size, Headers: headers}, nil
	}
	_ = body.Close()
	return nil, apperror.New(http.StatusInternalServerError, "internal_error", "Stored media content type is invalid")
}
