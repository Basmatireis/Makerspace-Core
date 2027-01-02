package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// EmailCodeTTL is how long an emailed sign-in code stays valid.
	EmailCodeTTL = 10 * time.Minute
	// emailCodeMaxAttempts wrong entries end a code; the column check caps the counter at the same value.
	emailCodeMaxAttempts = 5
	// EmailCodeFailureBudget wrong codes of one account within EmailCodeFailureWindow, across all its codes, stop
	// the method for that account until the oldest of them leaves the window: a new code resets the per-code
	// attempts, so without this budget an attacker could keep requesting codes and guessing.
	EmailCodeFailureBudget = 10
	EmailCodeFailureWindow = 24 * time.Hour
	// emailCodeRequestsPerAddress and emailCodeRequestsPerSource bound the mails one address receives and one client
	// triggers within the challenge rate window.
	emailCodeRequestsPerAddress = 5
	emailCodeRequestsPerSource  = 20
	// emailCodeRequestsPerKiosk bounds the code requests of one kiosk. Every visitor at a kiosk requests from the same
	// tablet, so the per-client budget of twenty would silently block everyone on a busy open day; the kiosk is
	// keyed by its managed device instead and gets a bound that only runaway automation reaches. The per-address
	// limit still applies to every request.
	emailCodeRequestsPerKiosk = 200
	// emailCodeIssueTimeout bounds issuing and delivering a code, which runs after the request was answered.
	emailCodeIssueTimeout = time.Minute
)

// RequestEmailCode mails a code and a link for the web login (POST /auth/email-code). The device names the browser
// that asks, which signs in with the returned request once the link was confirmed; every address gets one.
func (s *Service) RequestEmailCode(
	ctx context.Context,
	email, sourceKey string,
	device *string,
	requestID *uuid.UUID,
) (SignInRequest, error) {
	request, digest, err := newSignInRequest(EmailCodeTTL)
	if err != nil {
		return SignInRequest{}, err
	}
	return request, s.requestEmailCode(
		ctx, ChallengeEmailLogin, email,
		emailCodeSourceLimit{action: "email_code_request_source", key: sourceKey, maximum: emailCodeRequestsPerSource},
		emailCodeOptions{request: digest, device: device}, requestID,
	)
}

// UnknownAddress handles, after the request was answered, an address that is no active login email. It runs within
// the same request budgets as the code it replaces.
type UnknownAddress func(ctx context.Context, display, normalized string) error

// CheckInCodeRequest is the kiosk side of a check-in code request.
type CheckInCodeRequest struct {
	DeviceID uuid.UUID
	// Preflight, when not nil, runs right after the kiosk's budget was taken and before the address's: its error is
	// the answer. It is meant for checks that do not depend on an account, such as whether mail can be delivered.
	Preflight func(context.Context) error
	// Unknown, when not nil, handles an address that is no active login email.
	Unknown UnknownAddress
}

// RequestCheckInEmailCode mails a code for checking in or out at a kiosk; it does not work for the web login. Every
// enabled account with a login email gets it, also one that does not sign in with emailed codes. The source limit is
// shared by all visitors of the kiosk (its managed device) and higher than the web limit; a kiosk over its budget is
// answered like any other request and nothing else runs, not even the preflight.
func (s *Service) RequestCheckInEmailCode(
	ctx context.Context,
	email string,
	request CheckInCodeRequest,
	requestID *uuid.UUID,
) error {
	return s.requestEmailCode(
		ctx, ChallengeEmailCheckIn, email,
		emailCodeSourceLimit{
			action: "email_code_request_kiosk", key: request.DeviceID.String(), maximum: emailCodeRequestsPerKiosk,
		},
		emailCodeOptions{preflight: request.Preflight, unknown: request.Unknown}, requestID,
	)
}

// emailCodeSourceLimit is the budget of whoever triggers the requests: a client address for the web login, a kiosk
// device for check-in.
type emailCodeSourceLimit struct {
	action  string
	key     string
	maximum int32
}

// emailCodeOptions are what the kinds of emailed secrets do differently.
type emailCodeOptions struct {
	// preflight and unknown are those of a CheckInCodeRequest.
	preflight func(context.Context) error
	unknown   UnknownAddress
	// websiteAddress is where a ChallengeWebsiteLink leads, websiteLanguage the language of its mail.
	websiteAddress  string
	websiteLanguage notifications.Language
	// request is the digest of the secret of the browser that asked for a sign-in link, device its name.
	request []byte
	device  *string
}

