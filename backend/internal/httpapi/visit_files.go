package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles"
)

func (s *Server) CreateTerminalVisitUploadLink(
	ctx context.Context,
	r openapi.CreateTerminalVisitUploadLinkRequestObject,
) (openapi.CreateTerminalVisitUploadLinkResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	link, err := s.visitFiles.CreateLink(ctx, device, r.VisitId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateTerminalVisitUploadLink201JSONResponse{
		Id: link.ID, Url: link.URL, ExpiresAt: link.ExpiresAt, Limits: visitUploadLimitsDTO(link.Limits),
	}, nil
}

func (s *Server) ListTerminalVisitFiles(
	ctx context.Context,
	r openapi.ListTerminalVisitFilesRequestObject,
) (openapi.ListTerminalVisitFilesResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	items, limits, err := s.visitFiles.ListForKiosk(ctx, device, r.VisitId, r.Params.LinkId)
	if err != nil {
		return nil, err
	}
	result := make([]openapi.TerminalVisitFile, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.TerminalVisitFile{
			Id: item.ID, FileName: item.FileName, SizeBytes: item.SizeBytes, UploadedAt: item.UploadedAt,
			Source: openapi.VisitFileSource(item.Source),
		})
	}
	return openapi.ListTerminalVisitFiles200JSONResponse{Items: result, Limits: visitUploadLimitsDTO(limits)}, nil
}

func (s *Server) DeleteTerminalVisitFile(
	ctx context.Context,
	r openapi.DeleteTerminalVisitFileRequestObject,
) (openapi.DeleteTerminalVisitFileResponseObject, error) {
	device, err := kioskDevice(ctx)
	if err != nil {
		return nil, err
	}
	if err = s.visitFiles.RemoveAtKiosk(
		ctx, device, r.VisitId, r.FileId, r.Params.LinkId, requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeleteTerminalVisitFile204Response{}, nil
}

func (s *Server) GetPublicVisitUpload(
	ctx context.Context,
	r openapi.GetPublicVisitUploadRequestObject,
) (openapi.GetPublicVisitUploadResponseObject, error) {
	value, err := s.visitFiles.Public(ctx, r.Token, sourceAddress(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicVisitUpload200JSONResponse{
		DisplayName: value.DisplayName, ExpiresAt: value.ExpiresAt, Limits: visitUploadLimitsDTO(value.Limits),
		FileCount: int(value.FileCount),
	}, nil
}

func (s *Server) ListPublicVisitUploadFiles(
	ctx context.Context,
	r openapi.ListPublicVisitUploadFilesRequestObject,
) (openapi.ListPublicVisitUploadFilesResponseObject, error) {
	items, err := s.visitFiles.PublicFiles(ctx, r.Token, sourceAddress(ctx))
	if err != nil {
		return nil, err
	}
	result := make([]openapi.PublicVisitUploadFile, 0, len(items))
	for _, item := range items {
		result = append(result, publicVisitFileDTO(item))
	}
	return openapi.ListPublicVisitUploadFiles200JSONResponse{Items: result}, nil
}

func (s *Server) UploadPublicVisitFile(
	ctx context.Context,
	r openapi.UploadPublicVisitFileRequestObject,
) (openapi.UploadPublicVisitFileResponseObject, error) {
	if r.Body == nil {
		return nil, invalidRequest("file body is required")
	}
	name, err := decodeUploadFileName(r.Params.XFileName)
	if err != nil {
		return nil, err
	}
	item, err := s.visitFiles.Upload(ctx, r.Token, sourceAddress(ctx), name, r.Body, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.UploadPublicVisitFile201JSONResponse(publicVisitFileDTO(item)), nil
}

func (s *Server) ListVisitFiles(
	ctx context.Context,
	_ openapi.ListVisitFilesRequestObject,
) (openapi.ListVisitFilesResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.visitFiles.List(ctx, p)
	if err != nil {
		return nil, err
	}
	result := make([]openapi.VisitFile, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.VisitFile{
			Id: item.ID, VisitId: item.VisitID, FileName: item.FileName, ContentType: item.ContentType,
			SizeBytes: item.SizeBytes, UploadedAt: item.UploadedAt, Source: openapi.VisitFileSource(item.Source),
		})
	}
	return openapi.ListVisitFiles200JSONResponse{Items: result}, nil
}

func (s *Server) DownloadVisitFile(
	ctx context.Context,
	r openapi.DownloadVisitFileRequestObject,
) (openapi.DownloadVisitFileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, reader, err := s.visitFiles.Open(ctx, p, r.FileId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.DownloadVisitFile200ApplicationoctetStreamResponse{
		Body:          reader,
		ContentLength: file.Size,
		Headers: openapi.DownloadVisitFile200ResponseHeaders{
			CacheControl:          "no-store",
			ContentDisposition:    attachmentDisposition(file.OriginalFilename),
			XContentTypeOptions:   "nosniff",
			ContentSecurityPolicy: "default-src 'none'; sandbox",
		},
	}, nil
}

func visitUploadLimitsDTO(v visitfiles.Limits) openapi.VisitUploadLimits {
	return openapi.VisitUploadLimits{
		MaxFileBytes: v.MaxFileBytes, MaxFiles: int(v.MaxFiles),
		AllowedExtensions: append([]string{}, v.AllowedExtensions...),
	}
}

func publicVisitFileDTO(v visitfiles.PublicFile) openapi.PublicVisitUploadFile {
	return openapi.PublicVisitUploadFile{Id: v.ID, FileName: v.FileName, SizeBytes: v.SizeBytes, UploadedAt: v.UploadedAt}
}
