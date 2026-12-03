import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SubmitSurveyResponse } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const visitId = '0192f6f8-743e-7c77-a349-cd07c3e8a941';

const personId = '0192f6f8-743e-7c77-a349-cd07c3e8a942';

function mockKiosk(mode: 'public_tap' | 'authenticated', presence: object) {
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: mode === 'public_tap',
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: ['password', 'pin'],
        checkOutMethods: ['password', 'pin'],
        capabilities: ['nfc'],
        staffDestination: 'login',
        staffToolsEnabled: false,
      }),
    ),
    http.get('*/api/v1/terminal/presence', () => HttpResponse.json(presence)),
  );
}

const adaPresence = {
  items: [{ visitId, displayName: 'Ada L.', checkedInAt: '2026-10-09T12:00:00Z' }],
  count: 1,
};

describe('public kiosk and survey pages', () => {
  it('keeps the visitor kiosk public and performs privacy-conscious tap checkout', async () => {
    let authRequests = 0;
    let checkedOut = false;
    server.use(
      http.get('*/api/v1/auth/me', () => {
        authRequests += 1;
        return HttpResponse.json({ code: 'unauthenticated', message: 'Authentication required' }, { status: 401 });
      }),
      http.post('*/api/v1/terminal/presence/:visitId/check-out', ({ params }) => {
        checkedOut = params.visitId === visitId;
        return HttpResponse.json({
          id: visitId,
          personId,
          displayName: 'Ada Lovelace',
          checkedInAt: '2026-10-09T12:00:00Z',
          checkedOutAt: '2026-10-09T13:00:00Z',
          status: 'checked_out',
          checkInMethod: 'pin',
          checkOutMethod: 'public_tap',
          admissionDecision: 'admitted',
          correctionReason: null,
          version: 2,
        });
      }),
    );
    mockKiosk('public_tap', adaPresence);
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    expect(await screen.findByRole('heading', { name: 'Welcome to the Makerspace' })).toBeInTheDocument();
    const publicName = await screen.findByText('Ada L.');
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Register' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Staff' })).toHaveAttribute('href', '/login');
    expect(authRequests).toBe(0);

    expect(screen.getByText('Tap your name to check out.')).toBeInTheDocument();
    await user.click(publicName);
    // A tap opens the person screen; Check out there leads to the confirmation of the tap check-out.
    expect(await screen.findByRole('heading', { name: 'Ada L.' })).toBeInTheDocument();
    expect(screen.getByText(/Here since/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload files' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check out' }));
    await user.click(await screen.findByRole('button', { name: 'Check out Ada L.' }));
    await waitFor(() => expect(checkedOut).toBe(true));
    expect(await screen.findByRole('heading', { name: 'See you, Ada!' })).toBeInTheDocument();
  });

  it('has no separate registration entry on the check-in screen and shows the PIN length as a counter', async () => {
    mockKiosk('public_tap', adaPresence);
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('0 digits · 6–12')).toBeInTheDocument();
    expect(screen.queryByText('First time here?')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Register' })).not.toBeInTheDocument();
    expect(screen.getByText('0 digits · 6–12')).toBeInTheDocument();
    for (const digit of '1234') await user.click(screen.getByRole('button', { name: digit }));
    expect(screen.getByText('4 digits · 6–12')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('4 digits entered');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'Check out' }));
    expect(screen.queryByRole('link', { name: 'Register' })).not.toBeInTheDocument();
  });

  it('offers the way back to the kiosk on the sign-in page only when coming from the kiosk', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json({ code: 'unauthenticated', message: 'Authentication required' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    mockKiosk('public_tap', adaPresence);
    const first = renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('link', { name: 'Staff' }));
    expect(await screen.findByRole('link', { name: 'Back to kiosk' })).toHaveAttribute('href', '/kiosk');
    first.unmount();

    renderRoute(<App />, '/login');
    expect(await screen.findByRole('heading', { name: /Makerspace|Sign in/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to kiosk' })).not.toBeInTheDocument();
  });

  it('does not offer tap checkout when the kiosk requires credentials', async () => {
    mockKiosk('authenticated', adaPresence);
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    expect(await screen.findByText('Ada L.')).toBeInTheDocument();
    expect(screen.queryByText(/Tap your name/)).not.toBeInTheDocument();

    // The person screen still opens, but offers neither check-out nor uploads.
    await user.click(screen.getByText('Ada L.'));
    expect(await screen.findByRole('heading', { name: 'Ada L.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload files' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'Check out' }));
    expect(await screen.findByLabelText('Login name')).toBeInTheDocument();
  });

  it('renders every supported survey question type and submits typed answers', async () => {
    const token = 'a'.repeat(43);
    let submitted: SubmitSurveyResponse | undefined;
    const questions = [
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a951',
        kind: 'single_choice',
        prompt: 'Purpose',
        required: false,
        position: 1,
        ratingMin: null,
        ratingMax: null,
        options: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8a961', label: 'Making', position: 1 }],
      },
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a952',
        kind: 'multiple_choice',
        prompt: 'Areas',
        required: false,
        position: 2,
        ratingMin: null,
        ratingMax: null,
        options: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8a962', label: 'Wood', position: 1 }],
      },
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a953',
        kind: 'free_text',
        prompt: 'Comments',
        required: false,
        position: 3,
        ratingMin: null,
        ratingMax: null,
        options: [],
      },
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a954',
        kind: 'rating',
        prompt: 'Rating',
        required: false,
        position: 4,
        ratingMin: 1,
        ratingMax: 5,
        options: [],
      },
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a955',
        kind: 'yes_no',
        prompt: 'Return',
        required: false,
        position: 5,
        ratingMin: null,
        ratingMax: null,
        options: [],
      },
    ];
    server.use(
      http.get('*/api/v1/public/surveys/:token', () =>
        HttpResponse.json({
          title: 'Visit feedback',
          introduction: 'Tell us about the visit.',
          anonymous: true,
          questions,
          expiresAt: '2026-10-20T00:00:00Z',
        }),
      ),
      http.post('*/api/v1/public/surveys/:token', async ({ request }) => {
        submitted = (await request.json()) as SubmitSurveyResponse;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/survey/${token}`);

    expect(await screen.findByRole('heading', { name: 'Visit feedback' })).toBeInTheDocument();
    for (const prompt of ['Purpose', 'Areas', 'Comments', 'Rating', 'Return']) {
      expect(screen.getByText(new RegExp(prompt))).toBeInTheDocument();
    }
    expect(screen.getByText('Your response is stored without a person identifier.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Comments/), 'Helpful team');
    await user.click(screen.getByLabelText('Yes'));
    await user.click(screen.getByRole('button', { name: 'Submit response' }));

    await waitFor(() =>
      expect(submitted?.answers).toEqual([
        { questionId: questions[2].id, optionIds: [], textValue: 'Helpful team' },
        { questionId: questions[4].id, optionIds: [], booleanValue: true },
      ]),
    );
    expect(await screen.findByRole('heading', { name: 'Thank you' })).toBeInTheDocument();
  });
});
