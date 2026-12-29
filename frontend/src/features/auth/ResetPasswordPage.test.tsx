import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { renderRoute } from '../../test/render';
import { EmailVerificationPage, ResetPasswordPage } from './ResetPasswordPage';

describe('password reset code handling', () => {
  it('uses an enumeration-safe request followed by one-time code completion', async () => {
    const requested = vi.fn();
    const completed = vi.fn();
    server.use(
      http.post('*/api/v1/auth/password-reset/request', async ({ request }) => {
        requested(await request.json());
        return new HttpResponse(null, { status: 202 });
      }),
      http.post('*/api/v1/auth/password-reset/complete-code', async ({ request }) => {
        completed(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { queryClient } = renderRoute(<ResetPasswordPage />, '/reset-password');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Login email'), 'member@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a reset link' }));
    await waitFor(() => expect(requested).toHaveBeenCalledWith({ email: 'member@example.test' }));
    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(screen.queryByLabelText('New password', { exact: true })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enter the code from the email instead' }));
    await user.type(screen.getByLabelText('Reset code'), 'ABCD2345');
    await user.type(screen.getByLabelText('New password', { exact: true }), 'Workshop satellite passphrase 48');
    await user.type(screen.getByLabelText('Confirm new password'), 'Workshop satellite passphrase 48');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    await waitFor(() =>
      expect(completed).toHaveBeenCalledWith({
        email: 'member@example.test',
        code: 'ABCD2345',
        newPassword: 'Workshop satellite passphrase 48',
      }),
    );
    expect(await screen.findByRole('link', { name: 'Continue to sign in' })).toBeInTheDocument();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(2);
    for (const mutation of queryClient.getMutationCache().getAll()) {
      expect(mutation.state.variables).toBeUndefined();
    }
  });
});

describe('emailed links', () => {
  it('ask only for the new password and remove the code from the address bar', async () => {
    const completed = vi.fn();
    server.use(
      http.post('*/api/v1/auth/password-reset/complete-code', async ({ request }) => {
        completed(await request.json());
        return completed.mock.calls.length === 1
          ? HttpResponse.json({ code: 'challenge_invalid', message: 'x' }, { status: 409 })
          : new HttpResponse(null, { status: 204 });
      }),
    );
    window.history.replaceState(null, '', '/reset-password#email=member%40example.test&code=ABCD2345');
    renderRoute(<ResetPasswordPage />, '/reset-password');
    const user = userEvent.setup();
    expect(screen.getByLabelText('Login email')).toHaveValue('member@example.test');
    expect(screen.queryByLabelText('Reset code')).not.toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(window.location.pathname).toBe('/reset-password');
    await user.type(screen.getByLabelText('New password', { exact: true }), 'Workshop satellite passphrase 48');
    await user.type(screen.getByLabelText('Confirm new password'), 'Workshop satellite passphrase 48');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() =>
      expect(completed).toHaveBeenCalledWith({
        email: 'member@example.test',
        code: 'ABCD2345',
        newPassword: 'Workshop satellite passphrase 48',
      }),
    );
    // A link that no longer works leads to a new one.
    await user.click(await screen.findByRole('button', { name: 'Get a new link' }));
    expect(screen.getByRole('button', { name: 'Email me a reset link' })).toBeInTheDocument();
  });

  it('opens manual reset links with the code prefilled and the email blank', async () => {
    window.history.replaceState(null, '', '/reset-password#code=ABCD2345');
    renderRoute(<ResetPasswordPage />, '/reset-password');
    expect(screen.getByLabelText('Login email')).toHaveValue('');
    expect(await screen.findByLabelText('Reset code')).toHaveValue('ABCD2345');
    await waitFor(() => expect(window.location.hash).toBe(''));
  });

  it('prefill the verification code from the fragment', async () => {
    window.history.replaceState(null, '', '/verify-email#email=member%40example.test&code=ABCD2345');
    renderRoute(<EmailVerificationPage />, '/verify-email');
    expect(screen.getByLabelText('Verification code')).toHaveValue('ABCD2345');
    await waitFor(() => expect(window.location.hash).toBe(''));
  });
});

describe('standalone email verification', () => {
  it('normalizes the one-time code and clears secret mutation variables after completion', async () => {
    const completed = vi.fn();
    server.use(
      http.post('*/api/v1/auth/email-verification/complete', async ({ request }) => {
        completed(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { queryClient } = renderRoute(<EmailVerificationPage />, '/verify-email?email=member%40example.test');
    const user = userEvent.setup();

    expect(screen.getByLabelText('Login email')).toHaveValue('member@example.test');
    await user.type(screen.getByLabelText('Verification code'), 'abcd2345');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));

    await waitFor(() =>
      expect(completed).toHaveBeenCalledWith({
        email: 'member@example.test',
        code: 'ABCD2345',
      }),
    );
    expect(await screen.findByText('Email verified')).toBeInTheDocument();
    const mutations = queryClient.getMutationCache().getAll();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].state.variables).toBeUndefined();
  });
});
