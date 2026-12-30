import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadingSkeleton } from './LoadingSkeleton';
import { SlowLoadingHint } from './SlowLoadingHint';

const slow = 'Still loading. The connection seems to be slow.';
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const skeleton = (label: string) => screen.getByText(label).parentElement;

function online(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}

describe('LoadingSkeleton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Far from the wait of the test before.
    vi.advanceTimersByTime(60_000);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits a moment before it appears, but follows another one without a gap', () => {
    const { rerender } = render(<LoadingSkeleton key="code" label="Loading page" />);
    expect(skeleton('Loading page')).toHaveClass('page-state--delayed');
    wait(1000);
    rerender(<LoadingSkeleton key="data" kind="table" label="Loading orders" />);
    expect(skeleton('Loading orders')).not.toHaveClass('page-state--delayed');
  });

  it('says after a while that the connection is slow, counted over the whole wait', () => {
    const { rerender } = render(
      <>
        <LoadingSkeleton key="code" label="Loading page" />
        <SlowLoadingHint />
      </>,
    );
    wait(5000);
    rerender(
      <>
        <LoadingSkeleton key="data" label="Loading orders" />
        <SlowLoadingHint />
      </>,
    );
    wait(2900);
    expect(screen.queryByText(slow)).not.toBeInTheDocument();
    wait(200);
    expect(screen.getByText(slow)).toBeInTheDocument();
    rerender(<SlowLoadingHint />);
    expect(screen.queryByText(slow)).not.toBeInTheDocument();
  });

  it('says at once when the device is offline, and only while something loads', () => {
    const { rerender } = render(<SlowLoadingHint />);
    online(false);
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
    rerender(
      <>
        <SlowLoadingHint />
        <LoadingSkeleton label="Loading orders" />
      </>,
    );
    expect(screen.getByText(/You are offline/)).toBeInTheDocument();
    online(true);
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
  });
});
