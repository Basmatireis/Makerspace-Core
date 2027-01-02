package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/netip"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/announcements"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/camerarelay"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/inbox"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/laborordnung"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/opendays"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/scheduler"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacy"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/push"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/runrecordings"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/surveys"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitor"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	nethttpmiddleware "github.com/oapi-codegen/nethttp-middleware"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/propagation"
)

const (
	maxUserAgentBytes   = 512
	csrfHeaderName      = "X-CSRF-Token"
	requestIDHeaderName = "X-Request-ID"
	forwardedForHeader  = "X-Forwarded-For"
)

type contextKey uint8

const (
	requestIDContextKey contextKey = iota
	authenticatedContextKey
	sourceAddressContextKey
	operationStateContextKey
	normalizedRouteContextKey
	oidcFlowTokenContextKey
	pendingLoginTokenContextKey
	scimConnectorContextKey
	visitorDeviceContextKey
	visitorEnrollmentContextKey
	printerConnectorContextKey
	printerConnectorEnrollmentSecretContextKey
	httpRequestContextKey
	rawUploadBodyContextKey
	// kioskStaffTokenContextKey carries the raw unlock cookie of a kiosk's staff area to the unlock and lock handlers.
	kioskStaffTokenContextKey
	// kioskStaffSessionContextKey holds the manageddevices.StaffSession of an operation in a kiosk's staff area.
	kioskStaffSessionContextKey
	// websiteAddressContextKey carries the registered address of the website whose server sent the request.
	websiteAddressContextKey
)

type operationState struct {
	name       string
	userID     *uuid.UUID
	authMethod string
}

func NewHandler(pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) (http.Handler, error) {
	application, err := NewApplication(pool, cfg, logger)
	if err != nil {
		return nil, err
	}
	return application.Handler, nil
}

// Application is the HTTP handler together with the background work and the long-lived websocket
// connections the API process runs beside it.
type Application struct {
	Handler       http.Handler
	runBackground func(context.Context)
	relay         *camerarelay.Hub
}

// RunBackground runs the scheduled jobs. It blocks until ctx is cancelled and is meant for one goroutine.
func (a *Application) RunBackground(ctx context.Context) { a.runBackground(ctx) }

// CloseConnections ends the camera relay's websockets and refuses new ones. http.Server.Shutdown
// does not track hijacked connections, so the server calls this when shutdown starts.
func (a *Application) CloseConnections() { a.relay.Close() }

// WaitConnections blocks until every websocket closed by CloseConnections has ended, or ctx ends.
func (a *Application) WaitConnections(ctx context.Context) error { return a.relay.Wait(ctx) }

// NewApplication builds the application with the production camera relay timing.
func NewApplication(pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) (*Application, error) {
	return NewApplicationWithRelay(pool, cfg, logger, camerarelay.DefaultConfig())
}

