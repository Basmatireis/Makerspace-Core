package branding

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	brandingdb "github.com/Basmatireis/Makerspace-Core/backend/internal/branding/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "golang.org/x/image/webp"
)

type Slot string

const (
	Logo                     Slot = "logo"
	CompactLogo              Slot = "compact_logo"
	Favicon                  Slot = "favicon"
	ApplicationBackground    Slot = "application_background"
	AuthenticationBackground Slot = "authentication_background"
)

var allSlots = []Slot{Logo, CompactLogo, Favicon, ApplicationBackground, AuthenticationBackground}

// Slots lists every asset slot in display order.
func Slots() []Slot { return append([]Slot(nil), allSlots...) }

var defaultAssetURLs = map[Slot]string{
	Logo:                     "/brand/htumkr-symbol.png",
	CompactLogo:              "/brand/htumkr-symbol.png",
	Favicon:                  "/brand/htumkr-symbol.png",
	ApplicationBackground:    "/brand/bg-makerspace.webp",
	AuthenticationBackground: "/brand/bg-makerspace.webp",
}

type Identity struct {
	LegalOrganizationName string
	DisplayName           string
	ApplicationName       string
	Tagline               *string
	// FunGreetings are shown on the dashboard instead of the time-of-day greeting in FunGreetingShare
	// of a hundred visits; "{name}" stands for the person's first name.
	FunGreetings     []string
	FunGreetingShare int
}

const (
	// MaxFunGreetings bounds the list; MaxFunGreetingLength is in characters.
	MaxFunGreetings       = 50
	MaxFunGreetingLength  = 120
	maxFunGreetingPercent = 100
)

type Colors struct{ Primary, Secondary, Accent, Background string }
type Legal struct {
	Mode                  LegalMode
	Markdown, ExternalURL string
}

type Asset struct {
	Slot             Slot
	Mode             AssetMode
	URL              *string
	OriginalFilename *string
	ContentType      *string
	Size             *int64
	UpdatedAt        *time.Time
}

type Configuration struct {
	Identity         Identity
	Colors           Colors
	Imprint, Privacy Legal
	Assets           map[Slot]Asset
	Version          int64
	UpdatedAt        time.Time
}

type ConfigurationInput struct {
	Identity         Identity
	Colors           Colors
	Imprint, Privacy Legal
	ExpectedVersion  int64
}

type PublicLegalDocument struct {
	Kind        LegalKind
	Title       string
	Mode        LegalMode
	Markdown    *string
	ExternalURL *string
}

type PublicAsset struct {
	File        files.File
	Reader      io.ReadCloser
	ContentType string
}

type Service struct {
	pool  *pgxpool.Pool
	files *files.Service
	// appIcon keeps the drawn home screen icon.
	appIcon atomic.Pointer[appIcon]
}

func NewService(pool *pgxpool.Pool, fileService *files.Service) *Service {
	return &Service{pool: pool, files: fileService}
}

func ParseSlot(value string) (Slot, error) {
	slot := Slot(value)
	for _, candidate := range allSlots {
		if candidate == slot {
			return slot, nil
		}
	}
	return "", validation("asset slot is invalid")
}

func (s *Service) Get(ctx context.Context, principal authorization.Principal) (Configuration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return Configuration{}, apperror.PermissionDenied
	}
	return s.get(ctx)
}

func (s *Service) GetPublic(ctx context.Context) (Configuration, error) { return s.get(ctx) }

