package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

const websiteKeyHeader = "X-Website-Key"

// isWebsiteRequest reports whether the request comes in as the website's server: its operation accepts the website's key,
// and either the request carries one or nothing else would do. Such a request is authenticated by the key and a bearer
// token only, never by a cookie, so it needs no Origin and no CSRF token.
func (s *Server) isWebsiteRequest(r *http.Request) bool {
	access := s.routes.website[requestRoute(r.Context())]
	return access.key && (access.only || r.Header.Get(websiteKeyHeader) != "")
}

// serveWebsite checks the key of the website's server and, where the operation needs one, the visitor's session.
func (s *Server) serveWebsite(w http.ResponseWriter, r *http.Request, next http.Handler, logger *slog.Logger) {
	address, err := s.website.AuthenticateKey(r.Context(), r.Header.Get(websiteKeyHeader))
	if err != nil {
		writeAPIError(w, r, err, logger)
		return
	}
	ctx := context.WithValue(r.Context(), websiteAddressContextKey, address)
	if s.routes.website[requestRoute(ctx)].session {
		scheme, token, found := strings.Cut(strings.TrimSpace(r.Header.Get("Authorization")), " ")
		if !found || !strings.EqualFold(scheme, "Bearer") {
			writeAPIError(w, r, apperror.Unauthenticated, logger)
			return
		}
		authenticated, err := s.auth.AuthenticateWebsite(ctx, strings.TrimSpace(token))
		if err != nil {
			writeAPIError(w, r, err, logger)
			return
		}
		ctx = context.WithValue(ctx, authenticatedContextKey, authenticated)
		if state, ok := ctx.Value(operationStateContextKey).(*operationState); ok {
			userID := authenticated.Principal.AccountID
			state.userID, state.authMethod = &userID, authenticated.AuthMethod
		}
	}
	next.ServeHTTP(w, r.WithContext(ctx))
}

func websiteConnectionDTO(connection website.Connection) openapi.WebsiteConnection {
	return openapi.WebsiteConnection{
		Address: nullableValue(connection.Address), KeyCreatedAt: optionalNullable(connection.KeyCreatedAt),
		Version: connection.Version,
	}
}