// requestEmailCode answers nil for every well-formed request: whether the address belongs to an enabled account that
// may receive the code is decided, and the code issued and mailed, only after the answer, so neither the answer nor
// its timing tells whether the address has an account.
func (s *Service) requestEmailCode(
	ctx context.Context,
	kind ChallengeKind,
	email string,
	source emailCodeSourceLimit,
	options emailCodeOptions,
	requestID *uuid.UUID,
) error {
	display, normalized, normalizeErr := security.NormalizeEmail(email)
	if normalizeErr != nil {
		return nil //nolint:nilerr // a malformed address gets the same accepted answer as any other
	}
	sourceAllowed, err := s.consumeChallengeLimit(ctx, source.action, source.key, source.maximum)
	if err != nil {
		return err
	}
	if options.preflight != nil {
		if !sourceAllowed {
			return nil
		}
		if err := options.preflight(ctx); err != nil {
			return err
		}
	}
	addressAllowed, err := s.consumeChallengeLimit(
		ctx, "email_code_request_identifier", normalized, emailCodeRequestsPerAddress,
	)
	if err != nil {
		return err
	}
	if sourceAllowed && addressAllowed {
		s.issueEmailCodeLater(ctx, kind, display, normalized, options, requestID)
	}
	return nil
}

// issueEmailCodeLater issues and mails the code after the answer.
func (s *Service) issueEmailCodeLater(
	ctx context.Context,
	kind ChallengeKind,
	display, normalized string,
	options emailCodeOptions,
	requestID *uuid.UUID,
) {
	if s.notifier == nil {
		return
	}
	go func() {
		issueCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), emailCodeIssueTimeout)
		defer cancel()
		if err := s.issueEmailCode(issueCtx, kind, display, normalized, options, requestID); err != nil {
			attrs := []any{"kind", string(kind), "error", err}
			if requestID != nil {
				attrs = append(attrs, "request_id", requestID.String())
			}
			slog.ErrorContext(issueCtx, "issue emailed sign-in code", attrs...)
		}
	}()
}

// issueEmailCode creates the code and its audit event in one transaction and mails it, for an enabled account whose
// login email may receive codes of this kind and whose failure budget is not used up. An address that is no active
// login email goes to unknown, if given. Anything else issues nothing.
func (s *Service) issueEmailCode(
	ctx context.Context,
	kind ChallengeKind,
	display, normalized string,
	options emailCodeOptions,
	requestID *uuid.UUID,
) error {
	target, err := authdb.New(s.pool).FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		if options.unknown != nil {
			return options.unknown(ctx, display, normalized)
		}
		return nil
	}
	if err != nil {
		return err
	}
	if !emailCodeUsable(target, kind) {
		return nil
	}
	ttl := EmailCodeTTL
	code, err := security.NewNumericCode()
	if kind == ChallengeWebsiteLink {
		ttl = WebsiteLinkTTL
		code, _, err = security.NewOpaqueToken()
	}
	if err != nil {
		return err
	}
	expiresAt := time.Now().UTC().Add(ttl)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	if err := lockPasswordChallengeTarget(
		ctx,
		queries,
		target.AccountID,
		target.AuthIdentityID,
		normalized,
		false, // requireEnabled
	); err != nil {
		if apperror.IsCode(err, "challenge_invalid") {
			return nil
		}
		return err
	}
	// Re-read under the Account lock: the method may have been switched off meanwhile.
	current, err := queries.FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if !emailCodeUsable(current, kind) {
		return nil
	}
	// The budget is for guessing short codes; the token of a link cannot be guessed.
	if kind != ChallengeWebsiteLink {
		if exhausted, err := emailCodeBudgetExhausted(ctx, queries, current.AccountID); err != nil || exhausted {
			return err
		}
	}
	challenge, err := queries.UpsertAuthChallenge(ctx, authdb.UpsertAuthChallengeParams{
		ID: ids.New(), Kind: string(kind), AccountID: current.AccountID,
		AuthIdentityID: &current.AuthIdentityID, CodeDigest: s.challengeDigest(kind, current.AccountID, code),
		DeliveryAddress: current.DeliveryAddress, ExpiresAt: expiresAt,
		RequestDigest: options.request, RequestDevice: options.device,
	})
	if err != nil {
		return err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		Action: "auth.email_code_requested", ResourceType: "account", ResourceID: &current.AccountID,
		RequestID: requestID, ChangedFields: []string{string(kind)},
	}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	send := func(ctx context.Context, to, code string, expiresAt time.Time) error {
		return s.notifier.SendEmailLoginCode(ctx, to, code, options.device, expiresAt)
	}
	switch kind {
	case ChallengeWebsiteLink:
		code = options.websiteAddress + websiteSignInPath + challenge.ID.String() + "." + code
		send = func(ctx context.Context, to, link string, expiresAt time.Time) error {
			return s.notifier.SendWebsiteSignInLink(ctx, to, link, options.websiteLanguage, options.device, expiresAt)
		}
	case ChallengeEmailCheckIn:
		// A kiosk code also reaches members who do not sign in with emailed codes, so its mail speaks of the kiosk only.
		send = s.notifier.SendKioskEmailCode
	}
	deliveryErr := send(ctx, *current.DeliveryAddress, code, expiresAt)
	s.recordChallengeDelivery(ctx, challenge.ID, requestID, deliveryErr)
	return nil
}

