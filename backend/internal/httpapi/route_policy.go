package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/branding"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/configtransfer"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/laborordnung"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/media"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/people"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/printartifacts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	"github.com/getkin/kin-openapi/openapi3"
	"github.com/go-chi/chi/v5"
)

const (
	maxJSONRequestBodyBytes             = 64 << 10
	maxWebsitePostBodyBytes             = 256 << 10
	maxPrinterConnectorEventsBodyBytes  = 512 << 10
	maxVisitorEnrollmentSubmissionBytes = 12 << 20
	// maxNotificationRuleBodyBytes fits the largest rule definition the database accepts (256 KiB) with its envelope.
	maxNotificationRuleBodyBytes = 288 << 10
	// maxPDFTemplateBodyBytes fits the largest template document (256 KiB) with its envelope.
	maxPDFTemplateBodyBytes = 288 << 10
)

// requestBodyLimits overrides maxJSONRequestBodyBytes for the operations that accept larger
// bodies. Binary uploads get one byte above the feature limit so the service can tell an
// oversized upload from one that is exactly at the limit.
var requestBodyLimits = map[string]int64{
	routeKey(http.MethodPost, "/notification-rules"): maxNotificationRuleBodyBytes,
	// A post has up to 20,000 characters in each of two languages.
	routeKey(http.MethodPost, "/website/posts"):         maxWebsitePostBodyBytes,
	routeKey(http.MethodPut, "/website/posts/{postId}"): maxWebsitePostBodyBytes,
	// 2 MiB asset plus one byte (pdftemplates.MaxAssetBytes in phase 2); the preview and draft documents are JSON up to 256 KiB.
	routeKey(http.MethodPost, "/pdf-templates/assets"): 2<<20 + 1,
	// 10 MiB file plus one byte (workinggroups.MaxFinanceFileBytes): offers, receipts and invoices of working group purchases.
	routeKey(http.MethodPut, "/working-group-purchases/{purchaseId}/attachment"):          workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/working-group-projects/{projectId}/offers/{offerId}/file"): workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/working-group-projects/{projectId}/awareness-concept"):     workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/working-group-forms/{formId}/signed"):                      workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/working-group-forms/{formId}/invoices/{invoiceId}/file"):   workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/working-group-form-templates/{formKind}"):                  workinggroups.MaxFinanceFileBytes + 1,
	routeKey(http.MethodPut, "/pdf-templates/{export}/draft"):                             maxPDFTemplateBodyBytes,
	routeKey(http.MethodPost, "/pdf-templates/{export}/preview"):                          maxPDFTemplateBodyBytes,
	routeKey(http.MethodPut, "/notification-rules/{ruleId}"):                              maxNotificationRuleBodyBytes,
	routeKey(http.MethodPost, "/me/notification-subscriptions"):                           maxNotificationRuleBodyBytes,
	routeKey(http.MethodPut, "/me/notification-subscriptions/{subscriptionId}"):           maxNotificationRuleBodyBytes,
	routeKey(
		http.MethodPost,
		"/printer-connector/self/events",
	): maxPrinterConnectorEventsBodyBytes,
	routeKey(
		http.MethodPut,
		"/printer-connector/self/assignments/{assignmentId}/runs/{runId}/artifact",
	): printartifacts.MaxCompressedSize + 1,
	routeKey(
		http.MethodPost,
		"/machine-runs/{runId}/artifact",
	): printartifacts.MaxCompressedSize + 1,
	// The configured PRINTER_TIMELAPSE_MAX_BYTES is enforced by the service; this is its ceiling.
	routeKey(
		http.MethodPut,
		"/printer-connector/self/assignments/{assignmentId}/runs/{runId}/timelapse",
	): config.MaxPrinterTimelapseBytes + 1,
	routeKey(
		http.MethodPut,
		"/people/{personId}/profile-image",
	): people.MaxProfileImageBytes + 1,
	routeKey(
		http.MethodPut,
		"/branding/assets/{slot}",
	): branding.MaxAssetBytes + 1,
	routeKey(
		http.MethodPost,
		"/media",
	): media.MaxVideoBytes + 1,
	routeKey(
		http.MethodPost,
		"/laborordnung/versions",
	): laborordnung.MaxPDFBytes + 1,
	routeKey(
		http.MethodPost,
		"/visitor-enrollment/submissions",
	): maxVisitorEnrollmentSubmissionBytes,
	routeKey(
		http.MethodPost,
		"/events/{eventId}/files",
	): events.MaxFileBytes + 1,
	// The kiosk's own limit (manageddevices.MaxUploadFileBytes at most) is enforced by the service while streaming.
	routeKey(
		http.MethodPost,
		"/public/visit-uploads/{token}/files",
	): manageddevices.MaxUploadFileBytes + 1,
	routeKey(
		http.MethodPost,
		"/configuration-transfer/import/preview",
	): configtransfer.MaxFileBytes + 1,
	routeKey(
		http.MethodPost,
		"/configuration-transfer/import/apply",
	): configtransfer.MaxFileBytes + 1,
}