func (s *Server) GetWebsiteConnection(
	ctx context.Context,
	_ openapi.GetWebsiteConnectionRequestObject,
) (openapi.GetWebsiteConnectionResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	connection, err := s.website.ReadConnection(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.GetWebsiteConnection200JSONResponse(websiteConnectionDTO(connection)), nil
}

func (s *Server) UpdateWebsiteConnection(
	ctx context.Context,
	r openapi.UpdateWebsiteConnectionRequestObject,
) (openapi.UpdateWebsiteConnectionResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	connection, err := s.website.UpdateAddress(
		ctx, p, r.Body.ExpectedVersion, optionalValue(r.Body.Address), requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateWebsiteConnection200JSONResponse(websiteConnectionDTO(connection)), nil
}

func (s *Server) CreateWebsiteKey(
	ctx context.Context,
	_ openapi.CreateWebsiteKeyRequestObject,
) (openapi.CreateWebsiteKeyResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	key, connection, err := s.website.CreateKey(ctx, p, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteKey201JSONResponse{Key: key, Connection: websiteConnectionDTO(connection)}, nil
}

func (s *Server) DeleteWebsiteKey(
	ctx context.Context,
	_ openapi.DeleteWebsiteKeyRequestObject,
) (openapi.DeleteWebsiteKeyResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.website.DeleteKey(ctx, p, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.DeleteWebsiteKey204Response{}, nil
}

func (s *Server) RequestWebsiteSignInLink(
	ctx context.Context,
	r openapi.RequestWebsiteSignInLinkRequestObject,
) (openapi.RequestWebsiteSignInLinkResponseObject, error) {
	address, ok := ctx.Value(websiteAddressContextKey).(string)
	if !ok {
		return nil, apperror.Unauthenticated
	}
	language := notifications.LanguageEnglish
	if r.Body.Language != nil {
		language = notifications.Language(*r.Body.Language)
	}
	request, err := s.auth.RequestWebsiteLink(
		ctx, r.Body.Email, address, language, r.Body.Device, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.RequestWebsiteSignInLink202JSONResponse{
		RequestToken: request.Token, ExpiresAt: request.ExpiresAt,
	}, nil
}

func (s *Server) ReadWebsiteSignInLink(
	ctx context.Context,
	r openapi.ReadWebsiteSignInLinkRequestObject,
) (openapi.ReadWebsiteSignInLinkResponseObject, error) {
	link, err := s.auth.ReadWebsiteLink(ctx, r.Body.Token, r.Body.RequestToken)
	if err != nil {
		return nil, err
	}
	return openapi.ReadWebsiteSignInLink200JSONResponse{
		Device: optionalNullable(link.Device), RequestedAt: link.RequestedAt, SameBrowser: link.SameBrowser,
	}, nil
}

func (s *Server) ApproveWebsiteSignInLink(
	ctx context.Context,
	r openapi.ApproveWebsiteSignInLinkRequestObject,
) (openapi.ApproveWebsiteSignInLinkResponseObject, error) {
	if err := s.auth.ApproveWebsiteLink(ctx, r.Body.Token, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.ApproveWebsiteSignInLink204Response{}, nil
}

func (s *Server) CreateWebsiteSession(
	ctx context.Context,
	r openapi.CreateWebsiteSessionRequestObject,
) (openapi.CreateWebsiteSessionResponseObject, error) {
	var session auth.Session
	var err error
	switch {
	case r.Body.Token != nil && r.Body.RequestToken == nil:
		session, err = s.auth.LoginWithWebsiteLink(ctx, *r.Body.Token, requestIDPointer(ctx))
	case r.Body.Token == nil && r.Body.RequestToken != nil:
		session, err = s.auth.LoginWithWebsiteRequest(ctx, *r.Body.RequestToken, requestIDPointer(ctx))
	default:
		err = apperror.InvalidField("token: give either token or requestToken")
	}
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteSession201JSONResponse{Token: session.Token, ExpiresAt: session.AbsoluteExpiry}, nil
}

func (s *Server) CreateWebsiteEventSession(
	ctx context.Context,
	r openapi.CreateWebsiteEventSessionRequestObject,
) (openapi.CreateWebsiteEventSessionResponseObject, error) {
	session, err := s.events.SignInWithEmailCode(
		ctx, r.PublicId, eventCaller(ctx, nil), string(r.Body.Email), r.Body.EmailCode, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	if session == nil {
		return openapi.CreateWebsiteEventSession204Response{}, nil
	}
	return openapi.CreateWebsiteEventSession201JSONResponse{Token: session.Token, ExpiresAt: session.AbsoluteExpiry}, nil
}

func websiteAccountJobDTO(job machinelogbook.AccountJob) openapi.WebsiteAccountJob {
	return openapi.WebsiteAccountJob{
		Id: job.ID, DisplayId: job.DisplayID, Title: job.Title, MachineName: job.MachineName, Process: job.ProcessName,
		StartedAt: optionalNullable(job.StartedAt), EndedAt: optionalNullable(job.EndedAt),
		Status: openapi.WebsiteAccountJobStatus(job.Status), Price: nullableMoney(job.Price),
	}
}

func websiteAccountOrderDTO(order orders.AccountOrder) openapi.WebsiteAccountOrder {
	return openapi.WebsiteAccountOrder{
		Reference: order.Reference, CreatedAt: order.CreatedAt, State: openapi.WebsiteAccountOrderState(order.State),
		Total: order.Total, OpenAmount: order.OpenAmount,
		Items: convertAll(order.Items, func(item orders.AccountOrderItem) openapi.WebsiteAccountOrderItem {
			return openapi.WebsiteAccountOrderItem{
				Description: item.Description, Quantity: item.Quantity, Unit: item.Unit, Amount: item.Amount,
				JobId: optionalNullable(item.JobID),
			}
		}),
	}
}

// websiteOpenAmount sums what open orders and jobs that are on no order yet still cost.
func websiteOpenAmount(open []orders.AccountOrder, jobs []machinelogbook.AccountJob) string {
	prices := make([]string, 0, len(jobs))
	for _, job := range jobs {
		if job.Price != nil {
			prices = append(prices, *job.Price)
		}
	}
	return orders.AccountOpenAmount(open, prices)
}

// websiteAccountCosts collects what the visitor still owes and what is settled.
func (s *Server) websiteAccountCosts(ctx context.Context) (openapi.WebsiteAccountCosts, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return openapi.WebsiteAccountCosts{}, err
	}
	jobs, err := s.machineLogbook.AccountOpenJobs(ctx, p)
	if err != nil {
		return openapi.WebsiteAccountCosts{}, err
	}
	open, finished, err := s.orders.AccountOrders(ctx, p)
	if err != nil {
		return openapi.WebsiteAccountCosts{}, err
	}
	return openapi.WebsiteAccountCosts{
		OpenAmount: websiteOpenAmount(open, jobs), OpenJobs: convertAll(jobs, websiteAccountJobDTO),
		OpenOrders:     convertAll(open, websiteAccountOrderDTO),
		FinishedOrders: convertAll(finished, websiteAccountOrderDTO),
	}, nil
}

func (s *Server) GetWebsiteAccountCosts(
	ctx context.Context,
	_ openapi.GetWebsiteAccountCostsRequestObject,
) (openapi.GetWebsiteAccountCostsResponseObject, error) {
	costs, err := s.websiteAccountCosts(ctx)
	if err != nil {
		return nil, err
	}
	return openapi.GetWebsiteAccountCosts200JSONResponse(costs), nil
}

func (s *Server) GetWebsiteAccountProfile(
	ctx context.Context,
	_ openapi.GetWebsiteAccountProfileRequestObject,
) (openapi.GetWebsiteAccountProfileResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	account, err := s.accounts.GetCurrent(ctx, p)
	if err != nil {
		return nil, err
	}
	person, err := s.people.GetCurrent(ctx, p)
	if err != nil {
		return nil, err
	}
	jobs, machineSeconds, err := s.machineLogbook.AccountFigures(ctx, p)
	if err != nil {
		return nil, err
	}
	openJobs, err := s.machineLogbook.AccountOpenJobs(ctx, p)
	if err != nil {
		return nil, err
	}
	openOrders, err := s.orders.AccountOpenOrders(ctx, p)
	if err != nil {
		return nil, err
	}
	var loginEmail *string
	if account.LoginEmail != "" {
		loginEmail = &account.LoginEmail
	}
	return openapi.GetWebsiteAccountProfile200JSONResponse{
		FirstName: person.FirstName, LastName: person.LastName, Email: optionalNullable(loginEmail),
		MemberSince: openapi_types.Date{Time: person.MemberSince}, Jobs: jobs, MachineSeconds: machineSeconds,
		OpenAmount: websiteOpenAmount(openOrders, openJobs),
	}, nil
}

const websiteAccountJobsPageSize = 20

func (s *Server) ListWebsiteAccountJobs(
	ctx context.Context,
	r openapi.ListWebsiteAccountJobsRequestObject,
) (openapi.ListWebsiteAccountJobsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	limit, offset := websiteAccountJobsPageSize, 0
	if r.Params.Limit != nil {
		limit = *r.Params.Limit
	}
	if r.Params.Offset != nil {
		offset = *r.Params.Offset
	}
	jobs, total, err := s.machineLogbook.AccountJobs(ctx, p, limit, offset)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteAccountJobs200JSONResponse{Items: convertAll(jobs, websiteAccountJobDTO), Total: total}, nil
}

func (s *Server) GetWebsiteAccountJob(
	ctx context.Context,
	r openapi.GetWebsiteAccountJobRequestObject,
) (openapi.GetWebsiteAccountJobResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	job, err := s.machineLogbook.AccountJob(ctx, p, r.JobId)
	if err != nil {
		return nil, err
	}
	order, err := s.orders.AccountOrderOfJob(ctx, p, job.ID)
	if err != nil {
		return nil, err
	}
	result := openapi.GetWebsiteAccountJob200JSONResponse{
		Job: websiteAccountJobDTO(job.AccountJob), ExpectedEndAt: optionalNullable(job.ExpectedEndAt),
		DurationSeconds: job.DurationSeconds,
		Materials: convertAll(job.Materials, func(material machinelogbook.AccountMaterial) openapi.WebsiteAccountMaterial {
			return openapi.WebsiteAccountMaterial{Name: material.Name, Quantity: material.Quantity, Unit: material.Unit}
		}),
		Prints: make([]openapi.PrintPage, 0, len(job.RecordedRuns)),
		Order:  nullable.NewNullNullable[openapi.WebsiteAccountOrder](),
	}
	if order != nil {
		result.Order = nullable.NewNullableWithValue(websiteAccountOrderDTO(*order))
	}
	for _, run := range job.RecordedRuns {
		page, err := s.runRecordings.GetPrintPage(ctx, p, run)
		if apperror.IsCode(err, apperror.NotFound.Code) {
			// The run went to the recycle bin meanwhile.
			continue
		}
		if err != nil {
			return nil, err
		}
		result.Prints = append(result.Prints, printPageDTO(page))
	}
	return result, nil
}

func websiteAccountSignupDTO(signup events.AccountSignup) openapi.WebsiteAccountEventSignup {
	kind := openapi.WebsiteAccountSignupAttendee
	if signup.RequirementID != nil {
		kind = openapi.WebsiteAccountSignupHelper
	}
	return openapi.WebsiteAccountEventSignup{
		Id: signup.ID, Kind: kind,
		Event: openapi.WebsiteAccountSignupEvent{
			PublicId: nullableValue(signup.PublicID),
			Title:    openapi.WebsiteText{De: signup.EventTitle, En: nullableValue(signup.EventTitleEn)},
			Color:    signup.EventColor, Status: openapi.EventStatus(signup.EventStatus),
		},
		EventAttendanceId: optionalNullable(signup.AttendanceID), ShiftId: optionalNullable(signup.ShiftID),
		RequirementId: optionalNullable(signup.RequirementID), Name: optionalWebsiteText(signup.Name, signup.NameEn),
		Position: nullableValue(signup.Position), Location: optionalWebsiteText(signup.Location, signup.LocationEn),
		StartsAt: optionalNullable(signup.StartsAt), EndsAt: optionalNullable(signup.EndsAt), Cancelled: signup.Cancelled, CanCancel: signup.CanCancel,
	}
}

func (s *Server) ListWebsiteAccountEventSignups(
	ctx context.Context,
	_ openapi.ListWebsiteAccountEventSignupsRequestObject,
) (openapi.ListWebsiteAccountEventSignupsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	upcoming, past, err := s.events.AccountSignups(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListWebsiteAccountEventSignups200JSONResponse{
		Upcoming: convertAll(upcoming, websiteAccountSignupDTO), Past: convertAll(past, websiteAccountSignupDTO),
	}, nil
}

func (s *Server) CreateWebsiteAccountEventRegistration(
	ctx context.Context,
	r openapi.CreateWebsiteAccountEventRegistrationRequestObject,
) (openapi.CreateWebsiteAccountEventRegistrationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	signup, err := s.events.AccountRegister(ctx, p, r.PublicId, r.EventAttendanceId, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteAccountEventRegistration201JSONResponse(websiteAccountSignupDTO(signup)), nil
}

func (s *Server) CreateWebsiteAccountEventSignup(
	ctx context.Context,
	r openapi.CreateWebsiteAccountEventSignupRequestObject,
) (openapi.CreateWebsiteAccountEventSignupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	signup, err := s.events.AccountJoin(
		ctx, p, r.PublicId, r.Body.ShiftId, r.Body.RequirementId, requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreateWebsiteAccountEventSignup201JSONResponse(websiteAccountSignupDTO(signup)), nil
}

func (s *Server) CancelWebsiteAccountEventSignup(
	ctx context.Context,
	r openapi.CancelWebsiteAccountEventSignupRequestObject,
) (openapi.CancelWebsiteAccountEventSignupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.events.AccountCancel(ctx, p, r.SignupId, requestIDPointer(ctx)); err != nil {
		return nil, err
	}
	return openapi.CancelWebsiteAccountEventSignup204Response{}, nil
}