func (s *Service) get(ctx context.Context) (Configuration, error) {
	row, err := brandingdb.New(s.pool).GetConfiguration(ctx)
	if err != nil {
		return Configuration{}, err
	}
	overrides, err := brandingdb.New(s.pool).ListAssetOverrides(ctx)
	if err != nil {
		return Configuration{}, err
	}
	assets := make(map[Slot]Asset, len(allSlots))
	for _, slot := range allSlots {
		defaultURL := defaultAssetURLs[slot]
		assets[slot] = Asset{Slot: slot, Mode: AssetDefault, URL: &defaultURL}
	}
	for _, override := range overrides {
		slot := Slot(override.Slot)
		asset := Asset{
			Slot:             slot,
			Mode:             AssetMode(override.Mode),
			OriginalFilename: override.OriginalFilename,
			ContentType:      override.ContentType,
			Size:             override.SizeBytes,
			UpdatedAt:        &override.UpdatedAt,
		}
		if AssetMode(override.Mode) == AssetCustom {
			digest := hex.EncodeToString(override.Sha256)
			value := fmt.Sprintf("/api/v1/public/branding/assets/%s/%s", slot, digest)
			asset.URL = &value
		}
		assets[slot] = asset
	}
	return fromRow(row, assets), nil
}

func (s *Service) ApplicationName(ctx context.Context) string {
	row, err := brandingdb.New(s.pool).GetConfiguration(ctx)
	if err != nil || strings.TrimSpace(row.ApplicationName) == "" {
		return "HTU Graz Makerspace"
	}
	return row.ApplicationName
}

func (s *Service) Update(
	ctx context.Context,
	principal authorization.Principal,
	input ConfigurationInput,
	requestID *uuid.UUID,
) (Configuration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return Configuration{}, apperror.PermissionDenied
	}
	var row brandingdb.BrandingConfiguration
	if err := database.InTx(ctx, s.pool, func(tx pgx.Tx) (err error) {
		row, err = s.UpdateTx(ctx, tx, principal, input, requestID)
		return err
	}); err != nil {
		return Configuration{}, err
	}
	assets, err := s.get(ctx)
	if err != nil {
		return Configuration{}, err
	}
	assets.Version, assets.UpdatedAt = row.Version, row.UpdatedAt
	return assets, nil
}

// UpdateTx is Update inside the caller's transaction; the configuration import uses it. It returns the stored row.
func (s *Service) UpdateTx(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	input ConfigurationInput,
	requestID *uuid.UUID,
) (brandingdb.BrandingConfiguration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return brandingdb.BrandingConfiguration{}, apperror.PermissionDenied
	}
	if err := validateConfiguration(&input); err != nil {
		return brandingdb.BrandingConfiguration{}, err
	}
	queries := brandingdb.New(tx)
	current, err := queries.GetConfigurationForUpdate(ctx)
	if err != nil {
		return brandingdb.BrandingConfiguration{}, err
	}
	if current.Version != input.ExpectedVersion {
		return brandingdb.BrandingConfiguration{}, apperror.StaleWrite
	}
	actor := principal.AccountID
	row, err := queries.UpdateConfiguration(ctx, brandingdb.UpdateConfigurationParams{
		LegalOrganizationName: input.Identity.LegalOrganizationName, DisplayName: input.Identity.DisplayName,
		ApplicationName: input.Identity.ApplicationName, Tagline: input.Identity.Tagline,
		FunGreetings: input.Identity.FunGreetings, FunGreetingShare: int32(input.Identity.FunGreetingShare), //nolint:gosec // 0..100
		PrimaryColor: input.Colors.Primary, SecondaryColor: input.Colors.Secondary,
		AccentColor: input.Colors.Accent, BackgroundColor: input.Colors.Background,
		ImprintMode:        string(input.Imprint.Mode),
		ImprintMarkdown:    input.Imprint.Markdown,
		ImprintExternalUrl: input.Imprint.ExternalURL,
		PrivacyMode:        string(input.Privacy.Mode),
		PrivacyMarkdown:    input.Privacy.Markdown,
		PrivacyExternalUrl: input.Privacy.ExternalURL,
		UpdatedByAccountID: &actor, ExpectedVersion: input.ExpectedVersion,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return brandingdb.BrandingConfiguration{}, apperror.StaleWrite
	}
	if err != nil {
		return brandingdb.BrandingConfiguration{}, err
	}
	if err := audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorAccountID: &actor,
			Action:         "branding.configuration_updated",
			ResourceType:   "branding_configuration",
			RequestID:      requestID,
			ChangedFields:  []string{"identity", "colors", "imprint", "privacy"},
		},
	); err != nil {
		return brandingdb.BrandingConfiguration{}, err
	}
	return row, nil
}