// revalidatedRoutes may be cached by the browser but must be revalidated on every use. Every
// other API response defaults to Cache-Control: no-store unless its handler sets a policy.
var revalidatedRoutes = map[string]bool{
	routeKey(http.MethodGet, "/public/config"):           true,
	routeKey(http.MethodGet, "/public/legal/{document}"): true,
}

// routePolicy holds the per-operation transport rules derived from api/openapi.yaml, so the
// contract stays the only place that declares which operations need a staff session and which
// stream binary bodies.
type routePolicy struct {
	sessionless map[string]bool
	rawBinary   map[string]bool
	// mfaSetupAllowed lists the operations a session confined to second-factor setup may still use
	// (`x-mfa-setup-allowed: true` in the contract).
	mfaSetupAllowed map[string]bool
	// restrictedAllowed names, per operation, the session restriction that may still use it
	// (`x-restricted-session: <restriction>` in the contract). Operations without it refuse every restricted session.
	restrictedAllowed map[string]string
	// withoutRoomAccess lists the operations that change something and that somebody recorded without room access may
	// still use (`x-without-room-access: true` in the contract).
	withoutRoomAccess map[string]bool
	// kioskStaff lists the operations of a kiosk's unlocked staff area: every security requirement names
	// kioskStaffCookie, so they need the kiosk's device credential and its unlock, never a staff session.
	kioskStaff map[string]bool
	// website says how the website's server may call an operation (websiteKey and websiteSession in the contract).
	website map[string]websiteAccess
}

// websiteAccess is what an operation asks of the website's server.
type websiteAccess struct {
	// key: the operation accepts the website's key; only: it accepts nothing else, no session of the app either.
	key, only bool
	// session: together with the key it needs a visitor's session.
	session bool
}

const (
	mfaSetupAllowedExtension   = "x-mfa-setup-allowed"
	restrictedSessionExtension = "x-restricted-session"
	withoutRoomAccessExtension = "x-without-room-access"
	kioskStaffScheme           = "kioskStaffCookie"
	websiteKeyScheme           = "websiteKey"
	websiteSessionScheme       = "websiteSession"
)

func newRoutePolicy(spec *openapi3.T) routePolicy {
	policy := routePolicy{
		sessionless: map[string]bool{}, rawBinary: map[string]bool{}, mfaSetupAllowed: map[string]bool{},
		restrictedAllowed: map[string]string{}, withoutRoomAccess: map[string]bool{}, kioskStaff: map[string]bool{}, website: map[string]websiteAccess{},
	}
	for path, item := range spec.Paths.Map() {
		for method, operation := range item.Operations() {
			key := routeKey(method, path)
			requirements := spec.Security
			if operation.Security != nil {
				requirements = *operation.Security
			}
			policy.sessionless[key] = !requiresSession(requirements)
			policy.kioskStaff[key] = requiresKioskStaffUnlock(requirements)
			policy.website[key] = websiteAccessOf(requirements)
			policy.rawBinary[key] = hasOnlyBinaryBody(operation)
			allowed, _ := operation.Extensions[mfaSetupAllowedExtension].(bool)
			policy.mfaSetupAllowed[key] = allowed
			policy.withoutRoomAccess[key], _ = operation.Extensions[withoutRoomAccessExtension].(bool)
			if restriction, ok := operation.Extensions[restrictedSessionExtension].(string); ok && restriction != "" {
				policy.restrictedAllowed[key] = restriction
			}
		}
	}
	return policy
}

