package mail

import (
	"bufio"
	"context"
	"errors"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

type fakeResolver struct {
	mx      map[string][]*net.MX
	mxErr   map[string]error
	hosts   map[string][]string
	hostErr map[string]error
}

func (r fakeResolver) LookupMX(_ context.Context, name string) ([]*net.MX, error) {
	return r.mx[name], r.mxErr[name]
}

func (r fakeResolver) LookupHost(_ context.Context, host string) ([]string, error) {
	return r.hosts[host], r.hostErr[host]
}

func notFound(name string) error {
	return &net.DNSError{Err: "no such host", Name: name, IsNotFound: true}
}

func TestDomainCheckRefusesOnlyDefiniteNoMailAnswers(t *testing.T) {
	resolver := fakeResolver{
		mx: map[string][]*net.MX{
			"mx.example":   {{Host: "mail.mx.example.", Pref: 10}},
			"null.example": {{Host: ".", Pref: 0}},
		},
		mxErr: map[string]error{
			"implicit.example": notFound("implicit.example"),
			"nxdomain.example": notFound("nxdomain.example"),
			"nodata.example":   notFound("nodata.example"),
			"timeout.example":  &net.DNSError{Err: "i/o timeout", Name: "timeout.example", IsTimeout: true},
			"servfail.example": &net.DNSError{Err: "server misbehaving", Name: "servfail.example", IsTemporary: true},
			"hosttemp.example": notFound("hosttemp.example"),
			"other.example":    errors.New("resolver exploded"),
		},
		hosts: map[string][]string{"implicit.example": {"192.0.2.10"}},
		hostErr: map[string]error{
			"nxdomain.example": notFound("nxdomain.example"),
			"nodata.example":   notFound("nodata.example"),
			"hosttemp.example": &net.DNSError{Err: "i/o timeout", Name: "hosttemp.example", IsTimeout: true},
		},
	}
	preflight := &Preflight{resolver: resolver}
	ctx := context.Background()
	for domain, want := range map[string]bool{
		"mx.example":       true,
		"implicit.example": true,  // RFC 5321 implicit MX through an A record
		"timeout.example":  true,  // fail open
		"servfail.example": true,  // fail open
		"hosttemp.example": true,  // fail open on the A/AAAA fallback
		"other.example":    true,  // fail open
		"null.example":     false, // RFC 7505 null MX
		"nxdomain.example": false,
		"nodata.example":   false,
	} {
		err := preflight.CheckDomain(ctx, domain)
		if want && err != nil {
			t.Errorf("%s refused: %v", domain, err)
		}
		if !want && !apperror.IsCode(err, "email_domain_unreachable") {
			t.Errorf("%s error=%v, want email_domain_unreachable", domain, err)
		}
	}
}

type countingProber struct {
	calls atomic.Int32
	err   error
	delay time.Duration
}

func (p *countingProber) Probe(context.Context) error {
	p.calls.Add(1)
	time.Sleep(p.delay)
	return p.err
}

func TestReadinessCachesProbesPerConfigurationVersion(t *testing.T) {
	ctx := context.Background()
	probe := &countingProber{delay: 20 * time.Millisecond}
	var version atomic.Int64
	version.Store(1)
	var providerErr error
	preflight := &Preflight{provider: func(context.Context) (prober, int64, error) {
		if providerErr != nil {
			return nil, 0, providerErr
		}
		return probe, version.Load(), nil
	}}

	// Concurrent callers share one probe.
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if err := preflight.CheckReady(ctx); err != nil {
				t.Errorf("ready error=%v", err)
			}
		})
	}
	wg.Wait()
	if calls := probe.calls.Load(); calls != 1 {
		t.Fatalf("probes=%d, want 1", calls)
	}
	// A failure is cached as well, but a changed configuration probes again.
	probe.err = &stageError{stage: "connect SMTP", err: errors.New("connection refused")}
	if err := preflight.CheckReady(ctx); err != nil {
		t.Fatalf("cached success error=%v", err)
	}
	version.Store(2)
	if err := preflight.CheckReady(ctx); !apperror.IsCode(err, "mail_server_unreachable") {
		t.Fatalf("unreachable error=%v", err)
	}
	probe.err = nil
	if err := preflight.CheckReady(ctx); !apperror.IsCode(err, "mail_server_unreachable") {
		t.Fatalf("cached failure error=%v", err)
	}
	if calls := probe.calls.Load(); calls != 2 {
		t.Fatalf("probes=%d, want 2", calls)
	}
	preflight.mu.Lock()
	preflight.cached.at = time.Now().Add(-ServerProbeCacheTTL - time.Second)
	preflight.mu.Unlock()
	if err := preflight.CheckReady(ctx); err != nil {
		t.Fatalf("probe after the cache expired error=%v", err)
	}
	for _, disabled := range []error{ErrDisabled, errNotConfigured} {
		providerErr = disabled
		if err := preflight.CheckReady(ctx); !apperror.IsCode(err, "mail_unavailable") {
			t.Fatalf("%v error=%v, want mail_unavailable", disabled, err)
		}
	}
}

func TestSMTPProbeGreetsAndQuitsWithoutSending(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	commands := make(chan string, 8)
	go func() {
		connection, acceptErr := listener.Accept()
		if acceptErr != nil {
			return
		}
		defer connection.Close()
		reader := bufio.NewReader(connection)
		_, _ = connection.Write([]byte("220 fake-smtp ESMTP\r\n"))
		for {
			line, readErr := reader.ReadString('\n')
			if readErr != nil {
				close(commands)
				return
			}
			command := strings.TrimSpace(line)
			commands <- strings.Fields(command)[0]
			switch {
			case strings.HasPrefix(command, "EHLO "):
				_, _ = connection.Write([]byte("250-fake-smtp\r\n250 8BITMIME\r\n"))
			case command == "QUIT":
				_, _ = connection.Write([]byte("221 bye\r\n"))
				close(commands)
				return
			default:
				_, _ = connection.Write([]byte("500 unexpected\r\n"))
			}
		}
	}()
	provider, err := NewSMTPProvider(SMTPConfig{
		Host: "127.0.0.1", Port: listener.Addr().(*net.TCPAddr).Port, TLSMode: TLSNone,
		FromAddress: "makerspace@example.test",
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := provider.Probe(ctx); err != nil {
		t.Fatal(err)
	}
	var seen []string
	for command := range commands {
		seen = append(seen, command)
	}
	if strings.Join(seen, " ") != "EHLO QUIT" {
		t.Fatalf("SMTP commands=%v, want EHLO QUIT", seen)
	}

	// A closed port fails at the connect step.
	closed, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := closed.Addr().(*net.TCPAddr).Port
	_ = closed.Close()
	unreachable, err := NewSMTPProvider(SMTPConfig{
		Host: "127.0.0.1", Port: port, TLSMode: TLSNone, FromAddress: "makerspace@example.test",
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := unreachable.Probe(ctx); err == nil || probeStage(err) != "connect SMTP" {
		t.Fatalf("probe of a closed port error=%v stage=%q", err, probeStage(err))
	}
}