// AdminEmailCodeResult is the outcome of an administrator mailing a sign-in code.
type AdminEmailCodeResult struct {
	Delivery DeliveryStatus
	Address  string
}

// SendEmailCodeAsAdmin mails a web sign-in code to an account on an administrator's behalf. Unlike a visitor's request
// it answers explicitly: the administrator may know the account exists. Only a master may act on a master account. The
// request counts against the per-address budget of the public request, and the code and its audit event commit in one
// transaction before the mail is sent.
func (s *Service) SendEmailCodeAsAdmin(
	ctx context.Context,
	principal authorization.Principal,
	accountID uuid.UUID,
	requestID *uuid.UUID,
) (AdminEmailCodeResult, error) {
	if !principal.Has(authorization.AccountsEmailCodeManageAll) {
		return AdminEmailCodeResult{}, apperror.PermissionDenied
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return AdminEmailCodeResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	if _, err := queries.GetAccountForAuthentication(ctx, accountID); errors.Is(err, pgx.ErrNoRows) {
		return AdminEmailCodeResult{}, apperror.NotFound
	} else if err != nil {
		return AdminEmailCodeResult{}, err
	}
	if !principal.Master {
		isMaster, err := queries.IsAccountMaster(ctx, accountID)
		if err != nil {
			return AdminEmailCodeResult{}, err
		}
		if isMaster {
			return AdminEmailCodeResult{}, apperror.PermissionDenied
		}
	}
	target, err := queries.GetEmailCodeTargetForAccount(ctx, accountID)
	if errors.Is(err, pgx.ErrNoRows) {
		return AdminEmailCodeResult{}, LoginEmailRequired()
	}
	if err != nil {
		return AdminEmailCodeResult{}, err
	}
	if !target.EmailCodeEnabled {
		return AdminEmailCodeResult{}, apperror.Conflicting(
			"email_code_not_enabled", "The account does not sign in with an emailed code",
		)
	}
	unavailable := apperror.Conflicting(
		"email_code_unavailable",
		"The account cannot receive sign-in codes now: it is disabled, must reset its password or has used up its codes",
	)
	if target.ResetRequired || target.DeliveryAddress == nil || target.IdentifierNormalized == nil ||
		authorization.AccountStatus(target.Status) != authorization.AccountEnabled {
		return AdminEmailCodeResult{}, unavailable
	}
	if exhausted, err := emailCodeBudgetExhausted(ctx, queries, accountID); err != nil {
		return AdminEmailCodeResult{}, err
	} else if exhausted {
		return AdminEmailCodeResult{}, unavailable
	}
	allowed, err := s.consumeChallengeLimit(
		ctx, "email_code_request_identifier", *target.IdentifierNormalized, emailCodeRequestsPerAddress,
	)
	if err != nil {
		return AdminEmailCodeResult{}, err
	}
	if !allowed {
		return AdminEmailCodeResult{}, apperror.RateLimited(
			"email_code_rate_limited", "Too many sign-in codes were requested for this address; try again later",
			challengeRateWindow,
		)
	}
	code, err := security.NewNumericCode()
	if err != nil {
		return AdminEmailCodeResult{}, err
	}
	expiresAt := time.Now().UTC().Add(EmailCodeTTL)
	challenge, err := queries.UpsertAuthChallenge(ctx, authdb.UpsertAuthChallengeParams{
		ID: ids.New(), Kind: string(ChallengeEmailLogin), AccountID: accountID,
		AuthIdentityID: &target.AuthIdentityID, CodeDigest: s.challengeDigest(ChallengeEmailLogin, accountID, code),
		DeliveryAddress: target.DeliveryAddress, ExpiresAt: expiresAt,
	})
	if err != nil {
		return AdminEmailCodeResult{}, err
	}
	actor := principal.AccountID
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor, Action: "auth.email_code_sent_by_admin", ResourceType: "account", ResourceID: &accountID,
		RequestID: requestID, ChangedFields: []string{string(ChallengeEmailLogin)},
	}); err != nil {
		return AdminEmailCodeResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return AdminEmailCodeResult{}, err
	}
	result := AdminEmailCodeResult{Delivery: DeliverySent, Address: *target.DeliveryAddress}
	deliveryErr := errors.New("mail delivery is not configured")
	if s.notifier != nil {
		deliveryErr = s.notifier.SendEmailLoginCode(ctx, *target.DeliveryAddress, code, nil, expiresAt)
	}
	s.recordChallengeDelivery(ctx, challenge.ID, requestID, deliveryErr)
	if deliveryErr != nil {
		result.Delivery = DeliveryFailed
	}
	return result, nil
}