func requiresSession(requirements openapi3.SecurityRequirements) bool {
	for _, requirement := range requirements {
		if _, ok := requirement["sessionCookie"]; ok {
			return true
		}
	}
	return false
}

func websiteAccessOf(requirements openapi3.SecurityRequirements) websiteAccess {
	var access websiteAccess
	for _, requirement := range requirements {
		if _, ok := requirement[websiteKeyScheme]; ok {
			_, session := requirement[websiteSessionScheme]
			access = websiteAccess{key: true, only: len(requirements) == 1, session: session}
		}
	}
	return access
}

// requiresKioskStaffUnlock reports whether every alternative requirement includes the kiosk staff unlock cookie.
func requiresKioskStaffUnlock(requirements openapi3.SecurityRequirements) bool {
	if len(requirements) == 0 {
		return false
	}
	for _, requirement := range requirements {
		if _, ok := requirement[kioskStaffScheme]; !ok {
			return false
		}
	}
	return true
}

func hasOnlyBinaryBody(operation *openapi3.Operation) bool {
	if operation.RequestBody == nil || operation.RequestBody.Value == nil ||
		len(operation.RequestBody.Value.Content) == 0 {
		return false
	}
	for contentType := range operation.RequestBody.Value.Content {
		if contentType == "application/json" || strings.HasSuffix(contentType, "+json") {
			return false
		}
	}
	return true
}

// routeKey identifies an operation by method and OpenAPI path template (without the API base path).
func routeKey(method, pathTemplate string) string {
	return method + " " + pathTemplate
}

// routingPath is the path chi dispatches on: the escaped path when the request has one, else the decoded path. Matching
// the operation on any other spelling could attach one operation's policy to a request routed to another.
func routingPath(r *http.Request) string {
	if r.URL.RawPath != "" {
		return r.URL.RawPath
	}
	return r.URL.Path
}

// matchedRoute returns the routeKey of the operation the request addresses, or "" when no
// operation matches its method and path.
func matchedRoute(routes chi.Routes, method, path string) string {
	if routes == nil {
		return ""
	}
	routeContext := chi.NewRouteContext()
	if !routes.Match(routeContext, method, path) {
		return ""
	}
	return routeKey(method, strings.TrimPrefix(routeContext.RoutePattern(), apiBasePath))
}

func requestRoute(ctx context.Context) string {
	value, _ := ctx.Value(normalizedRouteContextKey).(string)
	return value
}

func (p routePolicy) isSessionless(ctx context.Context) bool {
	return p.sessionless[requestRoute(ctx)]
}

func (p routePolicy) allowsDuringMFASetup(ctx context.Context) bool {
	return p.mfaSetupAllowed[requestRoute(ctx)]
}

// allowsRestriction reports whether a session with the given restriction may call the request's operation. Requests
// that match no operation are refused.
func (p routePolicy) allowsRestriction(ctx context.Context, restriction auth.SessionRestriction) bool {
	allowed, ok := p.restrictedAllowed[requestRoute(ctx)]
	return ok && allowed == string(restriction)
}

// allowsWithoutRoomAccess reports whether somebody recorded without room access may send the request: every request that
// only reads, and the changes the contract marks. A new operation is closed to them until it carries the marker. It
// covers what the permissions cannot, such as the rights that come with being in a working group.
func (p routePolicy) allowsWithoutRoomAccess(ctx context.Context, method string) bool {
	return !isUnsafeMethod(method) || p.withoutRoomAccess[requestRoute(ctx)]
}

func (p routePolicy) requiresKioskStaff(ctx context.Context) bool {
	return p.kioskStaff[requestRoute(ctx)]
}

func (p routePolicy) isRawBinaryUpload(ctx context.Context) bool {
	return p.rawBinary[requestRoute(ctx)]
}

func requestBodyLimit(ctx context.Context) int64 {
	if limit, ok := requestBodyLimits[requestRoute(ctx)]; ok {
		return limit
	}
	return maxJSONRequestBodyBytes
}
