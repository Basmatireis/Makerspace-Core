package auth

import (
	"context"
	"crypto/hmac"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// WebsiteLinkTTL is how long an emailed link to sign in on the website stays valid.
	WebsiteLinkTTL = 15 * time.Minute
	// WebsiteSessionIdle and WebsiteSessionLifetime bound a visitor's session on the website. They do not follow the
	// session policies of the app: the session has no permissions and reaches only the visitor's own things.
	WebsiteSessionIdle     = 14 * 24 * time.Hour
	WebsiteSessionLifetime = 60 * 24 * time.Hour
	// websiteSessionTouchInterval is how often use prolongs a session, so that not every request writes.
	websiteSessionTouchInterval = time.Hour
	// websiteLinkRequestsMaximum bounds the link requests of the website's server, which asks for all its visitors, per
	// rate window. The limit per email address applies as well.
	websiteLinkRequestsMaximum = 500
	// websiteSignInPath is the page of the website that signs in with the token in the fragment. A fragment is not sent
	// to servers, so the token stays out of access logs.
	websiteSignInPath = "/account/sign-in#token="
)

// RequestWebsiteLink mails a link to sign in on the website at the given registered address. It answers alike for
// every address, like RequestEmailCode; every enabled account with a login email can sign in this way. The device
// names the browser that asks, for the mail and the page that confirms.
//
// The link always leads to the registered website, never to a copy. Because confirming it signs in the browser that
// asked, a copy that asks in the background could still win over somebody who confirms: the convenience was chosen
// over closing that gap, so the mail and the page name the device and nothing is confirmed without a press.
func (s *Service) RequestWebsiteLink(
	ctx context.Context,
	email, websiteAddress string,
	language notifications.Language,
	device *string,
	requestID *uuid.UUID,
) (SignInRequest, error) {
	request, digest, err := newSignInRequest(WebsiteLinkTTL)
	if err != nil {
		return SignInRequest{}, err
	}
	display, normalized, normalizeErr := security.NormalizeEmail(email)
	if normalizeErr != nil {
		return request, nil //nolint:nilerr // a malformed address gets the same accepted answer as any other
	}
	// The limit per address comes first, so that repeating one address cannot use up the budget all visitors share.
	allowed, err := s.consumeChallengeLimit(
		ctx, "email_code_request_identifier", normalized, emailCodeRequestsPerAddress,
	)
	if err != nil || !allowed {
		return request, err
	}
	allowed, err = s.consumeChallengeLimit(ctx, "website_link_request", "website", websiteLinkRequestsMaximum)
	if err != nil {
		return request, err
	}
	if !allowed {
		slog.WarnContext(ctx, "the website asked for too many sign-in links; no more are mailed for now")
		return request, nil
	}
	s.issueEmailCodeLater(
		ctx, ChallengeWebsiteLink, display, normalized,
		emailCodeOptions{
			websiteAddress: websiteAddress, websiteLanguage: language, request: digest, device: device,
		}, requestID,
	)
	return request, nil
}

// checkWebsiteLink is lockSignInLink for the token of an emailed link.
func (s *Service) checkWebsiteLink(
	ctx context.Context,
	queries *authdb.Queries,
	token string,
) (authdb.AuthChallenge, error) {
	rawID, secret, found := strings.Cut(token, ".")
	challengeID, err := uuid.Parse(rawID)
	if !found || err != nil {
		return authdb.AuthChallenge{}, apperror.InvalidCredentials
	}
	challenge, err := lockSignInLink(ctx, queries, ChallengeWebsiteLink, challengeID)
	if err != nil {
		return authdb.AuthChallenge{}, err
	}
	if !hmac.Equal(s.challengeDigest(ChallengeWebsiteLink, challenge.AccountID, secret), challenge.CodeDigest) {
		return authdb.AuthChallenge{}, apperror.InvalidCredentials
	}
	return challenge, nil
}

// ReadWebsiteLink tells about a link that can still be used, without using it up. requestToken is what the browser that
// opened it keeps from its own request, if anything.
func (s *Service) ReadWebsiteLink(ctx context.Context, token string, requestToken *string) (SignInLink, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return SignInLink{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	challenge, err := s.checkWebsiteLink(ctx, authdb.New(tx), token)
	if err != nil {
		return SignInLink{}, err
	}
	return signInLinkOf(challenge, requestToken), nil
}

// ApproveWebsiteLink lets the browser that asked for the link sign in. Approving again changes nothing.
func (s *Service) ApproveWebsiteLink(ctx context.Context, token string, requestID *uuid.UUID) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	challenge, err := s.checkWebsiteLink(ctx, queries, token)
	if err != nil {
		return err
	}
	return approveSignInLink(ctx, tx, challenge, "auth.website_login_approved", requestID)
}

// LoginWithWebsiteLink uses up the token of an emailed link and signs in the browser that opened it.
func (s *Service) LoginWithWebsiteLink(ctx context.Context, token string, requestID *uuid.UUID) (Session, error) {
	return s.loginToWebsite(ctx, func(queries *authdb.Queries) (authdb.AuthChallenge, error) {
		return s.checkWebsiteLink(ctx, queries, token)
	}, requestID)
}

// LoginWithWebsiteRequest signs in the browser that asked for a link once the link was approved. Until then, and when
// the address has no account, it answers invalid credentials.
func (s *Service) LoginWithWebsiteRequest(
	ctx context.Context,
	requestToken string,
	requestID *uuid.UUID,
) (Session, error) {
	return s.loginToWebsite(ctx, func(queries *authdb.Queries) (authdb.AuthChallenge, error) {
		return lockApprovedLink(ctx, queries, ChallengeWebsiteLink, requestToken)
	}, requestID)
}