func (s *Service) PutAsset(
	ctx context.Context,
	principal authorization.Principal,
	slot Slot,
	expectedVersion int64,
	filename string,
	reader io.Reader,
	requestID *uuid.UUID,
) (Configuration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return Configuration{}, apperror.PermissionDenied
	}
	if s.files == nil {
		return Configuration{}, errors.New("file storage is unavailable")
	}
	data, contentType, err := validateAsset(slot, reader)
	if err != nil {
		return Configuration{}, err
	}
	stored, err := s.files.StoreBytes(ctx, principal, filename, contentType, data, requestID)
	if err != nil {
		return Configuration{}, err
	}
	linked := false
	defer func() {
		if !linked {
			_ = s.files.Delete(context.Background(), principal, stored.ID, requestID)
		}
	}()
	oldFile, err := s.mutateAsset(ctx, principal, slot, expectedVersion, AssetCustom, &stored.ID, requestID)
	if err != nil {
		return Configuration{}, err
	}
	linked = true
	if oldFile != nil && *oldFile != stored.ID {
		_ = s.files.Delete(context.Background(), principal, *oldFile, requestID)
	}
	return s.get(ctx)
}

func (s *Service) RemoveAsset(
	ctx context.Context,
	principal authorization.Principal,
	slot Slot,
	expectedVersion int64,
	requestID *uuid.UUID,
) (Configuration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return Configuration{}, apperror.PermissionDenied
	}
	oldFile, err := s.mutateAsset(ctx, principal, slot, expectedVersion, AssetNone, nil, requestID)
	if err != nil {
		return Configuration{}, err
	}
	if oldFile != nil && s.files != nil {
		_ = s.files.Delete(context.Background(), principal, *oldFile, requestID)
	}
	return s.get(ctx)
}

func (s *Service) RestoreDefaultAsset(
	ctx context.Context,
	principal authorization.Principal,
	slot Slot,
	expectedVersion int64,
	requestID *uuid.UUID,
) (Configuration, error) {
	if !principal.Has(authorization.BrandingManage) {
		return Configuration{}, apperror.PermissionDenied
	}
	oldFile, err := s.mutateAsset(ctx, principal, slot, expectedVersion, AssetDefault, nil, requestID)
	if err != nil {
		return Configuration{}, err
	}
	if oldFile != nil && s.files != nil {
		_ = s.files.Delete(context.Background(), principal, *oldFile, requestID)
	}
	return s.get(ctx)
}

func (s *Service) mutateAsset(
	ctx context.Context,
	principal authorization.Principal,
	slot Slot,
	expectedVersion int64,
	mode AssetMode,
	fileID *uuid.UUID,
	requestID *uuid.UUID,
) (*uuid.UUID, error) {
	if _, err := ParseSlot(string(slot)); err != nil {
		return nil, err
	}
	if expectedVersion < 1 {
		return nil, validation("expectedVersion must be positive")
	}
	var oldFile *uuid.UUID
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) (err error) {
		oldFile, err = s.SetAssetTx(ctx, tx, principal, slot, expectedVersion, mode, fileID, requestID)
		return err
	})
	return oldFile, err
}

