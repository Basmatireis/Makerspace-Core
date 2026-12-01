package manageddevices

import (
	"net/http"
	"regexp"
	"slices"

	manageddevicesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

// Bounds of the visitor upload settings of a kiosk. The database checks the same bounds.
const (
	MinUploadFileBytes         int64 = 1_000_000
	MaxUploadFileBytes         int64 = 500_000_000
	DefaultUploadFileBytes     int64 = 100_000_000
	MinUploadFilesPerVisit     int32 = 1
	MaxUploadFilesPerVisit     int32 = 50
	DefaultUploadFilesPerVisit int32 = 10
	maxUploadExtensions              = 50
)

// DefaultUploadExtensions are the model, drawing, document and image types a new kiosk accepts.
var DefaultUploadExtensions = []string{
	"stl", "3mf", "obj", "step", "stp", "gcode", "bgcode", "svg", "dxf", "pdf", "png", "jpg", "jpeg",
}

var uploadExtensionPattern = regexp.MustCompile(`^[a-z0-9]{1,10}$`)

// VisitorUploadSettings are the visitor uploads of a kiosk: whether a tap on a name offers Upload files, and the
// limits each upload is checked against.
type VisitorUploadSettings struct {
	Enabled           bool
	MaxFileBytes      int64
	MaxFilesPerVisit  int32
	AllowedExtensions []string
}

// validateVisitorUploads checks the bounds and normalizes the extension list (no duplicates, stored order kept).
func validateVisitorUploads(settings VisitorUploadSettings) (VisitorUploadSettings, error) {
	if settings.MaxFileBytes < MinUploadFileBytes || settings.MaxFileBytes > MaxUploadFileBytes {
		return VisitorUploadSettings{}, apperror.InvalidField("visitorUploads.maxFileBytes must be between 1 MB and 500 MB")
	}
	if settings.MaxFilesPerVisit < MinUploadFilesPerVisit || settings.MaxFilesPerVisit > MaxUploadFilesPerVisit {
		return VisitorUploadSettings{}, apperror.InvalidField("visitorUploads.maxFilesPerVisit must be between 1 and 50")
	}
	extensions := make([]string, 0, len(settings.AllowedExtensions))
	for _, extension := range settings.AllowedExtensions {
		if !uploadExtensionPattern.MatchString(extension) {
			return VisitorUploadSettings{}, apperror.InvalidField(
				"visitorUploads.allowedExtensions must be lower-case letters and digits without a dot",
			)
		}
		if !slices.Contains(extensions, extension) {
			extensions = append(extensions, extension)
		}
	}
	if len(extensions) == 0 || len(extensions) > maxUploadExtensions {
		return VisitorUploadSettings{}, apperror.InvalidField("visitorUploads.allowedExtensions must list 1 to 50 extensions")
	}
	settings.AllowedExtensions = extensions
	return settings, nil
}

// nextVisitorUploads applies a settings update to the stored visitor uploads of a device. They need a kiosk: asking
// for them on another device is refused, and a device that stops being a kiosk loses them.
func nextVisitorUploads(current manageddevicesdb.ManagedDevice, settings DeviceSettings) (VisitorUploadSettings, error) {
	next := VisitorUploadSettings{
		Enabled:           current.VisitorUploadsEnabled,
		MaxFileBytes:      current.UploadMaxFileBytes,
		MaxFilesPerVisit:  current.UploadMaxFilesPerVisit,
		AllowedExtensions: current.UploadAllowedExtensions,
	}
	if settings.VisitorUploads != nil {
		validated, err := validateVisitorUploads(*settings.VisitorUploads)
		if err != nil {
			return VisitorUploadSettings{}, err
		}
		if validated.Enabled && !settings.KioskEnabled {
			return VisitorUploadSettings{}, apperror.New(
				http.StatusUnprocessableEntity,
				"visitor_uploads_require_kiosk",
				"Visitor uploads are available only on an entrance kiosk",
			)
		}
		next = validated
	}
	if !settings.KioskEnabled {
		next.Enabled = false
	}
	return next, nil
}

func visitorUploadsFromRow(enabled bool, maxBytes int64, maxFiles int32, extensions []string) VisitorUploadSettings {
	return VisitorUploadSettings{
		Enabled:           enabled,
		MaxFileBytes:      maxBytes,
		MaxFilesPerVisit:  maxFiles,
		AllowedExtensions: append([]string{}, extensions...),
	}
}