// emailCodeUsable is whether the identity may receive and use emailed codes of this kind right now. The web login
// needs the method switched on; a kiosk check-in code goes to every enabled account's login email, since it only
// proves presence at the kiosk and never yields a session.
func emailCodeUsable(target authdb.FindEmailCodeTargetRow, kind ChallengeKind) bool {
	if kind == ChallengeEmailLogin && !target.EmailCodeEnabled {
		return false
	}
	return !target.ResetRequired && target.DeliveryAddress != nil &&
		authorization.AccountStatus(target.Status) == authorization.AccountEnabled
}

func emailCodeBudgetExhausted(ctx context.Context, queries *authdb.Queries, accountID uuid.UUID) (bool, error) {
	failures, err := queries.CountEmailCodeFailures(ctx, authdb.CountEmailCodeFailuresParams{
		AccountID: accountID, Since: time.Now().UTC().Add(-EmailCodeFailureWindow),
	})
	return failures >= EmailCodeFailureBudget, err
}

// emailCodeProof is a correct, unused code found under the Account lock.
type emailCodeProof struct {
	target    authdb.FindEmailCodeTargetRow
	challenge authdb.AuthChallenge
}

// checkEmailCode takes the Account lock and the account's code of the given kind inside tx and compares the code.
// Every reason the code cannot be used answers invalid credentials, including a used-up failure budget. A wrong code
// of a still-active challenge counts against the code and the account's budget and is committed here, so the
// caller's transaction is finished in that case.
func (s *Service) checkEmailCode(
	ctx context.Context,
	tx pgx.Tx,
	kind ChallengeKind,
	normalized, code string,
	requestID *uuid.UUID,
) (emailCodeProof, error) {
	queries := authdb.New(tx)
	candidate, err := queries.FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	if err != nil {
		return emailCodeProof{}, err
	}
	if _, err := queries.GetAccountForAuthentication(ctx, candidate.AccountID); errors.Is(err, pgx.ErrNoRows) {
		return emailCodeProof{}, apperror.InvalidCredentials
	} else if err != nil {
		return emailCodeProof{}, err
	}
	// Re-read the identity under the Account lock; credential changes take the same lock first.
	target, err := queries.FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	if err != nil {
		return emailCodeProof{}, err
	}
	if target.AuthIdentityID != candidate.AuthIdentityID || !emailCodeUsable(target, kind) {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	if exhausted, err := emailCodeBudgetExhausted(ctx, queries, target.AccountID); err != nil {
		return emailCodeProof{}, err
	} else if exhausted {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	challenge, err := queries.GetActiveAuthChallengeForUpdate(ctx, authdb.GetActiveAuthChallengeForUpdateParams{
		AccountID: target.AccountID, Kind: string(kind),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	if err != nil {
		return emailCodeProof{}, err
	}
	if !security.IsNumericCode(code) || !s.challengeValid(challenge, code) {
		if challenge.UsedAt.Valid || challenge.CancelledAt.Valid || challenge.AttemptCount >= emailCodeMaxAttempts ||
			!challenge.ExpiresAt.After(time.Now().UTC()) {
			return emailCodeProof{}, apperror.InvalidCredentials
		}
		if err := recordEmailCodeFailure(ctx, tx, challenge, requestID); err != nil {
			return emailCodeProof{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return emailCodeProof{}, err
		}
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	if challenge.AuthIdentityID == nil || *challenge.AuthIdentityID != target.AuthIdentityID {
		return emailCodeProof{}, apperror.InvalidCredentials
	}
	return emailCodeProof{target: target, challenge: challenge}, nil
}

// recordEmailCodeFailure counts a wrong code against the code and the account's rolling budget. The wrong code that
// uses up the budget is audited, without the address or the code.
func recordEmailCodeFailure(
	ctx context.Context,
	tx pgx.Tx,
	challenge authdb.AuthChallenge,
	requestID *uuid.UUID,
) error {
	if err := authdb.New(tx).IncrementAuthChallengeFailure(ctx, challenge.ID); err != nil {
		return err
	}
	return recordAccountCodeFailure(ctx, tx, challenge.AccountID, requestID)
}

func recordAccountCodeFailure(ctx context.Context, tx pgx.Tx, accountID uuid.UUID, requestID *uuid.UUID) error {
	queries := authdb.New(tx)
	if err := queries.RecordEmailCodeFailure(ctx, authdb.RecordEmailCodeFailureParams{
		ID: ids.New(), AccountID: accountID,
	}); err != nil {
		return err
	}
	failures, err := queries.CountEmailCodeFailures(ctx, authdb.CountEmailCodeFailuresParams{
		AccountID: accountID, Since: time.Now().UTC().Add(-EmailCodeFailureWindow),
	})
	if err != nil || failures != EmailCodeFailureBudget {
		return err
	}
	return audit.Write(ctx, tx, audit.Event{
		Action: "auth.email_code_blocked", ResourceType: "account", ResourceID: &accountID,
		RequestID: requestID,
	})
}

// LoginWithEmailCode signs in with an emailed code. Like a password login it yields a normal session, a pending login
// for an account with a second factor, or a session confined to second-factor setup. The code is used up by the
// sign-in.
func (s *Service) LoginWithEmailCode(
	ctx context.Context,
	email, code, sourceKey string,
	requestID *uuid.UUID,
) (LoginResult, error) {
	return s.LoginWithEmailCodeForPurpose(ctx, email, code, sourceKey, "", requestID)
}

// LoginWithEmailCodeForPurpose is LoginWithEmailCode for a sign-in with a purpose: an account without web.sign_in
// that would be refused gets a session restricted to that purpose instead (through its second factor first, when it
// has one). An account with web.sign_in ignores the purpose. The sign-in is audited with the restriction.
func (s *Service) LoginWithEmailCodeForPurpose(
	ctx context.Context,
	email, code, sourceKey string,
	purpose SessionRestriction,
	requestID *uuid.UUID,
) (LoginResult, error) {
	if err := checkEmailLoginPurpose(purpose); err != nil {
		return LoginResult{}, err
	}
	var result LoginResult
	err := s.withEmailCode(ctx, email, code, sourceKey, requestID, func(tx pgx.Tx, challenge authdb.AuthChallenge) error {
		var err error
		result, err = s.loginWithEmail(ctx, tx, challenge, purpose, requestID)
		return err
	})
	return result, err
}

// withEmailCode checks a code of the web login within the attempts of the client and hands it to use, which commits.
func (s *Service) withEmailCode(
	ctx context.Context,
	email, code, sourceKey string,
	requestID *uuid.UUID,
	use func(pgx.Tx, authdb.AuthChallenge) error,
) error {
	_, normalized, normalizeErr := security.NormalizeEmail(email)
	limitKey, allowed := s.limits.take("email_code", sourceKey, normalized, time.Now())
	if !allowed {
		return loginRateLimited(loginLimitWindow)
	}
	if normalizeErr != nil {
		return apperror.InvalidCredentials
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	proof, err := s.checkEmailCode(ctx, tx, ChallengeEmailLogin, normalized, code, requestID)
	if err != nil {
		return err
	}
	if err := use(tx, proof.challenge); err != nil {
		return err
	}
	s.limits.succeeded(limitKey)
	return nil
}

// ReadEmailLoginLink tells who asked for the mail, without using it up. The link in the mail holds the address and the
// code. requestToken is what the browser that opened it keeps from its own request, if anything.
func (s *Service) ReadEmailLoginLink(
	ctx context.Context,
	email, code, sourceKey string,
	requestToken *string,
	requestID *uuid.UUID,
) (SignInLink, error) {
	var link SignInLink
	err := s.withEmailCode(ctx, email, code, sourceKey, requestID, func(_ pgx.Tx, challenge authdb.AuthChallenge) error {
		link = signInLinkOf(challenge, requestToken)
		return nil
	})
	return link, err
}

// ApproveEmailLogin lets the browser that asked for the mail sign in. Only the press of a person may lead here.
func (s *Service) ApproveEmailLogin(ctx context.Context, email, code, sourceKey string, requestID *uuid.UUID) error {
	return s.withEmailCode(ctx, email, code, sourceKey, requestID, func(tx pgx.Tx, challenge authdb.AuthChallenge) error {
		if challenge.RequestDigest == nil {
			return apperror.InvalidCredentials
		}
		return approveSignInLink(ctx, tx, challenge, "auth.email_code_login_approved", requestID)
	})
}

// FinishEmailLogin signs in the browser that asked once its link was confirmed, like LoginWithEmailCodeForPurpose.
// Until then, and for an address without an account, it answers invalid credentials.
func (s *Service) FinishEmailLogin(
	ctx context.Context,
	requestToken string,
	purpose SessionRestriction,
	requestID *uuid.UUID,
) (LoginResult, error) {
	if err := checkEmailLoginPurpose(purpose); err != nil {
		return LoginResult{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return LoginResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	challenge, err := lockApprovedLink(ctx, authdb.New(tx), ChallengeEmailLogin, requestToken)
	if err != nil {
		return LoginResult{}, err
	}
	return s.loginWithEmail(ctx, tx, challenge, purpose, requestID)
}

func checkEmailLoginPurpose(purpose SessionRestriction) error {
	if purpose != "" && purpose != RestrictionNotificationSettings {
		return apperror.InvalidField("purpose: must be notification_settings")
	}
	return nil
}

// loginWithEmail uses up the proven challenge, which is locked with its Account, and commits.
func (s *Service) loginWithEmail(
	ctx context.Context,
	tx pgx.Tx,
	challenge authdb.AuthChallenge,
	purpose SessionRestriction,
	requestID *uuid.UUID,
) (LoginResult, error) {
	accountID, identityID := challenge.AccountID, *challenge.AuthIdentityID
	restriction, err := sessionRestrictionFor(ctx, tx, accountID, purpose)
	if err != nil {
		return LoginResult{}, err
	}
	queries := authdb.New(tx)
	if consumed, err := queries.ConsumeEmailCodeChallenge(ctx, challenge.ID); err != nil {
		return LoginResult{}, err
	} else if consumed != 1 {
		return LoginResult{}, apperror.InvalidCredentials
	}
	state, err := queries.GetAccountSecondFactorState(ctx, accountID)
	if err != nil {
		return LoginResult{}, err
	}
	if state.TotpEnrolled || state.PasskeyCount > 0 {
		pending, err := s.createPendingLogin(ctx, queries, accountID, identityID, MethodEmailCode, state, restriction)
		if err != nil {
			return LoginResult{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return LoginResult{}, err
		}
		return LoginResult{Pending: &pending}, nil
	}
	// An emailed code proves control of the mailbox, which already allows a password reset: normal assurance.
	session, err := s.createSession(
		ctx, queries, accountID, identityID, MethodEmailCode, authorization.AssuranceNormal, state.Required,
		restriction,
	)
	if err != nil {
		return LoginResult{}, err
	}
	if err := queries.MarkAuthenticationSucceeded(ctx, authdb.MarkAuthenticationSucceededParams{
		AuthIdentityID: identityID, AccountID: accountID,
	}); err != nil {
		return LoginResult{}, err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &accountID, Action: "auth.email_code_login_succeeded", ResourceType: "account",
		ResourceID: &accountID, RequestID: requestID, Metadata: restrictionMetadata(restriction),
	}); err != nil {
		return LoginResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return LoginResult{}, err
	}
	return LoginResult{Session: &session}, nil
}

// VerifyEmailCodeForAttendance checks an emailed code for a kiosk check-in or check-out without using it up: the
// kiosk repeats the request with the same code after showing the Lab Rules. ConsumeVerifiedTx uses it up inside the
// attendance transaction.
func (s *Service) VerifyEmailCodeForAttendance(
	ctx context.Context,
	email, code, sourceKey string,
) (VerifiedIdentity, error) {
	_, normalized, normalizeErr := security.NormalizeEmail(email)
	limitKey, allowed := s.limits.take("attendance_email_code", sourceKey, normalized, time.Now())
	if !allowed {
		return VerifiedIdentity{}, loginRateLimited(loginLimitWindow)
	}
	if normalizeErr != nil {
		return VerifiedIdentity{}, apperror.InvalidCredentials
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return VerifiedIdentity{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	proof, err := s.checkEmailCode(ctx, tx, ChallengeEmailCheckIn, normalized, code, nil)
	if err != nil {
		return VerifiedIdentity{}, err
	}
	s.limits.succeeded(limitKey)
	challengeID := proof.challenge.ID
	return VerifiedIdentity{
		AccountID:        proof.target.AccountID,
		PersonID:         proof.target.PersonID,
		Method:           string(MethodEmailCode),
		Assurance:        authorization.AssuranceNormal,
		emailChallengeID: &challengeID,
	}, nil
}

// ConsumeVerifiedTx uses up the one-time proof behind a verified identity inside the caller's transaction, so the
// proof is spent exactly when the attendance change commits. Identities verified by a password or PIN carry no
// one-time proof.
func (s *Service) ConsumeVerifiedTx(ctx context.Context, tx pgx.Tx, verified VerifiedIdentity) error {
	if verified.emailChallengeID == nil {
		return nil
	}
	consumed, err := authdb.New(tx).ConsumeEmailCodeChallenge(ctx, *verified.emailChallengeID)
	if err != nil {
		return err
	}
	if consumed != 1 {
		return apperror.InvalidCredentials
	}
	return nil
}

// SetOwnEmailCode switches sign-in with an emailed code on or off for the signed-in account. Like changing the own
// PIN it needs a fresh normal sign-in. Switching it off deletes outstanding codes and ends the account's other
// sessions.
func (s *Service) SetOwnEmailCode(
	ctx context.Context,
	principal authorization.Principal,
	enabled bool,
	requestID *uuid.UUID,
) error {
	if !principal.Has(authorization.AccountsEmailCodeManageSelf) {
		return apperror.PermissionDenied
	}
	if !principal.HasFreshAssurance(authorization.AssuranceNormal, freshMethodAuthentication, time.Now()) {
		return apperror.New(
			http.StatusForbidden,
			"fresh_authentication_required",
			"Fresh normal authentication is required",
		)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	if _, err := queries.GetAccountForAuthentication(ctx, principal.AccountID); err != nil {
		return err
	}
	identity, err := queries.GetPasswordIdentityTargetForAccount(ctx, principal.AccountID)
	if errors.Is(err, pgx.ErrNoRows) {
		if !enabled {
			return nil
		}
		return LoginEmailRequired()
	}
	if err != nil {
		return err
	}
	changed, err := queries.SetEmailCodeEnabled(ctx, authdb.SetEmailCodeEnabledParams{
		ID: identity.AuthIdentityID, Enabled: enabled,
	})
	if err != nil {
		return err
	}
	if changed == 0 {
		return nil
	}
	action := "account.email_code_enabled"
	if !enabled {
		action = "account.email_code_disabled"
		if err := queries.DeleteEmailLoginChallengesForAccount(ctx, principal.AccountID); err != nil {
			return err
		}
		if err := queries.RevokeOtherSessionsForAccount(ctx, authdb.RevokeOtherSessionsForAccountParams{
			Reason: optional.Of("email_code_disabled"), AccountID: principal.AccountID,
			CurrentSessionID: principal.SessionID,
		}); err != nil {
			return err
		}
	}
	if err := queries.BumpAccountVersionAfterCredentialChange(ctx, principal.AccountID); err != nil {
		return err
	}
	actor := principal.AccountID
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &actor, Action: action, ResourceType: "account", ResourceID: &actor,
		RequestID: requestID, ChangedFields: []string{"emailCodeMethod"},
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// LoginEmailRequired answers switching on the emailed code for an account without a login email.
func LoginEmailRequired() error {
	return apperror.New(
		http.StatusUnprocessableEntity,
		"login_email_required",
		"The account needs a login email before it can sign in with an emailed code",
	)
}