// NewApplicationWithRelay builds the application with the given camera relay timing (tests shorten it).
func NewApplicationWithRelay(
	pool *pgxpool.Pool,
	cfg config.Config,
	logger *slog.Logger,
	relayConfig camerarelay.Config,
) (*Application, error) {
	if logger == nil {
		logger = slog.Default()
	}
	relay := camerarelay.NewHub(relayConfig, logger)
	server, err := NewServer(pool, cfg, relay, logger)
	if err != nil {
		return nil, err
	}
	handler, err := newHandler(server, logger)
	if err != nil {
		return nil, err
	}
	jobs := scheduler.New(pool, logger)
	jobs.Add(scheduler.Job{
		ID: "runrecordings.maintenance", Interval: runrecordings.MaintenanceInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			result, err := server.runRecordings.Maintain(ctx)
			if err != nil {
				return scheduler.Summary{}, err
			}
			trimmed, err := server.printArtifacts.EnforceLimits(ctx)
			return scheduler.Summary{
				"expired_commands": result.ExpiredCommands, "deleted_blobs": result.DeletedBlobs,
				"removed_timelapses": result.RemovedTimelapses, "removed_print_files": trimmed,
			}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "visitfiles.maintenance", Interval: visitfiles.MaintenanceInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			result, err := server.visitFiles.Maintain(ctx)
			if err != nil {
				return scheduler.Summary{}, err
			}
			// Ended kiosk staff unlocks go in the same pass instead of waiting for the kiosk's next unlock.
			unlocks, err := server.managedDevices.DeleteExpiredStaffUnlocks(ctx)
			return scheduler.Summary{
				"expired_links": int(result.ExpiredLinks), "orphaned_files": int(result.OrphanedFiles),
				"expired_staff_unlocks": int(unlocks),
			}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "printerconnectors.problems", Interval: printerconnectors.ProblemWatchInterval,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			raised, resolved, err := server.printerConnectors.WatchProblems(ctx, time.Now())
			if raised == 0 && resolved == 0 {
				// Most runs change nothing; only changes are worth a log line.
				return scheduler.Summary{}, err
			}
			return scheduler.Summary{"raised": raised, "resolved": resolved}, err
		},
	})
	if cfg.PrinterErrorCodeSourceURL != "" {
		jobs.Add(scheduler.Job{
			ID: "printererrors.sync", Interval: printerconnectors.ErrorCodeSyncInterval, RunAtStart: true,
			Run: func(ctx context.Context) (scheduler.Summary, error) {
				count, err := server.printerConnectors.SyncErrorCodes(ctx)
				return scheduler.Summary{"codes": count}, err
			},
		})
	}
	if cfg.SurveyDeliveryInterval > 0 {
		jobs.Add(scheduler.Job{
			ID: "surveys.delivery", Interval: cfg.SurveyDeliveryInterval,
			Run: func(ctx context.Context) (scheduler.Summary, error) {
				count, err := server.surveys.DeliverDue(ctx, surveys.DeliveryBatchLimit)
				return scheduler.Summary{"delivered": count}, err
			},
		})
	}
	jobs.Add(scheduler.Job{
		ID: "announcements.app", Interval: announcements.DeliveryInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			sent, err := server.announcements.DeliverPlanned(ctx)
			if sent == 0 {
				// Most runs send nothing; only sent ones are worth a log line.
				return scheduler.Summary{}, err
			}
			return scheduler.Summary{"sent": sent}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "opendays.expired_breaks", Interval: opendays.BreakCleanupInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			deleted, err := server.opendays.DeleteExpiredBreaks(ctx, time.Now())
			if deleted == 0 {
				return scheduler.Summary{}, err
			}
			return scheduler.Summary{"deleted": deleted}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "laborordnung.announce", Interval: laborordnung.AnnounceInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			announced, err := server.laborordnung.Announce(ctx)
			if announced {
				return scheduler.Summary{"announced": 1}, err
			}
			return scheduler.Summary{"announced": 0}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "inbox.mail_delivery", Interval: inbox.MailDeliveryInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			sent, err := server.noticeMail.Deliver(ctx, inbox.MailDeliveryBatch)
			return scheduler.Summary{"sent": sent}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "push.delivery", Interval: push.DeliveryInterval,
		Enabled: func(ctx context.Context) (bool, time.Duration, error) {
			due, err := server.push.HasDue(ctx)
			return due, 0, err
		},
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			sent, err := server.push.Deliver(ctx)
			return scheduler.Summary{"sent": sent}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "notifyrules.pending", Interval: notifyrules.PendingInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			handled, err := server.notifyDispatcher.RunPending(ctx, notifyrules.PendingBatch)
			if err != nil {
				return scheduler.Summary{"handled": handled}, err
			}
			expired, err := server.notifyDispatcher.ExpireWaiting(ctx)
			return scheduler.Summary{"handled": handled, "expired": int(expired)}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "notifyrules.schedule", Interval: notifyrules.ScheduleInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			handled, err := server.notifyDispatcher.RunSchedules(ctx, notifyrules.ScheduleBatch)
			return scheduler.Summary{"handled": handled}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "notifyrules.privacy_due", Interval: notifyrules.PrivacyReminderInterval, RunAtStart: true,
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			handled, err := server.notifyDispatcher.RunPrivacyReminders(ctx, notifyrules.ScheduleBatch)
			return scheduler.Summary{"handled": handled}, err
		},
	})
	jobs.Add(scheduler.Job{
		ID: "privacy.retention", Interval: privacy.ScheduledInterval, RunAtStart: true,
		Enabled: func(ctx context.Context) (bool, time.Duration, error) {
			enabled, interval, err := server.privacy.AutomaticRunsEnabled(ctx)
			if err != nil || !enabled {
				// The legacy automatic routines still run on the fixed interval.
				return err == nil, privacy.ScheduledInterval, err
			}
			return true, interval, nil
		},
		Run: func(ctx context.Context) (scheduler.Summary, error) {
			run, err := server.privacy.RunScheduled(ctx)
			summary := scheduler.Summary{}
			for _, item := range run.Items {
				if item.Affected > 0 {
					summary[string(item.Category)] = int(item.Affected)
				}
			}
			return summary, err
		},
	})
	return &Application{Handler: handler, runBackground: jobs.Run, relay: relay}, nil
}

