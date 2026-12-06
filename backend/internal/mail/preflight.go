package mail

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

const (
	// DomainLookupTimeout bounds the DNS lookups of one domain check; a slower answer lets the address through.
	DomainLookupTimeout = 2 * time.Second
	// ServerProbeCacheTTL is how long the outcome of a mail server probe, success or failure, is reused.
	ServerProbeCacheTTL = 30 * time.Second
	// serverProbeTimeout bounds one probe of the mail server.
	serverProbeTimeout = 10 * time.Second
)

// Resolver is the part of net.Resolver the domain check uses.
type Resolver interface {
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupHost(ctx context.Context, host string) ([]string, error)
}

// Preflight answers, before a code is promised to someone at the kiosk, whether a mail to an address can be sent at
// all. Both checks are independent of whether the address belongs to an account.
type Preflight struct {
	resolver Resolver
	// provider returns a prober for the current configuration and the configuration's version.
	provider func(context.Context) (prober, int64, error)

	mu       sync.Mutex
	cached   probeOutcome
	inflight chan struct{}
}

type prober interface {
	Probe(context.Context) error
}

type probeOutcome struct {
	valid   bool
	version int64
	at      time.Time
	err     error
}

// NewPreflight checks domains with resolver and probes the mail server configured in service.
func NewPreflight(service *Service, resolver Resolver) *Preflight {
	return &Preflight{
		resolver: resolver,
		provider: func(ctx context.Context) (prober, int64, error) {
			provider, version, err := service.provider(ctx)
			if err != nil {
				return nil, 0, err
			}
			return provider, version, nil
		},
	}
}

// MailUnavailable answers a request that needs a mail while delivery is switched off or not configured.
func MailUnavailable() error {
	return apperror.New(http.StatusServiceUnavailable, "mail_unavailable", "Email delivery is unavailable")
}

// MailServerUnreachable answers a request that needs a mail while the configured mail server cannot be reached.
func MailServerUnreachable() error {
	return apperror.New(
		http.StatusServiceUnavailable,
		"mail_server_unreachable",
		"The mail server cannot be reached right now",
	)
}

// EmailDomainUnreachable answers an address whose domain receives no mail.
func EmailDomainUnreachable() error {
	return apperror.New(
		http.StatusUnprocessableEntity,
		"email_domain_unreachable",
		"The domain of this email address does not receive email",
	)
}

// CheckDomain refuses a domain that DNS says receives no mail: it does not exist, has a null MX record (RFC 7505), or
// has neither MX nor A/AAAA records (RFC 5321 implicit MX). Timeouts and other lookup failures let it through.
func (p *Preflight) CheckDomain(ctx context.Context, domain string) error {
	if DomainReceivesMail(ctx, p.resolver, domain) {
		return nil
	}
	return EmailDomainUnreachable()
}

// DomainReceivesMail is the decision of CheckDomain. It fails open: only a definite DNS answer says no.
func DomainReceivesMail(ctx context.Context, resolver Resolver, domain string) bool {
	ctx, cancel := context.WithTimeout(ctx, DomainLookupTimeout)
	defer cancel()
	records, err := resolver.LookupMX(ctx, domain)
	if len(records) > 0 {
		for _, record := range records {
			if strings.TrimSuffix(record.Host, ".") != "" {
				return true
			}
		}
		// Only null MX records: the domain declares that it accepts no mail.
		return false
	}
	if err != nil && !definitelyNotFound(err) {
		return true
	}
	hosts, err := resolver.LookupHost(ctx, domain)
	if err != nil {
		return !definitelyNotFound(err)
	}
	return len(hosts) > 0
}

func definitelyNotFound(err error) bool {
	var dnsError *net.DNSError
	return errors.As(err, &dnsError) && dnsError.IsNotFound && !dnsError.IsTimeout && !dnsError.IsTemporary
}

// CheckReady answers MailUnavailable when delivery is off or not configured and MailServerUnreachable when the
// configured server does not complete the greeting, TLS and authentication. A probe's outcome is reused for
// ServerProbeCacheTTL and for as long as the configuration is unchanged; concurrent callers wait for one probe, and
// no lock is held while it runs.
func (p *Preflight) CheckReady(ctx context.Context) error {
	provider, version, err := p.provider(ctx)
	if errors.Is(err, ErrDisabled) || errors.Is(err, errNotConfigured) {
		return MailUnavailable()
	}
	if err != nil {
		return err
	}
	for {
		p.mu.Lock()
		if p.cached.valid && p.cached.version == version && time.Since(p.cached.at) < ServerProbeCacheTTL {
			probeErr := p.cached.err
			p.mu.Unlock()
			return readiness(probeErr)
		}
		if waiting := p.inflight; waiting != nil {
			p.mu.Unlock()
			select {
			case <-waiting:
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		done := make(chan struct{})
		p.inflight = done
		p.mu.Unlock()

		// The probe outlives a cancelled request, so a client that gives up does not record a failure for everyone.
		probeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), serverProbeTimeout)
		probeErr := provider.Probe(probeCtx)
		cancel()
		if probeErr != nil {
			// The error names the server, never an address; it is still left out because SMTP replies may echo the
			// configured username.
			slog.WarnContext(ctx, "mail server probe failed", "stage", probeStage(probeErr))
		}
		p.mu.Lock()
		p.cached = probeOutcome{valid: true, version: version, at: time.Now(), err: probeErr}
		p.inflight = nil
		close(done)
		p.mu.Unlock()
		return readiness(probeErr)
	}
}

func readiness(probeErr error) error {
	if probeErr != nil {
		return MailServerUnreachable()
	}
	return nil
}

// probeStage names the step of the SMTP conversation that failed, for the log.
func probeStage(err error) string {
	var stage *stageError
	if errors.As(err, &stage) {
		return stage.stage
	}
	return "unknown"
}
