package website

import (
	"context"
	"crypto/subtle"
	"errors"
	"net"
	"net/url"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	websitedb "github.com/Basmatireis/Makerspace-Core/backend/internal/website/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// PrintPath is the page of the website that shows one print, followed by the run's ID.
const PrintPath = "/account/prints/"

// connectionChangeWindow is how recent the sign-in of whoever changes the connection must be.
const connectionChangeWindow = 10 * time.Minute

// Connection is the website whose server may sign visitors in.
type Connection struct {
	// Address is the scheme and host sign-in links point to; nil when no website is connected.
	Address      *string
	KeyCreatedAt *time.Time
	Version      int64
}

// SessionEnder ends every visitor session of the website and withdraws links that were not used yet.
type SessionEnder func(ctx context.Context, tx pgx.Tx, reason string) error

// WithSessionEnder sets what ends the sessions of the website when its key or address goes.
func (s *Service) WithSessionEnder(end SessionEnder) *Service {
	s.endSessions = end
	return s
}

func connectionFrom(row websitedb.WebsiteConnection) Connection {
	connection := Connection{Address: row.Address, Version: row.Version}
	if row.KeyCreatedAt.Valid {
		connection.KeyCreatedAt = optional.Of(row.KeyCreatedAt.Time.UTC())
	}
	return connection
}

// requireConnectionChange also asks for a recent sign-in, whichever role grants the permission: whoever changes the
// connection decides where the sign-in links of every visitor lead.
func requireConnectionChange(principal authorization.Principal) error {
	if err := requireConnection(principal); err != nil {
		return err
	}
	if !principal.HasFreshAssurance(authorization.AssuranceNormal, connectionChangeWindow, time.Now()) {
		return auth.ReauthenticationRequired(authorization.AssuranceNormal, connectionChangeWindow)
	}
	return nil
}

func requireConnection(principal authorization.Principal) error {
	if !principal.Has(authorization.WebsiteConnectionManage) {
		return apperror.PermissionDenied
	}
	return nil
}

// ReadConnection returns the connected website, never its key.
func (s *Service) ReadConnection(ctx context.Context, principal authorization.Principal) (Connection, error) {
	if err := requireConnection(principal); err != nil {
		return Connection{}, err
	}
	row, err := websitedb.New(s.pool).GetWebsiteConnection(ctx)
	return connectionFrom(row), err
}

// cleanAddress accepts the scheme and host of a website. Sign-in links carry a secret, so only a loopback address may
// go without TLS.
func cleanAddress(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Hostname() == "" || parsed.User != nil || strings.Trim(parsed.Path, "/") != "" ||
		parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", validation("the address must be a scheme and a host, for example https://makerspace.example.org")
	}
	host := strings.ToLower(parsed.Hostname())
	ip := net.ParseIP(host)
	loopback := host == "localhost" || (ip != nil && ip.IsLoopback())
	if parsed.Scheme != "https" && (parsed.Scheme != "http" || !loopback) {
		return "", validation("the address must start with https://")
	}
	return parsed.Scheme + "://" + strings.ToLower(parsed.Host), nil
}

// UpdateAddress changes where sign-in links lead. Links to the old address and existing sessions end; without an
// address nobody can sign in.
func (s *Service) UpdateAddress(
	ctx context.Context,
	principal authorization.Principal,
	expected int64,
	address *string,
	requestID *uuid.UUID,
) (Connection, error) {
	if err := requireConnectionChange(principal); err != nil {
		return Connection{}, err
	}
	if address != nil {
		cleaned, err := cleanAddress(*address)
		if err != nil {
			return Connection{}, err
		}
		address = &cleaned
	}
	var result Connection
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		row, err := websitedb.New(tx).SetWebsiteAddress(ctx, websitedb.SetWebsiteAddressParams{
			Address: address, ExpectedVersion: expected,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return audit.Event{}, apperror.StaleWrite
		}
		if err != nil {
			return audit.Event{}, err
		}
		if err := s.endSessions(ctx, tx, "website_address_changed"); err != nil {
			return audit.Event{}, err
		}
		result = connectionFrom(row)
		return auditEvent("website_connection.updated", "website_connection", ids.New(), "address"), nil
	})
	return result, err
}

// CreateKey makes the key the website's server proves itself with; only its digest is stored. The previous key stops
// working and the sessions it could use end.
func (s *Service) CreateKey(
	ctx context.Context,
	principal authorization.Principal,
	requestID *uuid.UUID,
) (string, Connection, error) {
	if err := requireConnectionChange(principal); err != nil {
		return "", Connection{}, err
	}
	key, digest, err := security.NewOpaqueToken()
	if err != nil {
		return "", Connection{}, err
	}
	connection, err := s.setKey(ctx, principal, digest, "website_connection.key_created", requestID)
	if err != nil {
		return "", Connection{}, err
	}
	return key, connection, nil
}

// DeleteKey withdraws the key and ends every session of the website.
func (s *Service) DeleteKey(ctx context.Context, principal authorization.Principal, requestID *uuid.UUID) error {
	if err := requireConnectionChange(principal); err != nil {
		return err
	}
	_, err := s.setKey(ctx, principal, nil, "website_connection.key_deleted", requestID)
	return err
}

func (s *Service) setKey(
	ctx context.Context,
	principal authorization.Principal,
	digest []byte,
	action string,
	requestID *uuid.UUID,
) (Connection, error) {
	var result Connection
	err := s.change(ctx, principal, requestID, func(tx pgx.Tx) (audit.Event, error) {
		row, err := websitedb.New(tx).SetWebsiteKey(ctx, digest)
		if err != nil {
			return audit.Event{}, err
		}
		result = connectionFrom(row)
		return auditEvent(action, "website_connection", ids.New(), "key"), s.endSessions(ctx, tx, "website_key_changed")
	})
	return result, err
}

// AuthenticateKey checks the key of a request from the website's server and returns the address of the website.
func (s *Service) AuthenticateKey(ctx context.Context, key string) (string, error) {
	row, err := websitedb.New(s.pool).GetWebsiteConnection(ctx)
	if err != nil {
		return "", err
	}
	if row.Address == nil || row.KeyDigest == nil ||
		subtle.ConstantTimeCompare(security.DigestToken(key), row.KeyDigest) != 1 {
		return "", apperror.Unauthenticated
	}
	return *row.Address, nil
}

// SignInAddress returns the address of the website when visitors can sign in there, else "".
func (s *Service) SignInAddress(ctx context.Context) (string, error) {
	row, err := websitedb.New(s.pool).GetWebsiteConnection(ctx)
	if err != nil || row.Address == nil || row.KeyDigest == nil {
		return "", err
	}
	return *row.Address, nil
}
