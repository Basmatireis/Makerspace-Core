package httpapi

import (
	"bytes"
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/push"
)

func (s *Server) GetPushSetup(
	ctx context.Context,
	_ openapi.GetPushSetupRequestObject,
) (openapi.GetPushSetupResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	key, err := s.push.PublicKey(ctx, principal)
	if err != nil {
		return nil, err
	}
	return openapi.GetPushSetup200JSONResponse{PublicKey: key}, nil
}

func (s *Server) EnablePush(
	ctx context.Context,
	request openapi.EnablePushRequestObject,
) (openapi.EnablePushResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err = s.push.Enable(ctx, principal, push.Browser{
		Endpoint: request.Body.Endpoint, P256dh: request.Body.P256dh, Auth: request.Body.Auth, Name: requestDeviceName(ctx),
	}, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.EnablePush204Response{}, nil
}

func (s *Server) SyncPush(
	ctx context.Context,
	request openapi.SyncPushRequestObject,
) (openapi.SyncPushResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	enabled, err := s.push.Sync(ctx, principal, request.Body.Endpoint, requestDeviceName(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.SyncPush200JSONResponse{Enabled: enabled}, nil
}

func (s *Server) DisablePush(
	ctx context.Context,
	request openapi.DisablePushRequestObject,
) (openapi.DisablePushResponseObject, error) {
	principal, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err = s.push.Disable(ctx, principal, request.Body.Endpoint, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DisablePush204Response{}, nil
}

// appFilesCache keeps the manifest and the icon for an hour: they follow the branding settings.
const appFilesCache = "public, max-age=3600"

func (s *Server) GetPublicAppManifest(
	ctx context.Context,
	_ openapi.GetPublicAppManifestRequestObject,
) (openapi.GetPublicAppManifestResponseObject, error) {
	name := s.branding.ApplicationName(ctx)
	manifest := openapi.AppManifest{
		Id: "/", Name: name, ShortName: name, StartUrl: "/dashboard", Scope: "/", Display: "standalone",
		BackgroundColor: "#161616", ThemeColor: "#161616",
	}
	for _, purpose := range []string{"any", "maskable"} {
		manifest.Icons = append(manifest.Icons, struct {
			Purpose string `json:"purpose"`
			Sizes   string `json:"sizes"`
			Src     string `json:"src"`
			Type    string `json:"type"`
		}{Purpose: purpose, Sizes: "512x512", Src: apiBasePath + "/public/branding/app-icon", Type: "image/png"})
	}
	return openapi.GetPublicAppManifest200ApplicationManifestPlusJSONResponse{
		Body: manifest, Headers: openapi.GetPublicAppManifest200ResponseHeaders{CacheControl: appFilesCache},
	}, nil
}

func (s *Server) GetPublicAppIcon(
	ctx context.Context,
	_ openapi.GetPublicAppIconRequestObject,
) (openapi.GetPublicAppIconResponseObject, error) {
	icon, err := s.branding.AppIcon(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetPublicAppIcon200ImagepngResponse{
		Body: bytes.NewReader(icon), ContentLength: int64(len(icon)),
		Headers: openapi.GetPublicAppIcon200ResponseHeaders{CacheControl: appFilesCache, XContentTypeOptions: "nosniff"},
	}, nil
}