func newHandler(server *Server, logger *slog.Logger) (http.Handler, error) {
	if logger == nil {
		logger = slog.Default()
	}

	strict := openapi.NewStrictHandlerWithOptions(
		server,
		[]openapi.StrictMiddlewareFunc{captureOperation},
		openapi.StrictHTTPServerOptions{
			RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				writeAPIError(w, r, invalidRequest("request could not be decoded"), logger)
			},
			ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				writeAPIError(w, r, err, logger)
			},
		},
	)

	router := chi.NewRouter()
	router.NotFound(func(w http.ResponseWriter, r *http.Request) {
		writeAPIError(w, r, apperror.NotFound, logger)
	})
	router.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeAPIError(
			w,
			r,
			apperror.New(http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed"),
			logger,
		)
	})
	generated := openapi.HandlerWithOptions(strict, openapi.ChiServerOptions{
		BaseURL:    apiBasePath,
		BaseRouter: router,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			writeAPIError(w, r, invalidRequest("request parameters are invalid"), logger)
		},
	})

	spec, err := openapi.GetSwagger()
	if err != nil {
		return nil, fmt.Errorf("load embedded OpenAPI specification: %w", err)
	}
	server.routes = newRoutePolicy(spec)
	newValidator := func(excludeBody bool) func(http.Handler) http.Handler {
		return nethttpmiddleware.OapiRequestValidatorWithOptions(spec, &nethttpmiddleware.Options{
			DoNotValidateServers: true,
			Prefix:               apiBasePath,
			Options: openapi3filter.Options{
				// Raw binary uploads are not buffered by the validator: it would read the whole body before authentication.
				ExcludeRequestBody: excludeBody,
				AuthenticationFunc: func(context.Context, *openapi3filter.AuthenticationInput) error {
					// Authentication and CSRF are deliberately enforced below using the
					// runtime-configured cookie names and current PostgreSQL state.
					return nil
				},
			},
			ErrorHandlerWithOpts: func(
				_ context.Context,
				validationErr error,
				w http.ResponseWriter,
				r *http.Request,
				opts nethttpmiddleware.ErrorHandlerOpts,
			) {
				if opts.StatusCode == http.StatusNotFound {
					writeAPIError(w, r, apperror.NotFound, logger)
					return
				}
				if opts.StatusCode >= http.StatusInternalServerError {
					writeAPIError(w, r, errors.New("OpenAPI request validation failed internally"), logger)
					return
				}
				refused := invalidRequest("request does not match the API contract")
				if field := contractField(validationErr); field != "" {
					refused.Details["field"] = field
				}
				writeAPIError(w, r, refused, logger)
			},
		})
	}
	validatorWithBody := newValidator(false)
	validatorWithoutBody := newValidator(true)
	validator := func(next http.Handler) http.Handler {
		withBody := validatorWithBody(next)
		// kin-openapi reads the whole request body while evaluating security requirements, even
		// with ExcludeRequestBody. Raw binary uploads therefore hide their body from the validator
		// and get it back afterwards, so nothing is buffered before the handlers authenticate.
		withoutBody := validatorWithoutBody(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if body, ok := r.Context().Value(rawUploadBodyContextKey).(io.ReadCloser); ok {
				r.Body = body
			}
			next.ServeHTTP(w, r)
		}))
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if server.routes.isRawBinaryUpload(r.Context()) && r.Body != nil {
				hidden := r.WithContext(context.WithValue(r.Context(), rawUploadBodyContextKey, r.Body))
				hidden.Body = http.NoBody
				withoutBody.ServeHTTP(w, hidden)
				return
			}
			withBody.ServeHTTP(w, r)
		})
	}

	handler := generated
	handler = server.authenticationMiddleware(handler, logger)
	handler = server.originMiddleware(handler, logger)
	handler = validator(handler)
	handler = maxBodyMiddleware(handler)
	handler = cacheControlMiddleware(handler)
	handler = recoveryMiddleware(handler, logger)
	handler = traceMiddleware(handler)
	handler = accessLogMiddleware(handler, logger)
	handler = requestMetadataMiddleware(handler, router, server.config.HTTPTrustedProxies)
	return handler, nil
}

