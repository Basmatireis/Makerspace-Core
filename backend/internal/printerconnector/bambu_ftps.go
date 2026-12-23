package printerconnector

import (
	"bufio"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/textproto"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var passiveResponsePattern = regexp.MustCompile(
	`\(([0-9]{1,3}),([0-9]{1,3}),([0-9]{1,3}),([0-9]{1,3}),([0-9]{1,3}),([0-9]{1,3})\)`,
)

var ftpReplyPattern = regexp.MustCompile(`^([1-5][0-9]{2})[ -](.*)`)

type FTPEntry struct {
	Name    string
	Size    int64
	IsDir   bool
	RawLine string
}

type ArtifactCandidate struct {
	RemotePath string
	Name       string
	Size       int64
}

// SelectArtifactCandidate resolves a reported path alone, without run facts: an
// exact reported path wins; otherwise the name must identify one file across
// /cache and /. The retrieval worker uses discoverArtifacts with the run's
// evidence, which also tells the same name in both directories apart.
func SelectArtifactCandidate(reportedPath string, listings map[string][]FTPEntry) (ArtifactCandidate, error) {
	reportedPath = strings.TrimSpace(reportedPath)
	clean := path.Clean("/" + strings.TrimPrefix(strings.ReplaceAll(reportedPath, `\`, "/"), "/"))
	name := path.Base(clean)
	if name == "." || name == "/" || strings.ContainsAny(name, `/\`) || !isBambuArchivePath(name) {
		return ArtifactCandidate{}, errors.New("invalid reported artifact path")
	}
	candidates, err := discoverArtifacts(artifactEvidenceFor(reportedPath, bambuRunFacts{}, false), listings)
	if err != nil {
		return ArtifactCandidate{}, err
	}
	if len(candidates) != 1 {
		return ArtifactCandidate{}, errArtifactAmbiguous
	}
	return candidates[0], nil
}

type ArtifactCandidateTracker struct {
	lastPath string
	lastSize int64
}

// Observe returns true only after the same positive size is seen in two
// consecutive listings, avoiding retrieval while the printer is still writing.
func (t *ArtifactCandidateTracker) Observe(candidate ArtifactCandidate) bool {
	stable := candidate.Size > 0 && candidate.RemotePath == t.lastPath && candidate.Size == t.lastSize
	t.lastPath, t.lastSize = candidate.RemotePath, candidate.Size
	return stable
}

// BambuFTPSClient is intentionally read-only and implements only the subset
// required to find and retrieve an archive from /cache or /.
type BambuFTPSClient struct {
	settings BambuH2DSettings
	secrets  BambuH2DSecrets
	tls      *tls.Config
	dialer   net.Dialer
	// idleTimeout bounds every read and write on the control and data
	// connections. A printer that stops answering mid-session otherwise blocks
	// the assignment's retrieval worker for good, and with it every later
	// archive and timelapse lookup.
	idleTimeout time.Duration
	port        int
	control     *idleDeadlineConn
	conn        net.Conn
	text        *textproto.Conn
	stopOnDone  func() bool
}

// bambuFTPSIdleTimeout is how long one read or write may wait for the printer.
// Transfers of any size keep going as long as data keeps flowing.
const bambuFTPSIdleTimeout = time.Minute

// bambuFTPSCloseTimeout bounds the goodbye of a session and reading the rest of
// a refusal; the connection is closed either way.
const bambuFTPSCloseTimeout = 2 * time.Second

// errFTPSConnectionLimit is a printer that refuses the session because it
// considers too many connections open.
var errFTPSConnectionLimit = errors.New("printer refuses the FTPS session: too many connections")

// idleDeadlineConn renews its deadline before every read and write, so a
// connection fails once it stalls for longer than timeout.
type idleDeadlineConn struct {
	net.Conn
	timeout time.Duration
}

func (c idleDeadlineConn) Read(p []byte) (int, error) {
	if err := c.SetReadDeadline(time.Now().Add(c.timeout)); err != nil {
		return 0, err
	}
	return c.Conn.Read(p)
}

func (c idleDeadlineConn) Write(p []byte) (int, error) {
	if err := c.SetWriteDeadline(time.Now().Add(c.timeout)); err != nil {
		return 0, err
	}
	return c.Conn.Write(p)
}

func NewBambuFTPSClient(settings BambuH2DSettings, secrets BambuH2DSecrets) (*BambuFTPSClient, error) {
	tlsConfig, err := bambuTLSConfig(settings.SerialNumber)
	if err != nil {
		return nil, err
	}
	return &BambuFTPSClient{
		settings:    settings,
		secrets:     secrets,
		tls:         tlsConfig,
		dialer:      net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second},
		idleTimeout: bambuFTPSIdleTimeout,
		port:        bambuFTPPort,
	}, nil
}

func (c *BambuFTPSClient) Connect(ctx context.Context) error {
	if c.conn != nil {
		return errors.New("bambu FTPS client is already connected")
	}
	raw, err := c.dialer.DialContext(
		ctx,
		"tcp",
		net.JoinHostPort(c.settings.IPAddress.String(), strconv.Itoa(c.port)),
	)
	if err != nil {
		return fmt.Errorf("connect to Bambu FTPS: %w", err)
	}
	control := &idleDeadlineConn{Conn: raw, timeout: c.idleTimeout}
	greeting := &prefixRecorder{Conn: control}
	tlsConn := tls.Client(greeting, c.tls.Clone())
	if err = tlsConn.HandshakeContext(ctx); err != nil {
		var plaintext tls.RecordHeaderError
		if errors.As(err, &plaintext) {
			// The printer refuses a session with a plain FTP reply instead of TLS.
			control.timeout = bambuFTPSCloseTimeout
			if reply := greeting.reply(); reply != nil {
				err = reply
			}
		}
		_ = raw.Close()
		var reply *textproto.Error
		if errors.As(err, &reply) {
			return fmt.Errorf("read Bambu FTPS greeting: %w", connectionLimitError(err))
		}
		return fmt.Errorf("negotiate Bambu FTPS control TLS: %w", err)
	}
	c.control = control
	c.conn = tlsConn
	c.text = textproto.NewConn(tlsConn)
	// Cancelling the caller's context ends the session even while a command waits.
	c.stopOnDone = context.AfterFunc(ctx, func() { _ = raw.Close() })
	if _, _, err = c.text.ReadResponse(220); err != nil {
		_ = c.Close()
		return fmt.Errorf("read Bambu FTPS greeting: %w", connectionLimitError(err))
	}
	if err = c.login(); err != nil {
		_ = c.Close()
		return connectionLimitError(err)
	}
	return nil
}

// connectionLimitError marks err as errFTPSConnectionLimit when the printer
// answered 421 because of too many connections. FTP uses 421 for every closing
// service, so the text decides.
func connectionLimitError(err error) error {
	var reply *textproto.Error
	if errors.As(err, &reply) && reply.Code == 421 && strings.Contains(strings.ToLower(reply.Msg), "too many") {
		return fmt.Errorf("%w: %w", errFTPSConnectionLimit, err)
	}
	return err
}

// prefixRecorder keeps the first bytes the printer sent, because a failed TLS
// handshake has consumed them.
type prefixRecorder struct {
	net.Conn
	prefix []byte
}

const maxFTPReplyPrefix = 512

func (r *prefixRecorder) Read(p []byte) (int, error) {
	n, err := r.Conn.Read(p)
	r.prefix = append(r.prefix, p[:min(n, maxFTPReplyPrefix-len(r.prefix))]...)
	return n, err
}

// reply parses what the printer sent as a one-line FTP reply, or returns nil.
func (r *prefixRecorder) reply() *textproto.Error {
	buffer := make([]byte, 128)
	for len(r.prefix) < maxFTPReplyPrefix && !strings.Contains(string(r.prefix), "\n") {
		if _, err := r.Read(buffer); err != nil {
			break
		}
	}
	line, _, _ := strings.Cut(string(r.prefix), "\n")
	match := ftpReplyPattern.FindStringSubmatch(line)
	if match == nil {
		return nil
	}
	code, _ := strconv.Atoi(match[1])
	return &textproto.Error{Code: code, Msg: strings.TrimSpace(match[2])}
}

func (c *BambuFTPSClient) login() error {
	code, _, err := c.command(-1, "USER %s", "bblp")
	if err != nil {
		return err
	}
	if code == 331 {
		if _, _, err = c.command(230, "PASS %s", c.secrets.LANAccessCode); err != nil {
			return fmt.Errorf("authenticate Bambu FTPS: %w", err)
		}
	} else if code != 230 {
		return fmt.Errorf("authenticate Bambu FTPS: unexpected USER response %d", code)
	}
	for _, command := range []struct {
		code int
		line string
	}{{200, "TYPE I"}, {200, "PBSZ 0"}, {200, "PROT P"}} {
		if _, _, err = c.command(command.code, "%s", command.line); err != nil {
			return fmt.Errorf("initialize Bambu FTPS: %w", err)
		}
	}
	return nil
}

// Close says goodbye before closing, so the printer ends its session at once
// instead of keeping it until its own timeout. A printer that does not answer
// only delays this by bambuFTPSCloseTimeout.
func (c *BambuFTPSClient) Close() error {
	if c.text != nil {
		c.control.timeout = bambuFTPSCloseTimeout
		_, _, _ = c.command(221, "QUIT")
	}
	if c.stopOnDone != nil {
		c.stopOnDone()
		c.stopOnDone = nil
	}
	if c.text != nil {
		err := c.text.Close()
		c.text = nil
		c.conn = nil
		return err
	}
	return nil
}

func (c *BambuFTPSClient) command(expect int, format string, args ...any) (int, string, error) {
	if c.text == nil {
		return 0, "", errors.New("bambu FTPS client is not connected")
	}
	id, err := c.text.Cmd(format, args...)
	if err != nil {
		return 0, "", err
	}
	c.text.StartResponse(id)
	defer c.text.EndResponse(id)
	return c.text.ReadResponse(expect)
}

func (c *BambuFTPSClient) List(ctx context.Context, directory string) ([]FTPEntry, error) {
	if directory != "/" && directory != "/cache" && directory != bambuTimelapseDirectory {
		return nil, errors.New("bambu FTPS listing is restricted to /, /cache and /timelapse")
	}
	var data []byte
	err := c.transfer(ctx, "LIST "+directory, func(reader io.Reader) error {
		var readErr error
		data, readErr = io.ReadAll(io.LimitReader(reader, 4<<20))
		return readErr
	})
	if err != nil {
		return nil, err
	}
	entries, err := parseFTPList(data)
	if err != nil {
		return nil, fmt.Errorf("parse Bambu FTPS listing: %w", err)
	}
	return entries, nil
}

func (c *BambuFTPSClient) Retrieve(ctx context.Context, remotePath string, writer io.Writer) error {
	return c.RetrieveLimited(ctx, remotePath, writer, maxStagedArtifact+1)
}

// RetrieveLimited copies at most limit bytes of a file directly below /, /cache
// or /timelapse into writer.
func (c *BambuFTPSClient) RetrieveLimited(ctx context.Context, remotePath string, writer io.Writer, limit int64) error {
	clean := path.Clean("/" + strings.TrimPrefix(remotePath, "/"))
	directory := path.Dir(clean)
	if (directory != "/" && directory != "/cache" && directory != bambuTimelapseDirectory) ||
		path.Base(clean) == "." || path.Base(clean) == "/" {
		return errors.New("bambu FTPS retrieval is restricted to files directly below /, /cache or /timelapse")
	}
	if writer == nil {
		return errors.New("bambu FTPS retrieval writer is required")
	}
	return c.transfer(ctx, "RETR "+clean, func(reader io.Reader) error {
		_, err := io.Copy(writer, io.LimitReader(reader, limit))
		return err
	})
}

func (c *BambuFTPSClient) transfer(ctx context.Context, command string, consume func(io.Reader) error) error {
	_, response, err := c.command(227, "PASV")
	if err != nil {
		return fmt.Errorf("enter Bambu FTPS passive mode: %w", err)
	}
	port, err := parsePassivePort(response)
	if err != nil {
		return err
	}
	// Ignore the advertised address. Printers commonly return an unusable
	// address and the configured/verified printer IP is the only trusted host.
	raw, err := c.dialer.DialContext(ctx, "tcp", net.JoinHostPort(c.settings.IPAddress.String(), strconv.Itoa(port)))
	if err != nil {
		return fmt.Errorf("connect Bambu FTPS data channel: %w", err)
	}
	defer func() { _ = raw.Close() }()
	stop := context.AfterFunc(ctx, func() { _ = raw.Close() })
	defer stop()
	id, err := c.text.Cmd("%s", command)
	if err != nil {
		return err
	}
	c.text.StartResponse(id)
	defer c.text.EndResponse(id)
	if _, _, err = c.text.ReadResponse(150); err != nil {
		return fmt.Errorf("start Bambu FTPS transfer: %w", err)
	}
	// Bambu's server expects data-channel TLS only after the preliminary 150.
	data := tls.Client(idleDeadlineConn{Conn: raw, timeout: c.idleTimeout}, c.tls.Clone())
	if err = data.HandshakeContext(ctx); err != nil {
		return fmt.Errorf("negotiate Bambu FTPS data TLS: %w", err)
	}
	if err = consume(data); err != nil {
		return fmt.Errorf("read Bambu FTPS data: %w", err)
	}
	if err = data.Close(); err != nil {
		return err
	}
	if _, _, err = c.text.ReadResponse(226); err != nil {
		return fmt.Errorf("finish Bambu FTPS transfer: %w", err)
	}
	return nil
}

func parsePassivePort(response string) (int, error) {
	match := passiveResponsePattern.FindStringSubmatch(response)
	if len(match) != 7 {
		return 0, errors.New("invalid Bambu FTPS PASV response")
	}
	high, highErr := strconv.Atoi(match[5])
	low, lowErr := strconv.Atoi(match[6])
	if highErr != nil || lowErr != nil || high > 255 || low > 255 {
		return 0, errors.New("invalid Bambu FTPS PASV port")
	}
	port := high*256 + low
	if port == 0 {
		return 0, errors.New("invalid Bambu FTPS PASV port")
	}
	return port, nil
}

func parseFTPList(data []byte) ([]FTPEntry, error) {
	if len(data) >= 4<<20 {
		return nil, errors.New("bambu FTPS listing exceeds 4 MiB")
	}
	var result []FTPEntry
	scanner := bufio.NewScanner(strings.NewReader(string(data)))
	scanner.Buffer(make([]byte, 4096), 64<<10)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(strings.ToLower(line), "total ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 9 {
			return nil, fmt.Errorf("unsupported Bambu FTPS LIST line %q", line)
		}
		size, err := strconv.ParseInt(fields[4], 10, 64)
		if err != nil || size < 0 {
			return nil, fmt.Errorf("invalid Bambu FTPS LIST size in %q", line)
		}
		name := strings.Join(fields[8:], " ")
		if name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
			continue
		}
		result = append(
			result,
			FTPEntry{Name: name, Size: size, IsDir: strings.HasPrefix(fields[0], "d"), RawLine: line},
		)
	}
	return result, scanner.Err()
}
