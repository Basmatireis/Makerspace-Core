import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OwnDevice } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { OwnDevicesCard } from '../profile/OwnDevicesCard';
import { BrandingProvider, defaultPublicConfiguration } from '../branding/branding';
import { staySignedInWanted } from '../auth/staySignedIn';
import { OpenNotificationPage } from './OpenNotificationPage';
import { PushDeviceCard } from './PushDeviceCard';
import { pushSupport } from './pushDevice';

function Address() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

const device = (change: Partial<OwnDevice>): OwnDevice => ({
  id: '018f0000-0000-7000-8000-000000000001',
  name: 'Safari, iPhone',
  current: false,
  signedIn: true,
  remembered: false,
  push: false,
  signedInAt: '2026-12-01T10:00:00Z',
  lastUsedAt: '2026-12-02T10:00:00Z',
  ...change,
});

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Opening a push notification', () => {
  const open = (address: string) =>
    renderRoute(
      <Routes>
        <Route path="/open-notification" element={<OpenNotificationPage />} />
        <Route path="*" element={<Address />} />
      </Routes>,
      address,
    );

  it('marks the notification read and opens its page', async () => {
    let read = '';
    server.use(
      http.post('*/api/v1/notifications/:id/read', ({ params }) => {
        read = String(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    open('/open-notification?id=018f0000-0000-7000-8000-000000000009&to=%2Fworkshop%3Ftab%3Djobs');
    expect(await screen.findByText('/workshop?tab=jobs')).toBeInTheDocument();
    expect(read).toBe('018f0000-0000-7000-8000-000000000009');
  });

  it('sends nothing for an id that is no identifier', async () => {
    let posted = 0;
    server.use(
      http.post('*/api/v1/*', () => {
        posted += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    open(`/open-notification?id=${encodeURIComponent('../auth/logout?')}&to=%2Fworkshop`);
    expect(await screen.findByText('/workshop')).toBeInTheDocument();
    expect(posted).toBe(0);
  });

  it.each(['https://example.test/x', '//example.test/x', '/\\example.test/x', 'javascript:alert(1)'])(
    'does not leave the application for %s',
    async (target) => {
      open(`/open-notification?to=${encodeURIComponent(target)}`);
      expect(await screen.findByText('/dashboard')).toBeInTheDocument();
    },
  );
});

describe('Signed-in devices', () => {
  it('signs out another device but never the one in use', async () => {
    let devices = [
      device({ name: 'Chrome, Android', remembered: true, push: true }),
      device({ id: '018f0000-0000-7000-8000-000000000002', name: 'Firefox, Windows', current: true }),
    ];
    server.use(
      http.get('*/api/v1/auth/devices', () => HttpResponse.json({ items: devices })),
      http.delete('*/api/v1/auth/devices/:id', ({ params }) => {
        devices = devices.filter((item) => item.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<OwnDevicesCard />, '/');
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Firefox, WindowsThis device');
    expect(within(rows[0]).queryByRole('button')).not.toBeInTheDocument();
    expect(rows[1]).toHaveTextContent('Stays signed in · Push on');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out Chrome, Android' }));
    await waitFor(() => expect(screen.queryByText('Chrome, Android')).not.toBeInTheDocument());
  });
});

describe('Stay signed in', () => {
  it('is not offered when the makerspace does not want it', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json({ code: 'unauthenticated' }, { status: 401 })),
      http.get('*/api/v1/public/config', () =>
        HttpResponse.json({ ...defaultPublicConfiguration, staySignedInDays: null }),
      ),
    );
    renderRoute(
      <BrandingProvider>
        <App />
      </BrandingProvider>,
      '/login',
    );
    await screen.findByLabelText('Password');
    await waitFor(() => expect(screen.queryByLabelText(/Don’t ask again/)).not.toBeInTheDocument());
  });

  it('is asked for on the sign-in page and used once there is a session', async () => {
    let signedIn = false;
    let remembered = 0;
    const user = currentUserFixture();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        signedIn ? HttpResponse.json(user) : HttpResponse.json({ code: 'unauthenticated' }, { status: 401 }),
      ),
      http.post('*/api/v1/auth/login', () => {
        signedIn = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/auth/session/remember', () => {
        remembered += 1;
        return HttpResponse.json(user.session);
      }),
    );
    renderRoute(<App />, '/login');
    await userEvent.click(await screen.findByLabelText(/Don’t ask again for 30 days/));
    expect(staySignedInWanted()).toBe(true);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'a password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(remembered).toBe(1));
    expect(staySignedInWanted()).toBe(false);
  });
});

describe('Push on this device', () => {
  it('explains the Home Screen on an iPhone', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)' });
    expect(pushSupport()).toBe('needs-home-screen');
    renderRoute(<PushDeviceCard />, '/');
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
  });

  it('subscribes the browser and keeps the person signed in', async () => {
    let sent: unknown;
    let remembered = false;
    let subscribed = false;
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/x',
      toJSON: () => ({ keys: { p256dh: 'key', auth: 'secret' } }),
      unsubscribe: () => Promise.resolve(true),
    };
    const registration = {
      pushManager: {
        getSubscription: () => Promise.resolve(subscribed ? subscription : null),
        subscribe: () => {
          subscribed = true;
          return Promise.resolve(subscription);
        },
      },
    };
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: () => Promise.resolve('granted') });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: () => Promise.resolve(registration),
        register: () => Promise.resolve(registration),
        ready: Promise.resolve(registration),
      },
    });
    server.use(
      http.get('*/api/v1/auth/devices', () => HttpResponse.json({ items: [device({ current: true, remembered })] })),
      http.get('*/api/v1/me/push', () => HttpResponse.json({ publicKey: 'BAAA' })),
      http.post('*/api/v1/me/push/subscriptions', async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/me/push/subscriptions/sync', () => HttpResponse.json({ enabled: true })),
      http.post('*/api/v1/auth/session/remember', () => {
        remembered = true;
        return HttpResponse.json(currentUserFixture().session);
      }),
    );
    try {
      renderRoute(<PushDeviceCard />, '/');
      expect(await screen.findByLabelText('Also stay signed in for 30 days')).toBeChecked();
      await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(await screen.findByRole('button', { name: 'Turn off' })).toBeInTheDocument();
      expect(sent).toEqual({ endpoint: subscription.endpoint, p256dh: 'key', auth: 'secret' });
      expect(remembered).toBe(true);
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });
});