func (s *Server) authenticationMiddleware(next http.Handler, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isSignagePlayerPath(r.URL.Path) || isSignagePairingPath(r.URL.Path) || isDevicePairingPath(r.URL.Path) ||
			isRunTimelapsePath(r.URL.Path) || strings.HasPrefix(r.URL.Path, apiBasePath+"/auth/email-code") {
			// The generated request objects carry neither cookies nor Range and User-Agent headers; these handlers read them from the raw request.
			r = r.WithContext(context.WithValue(r.Context(), httpRequestContextKey, r))
		}
		if cookie, err := r.Cookie(s.config.OIDCFlowCookieName); err == nil {
			r = r.WithContext(context.WithValue(r.Context(), oidcFlowTokenContextKey, cookie.Value))
		}
		if cookie, err := r.Cookie(pendingLoginCookieName(s.config)); err == nil {
			r = r.WithContext(context.WithValue(r.Context(), pendingLoginTokenContextKey, cookie.Value))
		}
		if cookie, err := r.Cookie(kioskStaffCookieName(s.config)); err == nil {
			r = r.WithContext(context.WithValue(r.Context(), kioskStaffTokenContextKey, cookie.Value))
		}
		if s.isWebsiteRequest(r) {
			s.serveWebsite(w, r, next, logger)
			return
		}
		if isPrinterConnectorPath(r.URL.Path) {
			scheme, token, found := strings.Cut(strings.TrimSpace(r.Header.Get("Authorization")), " ")
			if !found || !strings.EqualFold(scheme, "Bearer") || strings.TrimSpace(token) == "" {
				writeAPIError(w, r, apperror.Unauthenticated, logger)
				return
			}
			ctx := r.Context()
			if r.URL.Path == apiBasePath+"/printer-connector/enroll" {
				ctx = context.WithValue(ctx, printerConnectorEnrollmentSecretContextKey, strings.TrimSpace(token))
			} else {
				connector, err := s.printerConnectors.Authenticate(ctx, strings.TrimSpace(token))
				if err != nil {
					writeAPIError(w, r, err, logger)
					return
				}
				if connector == nil {
					writeAPIError(w, r, apperror.Unauthenticated, logger)
					return
				}
				if !s.allowPrinterConnectorRequest(connector.ID, time.Now().UTC()) {
					writeAPIError(
						w,
						r,
						apperror.RateLimited("rate_limited", "Connector request rate exceeded", deviceRequestWindow),
						logger,
					)
					return
				}
				ctx = context.WithValue(ctx, printerConnectorContextKey, *connector)
			}
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		if isSCIMPath(r.URL.Path) {
			scheme, token, found := strings.Cut(strings.TrimSpace(r.Header.Get("Authorization")), " ")
			if !found || !strings.EqualFold(scheme, "Bearer") || strings.TrimSpace(token) == "" {
				writeSCIMAuthenticationError(w, r, logger)
				return
			}
			connector, err := s.scim.Authenticate(r.Context(), strings.TrimSpace(token))
			if err != nil {
				writeSCIMServiceError(w, r, err, logger)
				return
			}
			ctx := context.WithValue(r.Context(), scimConnectorContextKey, connector)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		if isVisitorEnrollmentPublicPath(r.URL.Path) {
			headerToken := r.Header.Get("X-Managed-Device-Token")
			browserToken := ""
			if cookie, err := r.Cookie(s.config.ManagedDeviceCookieName); err == nil {
				browserToken = cookie.Value
			}
			if headerToken != "" && browserToken != "" {
				writeAPIError(
					w,
					r,
					apperror.New(
						http.StatusBadRequest,
						"managed_device_credentials_conflict",
						"Use either native or browser managed-device credentials, not both",
					),
					logger,
				)
				return
			}
			token := headerToken
			if token == "" {
				token = browserToken
			}
			device, err := s.managedDevices.Authenticate(r.Context(), token)
			if err != nil {
				writeAPIError(w, r, err, logger)
				return
			}
			if device == nil {
				writeAPIError(w, r, apperror.NotFound, logger)
				return
			}
			if device.IsSignagePlayer() {
				writeAPIError(
					w,
					r,
					apperror.New(
						http.StatusForbidden,
						"device_mode_denied",
						"This managed device may only run the signage player",
					),
					logger,
				)
				return
			}
			ctx := context.WithValue(r.Context(), visitorDeviceContextKey, *device)
			// Every enrollment operation runs on the context a confirmed registration code opened at this kiosk.
			cookie, err := r.Cookie(s.config.EnrollmentCookieName)
			if err != nil {
				writeAPIError(w, r, apperror.Unauthenticated, logger)
				return
			}
			enrollment, err := s.visitor.AuthenticateContext(ctx, cookie.Value)
			if err != nil || enrollment.ManagedDeviceID != device.ID {
				if err == nil {
					err = apperror.Unauthenticated
				}
				writeAPIError(w, r, err, logger)
				return
			}
			if isUnsafeMethod(r.Method) {
				csrfCookie, cookieErr := r.Cookie(s.config.EnrollmentCSRFName)
				if cookieErr != nil ||
					visitor.ValidateCSRF(
						enrollment,
						cookieValue(csrfCookie),
						r.Header.Get("X-Enrollment-CSRF-Token"),
					) != nil {
					writeAPIError(
						w,
						r,
						apperror.New(http.StatusForbidden, "csrf_invalid", "CSRF validation failed"),
						logger,
					)
					return
				}
			}
			ctx = context.WithValue(ctx, visitorEnrollmentContextKey, enrollment)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		headerDeviceToken := r.Header.Get("X-Managed-Device-Token")
		browserDeviceToken := ""
		if cookie, cookieErr := r.Cookie(s.config.ManagedDeviceCookieName); cookieErr == nil {
			browserDeviceToken = cookie.Value
		}
		if headerDeviceToken != "" && browserDeviceToken != "" {
			writeAPIError(
				w,
				r,
				apperror.New(
					http.StatusBadRequest,
					"managed_device_credentials_conflict",
					"Use either native or browser managed-device credentials, not both",
				),
				logger,
			)
			return
		}
		deviceToken := headerDeviceToken
		if deviceToken == "" {
			deviceToken = browserDeviceToken
		}
		device, err := s.managedDevices.Authenticate(r.Context(), deviceToken)
		if err != nil {
			writeAPIError(w, r, err, logger)
			return
		}
		ctx := r.Context()
		var managedDeviceID *uuid.UUID
		if device != nil {
			id := device.ID
			managedDeviceID = &id
			ctx = context.WithValue(ctx, visitorDeviceContextKey, *device)
		}
		ctx = auth.WithManagedDeviceContext(ctx, managedDeviceID)
		ctx = auth.WithDeviceLabel(ctx, deviceName(r.UserAgent()))
		r = r.WithContext(ctx)
		if isSignagePlayerPath(r.URL.Path) {
			// Player routes accept the credential of a signage player device and nothing else: never a user session.
			if device == nil {
				writeAPIError(w, r, apperror.Unauthenticated, logger)
				return
			}
			if !device.IsSignagePlayer() {
				writeAPIError(
					w,
					r,
					apperror.New(
						http.StatusForbidden,
						"device_mode_denied",
						"This managed device is not configured as a signage player",
					),
					logger,
				)
				return
			}
			if !s.allowSignagePlayerRequest(
				device.ID,
				isSignagePlayerDownloadPath(r.URL.Path),
				time.Now().UTC(),
			) {
				writeAPIError(
					w,
					r,
					apperror.RateLimited("rate_limited", "Player request rate exceeded", deviceRequestWindow),
					logger,
				)
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		if r.Method == http.MethodPost && isSignagePairingPath(r.URL.Path) &&
			len(s.config.SignagePairingAllowedCIDRs) > 0 {
			if client, ok := parseIP(sourceAddress(r.Context())); !ok ||
				!isTrustedProxy(client, s.config.SignagePairingAllowedCIDRs) {
				writeAPIError(
					w,
					r,
					apperror.New(
						http.StatusForbidden,
						"pairing_network_denied",
						"Pairing is not available from this network",
					),
					logger,
				)
				return
			}
		}
		if r.Method == http.MethodPost && isDevicePairingPath(r.URL.Path) &&
			len(s.config.DevicePairingAllowedCIDRs) > 0 {
			if client, ok := parseIP(sourceAddress(r.Context())); !ok ||
				!isTrustedProxy(client, s.config.DevicePairingAllowedCIDRs) {
				writeAPIError(
					w,
					r,
					apperror.New(
						http.StatusForbidden,
						"pairing_network_denied",
						"Pairing is not available from this network",
					),
					logger,
				)
				return
			}
		}
		if device != nil && device.IsSignagePlayer() && !isSignagePairingPath(r.URL.Path) {
			// A signage player may reach the player routes and the pairing endpoints, never staff, visitor or public APIs.
			writeAPIError(
				w,
				r,
				apperror.New(
					http.StatusForbidden,
					"device_mode_denied",
					"This managed device may only run the signage player",
				),
				logger,
			)
			return
		}
		if device != nil && !managedDeviceAllowsMode(*device, manageddevices.ModeStaffUI) && isStaffSessionEntryPath(r.URL.Path) {
			writeAPIError(
				w,
				r,
				apperror.New(
					http.StatusForbidden,
					"device_mode_denied",
					"This managed device is not configured for staff sessions",
				),
				logger,
			)
			return
		}
		if s.routes.requiresKioskStaff(r.Context()) {
			// The staff area of a kiosk: the kiosk's own credential and its unlock, never a staff session.
			if device == nil {
				writeAPIError(w, r, apperror.Unauthenticated, logger)
				return
			}
			token, _ := r.Context().Value(kioskStaffTokenContextKey).(string)
			staff, err := s.managedDevices.AuthenticateStaff(r.Context(), *device, token)
			if err != nil {
				writeAPIError(w, r, err, logger)
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), kioskStaffSessionContextKey, staff)))
			return
		}
		callback := r.URL.Path == apiBasePath+"/auth/oidc/callback"
		_, sessionCookieErr := r.Cookie(s.config.SessionCookieName)
		if s.routes.isSessionless(r.Context()) && (!callback || sessionCookieErr != nil) {
			next.ServeHTTP(w, r)
			return
		}
		if device != nil && !managedDeviceAllowsMode(*device, manageddevices.ModeStaffUI) && r.URL.Path != apiBasePath+"/auth/logout" {
			writeAPIError(
				w,
				r,
				apperror.New(
					http.StatusForbidden,
					"device_mode_denied",
					"This managed device is not configured for staff sessions",
				),
				logger,
			)
			return
		}
		cookie, err := r.Cookie(s.config.SessionCookieName)
		if err != nil {
			writeAPIError(w, r, apperror.Unauthenticated, logger)
			return
		}
		authenticated, err := s.auth.Authenticate(r.Context(), cookie.Value)
		if err != nil {
			if callback && apperror.IsCode(err, "unauthenticated") {
				next.ServeHTTP(w, r)
				return
			}
			writeAPIError(w, r, err, logger)
			return
		}
		var deviceContext *authorization.ManagedDevice
		if device != nil {
			deviceContext = &authorization.ManagedDevice{
				ID:             device.ID,
				Name:           device.Name,
				DeviceTypeID:   device.DeviceTypeID,
				DeviceTypeName: device.DeviceTypeName,
				ExpiresAt:      device.ExpiresAt,
			}
		}
		if deviceContext != nil {
			authenticated, err = s.auth.WithDevice(r.Context(), authenticated, deviceContext)
			if err != nil {
				writeAPIError(w, r, err, logger)
				return
			}
		}
		if isUnsafeMethod(r.Method) {
			csrfCookie, err := r.Cookie(s.config.CSRFCookieName)
			if err != nil {
				writeAPIError(
					w,
					r,
					apperror.New(http.StatusForbidden, "csrf_invalid", "CSRF validation failed"),
					logger,
				)
				return
			}
			if err := auth.ValidateCSRF(authenticated, csrfCookie.Value, r.Header.Get(csrfHeaderName)); err != nil {
				writeAPIError(w, r, err, logger)
				return
			}
		}
		// A restricted session (a visitor managing their notification settings) reaches only the operations the contract
		// marks for its restriction.
		if authenticated.Restriction != "" && !s.routes.allowsRestriction(r.Context(), authenticated.Restriction) {
			writeAPIError(w, r, auth.RestrictedSession(), logger)
			return
		}
		if authenticated.MFASetupRequired && !s.routes.allowsDuringMFASetup(r.Context()) {
			writeAPIError(
				w,
				r,
				apperror.New(
					http.StatusForbidden,
					"mfa_setup_required",
					"Set up a second factor before you continue",
				),
				logger,
			)
			return
		}
		if authenticated.Principal.RoomAccessWithdrawn && !s.routes.allowsWithoutRoomAccess(r.Context(), r.Method) {
			writeAPIError(w, r, authorization.RoomAccessRequired(), logger)
			return
		}
		ctx = context.WithValue(r.Context(), authenticatedContextKey, authenticated)
		if state, ok := ctx.Value(operationStateContextKey).(*operationState); ok {
			userID := authenticated.Principal.AccountID
			state.userID = &userID
			state.authMethod = authenticated.AuthMethod
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

const (
	deviceRequestWindow                 = time.Minute
	deviceRequestsPerWindow             = 600
	signagePlayerRequestsPerMinute      = 120
	signagePlayerAssetRequestsPerMinute = 600
)

// newDeviceRateLimits bounds the request rate of authenticated machine clients (printer
// connectors and signage players) per credential.
func newDeviceRateLimits() deviceRateLimits {
	return deviceRateLimits{
		connectors:   ratelimit.New(deviceRequestsPerWindow, deviceRequestWindow),
		playerAPI:    ratelimit.New(signagePlayerRequestsPerMinute, deviceRequestWindow),
		playerAssets: ratelimit.New(signagePlayerAssetRequestsPerMinute, deviceRequestWindow),
	}
}

type deviceRateLimits struct {
	connectors   *ratelimit.Limiter
	playerAPI    *ratelimit.Limiter
	playerAssets *ratelimit.Limiter
}

func (s *Server) allowPrinterConnectorRequest(id uuid.UUID, now time.Time) bool {
	return s.deviceRates.connectors.Take(id.String(), now)
}

func (s *Server) allowSignagePlayerRequest(deviceID uuid.UUID, assets bool, now time.Time) bool {
	if assets {
		return s.deviceRates.playerAssets.Take(deviceID.String(), now)
	}
	return s.deviceRates.playerAPI.Take(deviceID.String(), now)
}

func (s *Server) originMiddleware(next http.Handler, logger *slog.Logger) http.Handler {
	expectedOrigin := s.config.PublicBaseURL.Scheme + "://" + s.config.PublicBaseURL.Host
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isSCIMPath(r.URL.Path) || isPrinterConnectorPath(r.URL.Path) || s.isWebsiteRequest(r) {
			next.ServeHTTP(w, r)
			return
		}
		if isUnsafeMethod(r.Method) && r.Header.Get("Origin") != expectedOrigin && !isNativeDeviceHardwareReport(r) &&
			!isNativeDevicePairingStart(r) {
			writeAPIError(
				w,
				r,
				apperror.New(http.StatusForbidden, "origin_invalid", "Request origin is not allowed"),
				logger,
			)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isNativeDeviceHardwareReport(r *http.Request) bool {
	return r.Method == http.MethodPut && r.URL.Path == apiBasePath+"/managed-devices/self/hardware" &&
		r.Header.Get("Origin") == "" && strings.TrimSpace(r.Header.Get("X-Managed-Device-Token")) != ""
}

// isNativeDevicePairingStart lets the desktop app, which sends no Origin, request a pairing code. Browsers always
// send Origin on a POST, so this does not open a cross-site path; the handler additionally refuses an originless
// request for browser (cookie) delivery, so the exemption serves only nativeToken requests.
func isNativeDevicePairingStart(r *http.Request) bool {
	return r.Method == http.MethodPost && isDevicePairingPath(r.URL.Path) && r.Header.Get("Origin") == ""
}

func requestMetadataMiddleware(next http.Handler, routes chi.Routes, trustedProxies []netip.Prefix) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestID := ids.New()
		w.Header().Set(requestIDHeaderName, requestID.String())
		ctx := context.WithValue(r.Context(), requestIDContextKey, requestID)
		ctx = context.WithValue(ctx, sourceAddressContextKey, requestClientIP(r, trustedProxies))
		ctx = context.WithValue(ctx, operationStateContextKey, &operationState{})
		ctx = context.WithValue(ctx, normalizedRouteContextKey, matchedRoute(routes, r.Method, routingPath(r)))
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// maxBodyMiddleware caps every request body at the limit of the addressed operation.
func maxBodyMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, requestBodyLimit(r.Context()))
		}
		next.ServeHTTP(w, r)
	})
}

// cacheControlMiddleware makes no-store the default for API responses, because most of them
// carry private data. Handlers that serve cacheable content set their own policy.
func cacheControlMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if revalidatedRoutes[requestRoute(r.Context())] {
			w.Header().Set("Cache-Control", "no-cache")
		} else {
			w.Header().Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

func recoveryMiddleware(next http.Handler, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			recovered := recover()
			if recovered == nil {
				return
			}
			if recoveredErr, isError := recovered.(error); isError && errors.Is(recoveredErr, http.ErrAbortHandler) {
				panic(recovered)
			}
			// The stack identifies the failing code; the panic value is left out because it may
			// contain request data.
			logger.ErrorContext(r.Context(), "recovered request panic", "request_id", requestIDString(r.Context()),
				"panic_type", fmt.Sprintf("%T", recovered), "stack", string(debug.Stack()))
			writeAPIError(w, r, errors.New("request panic"), logger)
		}()
		next.ServeHTTP(w, r)
	})
}

type responseRecorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (r *responseRecorder) WriteHeader(status int) {
	if r.status != 0 {
		return
	}
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *responseRecorder) Write(body []byte) (int, error) {
	if r.status == 0 {
		r.WriteHeader(http.StatusOK)
	}
	written, err := r.ResponseWriter.Write(body)
	r.bytes += written
	return written, err
}

func (r *responseRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// Hijack lets websocket upgrades take over the connection through the recorder; the access log then
// reports 101.
func (r *responseRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := r.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("hijack response: %w", http.ErrNotSupported)
	}
	conn, buffered, err := hijacker.Hijack()
	if err == nil && r.status == 0 {
		r.status = http.StatusSwitchingProtocols
	}
	return conn, buffered, err
}

// Flush passes flushes of streamed responses through the recorder.
func (r *responseRecorder) Flush() {
	flusher, ok := r.ResponseWriter.(http.Flusher)
	if !ok {
		return
	}
	if r.status == 0 {
		r.status = http.StatusOK
	}
	flusher.Flush()
}

func accessLogMiddleware(next http.Handler, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		recorder := &responseRecorder{ResponseWriter: w}
		next.ServeHTTP(recorder, r)
		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		route := operationName(r.Context())
		if route == "" {
			route = requestRoute(r.Context())
		}
		if route == "" {
			route = "unmatched"
		}
		attributes := []any{
			"request_id", requestIDString(r.Context()),
			"method", r.Method,
			"route", route,
		}
		if state, ok := r.Context().Value(operationStateContextKey).(*operationState); ok && state.userID != nil {
			attributes = append(attributes, "user_id", state.userID.String(), "auth_method", state.authMethod)
		}
		attributes = append(attributes,
			"client_ip", sourceAddress(r.Context()),
			"user_agent", boundedLogValue(r.UserAgent(), maxUserAgentBytes),
			"status", status,
			"response_bytes", recorder.bytes,
			"duration_ms", time.Since(started).Milliseconds(),
		)
		level := slog.LevelInfo
		if status < http.StatusBadRequest && isRoutineProbe(route) {
			level = slog.LevelDebug
		}
		logger.Log(r.Context(), level, "http request", attributes...)
	})
}

