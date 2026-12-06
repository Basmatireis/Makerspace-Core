package printerconnector

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
)

// flakyAdapter fails its first runs and then blocks until it is stopped.
type flakyAdapter struct {
	mu       sync.Mutex
	failures int
	runs     int
	running  chan struct{}
}

func (f *flakyAdapter) Descriptor() AdapterDescriptor {
	return AdapterDescriptor{Kind: AdapterSimulator}
}

func (f *flakyAdapter) Run(ctx context.Context, _ Sink) error {
	f.mu.Lock()
	f.runs++
	fail := f.runs <= f.failures
	f.mu.Unlock()
	if fail {
		return errors.New("note run ended: invalid artifact retrieval")
	}
	close(f.running)
	<-ctx.Done()
	return ctx.Err()
}

func TestSupervisorRestartsAnAdapterThatStoppedWithAnError(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	adapter := &flakyAdapter{failures: 2, running: make(chan struct{})}
	var delays []time.Duration
	done := make(chan struct{})
	go func() {
		defer close(done)
		superviseAdapter(ctx, adapter, nil, adapterBackoff{initial: time.Millisecond, maximum: 3 * time.Millisecond, healthyAfter: time.Hour},
			func(_ error, retryIn time.Duration) { delays = append(delays, retryIn) })
	}()
	select {
	case <-adapter.running:
	case <-time.After(5 * time.Second):
		t.Fatal("adapter was not restarted")
	}
	cancel()
	<-done
	if adapter.runs != 3 || len(delays) != 2 || delays[0] != time.Millisecond || delays[1] != 2*time.Millisecond {
		t.Fatalf("runs = %d, delays = %v", adapter.runs, delays)
	}
}

func TestSupervisorStopsWhenTheAdapterFinishes(t *testing.T) {
	t.Parallel()
	adapter := &flakyAdapter{running: make(chan struct{})}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	superviseAdapter(ctx, adapter, nil, adapterRestartBackoff, func(error, time.Duration) { t.Fatal("restarted after cancellation") })
	if adapter.runs != 1 {
		t.Fatalf("runs = %d", adapter.runs)
	}
}

func TestOverlongArchivePathIsDroppedInsteadOfBreakingTheRunEnd(t *testing.T) {
	t.Parallel()
	name := strings.Repeat("Cats.stl A + ", 40) + "catwand.gcode.3mf"
	var facts bambuRunFacts
	state := map[string]any{"subtask_name": "Cats", "file": "/sdcard/" + name}
	applyBambuPrintSource(&facts, map[string]any{"print": state}, state)
	if facts.ArchivePath != "" {
		t.Fatalf("archive path of %d bytes kept", len(facts.ArchivePath))
	}
}
