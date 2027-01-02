import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Account, CreateAccountRequest, PersonStatistics } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import {
  accountFixture,
  accountMutationFixture,
  currentUserFixture,
  otherPersonId,
  personFixture,
  roleFixture,
} from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

describe('User detail page', () => {
  it('confirms role removal and keeps the role privilege boundary visible', async () => {
    const role = roleFixture();
    let person = personFixture({ roles: [{ id: role.id, name: role.name, systemKey: null }] });
    let removalBody: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.peoplerolesassign, PermissionId.rolesread]),
        ),
      ),
      http.get('*/api/v1/roles', () => HttpResponse.json({ items: [role], nextCursor: null })),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(person)),
      http.delete('*/api/v1/people/:personId/roles/:roleId', async ({ request }) => {
        removalBody = await request.json();
        person = { ...person, roles: [], version: 2 };
        return HttpResponse.json(person);
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: `Remove ${role.name} role` }, { timeout: 5000 }));
    const dialog = screen.getByRole('alertdialog', { name: `Remove ${role.name}?` });
    expect(within(dialog).getByText(/permissions granted by this role will no longer apply/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(removalBody).toBeUndefined();

    await user.click(within(dialog).getByRole('button', { name: 'Remove role' }));
    await waitFor(() => expect(removalBody).toEqual({ expectedVersion: 1 }));
    await waitFor(() => expect(screen.getByText('No roles yet.')).toBeInTheDocument());
  });

  it('edits the details in place and saves only what changed', async () => {
    let request: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.peopleupdateall])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
      http.patch(`*/api/v1/people/${otherPersonId}`, async ({ request: sent }) => {
        request = await sent.json();
        return HttpResponse.json(personFixture({ phone: '+43 660 1', version: 2 }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Grace Hopper' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Breadcrumb')).getByRole('link', { name: 'People' })).toBeInTheDocument();
    const details = screen.getByRole('form', { name: 'Details' });
    expect(within(details).getByRole('button', { name: 'Save' })).toBeDisabled();
    const phone = within(details).getByLabelText('Phone');
    await user.clear(phone);
    await user.type(phone, '+43 660 1');
    await user.click(within(details).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(request).toEqual({ expectedVersion: 1, phone: '+43 660 1' }));
    expect(await screen.findByText('Details saved')).toBeInTheDocument();
  });

  it('shows the statistics of the person, each part only when the API sends it', async () => {
    let sent: PersonStatistics = { memberSince: '2025-01-01', membership: null };
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
      http.get(`*/api/v1/people/${otherPersonId}/statistics`, () => HttpResponse.json(sent)),
    );
    const first = renderRoute(<App />, `/people/${otherPersonId}?tab=statistics`);
    expect(await screen.findByText('Joined')).toBeInTheDocument();
    expect(screen.queryByText('Event shifts')).not.toBeInTheDocument();
    expect(screen.queryByText('Machine time')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent jobs')).not.toBeInTheDocument();
    first.unmount();

    sent = { ...sent, openDaysStaffed: 14, openDayHours: 56, lastStaffedAt: null, recentJobs: [], recentOrders: [] };
    renderRoute(<App />, `/people/${otherPersonId}?tab=statistics`);
    expect(await screen.findByText('56 hours staffed')).toBeInTheDocument();
    expect(screen.queryByText('Event shifts')).not.toBeInTheDocument();
    expect(screen.getByText('No jobs yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All orders' })).toHaveAttribute(
      'href',
      `/orders?customer=${otherPersonId}`,
    );
    expect(screen.getByRole('link', { name: 'All jobs' }).getAttribute('href')).toContain(`customer=${otherPersonId}`);
  });

  it('shows the details read-only without people.update.all', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);

    const details = await screen.findByRole('form', { name: 'Details' });
    expect(within(details).getByLabelText('First name')).toHaveAttribute('readonly');
    expect(within(details).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(within(details).queryByLabelText('Matriculation number')).not.toBeInTheDocument();
  });

  it('shows a recipient-owned invitation link in a modal when the person has no email yet', async () => {
    let person = personFixture({ account: null, email: null });
    let account: Account | undefined;
    let accountRequest: CreateAccountRequest | undefined;
    let invitationRequested = false;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountscreate,
            PermissionId.accountspasswordenrollall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(person)),
      http.post(`*/api/v1/people/${otherPersonId}/account`, async ({ request }) => {
        accountRequest = (await request.json()) as CreateAccountRequest;
        account = accountFixture({
          loginEmail: accountRequest.loginEmail,
          status: 'enabled',
          passwordStatus: 'not_set',
          authIdentities: [
            {
              id: '0192f6f8-743e-7c77-a349-cd07c3e8a909',
              kind: 'password',
              displayIdentifier: String(accountRequest.loginEmail),
              verifiedAt: null,
              disabledAt: null,
              usable: false,
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
        });
        person = { ...person, account };
        return HttpResponse.json(accountMutationFixture(account), { status: 201 });
      }),
      http.get('*/api/v1/accounts/:accountId', () =>
        account
          ? HttpResponse.json(account)
          : HttpResponse.json({ code: 'not_found', message: 'Missing' }, { status: 404 }),
      ),
      http.post('*/api/v1/accounts/:accountId/invitations', async () => {
        invitationRequested = true;
        account = { ...account!, provisioningSource: 'invitation', version: 2 };
        person = { ...person, account };
        return HttpResponse.json(
          {
            account,
            expiresAt: '2026-01-01T00:30:00Z',
            deliveryStatus: 'manual',
            setupUrl: '/complete-invitation#account=example&code=secret',
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    const createDialog = screen.getByRole('dialog');
    const loginEmail = within(createDialog).getByLabelText('Email');
    await user.clear(loginEmail);
    await user.type(loginEmail, '  member@example.test  ');
    await user.click(within(createDialog).getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(accountRequest).toEqual({
        loginEmail: 'member@example.test',
        expectedVersion: 1,
      }),
    );
    expect((await screen.findAllByText('member@example.test')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Send invitation' }));
    const invitationDialog = screen.getByRole('dialog');
    await user.click(within(invitationDialog).getByRole('button', { name: 'Send invitation' }));

    await waitFor(() => expect(invitationRequested).toBe(true));
    const manualLinkDialog = await screen.findByRole('dialog', { name: 'Manual setup link created' });
    expect(within(manualLinkDialog).getByLabelText('One-time setup link')).toHaveValue(
      `${window.location.origin}/complete-invitation#account=example&code=secret`,
    );
    await user.click(within(manualLinkDialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByLabelText('One-time setup link')).not.toBeInTheDocument());
  });

  it("prefills the new account's login email from the person's email", async () => {
    let person = personFixture({ account: null, email: 'grace@example.test' });
    let accountRequest: CreateAccountRequest | undefined;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountscreate]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(person)),
      http.post(`*/api/v1/people/${otherPersonId}/account`, async ({ request }) => {
        accountRequest = (await request.json()) as CreateAccountRequest;
        const account = accountFixture({ loginEmail: accountRequest.loginEmail, status: 'enabled' });
        person = { ...person, account };
        return HttpResponse.json(accountMutationFixture(account), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    const createDialog = screen.getByRole('dialog');
    expect(within(createDialog).getByLabelText('Email')).toHaveValue('grace@example.test');
    await user.click(within(createDialog).getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(accountRequest).toEqual({ loginEmail: 'grace@example.test', expectedVersion: 1 }));
  });

  it('does not create an account without an email', async () => {
    let requested = false;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountscreate]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () =>
        HttpResponse.json(personFixture({ account: null, email: null, phone: '+43 660 123456' })),
      ),
      http.post(`*/api/v1/people/${otherPersonId}/account`, () => {
        requested = true;
        return HttpResponse.json(accountMutationFixture(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    const createDialog = screen.getByRole('dialog');
    await user.click(within(createDialog).getByRole('button', { name: 'Create account' }));

    expect(await within(createDialog).findByText('Enter an email address.')).toBeInTheDocument();
    expect(requested).toBe(false);
  });

  it('warns about an account without a login email and offers to set one', async () => {
    const account = accountFixture({ loginEmail: null, passwordStatus: 'not_set', authIdentities: [] });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountslogin_emailupdate,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}`);

    expect(await screen.findByText('This account has no login email')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set login email' }));
    expect(await screen.findByRole('heading', { name: 'Set login email' })).toBeInTheDocument();
  });

  it('saves the email of an account holder through the login-email operation', async () => {
    let loginEmailRequest: unknown;
    let personRequest: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.peopleupdateall,
            PermissionId.accountsread,
            PermissionId.accountslogin_emailupdate,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () =>
        HttpResponse.json(personFixture({ account: accountFixture(), email: 'grace@example.test' })),
      ),
      http.put('*/api/v1/accounts/:accountId/login-email', async ({ request }) => {
        loginEmailRequest = await request.json();
        return HttpResponse.json(accountMutationFixture());
      }),
      http.patch(`*/api/v1/people/${otherPersonId}`, async ({ request }) => {
        personRequest = await request.json();
        return HttpResponse.json(personFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}`);

    await user.click(await screen.findByRole('button', { name: 'Change email' }));
    const dialog = await screen.findByRole('dialog');
    const email = within(dialog).getByRole('textbox');
    await user.clear(email);
    await user.type(email, 'new@example.test');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(loginEmailRequest).toEqual({ loginEmail: 'new@example.test', expectedVersion: 1 }));
    expect(personRequest).toBeUndefined();
  });

  it('locks the email of an account holder without the login-email permission', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.peopleupdateall, PermissionId.accountsread]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () =>
        HttpResponse.json(personFixture({ account: accountFixture() })),
      ),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);

    const details = await screen.findByRole('form', { name: 'Details' });
    expect(within(details).getByText('They sign in with it.')).toBeInTheDocument();
    expect(within(details).queryByRole('textbox', { name: 'Email' })).not.toBeInTheDocument();
    expect(within(details).queryByRole('button', { name: 'Change email' })).not.toBeInTheDocument();
  });

  it('lets only people.update.all holders edit the member-since date', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.peopleupdateall])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);
    expect(await screen.findByLabelText('Member since')).toHaveValue('01.01.2026');
  });

  it('activates an identity-free Account and keeps saying that no sign-in is set up', async () => {
    let account = accountFixture({
      loginEmail: null,
      status: 'disabled',
      passwordStatus: 'not_set',
      authIdentities: [],
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountsenable]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      http.post('*/api/v1/accounts/:accountId/enable', () => {
        account = { ...account, status: 'enabled', version: account.version + 1 };
        return HttpResponse.json(accountMutationFixture(account));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    const unblock = await screen.findByRole('button', { name: 'Unblock' });
    expect(screen.getByText('No way to sign in is set up')).toBeInTheDocument();
    expect(screen.getByText(/^Blocked, cannot sign in\./)).toBeInTheDocument();
    await user.click(unblock);
    await waitFor(() => expect(screen.queryByText(/^Blocked/)).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Unblock' })).not.toBeInTheDocument();
    expect(screen.getByText('No way to sign in is set up')).toBeInTheDocument();
  });

  it('keeps activation available when a usable OIDC identity exists', async () => {
    const account = accountFixture({
      loginEmail: null,
      status: 'disabled',
      passwordStatus: 'not_set',
      authIdentities: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a920',
          kind: 'oidc',
          providerSlug: 'tugraz',
          displayIdentifier: 'Phone Only · TU Graz',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountsenable]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
    );
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    expect(await screen.findByText('Phone Only · TU Graz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unblock' })).toBeEnabled();
    expect(screen.queryByText('No way to sign in is set up')).not.toBeInTheDocument();
  });

  it('removes an authentication method without changing the account lifecycle state', async () => {
    let account = accountFixture();
    let person = personFixture({ account });
    let removedIdentityId: string | undefined;
    let removalBody: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountspasswordremoveall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(person)),
      http.delete('*/api/v1/accounts/:accountId/auth-identities/:identityId', async ({ params, request }) => {
        removedIdentityId = String(params.identityId);
        removalBody = await request.json();
        account = {
          ...account,
          loginEmail: null,
          passwordStatus: 'not_set',
          authIdentities: account.authIdentities.filter((identity) => identity.id !== removedIdentityId),
          version: account.version + 1,
        };
        person = { ...person, account };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: 'More for the password' }));
    await user.click(await screen.findByText('Remove password'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/^Remove .*password.*\?$/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/The account itself stays/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(removedIdentityId).toBe('0192f6f8-743e-7c77-a349-cd07c3e8a906'));
    expect(removalBody).toEqual({ expectedVersion: 1 });
    await waitFor(() => expect(screen.queryByText('grace.login@example.test')).not.toBeInTheDocument());
    expect(screen.getByText('No way to sign in is set up')).toBeInTheDocument();
    expect(screen.queryByText(/^Blocked/)).not.toBeInTheDocument();
  });

  it('switches sign-in with an emailed code for an account with accounts.email_code.manage.all only', async () => {
    const account = accountFixture({ emailCodeEnabled: false });
    let body: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountsemail_codemanageall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      http.put('*/api/v1/accounts/:accountId/email-code', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          accountMutationFixture({ ...account, emailCodeEnabled: true, version: account.version + 1 }),
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('switch', { name: 'Code by email' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: account.version }));
  });

  it('hides the emailed-code switch without accounts.email_code.manage.all', async () => {
    const account = accountFixture({ emailCodeEnabled: false });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
    );
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    expect(await screen.findByText('Code by email')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Code by email' })).not.toBeInTheDocument();
  });

  describe('sending a sign-in code', () => {
    const arrange = (permissions: PermissionId[], account = accountFixture({ emailCodeEnabled: true })) => {
      server.use(
        http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
        http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      );
      renderRoute(<App />, `/people/${otherPersonId}?tab=account`);
    };
    const manage = [PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountsemail_codemanageall];

    it('mails a code and confirms the address', async () => {
      let called = false;
      server.use(
        http.post('*/api/v1/accounts/:accountId/email-code/send', () => {
          called = true;
          return HttpResponse.json({ delivery: 'sent', address: 'grace@example.test' });
        }),
      );
      const user = userEvent.setup();
      arrange(manage);
      await user.click(await screen.findByRole('button', { name: 'Send sign-in code' }));
      expect(await screen.findByText('Sign-in code sent to grace@example.test')).toBeInTheDocument();
      expect(called).toBe(true);
    });

    it('shows failed delivery and rate limiting', async () => {
      let calls = 0;
      server.use(
        http.post('*/api/v1/accounts/:accountId/email-code/send', () => {
          calls += 1;
          return calls === 1
            ? HttpResponse.json({ delivery: 'failed' })
            : HttpResponse.json(
                { code: 'email_code_rate_limited', message: 'Too many', details: [], requestId: 'r' },
                { status: 429, headers: { 'Retry-After': '900' } },
              );
        }),
      );
      const user = userEvent.setup();
      arrange(manage);
      await user.click(await screen.findByRole('button', { name: 'Send sign-in code' }));
      expect(await screen.findByText('Code not delivered')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Send sign-in code' }));
      expect(await screen.findByText(/Five codes were already requested/)).toBeInTheDocument();
    });

    it('is hidden without the permission and while the method is off', async () => {
      arrange([PermissionId.peoplereadall, PermissionId.accountsread]);
      expect(await screen.findByText('Code by email')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send sign-in code' })).not.toBeInTheDocument();
    });

    it('is hidden while the method is off', async () => {
      arrange(manage, accountFixture({ emailCodeEnabled: false }));
      expect(await screen.findByRole('switch', { name: 'Code by email' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send sign-in code' })).not.toBeInTheDocument();
    });
  });

  it('collects what is missing, the open days and the way to sign in on their tabs', async () => {
    const account = accountFixture({
      authIdentities: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a906',
          kind: 'password',
          displayIdentifier: 'grace.login@example.test',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a908',
          kind: 'oidc',
          providerSlug: 'tugraz',
          displayIdentifier: 'Grace Hopper · TU Graz',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.peoplereadmatriculation,
            PermissionId.accountsread,
            PermissionId.peoplerolesassign,
            PermissionId.rolesread,
            PermissionId.open_daysread_assignments,
            PermissionId.laborordnungconfirmationsread,
            PermissionId.supervisor_dashboardread,
          ]),
        ),
      ),
      http.get('*/api/v1/roles', () =>
        HttpResponse.json({
          items: [roleFixture({ name: 'Supervisor', systemKey: 'supervisor' })],
          nextCursor: null,
        }),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () =>
        HttpResponse.json(
          personFixture({
            account,
            roles: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8a903', name: 'Workshop supervisors', systemKey: null }],
          }),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}/makerspace-status`, () =>
        HttpResponse.json({
          upcomingOpenDayAssignments: [
            {
              assignmentId: '0192f6f8-743e-7c77-a349-cd07c3e8a930',
              openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8a931',
              periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a932',
              periodName: 'Autumn Open Days',
              startsAt: '2026-10-10T08:00:00Z',
              endsAt: '2026-10-10T12:00:00Z',
              role: 'supervisor',
            },
            {
              assignmentId: '0192f6f8-743e-7c77-a349-cd07c3e8a938',
              openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8a939',
              periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
              periodName: 'Winter Open Days',
              startsAt: '2026-12-05T09:00:00Z',
              endsAt: '2026-12-05T13:00:00Z',
              role: 'participant',
            },
          ],
          laborordnungStatus: {
            mode: 'warning',
            state: 'outdated',
            actionRequired: true,
            currentVersion: {
              id: '0192f6f8-743e-7c77-a349-cd07c3e8a933',
              status: 'published',
              humanRevision: '2026-09',
              pdfFileId: '0192f6f8-743e-7c77-a349-cd07c3e8a934',
              sha256: 'a'.repeat(64),
              effectiveAt: '2026-09-01T00:00:00Z',
              publishedAt: '2026-08-20T00:00:00Z',
              createdAt: '2026-08-20T00:00:00Z',
            },
            latestConfirmedVersion: {
              id: '0192f6f8-743e-7c77-a349-cd07c3e8a935',
              status: 'published',
              humanRevision: '2025-09',
              pdfFileId: '0192f6f8-743e-7c77-a349-cd07c3e8a936',
              sha256: 'b'.repeat(64),
              effectiveAt: '2025-09-01T00:00:00Z',
              publishedAt: '2025-08-20T00:00:00Z',
              createdAt: '2025-08-20T00:00:00Z',
            },
            latestConfirmedAt: '2025-09-02T09:00:00Z',
          },
        }),
      ),
    );

    renderRoute(<App />, `/people/${otherPersonId}`);

    const missing = (await screen.findByRole('heading', { name: 'Missing' })).closest('section, .stack-card')!;
    expect(within(missing as HTMLElement).getByText('Lab Rules not confirmed')).toBeInTheDocument();
    expect(
      within(missing as HTMLElement).getByText('Only the older revision 2025-09 is confirmed'),
    ).toBeInTheDocument();
    // Nobody confirms the Lab Rules for somebody else.
    expect(within(missing as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    const openDays = screen.getByRole('list', { name: 'Open days' });
    expect(within(openDays).getByText(/10 Oct, 10:00–14:00/)).toBeInTheDocument();
    expect(within(openDays).getByText(/5 Dec, 10:00–14:00/)).toBeInTheDocument();
    // Assigning opens the Staffing page, which needs its own permissions.
    expect(screen.queryByRole('link', { name: 'Assign' })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('tab', { name: 'Account & roles' }));
    expect((await screen.findAllByText('grace.login@example.test')).length).toBeGreaterThan(0);
    expect(screen.getByText('Grace Hopper · TU Graz')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lab Rules confirmations' })).toBeInTheDocument();
    expect(screen.getByText('Workshop supervisors')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add role' })).toBeInTheDocument();
  });

  it('uses URL-backed focused tabs and preserves unrelated query parameters', async () => {
    const account = accountFixture();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.peopleupdateall,
            PermissionId.peopleprofile_imageupdateall,
            PermissionId.accountsread,
            PermissionId.rolesread,
            PermissionId.open_daysread_assignments,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      http.get('*/api/v1/roles', () => HttpResponse.json({ items: [], nextCursor: null })),
      http.get(`*/api/v1/people/${otherPersonId}/makerspace-status`, () =>
        HttpResponse.json({
          upcomingOpenDayAssignments: [],
        }),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderRoute(<App />, `/people/${otherPersonId}?tab=account-access&from=directory`);

    // The tab had this name before.
    expect(await screen.findByRole('tab', { name: 'Account & roles' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Sign-in' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Details' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    await waitFor(() => expect(router.state.location.search).toBe('?from=directory'));
    expect(screen.getByRole('form', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign-in' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Account & roles' }));
    await waitFor(() => expect(router.state.location.search).toBe('?from=directory&tab=account'));
  });

  it('keeps the roles visible without account permissions and opens the overview for an unknown tab', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account: undefined }))),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=notifications`);

    expect(await screen.findByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Notifications' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Account & roles' }));
    expect(await screen.findByText('Your permissions do not include account details.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Roles' })).toBeInTheDocument();
  });

  it('copies the account ID and offers only the supported actions of each way to sign in', async () => {
    const account = accountFixture({
      authIdentities: [
        ...accountFixture().authIdentities,
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a908',
          kind: 'oidc',
          providerSlug: 'tugraz',
          displayIdentifier: 'Grace Hopper · TU Graz',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountspasswordreset,
            PermissionId.accountspasswordremoveall,
            PermissionId.identitiesoidcunlinkall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    const copyButton = await screen.findByRole('button', { name: 'Copy account ID' });
    await user.click(copyButton);
    expect(await navigator.clipboard.readText()).toBe(account.id);

    expect(screen.getByRole('button', { name: 'More for the password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disconnect Grace Hopper · TU Graz' })).toBeInTheDocument();
  });

  it('sets a password directly and asks for a login email first when the account has none', async () => {
    const account = accountFixture({ loginEmail: null, passwordStatus: 'not_set', authIdentities: [] });
    const requests: string[] = [];
    let passwordRequest: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountspasswordset,
            PermissionId.accountslogin_emailupdate,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      http.put('*/api/v1/accounts/:accountId/login-email', () => {
        requests.push('email');
        return HttpResponse.json(accountMutationFixture(accountFixture({ version: 2 })));
      }),
      http.put('*/api/v1/accounts/:accountId/password', async ({ request }) => {
        requests.push('password');
        passwordRequest = await request.json();
        return HttpResponse.json(accountMutationFixture(accountFixture({ version: 3 })));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);

    await user.click(await screen.findByRole('button', { name: 'More for the password' }));
    const items = await screen.findAllByText('Set password');
    await user.click(items.at(-1)!);
    const dialog = await screen.findByRole('dialog');
    const loginEmail = within(dialog).getByLabelText('Login email');
    await user.clear(loginEmail);
    await user.type(loginEmail, 'new.login@example.test');
    await user.type(within(dialog).getByLabelText('New password'), 'Workbench aurora circuit 58');
    await user.type(within(dialog).getByLabelText('Confirm password'), 'Workbench aurora circuit 58');
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }));

    await waitFor(() =>
      expect(passwordRequest).toEqual({ newPassword: 'Workbench aurora circuit 58', expectedVersion: 2 }),
    );
    expect(requests).toEqual(['email', 'password']);
  });

  it('hides password setting without accounts.password.set', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () =>
        HttpResponse.json(personFixture({ account: accountFixture() })),
      ),
    );
    renderRoute(<App />, `/people/${otherPersonId}?tab=account`);
    await screen.findByRole('heading', { name: 'Sign-in' });
    expect(screen.queryByRole('button', { name: 'More for the password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Set password' })).not.toBeInTheDocument();
  });

  describe('room access', () => {
    const staffing = {
      personId: otherPersonId,
      name: 'Grace Hopper',
      membership: 'supervisor',
      staffed: 1,
      booked: 1,
      missing: 0,
      minimum: 2,
      excused: false,
      roomAccess: {
        hasAccess: false,
        since: null,
        todo: 'give',
        earned: true,
        conditions: [{ id: 'membership', met: true }],
      },
    };
    const arrange = (permissions: PermissionId[]) => {
      server.use(
        http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
        http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
        http.get(`*/api/v1/people/${otherPersonId}/makerspace-status`, () =>
          HttpResponse.json({ staffing, workingGroups: ['3D printing'], organizations: [], lastVisitOn: '2026-10-01' }),
        ),
      );
      renderRoute(<App />, `/people/${otherPersonId}`);
    };

    it('says when access was earned and records it with one button', async () => {
      arrange([PermissionId.peoplereadall, PermissionId.supervisor_dashboardread, PermissionId.open_daysmanage]);
      expect(await screen.findByText('Room access earned, not given yet')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Mark as given' })).toBeInTheDocument();
      expect(screen.getByText('Last visit 01.10.2026')).toBeInTheDocument();
      expect(screen.getByText('3D printing')).toBeInTheDocument();
    });

    it('offers no button without open_days.manage', async () => {
      arrange([PermissionId.peoplereadall, PermissionId.supervisor_dashboardread]);
      expect(await screen.findByText('Room access earned, not given yet')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mark as given' })).not.toBeInTheDocument();
    });
  });
});
