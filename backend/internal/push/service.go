package push

import (
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/database"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	pushdb "github.com/Basmatireis/Makerspace-Core/backend/internal/push/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
)

const (
	// maxSubscriptions bounds the browsers of one account; the longest unused one gives way.
	maxSubscriptions  = 20
	privateKeyPurpose = "push-vapid-private-key"
	authSecretBytes   = 16
)

// pushHosts are the push services of the browsers' makers. The server sends requests to the endpoints browsers report,
// so anything else is refused: an endpoint must not make it call other addresses.
var pushHosts = []string{
	"fcm.googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com",
}

// Service manages the subscriptions and sends the queued messages.
type Service struct {
	pool    *pgxpool.Pool
	keyring *security.Keyring
	// baseURL is the application's public address without a trailing slash.
	baseURL string
	client  webpush.HTTPClient
	now     func() time.Time
}

// NewService returns the push service. Without encryption keys it cannot keep its private key, so push notifications
// stay unavailable.
func NewService(pool *pgxpool.Pool, encryptionKeys [][]byte, baseURL *url.URL) (*Service, error) {
	service := &Service{pool: pool, client: newClient(), now: func() time.Time { return time.Now().UTC() }}
	if baseURL != nil {
		service.baseURL = strings.TrimRight(baseURL.String(), "/")
	}
	if len(encryptionKeys) > 0 {
		keyring, err := security.NewKeyring(encryptionKeys)
		if err != nil {
			return nil, err
		}
		service.keyring = keyring
	}
	return service, nil
}

// WithClient replaces the HTTP client that reaches the push services; tests use it.
func (s *Service) WithClient(client webpush.HTTPClient) *Service {
	s.client = client
	return s
}

// Browser is what a browser reports about itself when push notifications are turned on.
type Browser struct {
	Endpoint string
	P256dh   string
	Auth     string
	// Name is the browser and system in the application's own words, if known.
	Name *string
}

type keyPair struct{ public, private string }

func unavailable() error {
	return apperror.New(http.StatusServiceUnavailable, "push_unavailable",
		"Push notifications are not available on this installation")
}

func sharedDevice() error {
	return apperror.Conflicting("shared_device", "This is a shared device of the makerspace. Use your own phone or computer.")
}

// PublicKey returns the key a browser subscribes with and creates the installation's key pair on first use.
func (s *Service) PublicKey(ctx context.Context, principal authorization.Principal) (string, error) {
	if principal.Device != nil {
		return "", sharedDevice()
	}
	if s.keyring == nil {
		return "", unavailable()
	}
	keys, err := s.keys(ctx)
	if !errors.Is(err, pgx.ErrNoRows) {
		return keys.public, err
	}
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return "", err
	}
	ciphertext, err := s.keyring.Encrypt([]byte(private), privateKeyPurpose)
	if err != nil {
		return "", err
	}
	if err = pushdb.New(s.pool).InsertPushKeys(ctx, pushdb.InsertPushKeysParams{
		PublicKey: public, PrivateKeyCiphertext: ciphertext,
	}); err != nil {
		return "", err
	}
	// Another request may have been first.
	keys, err = s.keys(ctx)
	return keys.public, err
}

func (s *Service) keys(ctx context.Context) (keyPair, error) {
	row, err := pushdb.New(s.pool).GetPushKeys(ctx)
	if err != nil {
		return keyPair{}, err
	}
	private, err := s.keyring.Decrypt(row.PrivateKeyCiphertext, privateKeyPurpose)
	if err != nil {
		return keyPair{}, err
	}
	return keyPair{public: row.PublicKey, private: string(private)}, nil
}

