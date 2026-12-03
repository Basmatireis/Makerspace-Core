import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { VisitorEnrollmentSubmission } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

vi.mock('../../app/pdf/renderPdf', () => ({
  renderPdf: async (url: string, container: HTMLElement, _signal: AbortSignal, onFirstPage: () => void) => {
    container.textContent = `Mock PDF viewer ${url}`;
    onFirstPage();
  },
}));

const versionId = '0192f6f8-743e-7c77-a349-cd07c3e8ab01';
const newsId = '0192f6f8-743e-7c77-a349-cd07c3e8ab21';
const baseUrl = '*/api/v1/visitor-enrollment';

function mockKiosk(methods: string[] = ['email_code']) {
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: false,
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: methods,
        checkOutMethods: methods,
        capabilities: ['nfc'],
        staffDestination: 'login',
        staffToolsEnabled: false,
      }),
    ),
    http.get('*/api/v1/terminal/presence', () => HttpResponse.json({ items: [], count: 0 })),
  );
}

function enrollmentState(overrides: Record<string, unknown> = {}) {
  return {
    email: 'nora@example.test',
    emailVerified: true,
    capabilities: ['nfc'],
    labRulesRequired: false,
    currentLabRules: null,
    consentCategories: [],
    expiresAt: '2026-09-20T12:15:00Z',
    ...overrides,
  };
}

const created = {
  personId: '0192f6f8-743e-7c77-a349-cd07c3e8ab02',
  accountId: '0192f6f8-743e-7c77-a349-cd07c3e8ab03',
  accountStatus: 'enabled',
  admission: 'admitted',
  attendance: 'checked_in',
};

const started = { expiresAt: '2026-09-20T12:15:00Z' };

async function enterEmail(user: ReturnType<typeof userEvent.setup>, address: string) {
  await user.click(await screen.findByRole('button', { name: 'Check in' }));
  await user.type(await screen.findByLabelText('Email'), address);
}

// Mails a code, enters it and lands where the check-in answer sends the visitor.
async function sendAndSubmitCode(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Send code' }));
  await user.type(await screen.findByLabelText('Code'), '123456');
  await user.click(screen.getAllByRole('button', { name: 'Check in' }).at(-1) as HTMLElement);
}

function serveRegistrationStart(address = 'nora@example.test') {
  server.use(
    http.post('*/api/v1/terminal/email-code', () => new HttpResponse(null, { status: 202 })),
    http.post('*/api/v1/terminal/check-in/email-code', () => HttpResponse.json(started, { status: 202 })),
    http.get(`${baseUrl}/state`, () => HttpResponse.json(enrollmentState({ email: address }))),
  );
}

