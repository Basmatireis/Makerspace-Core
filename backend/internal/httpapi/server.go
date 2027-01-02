package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/accountpreferences"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/accounts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/announcements"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/attendance"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/branding"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/calendarfeed"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/camerarelay"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/configtransfer"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/dashboard"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/guides"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/inbox"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/invoicing"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/laborordnung"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/media"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	oidcservice "github.com/Basmatireis/Makerspace-Core/backend/internal/oidc"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/opendays"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pdftemplates"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ratelimit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printartifacts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printing"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacy"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacycatalog"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/push"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/runrecordings"
	scimservice "github.com/Basmatireis/Makerspace-Core/backend/internal/scim"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/statistics"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/subjectrequests"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/supervisors"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/surveys"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/trainings"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/visitor"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/jackc/pgx/v5/pgxpool"
)

const apiBasePath = "/api/v1"

// Server translates the generated OpenAPI transport contract into feature
// service calls. Business validation, authorization, transactions, and audit
// writes deliberately remain in those services.
type Server struct {
	routes             routePolicy
	logger             *slog.Logger
	pool               *pgxpool.Pool
	config             config.Config
	auth               *auth.Service
	people             *people.Service
	accounts           *accounts.Service
	permissions        *authorization.Service
	roles              *roles.Service
	audit              *audit.Service
	opendays           *opendays.Service
	events             *events.Service
	managedDevices     *manageddevices.Service
	mail               *mailservice.Service
	files              *files.Service
	laborordnung       *laborordnung.Service
	orders             *orders.Service
	invoicing          *invoicing.Service
	pdfTemplates       *pdftemplates.Service
	machineLogbook     *machinelogbook.Service
	printArtifacts     *printartifacts.Service
	printing           *printing.Service
	printerConnectors  *printerconnectors.Service
	runRecordings      *runrecordings.Service
	supervisors        *supervisors.Service
	staffing           *staffing.Service
	dashboard          *dashboard.Service
	guides             *guides.Service
	accountPreferences *accountpreferences.Service
	statistics         *statistics.Service
	oidc               *oidcservice.Service
	scim               *scimservice.Service
	visitor            *visitor.Service
	calendarFeed       *calendarfeed.Service
	branding           *branding.Service
	signage            *signage.Service
	media              *media.Service
	website            *website.Service
	announcements      *announcements.Service
	attendance         *attendance.Service
	surveys            *surveys.Service
	inbox              *inbox.Service
	configTransfer     *configtransfer.Service
	trainings          *trainings.Service
	workingGroups      *workinggroups.Service
	privacy            *privacy.Service
	subjectRequests    *subjectrequests.Service
	visitFiles         *visitfiles.Service
	deviceRates        deviceRateLimits
	// cameraRelay pairs signage viewers with the printer connectors' camera streams.
	cameraRelay *camerarelay.Hub
	// surveyLinkViews and surveyLinkSubmits bound the anonymous share-link endpoints per client IP.
	surveyLinkViews   *ratelimit.Limiter
	surveyLinkSubmits *ratelimit.Limiter
	// calendarFeedReads bounds reads of the public calendar feeds per client address.
	calendarFeedReads *ratelimit.Limiter
	// websiteReads bounds requests to the public website API per client address.
	websiteReads *ratelimit.Limiter
	// notifyRules owns the notification categories, consents and rules.
	notifyRules *notifyrules.Service
	// notifyDispatcher delivers rule-based notifications for events and the ones that waited.
	notifyDispatcher *notifyrules.Dispatcher
	// noticeMail sends the queued e-mails of printer notifications.
	noticeMail *inbox.MailDelivery
	// push keeps the browsers that show push notifications and sends the queued ones.
	push *push.Service
}