// SetAssetTx points a slot at a stored file (custom), removes it (none) or restores the default inside the
// caller's transaction and returns the file the slot used before. The caller deletes that file after commit. The
// configuration import uses it.
func (s *Service) SetAssetTx(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	slot Slot,
	expectedVersion int64,
	mode AssetMode,
	fileID *uuid.UUID,
	requestID *uuid.UUID,
) (*uuid.UUID, error) {
	if !principal.Has(authorization.BrandingManage) {
		return nil, apperror.PermissionDenied
	}
	if _, err := ParseSlot(string(slot)); err != nil {
		return nil, err
	}
	if expectedVersion < 1 {
		return nil, validation("expectedVersion must be positive")
	}
	queries := brandingdb.New(tx)
	current, err := queries.GetConfigurationForUpdate(ctx)
	if err != nil {
		return nil, err
	}
	if current.Version != expectedVersion {
		return nil, apperror.StaleWrite
	}
	var oldFile *uuid.UUID
	override, err := queries.GetAssetOverride(ctx, string(slot))
	if err == nil {
		oldFile = override.FileID
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	actor := principal.AccountID
	switch mode {
	case AssetCustom:
		if fileID == nil {
			return nil, errors.New("custom branding asset requires a file")
		}
		_, err = queries.UpsertCustomAsset(
			ctx,
			brandingdb.UpsertCustomAssetParams{Slot: string(slot), FileID: fileID, UpdatedByAccountID: &actor},
		)
	case AssetNone:
		_, err = queries.UpsertRemovedAsset(
			ctx,
			brandingdb.UpsertRemovedAssetParams{Slot: string(slot), UpdatedByAccountID: &actor},
		)
	case AssetDefault:
		err = queries.DeleteAssetOverride(ctx, string(slot))
	default:
		return nil, errors.New("invalid branding asset mode")
	}
	if err != nil {
		return nil, err
	}
	if _, err := queries.BumpConfigurationVersion(
		ctx,
		brandingdb.BumpConfigurationVersionParams{UpdatedByAccountID: &actor, ExpectedVersion: expectedVersion},
	); errors.Is(
		err,
		pgx.ErrNoRows,
	) {
		return nil, apperror.StaleWrite
	} else if err != nil {
		return nil, err
	}
	action := "branding.asset_updated"
	switch mode {
	case AssetNone:
		action = "branding.asset_removed"
	case AssetDefault:
		action = "branding.asset_default_restored"
	}
	if err := audit.Write(
		ctx,
		tx,
		audit.Event{
			ActorAccountID: &actor,
			Action:         action,
			ResourceType:   "branding_configuration",
			RequestID:      requestID,
			ChangedFields:  []string{string(slot)},
		},
	); err != nil {
		return nil, err
	}
	return oldFile, nil
}

func (s *Service) PublicLegal(ctx context.Context, kind LegalKind) (PublicLegalDocument, error) {
	configuration, err := s.get(ctx)
	if err != nil {
		return PublicLegalDocument{}, err
	}
	var title string
	var legal Legal
	switch kind {
	case LegalImprint:
		title, legal = "Imprint", configuration.Imprint
	case LegalPrivacy:
		title, legal = "Privacy policy", configuration.Privacy
	default:
		return PublicLegalDocument{}, apperror.NotFound
	}
	document := PublicLegalDocument{Kind: kind, Title: title, Mode: legal.Mode}
	if legal.Mode == LegalExternal {
		document.ExternalURL = &legal.ExternalURL
	} else {
		document.Markdown = &legal.Markdown
	}
	return document, nil
}

func (s *Service) OpenPublicAsset(ctx context.Context, slot Slot, digest string) (PublicAsset, error) {
	if s.files == nil {
		return PublicAsset{}, errors.New("file storage is unavailable")
	}
	if _, err := ParseSlot(string(slot)); err != nil || !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(digest) {
		return PublicAsset{}, apperror.NotFound
	}
	row, err := brandingdb.New(s.pool).
		GetPublicAssetByDigest(ctx, brandingdb.GetPublicAssetByDigestParams{Slot: string(slot), Digest: digest})
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicAsset{}, apperror.NotFound
	}
	if err != nil {
		return PublicAsset{}, err
	}
	file, reader, err := s.files.Open(ctx, row.ID)
	if err != nil {
		return PublicAsset{}, err
	}
	return PublicAsset{File: file, Reader: reader, ContentType: row.ContentType}, nil
}

