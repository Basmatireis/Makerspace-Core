// Package visitfiles lets a visitor send files from their phone to their open visit at an entrance kiosk: the kiosk
// shows a QR code with a single-purpose upload link, the phone uploads, supervisors download while the person is here,
// and every check-out deletes the files with the visit.
package visitfiles

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	visitfilesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// LinkLifetime is how long an upload link takes files.
	LinkLifetime = 15 * time.Minute
	// NotifyInterval is the shortest time between two visit_files_uploaded events of one visit.
	NotifyInterval = 10 * time.Minute
	// MaintenanceInterval is how often expired links and orphaned files are removed.
	MaintenanceInterval = 5 * time.Minute
	// ExpiredLinkRetention is how long an expired link is kept for the kiosk's upload screen, which lists the files of
	// the links it created while it stays open (it renews its code every 14 minutes). A check-out deletes the links
	// with the visit at once.
	ExpiredLinkRetention = 12 * time.Hour
	// MaxScreenLinks is the most links an upload screen names when it lists or removes files.
	MaxScreenLinks = 20
	// linkTokenBytes gives 128 random bits, 22 characters in the link.
	linkTokenBytes = 16
	// PhonePath is the public page of an upload link; the token follows it.
	PhonePath = "/u/"

	uploadsPerLinkWindow = 100
	uploadsPerIPWindow   = 200
	readsPerIPWindow     = 600
	rateWindow           = 15 * time.Minute
)

// Source is where a file came from; only the visitor's phone today.
type Source string

const SourcePhone Source = "phone"

// NotificationEmitter raises the visit_files_uploaded trigger inside the upload's transaction.
type NotificationEmitter interface {
	VisitFilesUploaded(ctx context.Context, tx pgx.Tx, shortName string, fileCount int) error
}

type Service struct {
	pool    *pgxpool.Pool
	files   *files.Service
	baseURL *url.URL
	notices NotificationEmitter
	now     func() time.Time

	uploadsPerLink *ratelimit.Limiter
	uploadsPerIP   *ratelimit.Limiter
	readsPerIP     *ratelimit.Limiter
}

func NewService(pool *pgxpool.Pool, fileService *files.Service, publicBaseURL *url.URL) *Service {
	return &Service{
		pool:           pool,
		files:          fileService,
		baseURL:        publicBaseURL,
		now:            func() time.Time { return time.Now().UTC() },
		uploadsPerLink: ratelimit.New(uploadsPerLinkWindow, rateWindow),
		uploadsPerIP:   ratelimit.New(uploadsPerIPWindow, rateWindow),
		readsPerIP:     ratelimit.New(readsPerIPWindow, rateWindow),
	}
}

// WithNotifications makes uploads raise the visit_files_uploaded trigger.
func (s *Service) WithNotifications(notices NotificationEmitter) *Service {
	s.notices = notices
	return s
}

// WithClock replaces the clock of links and notifications (tests).
func (s *Service) WithClock(now func() time.Time) *Service {
	s.now = now
	return s
}

// Limits are what one upload is checked against: the settings of the kiosk whose link is used.
type Limits struct {
	MaxFileBytes      int64
	MaxFiles          int32
	AllowedExtensions []string
}

type Link struct {
	ID        uuid.UUID
	URL       string
	ExpiresAt time.Time
	Limits    Limits
}

// KioskFile is what the kiosk sees of a file: never its content.
type KioskFile struct {
	ID         uuid.UUID
	FileName   string
	SizeBytes  int64
	UploadedAt time.Time
	Source     Source
}

type PublicUpload struct {
	DisplayName string
	ExpiresAt   time.Time
	Limits      Limits
	FileCount   int64
}

type PublicFile struct {
	ID         uuid.UUID
	FileName   string
	SizeBytes  int64
	UploadedAt time.Time
}

// StaffFile is a file of an open visit as supervisors see it.
type StaffFile struct {
	ID          uuid.UUID
	VisitID     uuid.UUID
	FileName    string
	ContentType string
	SizeBytes   int64
	UploadedAt  time.Time
	Source      Source
}

func errNotKiosk() error {
	return apperror.New(
		http.StatusForbidden,
		"device_not_kiosk",
		"This managed device is not configured as an entrance kiosk",
	)
}

func errUploadsDisabled() error {
	return apperror.New(http.StatusForbidden, "visitor_uploads_disabled", "Visitor uploads are not enabled on this kiosk")
}

func errLinkInvalid() error {
	return apperror.New(http.StatusNotFound, "upload_link_invalid", "This upload link is no longer valid")
}

func errRateLimited() error {
	return apperror.RateLimited("rate_limited", "Too many upload requests, try again shortly", rateWindow)
}

// kioskLimits loads the upload settings of a kiosk that takes visitor uploads, or refuses the device.
func (s *Service) kioskLimits(ctx context.Context, q *visitfilesdb.Queries, deviceID uuid.UUID) (Limits, error) {
	row, err := q.GetKioskUploadSettings(ctx, deviceID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Limits{}, apperror.NotFound
	}
	if err != nil {
		return Limits{}, err
	}
	if !row.TerminalEnabled {
		return Limits{}, errNotKiosk()
	}
	if !row.VisitorUploadsEnabled {
		return Limits{}, errUploadsDisabled()
	}
	return Limits{
		MaxFileBytes:      row.UploadMaxFileBytes,
		MaxFiles:          row.UploadMaxFilesPerVisit,
		AllowedExtensions: row.UploadAllowedExtensions,
	}, nil
}

func shortName(first, last string) string {
	return attendance.ShortNames([]attendance.PersonName{{First: first, Last: last}})[0]
}

func newLinkToken() (string, error) {
	value := make([]byte, linkTokenBytes)
	if _, err := rand.Read(value); err != nil {
		return "", fmt.Errorf("generate upload link token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}

// linkDigest returns the digest of a well-formed token, or nil for anything else so lookups find nothing.
func linkDigest(token string) []byte {
	if len(token) != 22 {
		return nil
	}
	if _, err := base64.RawURLEncoding.DecodeString(token); err != nil {
		return nil
	}
	return security.DigestToken(token)
}

// extensionOf is the lower-case extension of a file name without the dot, empty without one.
func extensionOf(name string) string {
	return strings.ToLower(strings.TrimPrefix(path.Ext(name), "."))
}

// contentTypes maps accepted extensions to the content type stored with the file; anything else is stored as
// application/octet-stream. Downloads are always attachments, so the type never makes a browser render a file.
var contentTypes = map[string]string{
	"stl": "model/stl", "3mf": "model/3mf", "obj": "model/obj", "step": "model/step", "stp": "model/step",
	"gcode": "text/x-gcode", "bgcode": "application/octet-stream", "svg": "image/svg+xml", "dxf": "image/vnd.dxf",
	"pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "txt": "text/plain",
	"zip": "application/zip", "dwg": "image/vnd.dwg", "gif": "image/gif", "webp": "image/webp",
}

func contentTypeFor(extension string) string {
	if value, ok := contentTypes[extension]; ok {
		return value
	}
	return "application/octet-stream"
}