func isRoutineProbe(route string) bool {
	return route == "GetLiveness" || route == "GetReadiness" ||
		route == routeKey(http.MethodGet, "/health/live") || route == routeKey(http.MethodGet, "/health/ready")
}

func traceMiddleware(next http.Handler) http.Handler {
	tracer := otel.Tracer("github.com/Basmatireis/Makerspace-Core/backend/internal/httpapi")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parent := otel.GetTextMapPropagator().Extract(r.Context(), propagation.HeaderCarrier(r.Header))
		ctx, span := tracer.Start(parent, "HTTP "+r.Method)
		defer span.End()

		recorder := &responseRecorder{ResponseWriter: w}
		next.ServeHTTP(recorder, r.WithContext(ctx))
		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		route := operationName(r.Context())
		if route == "" {
			route = "unmatched"
		}
		span.SetName(r.Method + " " + route)
		span.SetAttributes(
			attribute.String("http.request.method", r.Method),
			attribute.String("http.route", route),
			attribute.Int("http.response.status_code", status),
			attribute.String("makerspace.request.id", requestIDString(r.Context())),
		)
		if status >= http.StatusInternalServerError {
			span.SetStatus(codes.Error, http.StatusText(status))
		}
	})
}

func captureOperation(next openapi.StrictHandlerFunc, operationID string) openapi.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request interface{}) (interface{}, error) {
		if state, ok := ctx.Value(operationStateContextKey).(*operationState); ok {
			state.name = operationID
		}
		// Handlers that need the raw request (cookies, Range, websocket upgrades) read it from the context.
		ctx = context.WithValue(ctx, httpRequestContextKey, r)
		return next(ctx, w, r, request)
	}
}

