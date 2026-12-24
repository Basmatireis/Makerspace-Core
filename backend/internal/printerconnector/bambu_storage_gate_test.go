package printerconnector

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net"
	"net/netip"
	"net/textproto"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

// ftpsTestClient is a client for a printer served by handle on localhost.
func ftpsTestClient(t *testing.T, handle func(net.Conn)) *BambuFTPSClient {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			conn, acceptErr := listener.Accept()
			if acceptErr != nil {
				return
			}
			go func() {
				defer func() { _ = conn.Close() }()
				handle(conn)
			}()
		}
	}()
	return &BambuFTPSClient{
		settings:    BambuH2DSettings{IPAddress: netip.MustParseAddr("127.0.0.1")},
		secrets:     BambuH2DSecrets{LANAccessCode: "code"},
		tls:         &tls.Config{InsecureSkipVerify: true}, //nolint:gosec // local test server
		idleTimeout: 5 * time.Second,
		port:        listener.Addr().(*net.TCPAddr).Port,
	}
}

func testTLSConfig(t *testing.T) *tls.Config {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(1), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	return &tls.Config{
		MinVersion:   tls.VersionTLS12,
		Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}},
	}
}

func TestPlaintextRefusalIsNotReportedAsTLSFailure(t *testing.T) {
	t.Parallel()
	for _, test := range []struct {
		parts []string
		want  string
	}{
		{[]string{"421 There are too many connections from your internet address.\r\n"}, "ftps_connection_limit"},
		{[]string{"421 There", " are too many connected users, please try again later.\r\n"}, "ftps_connection_limit"},
		{[]string{"421 Service not available.\r\n"}, "ftps_protocol_failed"},
		{[]string{"not an FTP reply\r\n"}, "ftps_control_tls_failed"},
	} {
		client := ftpsTestClient(t, func(conn net.Conn) {
			for _, part := range test.parts {
				_, _ = conn.Write([]byte(part))
				time.Sleep(20 * time.Millisecond)
			}
			_, _ = conn.Read(make([]byte, 1024))
		})
		err := client.Connect(context.Background())
		if err == nil {
			t.Fatalf("%q: connected", test.parts)
		}
		if got := classifyAdapterError(err); got != test.want {
			t.Errorf("%q classified as %s, want %s (%v)", test.parts, got, test.want, err)
		}
	}
}

func TestConnectionLimitInsideTLSIsRecognised(t *testing.T) {
	t.Parallel()
	config := testTLSConfig(t)
	client := ftpsTestClient(t, func(conn net.Conn) {
		text := textproto.NewConn(tls.Server(conn, config))
		_ = text.PrintfLine("421 There are too many connections from your internet address.")
		_, _ = text.ReadLine()
	})
	if err := client.Connect(context.Background()); classifyAdapterError(err) != "ftps_connection_limit" {
		t.Fatalf("refusal inside TLS = %v", err)
	}
}

func TestCloseEndsTheSessionWithQuit(t *testing.T) {
	t.Parallel()
	config := testTLSConfig(t)
	quit := make(chan struct{})
	client := ftpsTestClient(t, func(conn net.Conn) {
		text := textproto.NewConn(tls.Server(conn, config))
		_ = text.PrintfLine("220 ready")
		for {
			line, err := text.ReadLine()
			if err != nil {
				return
			}
			switch line {
			case "USER bblp":
				_ = text.PrintfLine("230 ok")
			case "QUIT":
				close(quit)
				_ = text.PrintfLine("221 bye")
				return
			default:
				_ = text.PrintfLine("200 ok")
			}
		}
	})
	if err := client.Connect(context.Background()); err != nil {
		t.Fatal(err)
	}
	_ = client.Close()
	select {
	case <-quit:
	case <-time.After(5 * time.Second):
		t.Fatal("the session was closed without QUIT")
	}
}

func TestStorageGateBacksOffAndRecovers(t *testing.T) {
	t.Parallel()
	var gate storageGate
	now := time.Now()
	limit := fmt.Errorf("read Bambu FTPS greeting: %w", errFTPSConnectionLimit)
	for _, want := range []time.Duration{1, 2, 4, 8, 15, 15} {
		pause := want * time.Minute
		gate.observe(now, limit)
		gate.observe(now, limit) // the same session failing again does not count twice
		if !gate.paused(now.Add(pause-time.Second)) || gate.paused(now.Add(pause)) {
			t.Fatalf("pause is not %s", pause)
		}
		now = now.Add(pause)
	}
	gate.observe(now, limit)
	gate.retryNow()
	if gate.paused(now) {
		t.Fatal("a reconnected printer is still paused")
	}
	gate.observe(now, limit)
	if !gate.paused(now.Add(14 * time.Minute)) {
		t.Fatal("a printer that still refuses was not left alone for longer")
	}
	gate.observe(now, nil)
	if gate.paused(now) {
		t.Fatal("a working storage is still paused")
	}
	gate.observe(now, errors.New("connect to Bambu FTPS: connection refused"))
	if gate.paused(now) {
		t.Fatal("a failure other than a timeout or the connection limit paused the storage")
	}
}

func TestPausedStorageOpensNoSessionsAndStaysDegraded(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	store := openTestStore(t)
	var sessions atomic.Int32
	adapter := &bambuH2DAdapter{
		kind:                 AdapterBambuH2D,
		assignmentID:         ids.New(),
		configurationVersion: 1,
		store:                store,
		features:             staticFeatures{value: &RecordingFeatures{TimelapseEnabled: true}},
		newFTPS: func(context.Context) (bambuFTPS, error) {
			sessions.Add(1)
			return nil, errFTPSConnectionLimit
		},
	}
	runID := ids.New()
	active := Observation{Kind: ObservationOperationalState, RunID: &runID, Payload: json.RawMessage(`{}`)}
	if err := adapter.noteRunsForRecordings(ctx, []Observation{active}); err != nil {
		t.Fatal(err)
	}
	if err := store.ScheduleArtifactRetrieval(ctx, adapter.assignmentID, runID, 1, "/cache/a.gcode.3mf", time.Time{}); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 4)
	go adapter.runArtifactRetrievals(ctx, results)
	if err := <-results; classifyAdapterError(err) != "ftps_connection_limit" {
		t.Fatalf("refusal reported as %v", err)
	}
	// The archive lookup is due as well, and the next pass runs after 5 seconds.
	select {
	case err := <-results:
		t.Fatalf("a paused storage reported %v", err)
	case <-time.After(6 * time.Second):
	}
	if got := sessions.Load(); got != 1 {
		t.Fatalf("opened %d sessions while the storage was paused", got)
	}
}