func NewServer(pool *pgxpool.Pool, cfg config.Config, relay *camerarelay.Hub, logger *slog.Logger) (*Server, error) {
	privacyCatalog, err := privacycatalog.Catalog()
	if err != nil {
		return nil, fmt.Errorf("privacy catalog: %w", err)
	}
	privacyService := privacy.NewService(pool, privacyCatalog)
	pushService, err := push.NewService(pool, cfg.EncryptionKeys, cfg.PublicBaseURL)
	if err != nil {
		return nil, err
	}
	mailer, err := mailservice.NewService(pool, cfg.EncryptionKeys)
	if err != nil {
		return nil, fmt.Errorf("initialize mail service: %w", err)
	}
	fileStore, err := storage.NewFromConfig(context.Background(), cfg)
	if err != nil {
		return nil, err
	}
	fileService := files.NewService(pool, fileStore)
	brandingService := branding.NewService(pool, fileService)
	notifier := notifications.NewService(mailer, brandingService)
	authService, err := auth.NewService(pool, cfg, notifier)
	if err != nil {
		return nil, fmt.Errorf("initialize authentication: %w", err)
	}
	location, err := time.LoadLocation(cfg.MakerspaceTimeZone)
	if err != nil {
		return nil, fmt.Errorf("load makerspace time zone: %w", err)
	}
	// One event source raises the system events of every service inside the caller's transaction; the central
	// notification rules decide who is told what.
	notifyDispatcher := notifyrules.NewDispatcher(pool, location)
	if cfg.PublicBaseURL != nil {
		notifyDispatcher.WithPublicBaseURL(cfg.PublicBaseURL.String())
	}
	websiteService := website.NewService(pool, fileService).WithLocation(location).WithSessionEnder(authService.EndWebsiteSessions)
	notifyDispatcher.WithWebsite(websiteService.SignInAddress, website.PrintPath)
	notificationEmitter := notifyrules.NewSystemEvents(notifyDispatcher)
	openDaysService, err := opendays.NewService(pool, notificationEmitter, cfg)
	if err != nil {
		return nil, fmt.Errorf("initialize Open Days: %w", err)
	}
	notifyDispatcher.WithHolidays(func(day time.Time) (bool, error) {
		holidays, err := openDaysService.PublicHolidaysBetween(day, day)
		return len(holidays) > 0, err
	})
	calendarFeedService, err := calendarfeed.NewService(pool, cfg)
	if err != nil {
		return nil, fmt.Errorf("initialize calendar feed: %w", err)
	}
	eventService, err := events.NewService(pool, cfg, fileService)
	if err == nil {
		eventService.WithMailer(notifier).WithAccounts(authService).WithNotifications(notificationEmitter)
	}
	if err != nil {
		return nil, fmt.Errorf("initialize Events: %w", err)
	}
	staffingService, err := staffing.NewService(pool, cfg)
	if err != nil {
		return nil, fmt.Errorf("initialize staffing: %w", err)
	}
	oidcService, err := oidcservice.NewService(pool, cfg, authService)
	if err != nil {
		return nil, fmt.Errorf("initialize OIDC: %w", err)
	}
	if err := oidcService.ValidateConfiguration(context.Background()); err != nil {
		return nil, fmt.Errorf("validate OIDC configuration: %w", err)
	}
	labRulesService := laborordnung.NewService(pool, notificationEmitter, fileService)
	machineLogbook := machinelogbook.NewService(
		pool,
		notificationEmitter,
		machinelogbook.WithTimeZone(cfg.MakerspaceTimeZone),
	)
	printingService := printing.NewService(pool).WithNotifications(notificationEmitter)
	printerConnectorService, err := printerconnectors.NewService(
		pool, notificationEmitter, printingService, cfg.EncryptionKeys,
	)
	if err != nil {
		return nil, fmt.Errorf("initialize printer connectors: %w", err)
	}
	printerConnectorService.SetErrorCodeSource(cfg.PrinterErrorCodeSourceURL)
	publicCalendar := publicCalendar{openDays: openDaysService, events: eventService}
	announcementService := announcements.NewService(pool, fileService, announcementCalendar(publicCalendar), location)
	signageService, err := signage.NewService(
		pool,
		cfg,
		fileService,
		signage.WithPublicCalendar(publicCalendar),
		signage.WithAnnouncements(announcementService),
	)
	if err != nil {
		return nil, fmt.Errorf("initialize signage: %w", err)
	}
	surveyService := surveys.NewService(pool, cfg, notifier).WithNotifications(notificationEmitter)
	invoicingService := invoicing.NewService(pool, notifier)
	ordersService := orders.NewService(pool, machineLogbook).
		WithInvoiceDelivery(invoicingService).
		WithLocation(location).
		WithNotifications(notificationEmitter)
	// The exports render with the PDF templates, whose previews read records of the orders and invoicing packages:
	// both are built first and receive the renderer afterwards.
	pdfTemplatesService := pdftemplates.NewService(pool, brandingService, pdftemplates.Records{
		WiRef:    wirefRecords{orders: ordersService, invoicing: invoicingService},
		Cashbook: cashbookRecords{orders: ordersService},
		Receipt:  receiptRecords{orders: ordersService},
	})
	invoicingService.WithPDFTemplates(pdfTemplatesService)
	ordersService.WithPDFTemplates(pdfTemplatesService)
	rolesService := roles.NewService(pool)
	managedDevicesService := manageddevices.NewService(pool, cfg.PINPepper)
	visitorService := visitor.NewService(pool, cfg, fileService, labRulesService, notifier)
	trainingsService := trainings.NewService(pool).WithNotifications(notificationEmitter)
	peopleService := people.NewService(pool, fileService).WithMembershipNotices(notificationEmitter, location)
	subjectRequestService := subjectrequests.NewService(pool, privacyService, peopleService, fileService).
		WithNotifications(notificationEmitter)
	configTransferService := configtransfer.NewService(pool, configtransfer.Services{
		Files:           fileService,
		ManagedDevices:  managedDevicesService,
		Roles:           rolesService,
		MachineLogbook:  machineLogbook,
		Printing:        printingService,
		Staffing:        staffingService,
		Visitor:         visitorService,
		Branding:        brandingService,
		LabRules:        labRulesService,
		Surveys:         surveyService,
		Mail:            mailer,
		Invoicing:       invoicingService,
		Trainings:       trainingsService,
		Privacy:         privacyService,
		SubjectRequests: subjectRequestService,
	})
	attendanceService := attendance.NewService(pool, authService, labRulesService, surveyService).
		WithNotifications(notificationEmitter).
		WithEmailPreflight(mailservice.NewPreflight(mailer, net.DefaultResolver))
	visitorService.SetAttendance(attendanceService)
	attendanceService.SetRegistrations(visitorService)
	notifyRulesService := notifyrules.NewService(pool).WithDispatcher(notifyDispatcher, location)
	visitorService.SetConsents(notifyRulesService)
	runRecordingsService := runrecordings.NewService(pool, fileService, machineLogbook, timelapseMaxBytes(cfg)).
		WithNotifications(notificationEmitter)
	auditRetention, eventSignupRetention := cfg.AuditRetention, cfg.EventSignupRetention
	privacycatalog.RegisterBuiltinHandlers(privacyService, runRecordingsService, privacy.LegacyPeriods{
		AuditRetention:       &auditRetention,
		EventSignupRetention: &eventSignupRetention,
	})
	privacyService.Register(privacycatalog.PrivacyRecords, subjectrequests.RetentionHandler())
	// The register and the working-group budget reach each other through narrow interfaces declared on each side.
	workingGroupsService := workinggroups.NewService(pool).WithLocation(makerspaceLocation(cfg)).WithFiles(fileService).
		WithWiRefMailer(invoicingService).WithNotifications(notificationEmitter).
		WithPDFTemplates(pdfTemplatesService)
	ordersService.WithBudget(workingGroupsService)
	signageService.WithTodos(screenTodos{workingGroups: workingGroupsService})
	return &Server{
		logger:             logger,
		cameraRelay:        relay,
		pool:               pool,
		config:             cfg,
		auth:               authService,
		people:             peopleService,
		subjectRequests:    subjectRequestService,
		accounts:           accounts.NewService(pool, cfg, notifier).WithNotifications(notificationEmitter),
		permissions:        authorization.NewService(),
		roles:              rolesService,
		audit:              audit.NewService(pool),
		opendays:           openDaysService,
		events:             eventService,
		managedDevices:     managedDevicesService,
		mail:               mailer,
		files:              fileService,
		laborordnung:       labRulesService,
		machineLogbook:     machineLogbook,
		printArtifacts:     printartifacts.NewService(pool, fileService, machineLogbook, runRecordingsService),
		printing:           printingService,
		printerConnectors:  printerConnectorService,
		runRecordings:      runRecordingsService,
		orders:             ordersService,
		invoicing:          invoicingService,
		pdfTemplates:       pdfTemplatesService,
		supervisors:        supervisors.NewService(pool, staffingService),
		staffing:           staffingService,
		dashboard:          dashboard.NewService(pool, staffingService, openDaysService, eventService, ordersService, machineLogbook),
		oidc:               oidcService,
		scim:               scimservice.NewService(pool),
		visitor:            visitorService,
		branding:           brandingService,
		signage:            signageService,
		media:              media.NewService(pool, fileService, signageService),
		website:            websiteService,
		announcements:      announcementService,
		surveys:            surveyService,
		inbox:              inbox.NewService(pool).WithWaitingDelivery(notifyDispatcher),
		notifyRules:        notifyRulesService,
		notifyDispatcher:   notifyDispatcher,
		guides:             guides.NewService(pool),
		accountPreferences: accountpreferences.NewService(pool),
		statistics:         statistics.NewService(pool, location),
		configTransfer:     configTransferService,
		trainings:          trainingsService,
		workingGroups:      workingGroupsService,
		privacy:            privacyService,
		deviceRates:        newDeviceRateLimits(),
		surveyLinkViews:    ratelimit.New(surveyLinkViewsPerWindow, surveyLinkWindow),
		surveyLinkSubmits:  ratelimit.New(surveyLinkSubmitsPerWindow, surveyLinkWindow),
		calendarFeed:       calendarFeedService,
		calendarFeedReads:  ratelimit.New(calendarFeedReadsPerWindow, calendarFeedWindow),
		websiteReads:       ratelimit.New(websiteRequestsPerWindow, websiteWindow),
		attendance:         attendanceService,
		visitFiles: visitfiles.NewService(pool, fileService, cfg.PublicBaseURL).
			WithNotifications(notificationEmitter),
		noticeMail: inbox.NewMailDelivery(pool, noticeMailer{notifier}),
		push:       pushService,
	}, nil
}

// noticeMailer sends printer notification mails; switched-off mail delivery is final, so the mail is dropped.
type noticeMailer struct{ notifier *notifications.Service }

func (m noticeMailer) SendNotice(ctx context.Context, to string, notice notifications.Notice) error {
	err := m.notifier.SendNotice(ctx, to, notice)
	if errors.Is(err, mailservice.ErrDisabled) {
		return inbox.ErrMailUndeliverable
	}
	return err
}

// timelapseMaxBytes falls back to the default when a configuration was built
// without Load (tests).
func timelapseMaxBytes(cfg config.Config) int64 {
	if cfg.PrinterTimelapseMaxBytes > 0 {
		return cfg.PrinterTimelapseMaxBytes
	}
	return config.DefaultPrinterTimelapseMaxBytes
}