func operationName(ctx context.Context) string {
	state, _ := ctx.Value(operationStateContextKey).(*operationState)
	if state == nil {
		return ""
	}
	return state.name
}

func requestClientIP(r *http.Request, trustedProxies []netip.Prefix) string {
	peer, ok := parseIP(r.RemoteAddr)
	if !ok {
		return ""
	}
	if !isTrustedProxy(peer, trustedProxies) {
		return peer.String()
	}

	forwardedValues := r.Header.Values(forwardedForHeader)
	if len(forwardedValues) == 0 {
		return peer.String()
	}
	forwarded := make([]netip.Addr, 0, len(forwardedValues))
	for _, value := range forwardedValues {
		for _, part := range strings.Split(value, ",") {
			address, err := netip.ParseAddr(strings.TrimSpace(part))
			if err != nil {
				return peer.String()
			}
			forwarded = append(forwarded, canonicalIP(address))
		}
	}
	if len(forwarded) == 0 {
		return peer.String()
	}

	client := peer
	for index := len(forwarded) - 1; index >= 0 && isTrustedProxy(client, trustedProxies); index-- {
		client = forwarded[index]
	}
	return client.String()
}

func parseIP(address string) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		host = address
	}
	parsed, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}, false
	}
	return canonicalIP(parsed), true
}

func canonicalIP(address netip.Addr) netip.Addr {
	if address.Zone() != "" {
		address = address.WithZone("")
	}
	return address.Unmap()
}

func isTrustedProxy(address netip.Addr, trustedProxies []netip.Prefix) bool {
	for _, prefix := range trustedProxies {
		if prefix.Contains(address) {
			return true
		}
	}
	return false
}

func boundedLogValue(value string, maxBytes int) string {
	value = strings.ToValidUTF8(value, "\uFFFD")
	if len(value) <= maxBytes {
		return value
	}
	const suffix = "…"
	cut := maxBytes - len(suffix)
	for cut > 0 && !utf8.RuneStart(value[cut]) {
		cut--
	}
	return value[:cut] + suffix
}

