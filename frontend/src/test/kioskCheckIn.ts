import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { server } from './server';

/**
 * Checks in at the kiosk the only way there is: type the email address, have a code mailed (answered 202 here) and
 * enter it. The caller mocks `POST /terminal/check-in/email-code`.
 */
export async function checkInWithEmailCode(
  user: ReturnType<typeof userEvent.setup>,
  email = 'grace@example.test',
  code = '123456',
) {
  server.use(http.post('*/api/v1/terminal/email-code', () => new HttpResponse(null, { status: 202 })));
  await user.click(await screen.findByRole('button', { name: 'Check in' }));
  await user.type(await screen.findByLabelText('Email'), email);
  await user.click(screen.getByRole('button', { name: 'Send code' }));
  await user.type(await screen.findByLabelText('Code'), code);
  await user.click(screen.getAllByRole('button', { name: 'Check in' }).at(-1) as HTMLElement);
}
