package printerconnector

import (
	"context"
	"io"
	"log/slog"
	"sync"
	"time"
)

// Pause between attempts to reach a printer storage that does not respond,
// doubling per failed attempt.
const (
	storagePauseMin = time.Minute
	storagePauseMax = 15 * time.Minute
)

// storageGate pauses every FTPS session of an assignment while the printer's
// storage does not respond. A printer that hangs keeps the sessions it accepted
// even after the connector closed them, so retrying each archive and timelapse
// lookup on its own schedule fills the printer's connection limit and locks the
// connector out until the printer restarts.
type storageGate struct {
	mu       sync.Mutex
	failures int
	until    time.Time
}

func (g *storageGate) paused(now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return now.Before(g.until)
}

// retryNow ends the current pause but keeps the failure count, so a storage
// that still does not respond is left alone for longer again.
func (g *storageGate) retryNow() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.until = time.Time{}
}

// observe learns from the outcome of an FTPS operation. Only a timeout or a
// refusal for too many connections pauses the storage; other failures say the
// printer still answers and keep their own retry schedule.
func (g *storageGate) observe(now time.Time, err error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if err == nil {
		g.failures, g.until = 0, time.Time{}
		return
	}
	diagnostic := classifyAdapterError(err)
	if diagnostic != "ftps_timeout" && diagnostic != "ftps_connection_limit" {
		return
	}
	if now.Before(g.until) {
		// Another operation of the session that already caused this pause.
		return
	}
	pause := min(storagePauseMin<<min(g.failures, 10), storagePauseMax)
	g.failures++
	g.until = now.Add(pause)
	slog.Warn("Bambu printer storage does not respond; pausing FTPS access",
		"diagnostic", diagnostic, "pause", pause.String(), "error", err)
}

// gatedFTPS reports the outcome of every operation to the storage gate.
type gatedFTPS struct {
	bambuFTPS
	gate *storageGate
}

func (c gatedFTPS) List(ctx context.Context, directory string) ([]FTPEntry, error) {
	entries, err := c.bambuFTPS.List(ctx, directory)
	c.gate.observe(time.Now(), err)
	return entries, err
}

func (c gatedFTPS) RetrieveLimited(ctx context.Context, remotePath string, writer io.Writer, limit int64) error {
	err := c.bambuFTPS.RetrieveLimited(ctx, remotePath, writer, limit)
	c.gate.observe(time.Now(), err)
	return err
}