// loginToWebsite uses up the link and creates a session restricted to the website. A second factor is not asked for:
// the session carries no permission of the account, only access to the visitor's own things.
func (s *Service) loginToWebsite(
	ctx context.Context,
	proof func(*authdb.Queries) (authdb.AuthChallenge, error),
	requestID *uuid.UUID,
) (Session, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Session{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	challenge, err := proof(queries)
	if err != nil {
		return Session{}, err
	}
	if consumed, err := queries.ConsumeEmailCodeChallenge(ctx, challenge.ID); err != nil {
		return Session{}, err
	} else if consumed != 1 {
		return Session{}, apperror.InvalidCredentials
	}
	session, err := s.createWebsiteSession(ctx, tx, challenge.AccountID, *challenge.AuthIdentityID, requestID)
	if err != nil {
		return Session{}, err
	}
	return session, tx.Commit(ctx)
}

// createWebsiteSession signs the account, whose lock tx holds, in on the website.
func (s *Service) createWebsiteSession(
	ctx context.Context,
	tx pgx.Tx,
	accountID, identityID uuid.UUID,
	requestID *uuid.UUID,
) (Session, error) {
	queries := authdb.New(tx)
	session, err := s.createSession(
		ctx, queries, accountID, identityID, MethodEmailCode, authorization.AssuranceNormal, false, RestrictionWebsite,
	)
	if err != nil {
		return Session{}, err
	}
	if err := queries.MarkAuthenticationSucceeded(ctx, authdb.MarkAuthenticationSucceededParams{
		AuthIdentityID: identityID, AccountID: accountID,
	}); err != nil {
		return Session{}, err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &accountID, Action: "auth.website_login_succeeded", ResourceType: "account",
		ResourceID: &accountID, RequestID: requestID, Metadata: restrictionMetadata(RestrictionWebsite),
	}); err != nil {
		return Session{}, err
	}
	return session, nil
}

// WebsiteLogin is a visitor signed in on the website and their person.
type WebsiteLogin struct {
	Session  Session
	PersonID uuid.UUID
}

// LoginWithConfirmedEmail signs in on the website, inside tx, the account whose login email the caller has just
// confirmed with an emailed code. It returns nil when no account can sign in with the address: there is none, it is
// disabled, must reset its password, or too many wrong codes were entered for it (RecordConfirmationFailure).
func (s *Service) LoginWithConfirmedEmail(
	ctx context.Context,
	tx pgx.Tx,
	normalized string,
	requestID *uuid.UUID,
) (*WebsiteLogin, error) {
	queries := authdb.New(tx)
	candidate, err := queries.FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := queries.GetAccountForAuthentication(ctx, candidate.AccountID); errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	// Re-read under the Account lock, as in every other sign-in.
	target, err := queries.FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if target.AuthIdentityID != candidate.AuthIdentityID || !emailCodeUsable(target, ChallengeWebsiteLink) {
		return nil, nil
	}
	if exhausted, err := emailCodeBudgetExhausted(ctx, queries, target.AccountID); err != nil || exhausted {
		return nil, err
	}
	session, err := s.createWebsiteSession(ctx, tx, target.AccountID, target.AuthIdentityID, requestID)
	if err != nil {
		return nil, err
	}
	return &WebsiteLogin{Session: session, PersonID: target.PersonID}, nil
}

// RecordConfirmationFailure counts, inside tx, a wrong code entered to confirm an address against the budget of the
// account with this login email, if any: such a code can sign in (LoginWithConfirmedEmail).
func (s *Service) RecordConfirmationFailure(
	ctx context.Context,
	tx pgx.Tx,
	normalized string,
	requestID *uuid.UUID,
) error {
	target, err := authdb.New(tx).FindEmailCodeTarget(ctx, normalized)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	// Under the Account lock, so that simultaneous wrong codes are counted one after the other.
	if _, err := authdb.New(tx).GetAccountForAuthentication(ctx, target.AccountID); err != nil {
		return err
	}
	return recordAccountCodeFailure(ctx, tx, target.AccountID, requestID)
}

func invalidWithoutRow(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.InvalidCredentials
	}
	return err
}

// AuthenticateWebsite resolves a visitor's session on the website. The principal has no permissions, whatever the
// account's roles grant. Sessions of the app are refused here, as those of the website are in the app.
func (s *Service) AuthenticateWebsite(ctx context.Context, sessionToken string) (Authenticated, error) {
	authenticated, err := s.authenticate(ctx, sessionToken)
	if err != nil {
		return Authenticated{}, err
	}
	if authenticated.Restriction != RestrictionWebsite {
		return Authenticated{}, apperror.Unauthenticated
	}
	if time.Until(authenticated.IdleExpiresAt) < WebsiteSessionIdle-websiteSessionTouchInterval &&
		authenticated.IdleExpiresAt.Before(authenticated.AbsoluteExpiresAt) {
		if _, err := s.RecordActivity(ctx, authenticated.Principal); err != nil {
			return Authenticated{}, err
		}
	}
	return authenticated, nil
}

// EndWebsiteSessions ends every visitor session of the website and deletes the links that were not used yet.
func (s *Service) EndWebsiteSessions(ctx context.Context, tx pgx.Tx, reason string) error {
	queries := authdb.New(tx)
	if err := queries.DeleteWebsiteLinks(ctx); err != nil {
		return err
	}
	return queries.RevokeWebsiteSessions(ctx, optional.Of(reason))
}
