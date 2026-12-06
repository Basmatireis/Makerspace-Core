import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const visitId = '0192f6f8-743e-7c77-a349-cd07c3e8a941';
const linkId = '0192f6f8-743e-7c77-a349-cd07c3e8a960';
const limits = { maxFileBytes: 100_000_000, maxFiles: 10, allowedExtensions: ['stl'] };

function mockKiosk({ staffToolsEnabled = true } = {}) {
  const files: { id: string; fileName: string; sizeBytes: number; uploadedAt: string; source: string }[] = [];
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: true,
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: ['email_code'],
        checkOutMethods: [],
        capabilities: [],
        staffDestination: 'login',
        staffToolsEnabled,
        visitorUploadsEnabled: true,
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () =>
      HttpResponse.json({
        items: [{ visitId, displayName: 'Ada L.', checkedInAt: '2026-11-30T09:00:00Z' }],
        count: 1,
      }),
    ),
    http.post('*/api/v1/terminal/presence/:visitId/upload-links', () =>
      HttpResponse.json(
        { id: linkId, url: 'https://makerspace.example/u/AbCdEf', expiresAt: '2026-11-30T10:30:00Z', limits },
        { status: 201 },
      ),
    ),
    http.get('*/api/v1/terminal/presence/:visitId/files', () => HttpResponse.json({ items: files, limits })),
    http.get('*/api/v1/auth/me', () =>
      HttpResponse.json({ code: 'unauthenticated', message: 'Authentication required' }, { status: 401 }),
    ),
  );
  return {
    arrive: (fileName: string) =>
      files.push({
        id: `0192f6f8-743e-7c77-a349-cd07c3e8a9${String(50 + files.length)}`,
        fileName,
        sizeBytes: 1000,
        uploadedAt: '2026-11-30T10:15:00Z',
        source: 'phone',
      }),
  };
}

async function idle(seconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  });
}

const onStartScreen = () => screen.queryByRole('button', { name: 'Check in' }) !== null;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('kiosk inactivity', () => {
  it('leaves the staff PIN screen for the start screen and says so before it does', async () => {
    mockKiosk();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('button', { name: 'Staff' }));
    await user.click(await screen.findByRole('button', { name: '1' }));

    await idle(32);
    expect(screen.getByText(/No activity — returning to the start screen in \d+ s\./)).toBeInTheDocument();
    await idle(14);
    expect(onStartScreen()).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Staff access' })).not.toBeInTheDocument();
  });

  it('returns from the upload screen to the start screen, and a file from the phone counts as activity', async () => {
    const kiosk = mockKiosk();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByText('Ada L.'));
    await user.click(await screen.findByRole('button', { name: 'Upload files' }));
    expect(await screen.findByRole('heading', { name: 'Upload files · Ada L.' })).toBeInTheDocument();

    await idle(150);
    kiosk.arrive('bracket.stl');
    expect(await screen.findByText('bracket.stl')).toBeInTheDocument();
    await idle(100);
    expect(screen.getByRole('heading', { name: 'Upload files · Ada L.' })).toBeInTheDocument();

    await idle(85);
    expect(onStartScreen()).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Ada L.' })).not.toBeInTheDocument();
  });

  it('counts scrolling as activity', async () => {
    mockKiosk();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByText('Ada L.'));
    await idle(40);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    await idle(40);
    expect(screen.getByRole('heading', { name: 'Ada L.' })).toBeInTheDocument();
    await idle(25);
    expect(onStartScreen()).toBe(true);
  });

  it('returns from the sign-in page opened at the kiosk', async () => {
    mockKiosk({ staffToolsEnabled: false });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('link', { name: 'Staff' }));
    expect(await screen.findByRole('link', { name: 'Back to kiosk' })).toBeInTheDocument();

    await idle(50);
    expect(screen.getByText(/No activity — back to the kiosk in \d+ s\./)).toBeInTheDocument();
    await idle(11);
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });
});