func fromRow(row brandingdb.BrandingConfiguration, assets map[Slot]Asset) Configuration {
	return Configuration{
		Identity: Identity{
			LegalOrganizationName: row.LegalOrganizationName,
			DisplayName:           row.DisplayName,
			ApplicationName:       row.ApplicationName,
			Tagline:               row.Tagline,
			FunGreetings:          row.FunGreetings,
			FunGreetingShare:      int(row.FunGreetingShare),
		},
		Colors: Colors{
			Primary:    row.PrimaryColor,
			Secondary:  row.SecondaryColor,
			Accent:     row.AccentColor,
			Background: row.BackgroundColor,
		},
		Imprint: Legal{Mode: LegalMode(row.ImprintMode), Markdown: row.ImprintMarkdown, ExternalURL: row.ImprintExternalUrl},
		Privacy: Legal{Mode: LegalMode(row.PrivacyMode), Markdown: row.PrivacyMarkdown, ExternalURL: row.PrivacyExternalUrl},
		Assets:  assets, Version: row.Version, UpdatedAt: row.UpdatedAt,
	}
}

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func validateConfiguration(input *ConfigurationInput) error {
	input.Identity.LegalOrganizationName = strings.TrimSpace(input.Identity.LegalOrganizationName)
	input.Identity.DisplayName = strings.TrimSpace(input.Identity.DisplayName)
	input.Identity.ApplicationName = strings.TrimSpace(input.Identity.ApplicationName)
	if input.Identity.Tagline != nil {
		value := strings.TrimSpace(*input.Identity.Tagline)
		if value == "" {
			input.Identity.Tagline = nil
		} else {
			input.Identity.Tagline = &value
		}
	}
	if input.ExpectedVersion < 1 || input.Identity.LegalOrganizationName == "" ||
		utf8.RuneCountInString(input.Identity.LegalOrganizationName) > 200 ||
		input.Identity.DisplayName == "" ||
		utf8.RuneCountInString(input.Identity.DisplayName) > 100 ||
		input.Identity.ApplicationName == "" ||
		utf8.RuneCountInString(input.Identity.ApplicationName) > 150 ||
		(input.Identity.Tagline != nil && utf8.RuneCountInString(*input.Identity.Tagline) > 240) {
		return validation("organization identity is invalid")
	}
	greetings, err := cleanFunGreetings(input.Identity.FunGreetings)
	if err != nil {
		return err
	}
	input.Identity.FunGreetings = greetings
	if input.Identity.FunGreetingShare < 0 || input.Identity.FunGreetingShare > maxFunGreetingPercent {
		return validation("the share of playful greetings must be between 0 and 100")
	}
	colors := []*string{&input.Colors.Primary, &input.Colors.Secondary, &input.Colors.Accent, &input.Colors.Background}
	for _, color := range colors {
		if !hexColor.MatchString(*color) {
			return validation("branding colors must be six-digit HEX values")
		}
		*color = strings.ToLower(*color)
	}
	if err := validateLegal(input.Imprint); err != nil {
		return err
	}
	if err := validateLegal(input.Privacy); err != nil {
		return err
	}
	return nil
}

func validateLegal(value Legal) error {
	if value.Mode != LegalInternal && value.Mode != LegalExternal {
		return validation("legal mode is invalid")
	}
	if len([]byte(value.Markdown)) > 102400 || len(value.ExternalURL) > 2048 {
		return validation("legal content is too long")
	}
	if strings.IndexFunc(value.ExternalURL, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
		return validation("external legal URL is invalid")
	}
	if value.ExternalURL != "" {
		parsed, err := url.Parse(value.ExternalURL)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" ||
			parsed.User != nil {
			return validation("external legal URL must be an absolute HTTP(S) URL without credentials")
		}
	}
	if value.Mode == LegalExternal && value.ExternalURL == "" {
		return validation("external legal URL is required in external mode")
	}
	return nil
}

const (
	maxLogoAssetBytes = 2 << 20
	// MaxAssetBytes is the largest branding asset of any slot (background images).
	MaxAssetBytes = 8 << 20
)

// ValidateAsset checks an uploaded asset against the slot's size, format and dimension limits and returns the bytes
// to store (SVG is sanitized) with their content type.
func ValidateAsset(slot Slot, reader io.Reader) ([]byte, string, error) {
	return validateAsset(slot, reader)
}

