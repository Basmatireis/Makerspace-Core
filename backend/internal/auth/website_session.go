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

// WebsiteLinkRequest is what the browser that asked for a link keeps, to be signed in once the link was confirmed.
type WebsiteLinkRequest struct {
	Token     string
	ExpiresAt time.Time
}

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
	device *string,
	requestID *uuid.UUID,
) (WebsiteLinkRequest, error) {
	token, digest, err := security.NewOpaqueToken()
	if err != nil {
		return WebsiteLinkRequest{}, err
	}
	request := WebsiteLinkRequest{Token: token, ExpiresAt: time.Now().UTC().Add(WebsiteLinkTTL)}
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
		emailCodeOptions{websiteAddress: websiteAddress, request: digest, device: device}, requestID,
	)
	return request, nil
}

// lockWebsiteLink takes the Account lock and returns the link if it can still be used.
func lockWebsiteLink(
	ctx context.Context,
	queries *authdb.Queries,
	challengeID uuid.UUID,
) (authdb.AuthChallenge, error) {
	accountID, err := queries.GetWebsiteLinkAccount(ctx, challengeID)
	if err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	// The Account lock comes first, as in every other sign-in; the rest is read under it.
	if _, err := queries.GetAccountForAuthentication(ctx, accountID); err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	target, err := queries.GetEmailCodeTargetForAccount(ctx, accountID)
	if err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	challenge, err := queries.GetActiveAuthChallengeForUpdate(ctx, authdb.GetActiveAuthChallengeForUpdateParams{
		AccountID: accountID, Kind: string(ChallengeWebsiteLink),
	})
	if err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	if challenge.ID != challengeID || challenge.AuthIdentityID == nil || *challenge.AuthIdentityID != target.AuthIdentityID ||
		challenge.UsedAt.Valid || challenge.CancelledAt.Valid || !challenge.ExpiresAt.After(time.Now()) ||
		target.ResetRequired || authorization.AccountStatus(target.Status) != authorization.AccountEnabled {
		return authdb.AuthChallenge{}, apperror.InvalidCredentials
	}
	return challenge, nil
}

// checkWebsiteLink is lockWebsiteLink for the token of an emailed link.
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
	challenge, err := lockWebsiteLink(ctx, queries, challengeID)
	if err != nil {
		return authdb.AuthChallenge{}, err
	}
	if !hmac.Equal(s.challengeDigest(ChallengeWebsiteLink, challenge.AccountID, secret), challenge.CodeDigest) {
		return authdb.AuthChallenge{}, apperror.InvalidCredentials
	}
	return challenge, nil
}

// WebsiteLink says who asked for an emailed link.
type WebsiteLink struct {
	Device      *string
	RequestedAt time.Time
	// SameBrowser is whether the browser that opened the link is the one that asked for it.
	SameBrowser bool
}

// ReadWebsiteLink tells about a link that can still be used, without using it up. requestToken is what the browser that
// opened it keeps from its own request, if anything.
func (s *Service) ReadWebsiteLink(ctx context.Context, token string, requestToken *string) (WebsiteLink, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return WebsiteLink{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	challenge, err := s.checkWebsiteLink(ctx, authdb.New(tx), token)
	if err != nil {
		return WebsiteLink{}, err
	}
	return WebsiteLink{
		Device: challenge.RequestDevice, RequestedAt: challenge.CreatedAt,
		SameBrowser: requestToken != nil && hmac.Equal(security.DigestToken(*requestToken), challenge.RequestDigest),
	}, nil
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
	if approved, err := queries.ApproveWebsiteLink(ctx, challenge.ID); err != nil || approved == 0 {
		return err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &challenge.AccountID, Action: "auth.website_login_approved", ResourceType: "account",
		ResourceID: &challenge.AccountID, RequestID: requestID,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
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
		// A link that a newer one replaces meanwhile has another ID, so this one still stands for the request.
		challengeID, err := queries.GetApprovedWebsiteLink(ctx, security.DigestToken(requestToken))
		if err != nil {
			return authdb.AuthChallenge{}, invalidWithoutRow(err)
		}
		return lockWebsiteLink(ctx, queries, challengeID)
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
	accountID, identityID := challenge.AccountID, *challenge.AuthIdentityID
	if consumed, err := queries.ConsumeEmailCodeChallenge(ctx, challenge.ID); err != nil {
		return Session{}, err
	} else if consumed != 1 {
		return Session{}, apperror.InvalidCredentials
	}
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
	return session, tx.Commit(ctx)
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
