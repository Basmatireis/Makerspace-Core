import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { BrandingProvider, defaultPublicConfiguration } from '../branding/branding';
import { LoginPage } from './LoginPage';
import { startMachineScene } from './machine-scene/scene';

vi.mock('./machine-scene/scene', () => ({ startMachineScene: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

function pendingLogin(methods: string[]) {
  return http.post('*/api/v1/auth/login', () =>
    HttpResponse.json(
      { status: 'second_factor_required', methods, expiresAt: '2099-01-01T00:00:00Z' },
      { status: 202 },
    ),
  );
}

describe('second factor during sign-in', () => {
  it('asks for the authenticator code after a 202 and signs in with it', async () => {
    let signedIn = false;
    const completed = vi.fn();
    server.use(
      pendingLogin(['totp', 'recovery_code']),
      http.post('*/api/v1/auth/login/second-factor', async ({ request }) => {
        completed(await request.json());
        signedIn = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('*/api/v1/auth/me', () =>
        signedIn
          ? HttpResponse.json(currentUserFixture())
          : HttpResponse.json({ code: 'unauthenticated', message: 'x' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.type(await screen.findByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const code = await screen.findByLabelText('Authentication code');
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(code).toHaveAttribute('inputmode', 'numeric');
    await user.type(code, '123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    await waitFor(() => expect(completed).toHaveBeenCalledWith({ method: 'totp', code: '123456' }));
  });

  it('switches to a recovery code and explains an expired pending login', async () => {
    const attempts = vi.fn();
    server.use(
      pendingLogin(['totp', 'recovery_code']),
      http.post('*/api/v1/auth/login/second-factor', async ({ request }) => {
        attempts(await request.json());
        return HttpResponse.json({ code: 'second_factor_pending_invalid', message: 'Expired.' }, { status: 401 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.type(await screen.findByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(await screen.findByRole('button', { name: 'Use a recovery code' }));
    await user.type(screen.getByLabelText('Recovery code'), 'ABCD-EFGH-1234');
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    expect(await screen.findByText('This sign-in expired. Start again.')).toBeInTheDocument();
    expect(attempts).toHaveBeenCalledWith({ method: 'recovery_code', code: 'ABCD-EFGH-1234' });
    await user.click(screen.getByRole('button', { name: 'Start again' }));
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
  });

  it('offers a passkey only when the account has one and the browser supports it', async () => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    server.use(pendingLogin(['totp', 'passkey']));
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.type(await screen.findByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('button', { name: 'Use a passkey' })).toBeInTheDocument();
  });
});

describe('passkey sign-in button', () => {
  it('is hidden when the browser has no WebAuthn support', async () => {
    renderRoute(<LoginPage />, '/login');
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('button', { name: 'Sign in with passkey' })).not.toBeInTheDocument();
  });

  it('is shown when WebAuthn is available', async () => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    renderRoute(<LoginPage />, '/login');
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument();
  });
});

describe('sign-in without the web.sign_in permission', () => {
  it('names the reason instead of the generic credentials error', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          { code: 'web_sign_in_not_permitted', message: 'This account may not sign in to the web application.' },
          { status: 403 },
        ),
      ),
      http.get('*/api/v1/auth/me', () => HttpResponse.json({ code: 'unauthenticated', message: 'x' }, { status: 401 })),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.type(await screen.findByLabelText('Email'), 'visitor@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(/may not sign in to the web application/)).toBeInTheDocument();
    expect(screen.queryByText('The credentials are incorrect.')).not.toBeInTheDocument();
  });
});

describe('sign-in with an emailed code', () => {
  it('mails a code, then signs in with it', async () => {
    let signedIn = false;
    const requested = vi.fn();
    const login = vi.fn();
    server.use(
      http.post('*/api/v1/auth/email-code', async ({ request }) => {
        requested(await request.json());
        return new HttpResponse(null, { status: 202 });
      }),
      http.post('*/api/v1/auth/email-code/login', async ({ request }) => {
        login(await request.json());
        signedIn = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('*/api/v1/auth/me', () =>
        signedIn
          ? HttpResponse.json(currentUserFixture())
          : HttpResponse.json({ code: 'unauthenticated', message: 'x' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.click(await screen.findByRole('button', { name: 'Sign in by email' }));
    await user.type(screen.getByLabelText('Email'), 'visitor@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    const code = await screen.findByLabelText('Code');
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(requested).toHaveBeenCalledWith({ email: 'visitor@example.test' });
    await user.type(code, '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in with code' }));

    await waitFor(() => expect(login).toHaveBeenCalledWith({ email: 'visitor@example.test', code: '123456' }));
  });

  it('explains a wrong or expired code without revealing anything else', async () => {
    server.use(
      http.post('*/api/v1/auth/email-code', () => new HttpResponse(null, { status: 202 })),
      http.post('*/api/v1/auth/email-code/login', () =>
        HttpResponse.json({ code: 'invalid_credentials', message: 'Invalid' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.click(await screen.findByRole('button', { name: 'Sign in by email' }));
    await user.type(screen.getByLabelText('Email'), 'visitor@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await user.type(await screen.findByLabelText('Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Sign in with code' }));

    expect(await screen.findByText('The code is not correct or has expired.')).toBeInTheDocument();
  });

  it('asks for the second factor after a 202 like the password sign-in', async () => {
    server.use(
      http.post('*/api/v1/auth/email-code', () => new HttpResponse(null, { status: 202 })),
      http.post('*/api/v1/auth/email-code/login', () =>
        HttpResponse.json(
          { status: 'second_factor_required', methods: ['totp'], expiresAt: '2099-01-01T00:00:00Z' },
          { status: 202 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.click(await screen.findByRole('button', { name: 'Sign in by email' }));
    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await user.type(await screen.findByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in with code' }));

    expect(await screen.findByLabelText('Authentication code')).toBeInTheDocument();
  });

  it('signs in by itself once the link was confirmed on another device', async () => {
    let confirmed = false;
    const signedIn = vi.fn();
    server.use(
      http.post('*/api/v1/auth/email-code', () => new HttpResponse(null, { status: 202 })),
      http.post('*/api/v1/auth/email-code/finish', () => {
        if (!confirmed) return HttpResponse.json({ waiting: true });
        signedIn();
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('*/api/v1/auth/me', () =>
        signedIn.mock.calls.length > 0
          ? HttpResponse.json(currentUserFixture())
          : HttpResponse.json({ code: 'unauthenticated', message: 'x' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderRoute(<LoginPage />, '/login');

    await user.click(await screen.findByRole('button', { name: 'Sign in by email' }));
    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await screen.findByText(/keep this page open/);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(router.state.location.pathname).toBe('/login');
    confirmed = true;
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'), { timeout: 5000 });
    expect(signedIn).toHaveBeenCalledTimes(1);
  });

  it('refuses an invalid address in the browser without sending anything', async () => {
    const requested = vi.fn();
    server.use(
      http.post('*/api/v1/auth/email-code', () => {
        requested();
        return new HttpResponse(null, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<LoginPage />, '/login');

    await user.click(await screen.findByRole('button', { name: 'Sign in by email' }));
    await user.type(screen.getByLabelText('Email'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(requested).not.toHaveBeenCalled();
  });
});

describe('the scene beside the form', () => {
  function sceneWithWebGL() {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    const scene = { setPlaying: vi.fn(), dispose: vi.fn() };
    vi.mocked(startMachineScene).mockReset().mockReturnValue(scene);
    return scene;
  }

  it('plays, can be paused, and stops with the page', async () => {
    const scene = sceneWithWebGL();
    const user = userEvent.setup();
    const { unmount } = renderRoute(<LoginPage />, '/login');

    await waitFor(() => expect(scene.setPlaying).toHaveBeenLastCalledWith(true));
    await user.click(screen.getByRole('button', { name: 'Pause animation' }));
    expect(scene.setPlaying).toHaveBeenLastCalledWith(false);
    await user.click(screen.getByRole('button', { name: 'Play animation' }));
    expect(scene.setPlaying).toHaveBeenLastCalledWith(true);

    unmount();
    expect(scene.dispose).toHaveBeenCalled();
  });

  it('starts paused for people who prefer reduced motion', async () => {
    const scene = sceneWithWebGL();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderRoute(<LoginPage />, '/login');

    expect(await screen.findByRole('button', { name: 'Play animation' })).toBeInTheDocument();
    await waitFor(() => expect(scene.setPlaying).toHaveBeenCalledWith(false));
    expect(scene.setPlaying).not.toHaveBeenCalledWith(true);
  });

  it('leaves the form alone when the browser cannot draw it', async () => {
    sceneWithWebGL();
    vi.mocked(startMachineScene).mockReturnValue(null);
    renderRoute(<LoginPage />, '/login');

    await waitFor(() => expect(startMachineScene).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: /animation/ })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('gives way to a sign-in background of the installation', async () => {
    sceneWithWebGL();
    const configuration = {
      ...defaultPublicConfiguration,
      assets: { ...defaultPublicConfiguration.assets, authenticationBackgroundUrl: '/custom.webp' },
    };
    server.use(http.get('*/api/v1/public/config', () => HttpResponse.json(configuration)));
    renderRoute(
      <BrandingProvider>
        <LoginPage />
      </BrandingProvider>,
      '/login',
    );

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: /animation/ })).not.toBeInTheDocument());
  });
});