func writeAPIError(w http.ResponseWriter, r *http.Request, err error, logger *slog.Logger) {
	status := http.StatusInternalServerError
	response := openapi.Error{
		Code: "internal_error", Message: "An internal error occurred",
		RequestId: requestIDString(r.Context()),
	}
	var appError *apperror.Error
	var abort *pgconn.PgError
	if !errors.As(err, &appError) && errors.As(err, &abort) && (abort.Code == "40P01" || abort.Code == "40001") {
		// A deadlock or serialization abort rolled the transaction back; the
		// client can repeat the request unchanged.
		appError = apperror.New(
			http.StatusConflict,
			"retry_conflict",
			"The request conflicted with a concurrent change; try again",
		)
		err = appError
	}
	if errors.As(err, &appError) && appError.Code == apperror.PermissionDenied.Code {
		// A permission that a grant would allow after a fresh sign-in is reported as such, so the client can ask
		// for reauthentication instead of showing a plain denial.
		if authenticated, ok := r.Context().Value(authenticatedContextKey).(auth.Authenticated); ok {
			if requirement, denied := authenticated.Principal.ReauthenticationDenial(); denied {
				err = auth.ReauthenticationRequired(
					requirement.Assurance,
					time.Duration(requirement.WithinMinutes)*time.Minute,
				)
				appError = nil
			}
		}
	}
	if errors.As(err, &appError) {
		status = appError.HTTPStatus
		response.Code = appError.Code
		response.Message = appError.Message
		if len(appError.Details) > 0 {
			details := make(map[string]any, len(appError.Details))
			for key, value := range appError.Details {
				details[key] = value
			}
			response.Details = &details
		}
	} else {
		attributes := []any{"request_id", response.RequestId, "error_type", fmt.Sprintf("%T", err)}
		// SQLSTATE and constraint names identify the failing rule without
		// exposing row values from the error message or detail.
		var postgresError *pgconn.PgError
		if errors.As(err, &postgresError) {
			attributes = append(attributes, "sqlstate", postgresError.Code, "constraint", postgresError.ConstraintName)
		}
		logger.ErrorContext(r.Context(), "request failed", attributes...)
	}
	if appError != nil && appError.RetryAfter > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(appError.RetryAfter.Seconds()))))
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(response)
}

func requirePrincipal(ctx context.Context) (authorization.Principal, error) {
	authenticated, ok := ctx.Value(authenticatedContextKey).(auth.Authenticated)
	if !ok {
		return authorization.Principal{}, apperror.Unauthenticated
	}
	return authenticated.Principal, nil
}

func requestIDPointer(ctx context.Context) *uuid.UUID {
	requestID, ok := ctx.Value(requestIDContextKey).(uuid.UUID)
	if !ok {
		return nil
	}
	return &requestID
}

func requestIDString(ctx context.Context) string {
	requestID := requestIDPointer(ctx)
	if requestID == nil {
		return ""
	}
	return requestID.String()
}

func sourceAddress(ctx context.Context) string {
	value, _ := ctx.Value(sourceAddressContextKey).(string)
	return value
}

func isVisitorEnrollmentPublicPath(path string) bool {
	switch path {
	case apiBasePath + "/visitor-enrollment/state", apiBasePath + "/visitor-enrollment/lab-rules.pdf",
		apiBasePath + "/visitor-enrollment/submissions":
		return true
	default:
		return false
	}
}

func cookieValue(cookie *http.Cookie) string {
	if cookie == nil {
		return ""
	}
	return cookie.Value
}

func isSignagePlayerPath(path string) bool {
	return strings.HasPrefix(path, apiBasePath+"/signage/player/")
}

// isSignagePlayerDownloadPath reports the player's content downloads (assets and timelapse clips), which
// share the larger download rate limit.
func isSignagePlayerDownloadPath(path string) bool {
	return strings.HasPrefix(path, apiBasePath+"/signage/player/assets/") ||
		strings.HasPrefix(path, apiBasePath+"/signage/player/timelapses/")
}

func isSignagePairingPath(path string) bool {
	return path == apiBasePath+"/public/signage/pairing"
}

func isDevicePairingPath(path string) bool {
	return path == apiBasePath+"/public/managed-devices/pairing"
}

func isSCIMPath(path string) bool {
	return strings.HasPrefix(path, apiBasePath+"/scim/v2/")
}

// isRunTimelapsePath matches the timelapse download, whose handler reads the Range header.
func isRunTimelapsePath(path string) bool {
	return strings.HasPrefix(path, apiBasePath+"/machine-runs/") && strings.HasSuffix(path, "/timelapse/content")
}

func isPrinterConnectorPath(path string) bool {
	return strings.HasPrefix(path, apiBasePath+"/printer-connector/")
}

func printerConnectorContext(ctx context.Context) (printerconnectors.Context, error) {
	value, ok := ctx.Value(printerConnectorContextKey).(printerconnectors.Context)
	if !ok {
		return printerconnectors.Context{}, apperror.Unauthenticated
	}
	return value, nil
}

func printerConnectorEnrollmentSecret(ctx context.Context) (string, error) {
	value, ok := ctx.Value(printerConnectorEnrollmentSecretContextKey).(string)
	if !ok || value == "" {
		return "", apperror.Unauthenticated
	}
	return value, nil
}

func isUnsafeMethod(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

func managedDeviceAllowsMode(device manageddevices.DeviceContext, mode manageddevices.ApplicationMode) bool {
	for _, allowed := range device.AllowedApplicationModes {
		if allowed == mode {
			return true
		}
	}
	return false
}

func isStaffSessionEntryPath(path string) bool {
	return path == apiBasePath+"/auth/login" || path == apiBasePath+"/auth/pin/login" ||
		path == apiBasePath+"/auth/email-code" || path == apiBasePath+"/auth/email-code/login" ||
		strings.HasPrefix(path, apiBasePath+"/auth/login/") || strings.HasPrefix(path, apiBasePath+"/auth/passkey/") ||
		path == apiBasePath+"/auth/oidc/callback" ||
		(strings.HasPrefix(path, apiBasePath+"/auth/oidc/") && strings.HasSuffix(path, "/start"))
}