func validateAsset(slot Slot, reader io.Reader) ([]byte, string, error) {
	limit := int64(maxLogoAssetBytes)
	background := slot == ApplicationBackground || slot == AuthenticationBackground
	if background {
		limit = MaxAssetBytes
	}
	raw, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, "", err
	}
	if len(raw) == 0 || int64(len(raw)) > limit {
		return nil, "", apperror.New(http.StatusRequestEntityTooLarge, "branding_asset_too_large", "Branding asset exceeds the slot size limit")
	}
	trimmed := bytes.TrimSpace(raw)
	if bytes.HasPrefix(trimmed, []byte("<")) {
		sanitized, err := sanitizeSVG(trimmed)
		if err != nil {
			return nil, "", validation("SVG contains unsupported or unsafe content")
		}
		return sanitized, "image/svg+xml", nil
	}
	configuration, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "png" && format != "webp" && (!background || format != "jpeg")) {
		return nil, "", validation("asset must be a valid PNG, WebP, or safe SVG; backgrounds also accept JPEG")
	}
	if configuration.Width < 1 || configuration.Height < 1 || configuration.Width > 4096 ||
		configuration.Height > 4096 ||
		int64(configuration.Width)*int64(configuration.Height) > 16_000_000 {
		return nil, "", validation("asset dimensions exceed 4096x4096 or 16 megapixels")
	}
	if _, _, err := image.Decode(bytes.NewReader(raw)); err != nil {
		return nil, "", validation("asset image could not be decoded")
	}
	contentTypes := map[string]string{"png": "image/png", "webp": "image/webp", "jpeg": "image/jpeg"}
	return raw, contentTypes[format], nil
}

var svgElements = map[string]map[string]bool{
	"svg": {
		"xmlns":               true,
		"width":               true,
		"height":              true,
		"viewBox":             true,
		"preserveAspectRatio": true,
		"version":             true,
	},
	"g": {}, "defs": {}, "title": {}, "desc": {},
	"path": {"d": true}, "rect": {"x": true, "y": true, "width": true, "height": true, "rx": true, "ry": true},
	"circle": {"cx": true, "cy": true, "r": true}, "ellipse": {"cx": true, "cy": true, "rx": true, "ry": true},
	"line": {"x1": true, "y1": true, "x2": true, "y2": true}, "polyline": {"points": true}, "polygon": {"points": true},
	"clipPath": {
		"clipPathUnits": true,
	}, "mask": {"maskUnits": true, "x": true, "y": true, "width": true, "height": true},
	"linearGradient": {
		"x1":                true,
		"y1":                true,
		"x2":                true,
		"y2":                true,
		"gradientUnits":     true,
		"gradientTransform": true,
	},
	"radialGradient": {
		"cx":                true,
		"cy":                true,
		"r":                 true,
		"fx":                true,
		"fy":                true,
		"gradientUnits":     true,
		"gradientTransform": true,
	},
	"stop": {"offset": true, "stop-color": true, "stop-opacity": true},
	"use":  {"href": true, "x": true, "y": true, "width": true, "height": true},
}

var svgGlobalAttributes = map[string]bool{
	"id": true, "fill": true, "fill-opacity": true, "fill-rule": true, "stroke": true, "stroke-width": true,
	"stroke-opacity": true, "stroke-linecap": true, "stroke-linejoin": true, "stroke-miterlimit": true,
	"stroke-dasharray": true, "stroke-dashoffset": true, "opacity": true, "transform": true, "clip-path": true,
	"mask": true, "vector-effect": true,
}

