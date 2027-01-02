package auth

import (
	"context"
	"crypto/hmac"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// The mails to sign in, on the website and in the app, carry a link that may be opened on another device than the one
// that asked. Confirming it there signs in the browser that asked.

// SignInRequest is what the browser that asked for a mail keeps, to be signed in once the link was confirmed.
type SignInRequest struct {
	Token     string
	ExpiresAt time.Time
}

// newSignInRequest also returns the digest of the token, the only thing that is stored of it.
func newSignInRequest(ttl time.Duration) (SignInRequest, []byte, error) {
	token, digest, err := security.NewOpaqueToken()
	return SignInRequest{Token: token, ExpiresAt: time.Now().UTC().Add(ttl)}, digest, err
}

// SignInLink says who asked for an emailed link.
type SignInLink struct {
	Device      *string
	RequestedAt time.Time
	// SameBrowser is whether the browser that opened the link is the one that asked for it.
	SameBrowser bool
	// Waiting is whether a browser asked at all; an administrator sends a mail without one.
	Waiting bool
}

// signInLinkOf describes the link to a browser that keeps requestToken from its own request, if anything.
func signInLinkOf(challenge authdb.AuthChallenge, requestToken *string) SignInLink {
	return SignInLink{
		Device: challenge.RequestDevice, RequestedAt: challenge.CreatedAt, Waiting: challenge.RequestDigest != nil,
		SameBrowser: requestToken != nil && hmac.Equal(security.DigestToken(*requestToken), challenge.RequestDigest),
	}
}

// lockSignInLink takes the Account lock and returns the link if it can still be used.
func lockSignInLink(
	ctx context.Context,
	queries *authdb.Queries,
	kind ChallengeKind,
	challengeID uuid.UUID,
) (authdb.AuthChallenge, error) {
	accountID, err := queries.GetSignInLinkAccount(ctx, authdb.GetSignInLinkAccountParams{
		ID: challengeID, Kind: string(kind),
	})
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
		AccountID: accountID, Kind: string(kind),
	})
	if err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	if challenge.ID != challengeID || challenge.AuthIdentityID == nil || *challenge.AuthIdentityID != target.AuthIdentityID ||
		challenge.UsedAt.Valid || challenge.CancelledAt.Valid || !challenge.ExpiresAt.After(time.Now()) ||
		kind == ChallengeEmailLogin && !target.EmailCodeEnabled ||
		target.ResetRequired || authorization.AccountStatus(target.Status) != authorization.AccountEnabled {
		return authdb.AuthChallenge{}, apperror.InvalidCredentials
	}
	return challenge, nil
}

// lockApprovedLink is lockSignInLink for the browser that asked, once its link was approved.
func lockApprovedLink(
	ctx context.Context,
	queries *authdb.Queries,
	kind ChallengeKind,
	requestToken string,
) (authdb.AuthChallenge, error) {
	// A link that a newer one replaces meanwhile has another ID, so this one still stands for the request.
	challengeID, err := queries.GetApprovedSignInLink(ctx, authdb.GetApprovedSignInLinkParams{
		RequestDigest: security.DigestToken(requestToken), Kind: string(kind),
	})
	if err != nil {
		return authdb.AuthChallenge{}, invalidWithoutRow(err)
	}
	return lockSignInLink(ctx, queries, kind, challengeID)
}

// approveSignInLink lets the browser that asked sign in and commits. Approving again changes nothing.
func approveSignInLink(
	ctx context.Context,
	tx pgx.Tx,
	challenge authdb.AuthChallenge,
	action string,
	requestID *uuid.UUID,
) error {
	if approved, err := authdb.New(tx).ApproveSignInLink(ctx, challenge.ID); err != nil || approved == 0 {
		return err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &challenge.AccountID, Action: action, ResourceType: "account",
		ResourceID: &challenge.AccountID, RequestID: requestID,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