describe('kiosk registration after an unknown email code', () => {
  it('opens the registration with the verified email read-only and ends on the welcome screen', async () => {
    let submission: (VisitorEnrollmentSubmission & Record<string, unknown>) | undefined;
    mockKiosk();
    serveRegistrationStart();
    server.use(
      http.get(`${baseUrl}/state`, () =>
        HttpResponse.json(
          enrollmentState({
            labRulesRequired: true,
            currentLabRules: { id: versionId, humanRevision: '2026-09', effectiveAt: '2026-09-01T00:00:00Z' },
            consentCategories: [
              { id: newsId, name: 'News & events', description: 'Workshops and events.', basis: 'consent' },
            ],
          }),
        ),
      ),
      http.post(`${baseUrl}/submissions`, async ({ request }) => {
        submission = (await request.json()) as VisitorEnrollmentSubmission & Record<string, unknown>;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);

    expect(await screen.findByRole('heading', { name: 'About you' })).toHaveFocus();
    expect(screen.getByText('Visitor registration · Step 1 of 3')).toBeInTheDocument();
    const email = screen.getByLabelText('Email');
    expect(email).toHaveValue('nora@example.test');
    expect(email).toHaveAttribute('readonly');
    // No email or code step any more, and no photo step on a device without camera or upload.
    expect(screen.queryByText('Code')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('First name'), 'Nora');
    await user.type(screen.getByLabelText('Last name'), 'Nophoto');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('heading', { name: 'Messages' })).toBeInTheDocument();
    expect(screen.getByText(/Which messages may we send to nora@example.test\?/)).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'News & events' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.click(await screen.findByRole('button', { name: 'View current Lab Rules PDF' }));
    expect(await screen.findByText(/Mock PDF viewer/)).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('dialog', { name: 'Lab Rules, revision 2026-09' })).getByRole('button', {
        name: 'Close',
      }),
    );
    await user.click(screen.getByLabelText('I have read and accept the Lab Rules'));
    await user.click(screen.getByRole('button', { name: 'Register and check in' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, Nora!' })).toBeInTheDocument();
    expect(submission).toMatchObject({
      firstName: 'Nora',
      lastName: 'Nophoto',
      labRulesAccepted: true,
      consents: [{ categoryId: newsId, granted: true }],
    });
    for (const field of ['email', 'code', 'roleId', 'pin', 'authMethods']) expect(submission).not.toHaveProperty(field);
  });

  it('registers right away when only the names are needed', async () => {
    mockKiosk();
    serveRegistrationStart();
    server.use(http.post(`${baseUrl}/submissions`, () => HttpResponse.json(created, { status: 201 })));
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);

    expect(await screen.findByText('Visitor registration · Step 1 of 1')).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Register and check in' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('First name'), 'Nora');
    await user.type(screen.getByLabelText('Last name'), 'Nophoto');
    await user.click(submit);
    expect(await screen.findByRole('heading', { name: 'Welcome, Nora!' })).toBeInTheDocument();
  });

  it('goes back to the check-in screen on Back to check-in', async () => {
    mockKiosk();
    serveRegistrationStart();
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);
    await user.click(await screen.findByRole('button', { name: 'Back to check-in' }));
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('asks again when a newer Lab Rules revision became effective during registration', async () => {
    const newVersionId = '0192f6f8-743e-7c77-a349-cd07c3e8ab09';
    let revision = { id: versionId, humanRevision: '2026-09', effectiveAt: '2026-09-01T00:00:00Z' };
    const submissions: VisitorEnrollmentSubmission[] = [];
    mockKiosk();
    serveRegistrationStart();
    server.use(
      http.get(`${baseUrl}/state`, () =>
        HttpResponse.json(enrollmentState({ labRulesRequired: true, currentLabRules: revision })),
      ),
      http.post(`${baseUrl}/submissions`, async ({ request }) => {
        submissions.push((await request.json()) as VisitorEnrollmentSubmission);
        if (submissions.length === 1) {
          revision = { id: newVersionId, humanRevision: '2026-10', effectiveAt: '2026-10-01T00:00:00Z' };
          return HttpResponse.json({ code: 'lab_rules_changed', message: 'Changed' }, { status: 409 });
        }
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const accept = async () => {
      await user.click(await screen.findByRole('button', { name: 'View current Lab Rules PDF' }));
      expect(await screen.findByText(/Mock PDF viewer/)).toBeInTheDocument();
      await user.click(
        within(screen.getByRole('dialog', { name: /Lab Rules, revision/ })).getByRole('button', { name: 'Close' }),
      );
      await waitFor(() => expect(screen.queryByText(/Mock PDF viewer/)).not.toBeInTheDocument());
      await user.click(screen.getByLabelText('I have read and accept the Lab Rules'));
    };
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);
    await user.type(await screen.findByLabelText('First name'), 'Nora');
    await user.type(screen.getByLabelText('Last name'), 'Nophoto');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await accept();
    await user.click(screen.getByRole('button', { name: 'Register and check in' }));

    expect(await screen.findByText('The Lab Rules changed')).toBeInTheDocument();
    expect(await screen.findByText(/Read the current Lab Rules \(revision 2026-10\)/)).toBeInTheDocument();
    expect(screen.getByLabelText('I have read and accept the Lab Rules')).toBeDisabled();
    await accept();
    await user.click(screen.getByRole('button', { name: 'Register and check in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Nora!' })).toBeInTheDocument();
    expect(submissions).toHaveLength(2);
  });

  it('says the registration timed out when the context is gone', async () => {
    mockKiosk();
    serveRegistrationStart();
    server.use(
      http.post(`${baseUrl}/submissions`, () =>
        HttpResponse.json({ code: 'invalid_session', message: 'Expired' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);
    await user.type(await screen.findByLabelText('First name'), 'Nora');
    await user.type(screen.getByLabelText('Last name'), 'Nophoto');
    await user.click(screen.getByRole('button', { name: 'Register and check in' }));

    expect(await screen.findByText('Your registration timed out. Start again with your email.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to check-in' }));
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('shows the timeout message when the registration state cannot be loaded', async () => {
    mockKiosk();
    serveRegistrationStart();
    server.use(
      http.get(`${baseUrl}/state`, () =>
        HttpResponse.json({ code: 'invalid_session', message: 'Expired' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await sendAndSubmitCode(user);
    expect(await screen.findByText('Your registration timed out. Start again with your email.')).toBeInTheDocument();
  });
});

describe('kiosk email code request', () => {
  it('sends the purpose and only enables Send code for a plausible address', async () => {
    const bodies: unknown[] = [];
    mockKiosk();
    server.use(
      http.post('*/api/v1/terminal/email-code', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    const email = await screen.findByLabelText('Email');
    await user.type(email, 'nora@example');
    expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled();
    await user.type(email, '.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(screen.getByText(/No code\? Check your spam folder and the address above/)).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'nora@example.test', purpose: 'check_in' }]);
  });

  it('asks for a check-out code with the check-out purpose', async () => {
    const bodies: unknown[] = [];
    mockKiosk();
    server.use(
      http.post('*/api/v1/terminal/email-code', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await user.click(await screen.findByRole('button', { name: 'Check out' }));
    await user.type(await screen.findByLabelText('Email'), 'nora@example.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'nora@example.test', purpose: 'check_out' }]);
  });

  it.each([
    [422, 'email_invalid', 'Enter a valid email address.', null],
    [422, 'email_domain_unreachable', 'This domain does not receive email. Check the address for typos.', null],
    [
      503,
      'mail_server_unreachable',
      'Please tell a supervisor: the kiosk cannot reach the mail server.',
      'Emails cannot be sent right now',
    ],
    [
      503,
      'mail_unavailable',
      'Please tell a supervisor: sending email is switched off.',
      'Emails cannot be sent right now',
    ],
  ])('shows %i %s and stays on the email step', async (status, code, text, title) => {
    mockKiosk();
    server.use(
      http.post('*/api/v1/terminal/email-code', () => HttpResponse.json({ code, message: 'Refused' }, { status })),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');
    await enterEmail(user, 'nora@example.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    if (title) expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument();
  });
});
