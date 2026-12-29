import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { SignInLinkPage } from './SignInLinkPage';

const proof = { email: 'ada@example.test', code: '123456' };
const approved = vi.fn();
const signedIn = vi.fn();

function open(link: object | null, login?: (body: { purpose?: string }) => Response) {
  server.use(
    http.post('*/api/v1/auth/email-code/lookup', async ({ request }) => {
      expect(await request.json()).toEqual(proof);
      return link
        ? HttpResponse.json({ device: 'Firefox, Windows', requestedAt: '2026-12-28T16:45:00Z', ...link })
        : HttpResponse.json({ code: 'invalid_credentials', message: 'x' }, { status: 401 });
    }),
    http.post('*/api/v1/auth/email-code/approve', async ({ request }) => {
      approved(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/v1/auth/email-code/login', async ({ request }) => {
      const body = (await request.json()) as { purpose?: string };
      signedIn(body);
      return login?.(body) ?? new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture())),
  );
  window.history.replaceState(null, '', '/sign-in-link#email=ada%40example.test&code=123456');
  return renderRoute(<SignInLinkPage />, '/sign-in-link');
}

describe('the link of a sign-in mail', () => {
  beforeEach(() => {
    approved.mockReset();
    signedIn.mockReset();
  });

  it('on another device signs in the browser that asked, and only after a press', async () => {
    open({ sameBrowser: false, waiting: true });
    const confirm = await screen.findByRole('button', { name: 'Yes, sign in there' });
    expect(screen.getByText('Firefox, Windows')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(approved).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(await screen.findByText('Confirmed')).toBeInTheDocument();
    expect(approved).toHaveBeenCalledWith(proof);
    expect(signedIn).not.toHaveBeenCalled();
  });

  it('can sign in the device that opened it instead', async () => {
    const { router } = open({ sameBrowser: false, waiting: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in on this device instead' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(approved).not.toHaveBeenCalled();
  });

  it('needs no press in the browser that asked', async () => {
    const { router } = open({ sameBrowser: true, waiting: true });
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(signedIn).toHaveBeenCalledWith(proof);
  });

  it('sends a visitor to their notification settings', async () => {
    const { router } = open({ sameBrowser: true, waiting: true }, (body) =>
      body.purpose
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json({ code: 'web_sign_in_not_permitted', message: 'x' }, { status: 403 }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/notification-settings'));
  });

  it('confirms nothing for a mail nobody waits for', async () => {
    open({ sameBrowser: false, waiting: false, device: null });
    expect(await screen.findByRole('button', { name: 'Sign in on this device' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, sign in there' })).not.toBeInTheDocument();
  });

  it('explains a link that no longer works', async () => {
    open(null);
    expect(await screen.findByText('This link does not work')).toBeInTheDocument();
  });
});