func sanitizeSVG(raw []byte) ([]byte, error) {
	decoder := xml.NewDecoder(bytes.NewReader(raw))
	decoder.Strict = true
	var output bytes.Buffer
	encoder := xml.NewEncoder(&output)
	depth, roots, tokens := 0, 0, 0
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		tokens++
		if tokens > 100_000 {
			return nil, errors.New("too many SVG tokens")
		}
		switch value := token.(type) {
		case xml.StartElement:
			allowed, ok := svgElements[value.Name.Local]
			if !ok || (value.Name.Space != "" && value.Name.Space != "http://www.w3.org/2000/svg") {
				return nil, errors.New("unsupported SVG element")
			}
			depth++
			if depth > 64 {
				return nil, errors.New("SVG nesting is too deep")
			}
			if depth == 1 {
				roots++
				if roots != 1 || value.Name.Local != "svg" {
					return nil, errors.New("SVG root is invalid")
				}
			}
			value.Name.Space = ""
			attributes := make([]xml.Attr, 0, len(value.Attr)+1)
			if value.Name.Local == "svg" {
				attributes = append(
					attributes,
					xml.Attr{Name: xml.Name{Local: "xmlns"}, Value: "http://www.w3.org/2000/svg"},
				)
			}
			for _, attribute := range value.Attr {
				name := attribute.Name.Local
				if name == "xmlns" {
					continue
				}
				if strings.HasPrefix(
					strings.ToLower(name),
					"on",
				) || (!allowed[name] && !svgGlobalAttributes[name]) || !safeSVGValue(name, attribute.Value) {
					return nil, errors.New("unsupported SVG attribute")
				}
				attribute.Name.Space = ""
				attributes = append(attributes, attribute)
			}
			value.Attr = attributes
			if err := encoder.EncodeToken(value); err != nil {
				return nil, err
			}
		case xml.EndElement:
			value.Name.Space = ""
			if err := encoder.EncodeToken(value); err != nil {
				return nil, err
			}
			depth--
		case xml.CharData:
			if err := encoder.EncodeToken(value); err != nil {
				return nil, err
			}
		case xml.Comment:
			// Comments are not needed for rendering and may contain retained metadata.
		case xml.ProcInst:
			if !strings.EqualFold(value.Target, "xml") || roots != 0 || depth != 0 {
				return nil, errors.New("unsupported SVG processing instruction")
			}
		default:
			return nil, errors.New("unsupported SVG token")
		}
	}
	if roots != 1 || depth != 0 {
		return nil, errors.New("SVG document is incomplete")
	}
	if err := encoder.Flush(); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}

func safeSVGValue(name, value string) bool {
	lower := strings.ToLower(strings.TrimSpace(value))
	if strings.ContainsAny(value, "<>\x00") || strings.Contains(lower, "javascript:") ||
		strings.Contains(lower, "data:") ||
		strings.Contains(lower, "@import") ||
		strings.Contains(lower, "expression(") ||
		strings.Contains(lower, "http:") ||
		strings.Contains(lower, "https:") ||
		strings.HasPrefix(lower, "//") {
		return false
	}
	if name == "href" {
		return strings.HasPrefix(lower, "#") && len(lower) > 1
	}
	if strings.Contains(lower, "url(") {
		return regexp.MustCompile(`^url\(#[A-Za-z_][A-Za-z0-9_.:-]*\)$`).MatchString(value)
	}
	return true
}

func validation(reason string) *apperror.Error {
	err := apperror.New(http.StatusUnprocessableEntity, "branding_configuration_invalid", "Branding configuration is invalid")
	err.Details["reason"] = reason
	return err
}

// EmailIdentity is the subset of the branding configuration transactional emails need. Paths are
// relative to the public application base URL; empty values mean "not configured".
type EmailIdentity struct {
	ApplicationName, OrganizationName, PrimaryColor string
	LogoPath                                        string
	ImprintURL, PrivacyURL                          string
	ImprintInternal, PrivacyInternal                bool
}

