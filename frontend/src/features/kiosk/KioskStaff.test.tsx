import { http, HttpResponse } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const staffPin = '246810';

function mockKiosk({ staffToolsEnabled = true } = {}) {
  const calls = { unlockBodies: [] as unknown[], locks: 0, sessions: 0 };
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
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () =>
      HttpResponse.json({
        items: [
          {
            visitId: '0192f6f8-743e-7c77-a349-cd07c3e8a941',
            displayName: 'Ada L.',
            checkedInAt: '2026-11-27T08:00:00Z',
          },
        ],
        count: 1,
      }),
    ),
    http.post('*/api/v1/terminal/staff/unlock', async ({ request }) => {
      const body = (await request.json()) as { pin: string };
      calls.unlockBodies.push(body);
      if (body.pin === '999999')
        return HttpResponse.json({ code: 'login_rate_limited', message: 'Too many wrong PINs' }, { status: 429 });
      if (body.pin !== staffPin)
        return HttpResponse.json({ code: 'kiosk_staff_pin_invalid', message: 'Wrong' }, { status: 401 });
      return HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() });
    }),
    http.get('*/api/v1/terminal/staff/session', () => {
      calls.sessions += 1;
      return HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() });
    }),
    http.post('*/api/v1/terminal/staff/lock', () => {
      calls.locks += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

async function enterPin(user: ReturnType<typeof userEvent.setup>, pin: string) {
  for (const digit of pin) await user.click(screen.getByRole('button', { name: digit }));
  await user.click(screen.getByRole('button', { name: 'Unlock' }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('kiosk staff area', () => {
  it('keeps the staff sign-in link while staff tools are off', async () => {
    mockKiosk({ staffToolsEnabled: false });
    renderRoute(<App />, '/kiosk');
    expect(await screen.findByRole('link', { name: 'Staff' })).toHaveAttribute('href', '/login');
  });

  it('unlocks with the staff PIN, shows the staff menu without the presence list and locks again', async () => {
    const calls = mockKiosk();
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByRole('button', { name: 'Staff' }));
    expect(await screen.findByRole('heading', { name: 'Staff access' })).toBeInTheDocument();
    expect(screen.queryByText('Ada L.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
    await enterPin(user, staffPin);

    expect(await screen.findByText('Staff area')).toBeInTheDocument();
    expect(calls.unlockBodies).toEqual([{ pin: staffPin }]);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lock' })).toBeInTheDocument();
    // On the menu Lock is the last entry of the list, and there is no way back to the menu.
    expect(screen.getAllByRole('button', { name: 'Lock' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Staff menu' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jobs & runs' })).toBeInTheDocument();
    expect(screen.queryByText('Ada L.')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Welcome/ })).not.toBeInTheDocument();
    await waitFor(() => expect(calls.sessions).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: 'Lock' }));
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
    await waitFor(() => expect(calls.locks).toBe(1));
  });

  it('tells a wrong PIN apart from a lock-out and clears the entry', async () => {
    mockKiosk();
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByRole('button', { name: 'Staff' }));
    await enterPin(user, '111111');
    expect(await screen.findByText('Wrong PIN')).toBeInTheDocument();
    expect(screen.getByText('0 digits entered')).toBeInTheDocument();

    await enterPin(user, '999999');
    expect(await screen.findByText('Too many wrong PINs')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('leaves for the sign-in page from the menu and locks the staff area', async () => {
    const calls = mockKiosk();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json({ code: 'unauthenticated', message: 'Authentication required' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('button', { name: 'Staff' }));
    await enterPin(user, staffPin);
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('link', { name: 'Back to kiosk' })).toHaveAttribute('href', '/kiosk');
    await waitFor(() => expect(calls.locks).toBe(1));
  });

  it('asks whether someone is still there and locks when nobody answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = mockKiosk();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('button', { name: 'Staff' }));
    await enterPin(user, staffPin);
    expect(await screen.findByText('Staff area')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(46_000);
    });
    expect(screen.getByText('Are you still there?')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
    await waitFor(() => expect(calls.locks).toBe(1));
  });
});
