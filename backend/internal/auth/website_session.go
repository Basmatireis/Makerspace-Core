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

// RequestWebsiteLink mails a link to sign in on the website at the given registered address. It answers nil for every
// address, like RequestEmailCode; every enabled account with a login email can sign in this way.
//
// The link is why a copy of the website cannot get hold of a visitor's account: it always leads to the registered
// website, while a code could be typed into, and passed on by, any page.
func (s *Service) RequestWebsiteLink(ctx context.Context, email, websiteAddress string, requestID *uuid.UUID) error {
	display, normalized, normalizeErr := security.NormalizeEmail(email)
	if normalizeErr != nil {
		return nil //nolint:nilerr // a malformed address gets the same accepted answer as any other
	}
	// The limit per address comes first, so that repeating one address cannot use up the budget all visitors share.
	allowed, err := s.consumeChallengeLimit(
		ctx, "email_code_request_identifier", normalized, emailCodeRequestsPerAddress,
	)
	if err != nil || !allowed {
		return err
	}
	allowed, err = s.consumeChallengeLimit(ctx, "website_link_request", "website", websiteLinkRequestsMaximum)
	if err != nil {
		return err
	}
	if !allowed {
		slog.WarnContext(ctx, "the website asked for too many sign-in links; no more are mailed for now")
		return nil
	}
	s.issueEmailCodeLater(
		ctx, ChallengeWebsiteLink, display, normalized, emailCodeOptions{websiteAddress: websiteAddress}, requestID,
	)
	return nil
}

// LoginWithWebsiteLink uses up the token of an emailed link and creates a session restricted to the website. A second
// factor is not asked for: the session carries no permission of the account, only access to the visitor's own things.
func (s *Service) LoginWithWebsiteLink(ctx context.Context, token string, requestID *uuid.UUID) (Session, error) {
	rawID, secret, found := strings.Cut(token, ".")
	challengeID, err := uuid.Parse(rawID)
	if !found || err != nil {
		return Session{}, apperror.InvalidCredentials
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Session{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := authdb.New(tx)
	accountID, err := queries.GetWebsiteLinkAccount(ctx, challengeID)
	if err != nil {
		return Session{}, invalidWithoutRow(err)
	}
	// The Account lock comes first, as in every other sign-in; the rest is read under it.
	if _, err := queries.GetAccountForAuthentication(ctx, accountID); err != nil {
		return Session{}, invalidWithoutRow(err)
	}
	target, err := queries.GetEmailCodeTargetForAccount(ctx, accountID)
	if err != nil {
		return Session{}, invalidWithoutRow(err)
	}
	challenge, err := queries.GetActiveAuthChallengeForUpdate(ctx, authdb.GetActiveAuthChallengeForUpdateParams{
		AccountID: accountID, Kind: string(ChallengeWebsiteLink),
	})
	if err != nil {
		return Session{}, invalidWithoutRow(err)
	}
	if challenge.ID != challengeID || challenge.AuthIdentityID == nil || *challenge.AuthIdentityID != target.AuthIdentityID ||
		target.ResetRequired || authorization.AccountStatus(target.Status) != authorization.AccountEnabled ||
		!hmac.Equal(s.challengeDigest(ChallengeWebsiteLink, accountID, secret), challenge.CodeDigest) {
		return Session{}, apperror.InvalidCredentials
	}
	if consumed, err := queries.ConsumeEmailCodeChallenge(ctx, challenge.ID); err != nil {
		return Session{}, err
	} else if consumed != 1 {
		return Session{}, apperror.InvalidCredentials
	}
	session, err := s.createSession(
		ctx, queries, accountID, target.AuthIdentityID, MethodEmailCode, authorization.AssuranceNormal, false,
		RestrictionWebsite,
	)
	if err != nil {
		return Session{}, err
	}
	if err := queries.MarkAuthenticationSucceeded(ctx, authdb.MarkAuthenticationSucceededParams{
		AuthIdentityID: target.AuthIdentityID, AccountID: accountID,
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