// Enable turns push notifications on in the caller's browser and queues a message that confirms it.
func (s *Service) Enable(
	ctx context.Context,
	principal authorization.Principal,
	browser Browser,
	requestID *uuid.UUID,
) error {
	if principal.Device != nil {
		return sharedDevice()
	}
	if s.keyring == nil {
		return unavailable()
	}
	if err := validateBrowser(browser); err != nil {
		return err
	}
	now := s.now()
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		queries := pushdb.New(tx)
		if err := lockSession(ctx, queries, principal); err != nil {
			return err
		}
		id, err := queries.UpsertSubscription(ctx, pushdb.UpsertSubscriptionParams{
			ID: ids.New(), AccountID: principal.AccountID, SessionID: principal.SessionID, Endpoint: browser.Endpoint,
			P256dh: browser.P256dh, AuthSecret: browser.Auth, DeviceLabel: browser.Name,
		})
		if err != nil {
			return err
		}
		// What was queued for the person who used this browser before must not reach the next one.
		if err = queries.DeleteOutboxOfSubscription(ctx, id); err != nil {
			return err
		}
		if err = queries.ReplaceSessionSubscriptions(ctx, pushdb.ReplaceSessionSubscriptionsParams{
			SessionID: principal.SessionID, Endpoint: browser.Endpoint,
		}); err != nil {
			return err
		}
		if err = queries.DeleteOldestSubscriptions(ctx, pushdb.DeleteOldestSubscriptionsParams{
			AccountID: principal.AccountID, Keep: maxSubscriptions,
		}); err != nil {
			return err
		}
		link := "/profile?tab=notifications"
		if err = queries.InsertOutbox(ctx, pushdb.InsertOutboxParams{
			ID: ids.New(), SubscriptionID: id, Title: "Push notifications are on",
			Body: "This device now shows your notifications.", Link: &link, Now: now,
		}); err != nil {
			return err
		}
		return audit.Write(ctx, tx, audit.Event{
			ActorAccountID: &principal.AccountID, Action: "push.enabled", ResourceType: "push_subscription",
			ResourceID: &id, RequestID: requestID,
		})
	})
}

// Sync says whether the browser shows the caller's push notifications and ties it to the caller's session. A browser
// that still showed the notifications of somebody who used it before stops doing so.
func (s *Service) Sync(ctx context.Context, principal authorization.Principal, endpoint string, name *string) (bool, error) {
	if principal.Device != nil {
		return false, nil
	}
	var bound int64
	err := database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		queries := pushdb.New(tx)
		err := lockSession(ctx, queries, principal)
		if err != nil {
			return err
		}
		if bound, err = queries.BindSubscription(ctx, pushdb.BindSubscriptionParams{
			SessionID: principal.SessionID, DeviceLabel: name, Endpoint: endpoint, AccountID: principal.AccountID,
		}); err != nil || bound > 0 {
			return err
		}
		_, err = queries.DeleteSubscriptionByEndpoint(ctx, endpoint)
		return err
	})
	return bound > 0, err
}

func lockSession(ctx context.Context, queries *pushdb.Queries, principal authorization.Principal) error {
	_, err := queries.LockSession(ctx, principal.SessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Unauthenticated
	}
	return err
}

// Disable turns push notifications off in the caller's browser.
func (s *Service) Disable(ctx context.Context, principal authorization.Principal, endpoint string, requestID *uuid.UUID) error {
	return database.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		removed, err := pushdb.New(tx).DeleteOwnSubscriptionByEndpoint(ctx, pushdb.DeleteOwnSubscriptionByEndpointParams{
			Endpoint: endpoint, AccountID: principal.AccountID,
		})
		if err != nil || removed == 0 {
			return err
		}
		return audit.Write(ctx, tx, audit.Event{
			ActorAccountID: &principal.AccountID, Action: "push.disabled", ResourceType: "account",
			ResourceID: &principal.AccountID, RequestID: requestID,
		})
	})
}

func validateBrowser(browser Browser) error {
	if !allowedEndpoint(browser.Endpoint) {
		return apperror.InvalidField("endpoint: not a push service this installation knows")
	}
	key, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(browser.P256dh, "="))
	if err == nil {
		_, err = ecdh.P256().NewPublicKey(key)
	}
	if err != nil {
		return apperror.InvalidField("p256dh: not a public key")
	}
	secret, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(browser.Auth, "="))
	if err != nil || len(secret) != authSecretBytes {
		return apperror.InvalidField("auth: not an authentication secret")
	}
	return nil
}

func allowedEndpoint(endpoint string) bool {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "https" || parsed.User != nil || parsed.Port() != "" {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	for _, known := range pushHosts {
		if host == known || strings.HasSuffix(host, "."+known) {
			return true
		}
	}
	return false
}