// EmailIdentity returns the branding used by email layouts. SVG logos are omitted because most
// email clients do not render them.
func (s *Service) EmailIdentity(ctx context.Context) EmailIdentity {
	config, err := s.get(ctx)
	if err != nil {
		return EmailIdentity{ApplicationName: s.ApplicationName(ctx)}
	}
	identity := EmailIdentity{
		ApplicationName:  config.Identity.ApplicationName,
		OrganizationName: config.Identity.LegalOrganizationName,
		PrimaryColor:     config.Colors.Primary,
	}
	if logo, ok := config.Assets[Logo]; ok && logo.URL != nil &&
		(logo.ContentType == nil || *logo.ContentType != "image/svg+xml") {
		identity.LogoPath = *logo.URL
	}
	identity.ImprintURL, identity.ImprintInternal = legalLink(config.Imprint, LegalImprint)
	identity.PrivacyURL, identity.PrivacyInternal = legalLink(config.Privacy, LegalPrivacy)
	return identity
}

// legalLink returns the external URL, or the internal application path, of a legal page.
func legalLink(legal Legal, kind LegalKind) (link string, internal bool) {
	if legal.Mode == LegalExternal {
		return legal.ExternalURL, false
	}
	return "/legal/" + string(kind), true
}

// maxPDFLogoBytes bounds the logo read for PDF documents; uploads are limited to MaxAssetBytes anyway.
const maxPDFLogoBytes = 2 << 20

// defaultCompactLogo is a copy of the bundled frontend asset /brand/htumkr-symbol.png, so documents rendered by the
// backend can show the default mark as well; TestDefaultCompactLogoMatchesFrontendAsset keeps the two in step.
//
//go:embed documentmark/htumkr-symbol.png
var defaultCompactLogo []byte

// DocumentMark is the brand at the top of generated documents, as in the application header: the compact logo
// beside the legal organization name and the display name.
type DocumentMark struct {
	OrganizationName string
	DisplayName      string
	// Logo is PNG or JPEG data; LogoType is "image/png" or "image/jpeg". Logo is nil for an SVG logo, which
	// cannot be drawn into a PDF, and when the logo cannot be read.
	Logo     []byte
	LogoType string
}

// DocumentMark returns the brand for generated documents.
func (s *Service) DocumentMark(ctx context.Context) DocumentMark {
	config, err := s.get(ctx)
	if err != nil {
		return DocumentMark{DisplayName: s.ApplicationName(ctx)}
	}
	mark := DocumentMark{
		OrganizationName: config.Identity.LegalOrganizationName,
		DisplayName:      config.Identity.DisplayName,
	}
	logo, found := config.Assets[CompactLogo]
	switch {
	case !found || logo.Mode == AssetDefault:
		mark.Logo, mark.LogoType = defaultCompactLogo, "image/png"
	case logo.URL != nil && logo.ContentType != nil &&
		(*logo.ContentType == "image/png" || *logo.ContentType == "image/jpeg"):
		if data, ok := s.readLogo(ctx, *logo.URL); ok {
			mark.Logo, mark.LogoType = data, *logo.ContentType
		}
	}
	return mark
}

func (s *Service) readLogo(ctx context.Context, url string) ([]byte, bool) {
	digest := url[strings.LastIndex(url, "/")+1:]
	asset, err := s.OpenPublicAsset(ctx, CompactLogo, digest)
	if err != nil {
		return nil, false
	}
	defer func() { _ = asset.Reader.Close() }()
	raw, err := io.ReadAll(io.LimitReader(asset.Reader, maxPDFLogoBytes+1))
	if err != nil || len(raw) > maxPDFLogoBytes {
		return nil, false
	}
	return raw, true
}

// cleanFunGreetings trims the greetings, drops empty lines and duplicates, and bounds count and length.
func cleanFunGreetings(values []string) ([]string, error) {
	cleaned := make([]string, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		value = strings.Join(strings.Fields(value), " ")
		if value == "" {
			continue
		}
		if utf8.RuneCountInString(value) > MaxFunGreetingLength {
			return nil, validation("a playful greeting may have at most 120 characters")
		}
		if _, duplicate := seen[value]; duplicate {
			continue
		}
		seen[value] = struct{}{}
		cleaned = append(cleaned, value)
	}
	if len(cleaned) > MaxFunGreetings {
		return nil, validation("at most 50 playful greetings are allowed")
	}
	return cleaned, nil
}
