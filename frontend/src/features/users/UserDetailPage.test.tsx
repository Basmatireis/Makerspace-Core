import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Account, CreateAccountRequest, SetAccountPinRequest } from '../../api/generated/models';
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=roles-permissions`);

    await user.click(await screen.findByRole('button', { name: `Remove ${role.name} role` }, { timeout: 5000 }));
    const dialog = screen.getByRole('alertdialog', { name: `Remove ${role.name}?` });
    expect(within(dialog).getByText(/permissions granted by this role will no longer apply/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(removalBody).toBeUndefined();

    await user.click(within(dialog).getByRole('button', { name: 'Remove role' }));
    await waitFor(() => expect(removalBody).toEqual({ expectedVersion: 1 }));
    await waitFor(() => expect(screen.getByText('0 assigned')).toBeInTheDocument());
  });

  it('starts person editing from the page header action', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.peopleupdateall])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
    );
    const user = userEvent.setup();

    const { router } = renderRoute(<App />, `/people/${otherPersonId}`);

    const actions = await screen.findByRole('button', { name: 'Actions' });
    const shell = actions.closest('[data-page-shell]');
    expect(shell).toHaveAttribute('data-page-width', 'standard');
    expect(shell?.querySelector('.page-header__tabs')).toContainElement(
      screen.getByRole('tablist', { name: 'Person detail sections' }),
    );
    await user.click(actions);
    await user.click(await screen.findByRole('menuitem', { name: 'Edit person' }));
    expect(within(screen.getByLabelText('Breadcrumb')).getByText('Grace Hopper')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?tab=personal-information');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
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
    renderRoute(<App />, `/people/${otherPersonId}`);

    await user.click(await screen.findByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Create account' }));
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
    const accountSection = (await screen.findByRole('heading', { name: 'Account access' })).closest(
      '.person-detail-card',
    );
    expect(accountSection).toBeInstanceOf(HTMLElement);
    expect(within(accountSection as HTMLElement).queryByText('member@example.test')).not.toBeInTheDocument();
    const authenticationSection = screen
      .getByRole('heading', { name: 'Authentication methods' })
      .closest('.person-detail-card');
    expect(within(authenticationSection as HTMLElement).getByText('member@example.test')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Send invitation' }));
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
    renderRoute(<App />, `/people/${otherPersonId}`);

    await user.click(await screen.findByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Create account' }));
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
    renderRoute(<App />, `/people/${otherPersonId}`);

    await user.click(await screen.findByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Create account' }));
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=personal-information`);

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
    renderRoute(<App />, `/people/${otherPersonId}?tab=personal-information`);

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const email = screen.getByLabelText('Email', { selector: '#person-email' });
    await user.clear(email);
    await user.type(email, 'new@example.test');
    await user.click(screen.getByRole('button', { name: 'Save' }));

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
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=personal-information`);

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Email', { selector: '#person-email' })).toBeDisabled();
  });

  it('lets only people.update.all holders edit the member-since date', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.peoplereadall, PermissionId.peopleupdateall])),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=personal-information`);
    expect(await screen.findByText('Member since')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Member since')).toHaveValue('01.01.2026');
  });

  it('activates an identity-free Account and shows missing login methods separately', async () => {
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    const activateButton = await screen.findByRole('button', { name: 'Activate account' });
    expect(activateButton).toBeEnabled();
    expect(screen.getByText('No login methods')).toBeInTheDocument();
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);
    await user.click(activateButton);
    await waitFor(() => expect(screen.getAllByText('Active').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Activate account' })).not.toBeInTheDocument();
    expect(screen.getByText('No login methods')).toBeInTheDocument();
    expect(screen.queryByText(/local login email/i)).not.toBeInTheDocument();
  });

  it('keeps activation available when a usable PIN method exists', async () => {
    const account = accountFixture({
      loginEmail: null,
      status: 'disabled',
      passwordStatus: 'not_set',
      authIdentities: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a920',
          kind: 'pin',
          displayIdentifier: 'phone.only',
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    expect(await screen.findByText('Username: phone.only')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activate account' })).toBeEnabled();
    expect(screen.queryByText('No login methods')).not.toBeInTheDocument();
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    await user.click(await screen.findByRole('button', { name: 'Actions for Local password' }));
    await user.click(await screen.findByText('Remove password method'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Remove local password?')).toBeInTheDocument();
    expect(within(dialog).getByText(/account remains active or inactive independently/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove method' }));

    await waitFor(() => expect(removedIdentityId).toBe('0192f6f8-743e-7c77-a349-cd07c3e8a906'));
    expect(removalBody).toEqual({ expectedVersion: 1 });
    await waitFor(() => expect(screen.queryByText('grace.login@example.test')).not.toBeInTheDocument());
    expect(screen.getByText('No login methods')).toBeInTheDocument();
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    await user.click(await screen.findByRole('button', { name: 'Turn on' }));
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    expect(await screen.findByText('Email code')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
  });

  describe('sending a sign-in code', () => {
    const arrange = (permissions: PermissionId[], account = accountFixture({ emailCodeEnabled: true })) => {
      server.use(
        http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
        http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      );
      renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);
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
      expect(await screen.findByText('Email code')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send sign-in code' })).not.toBeInTheDocument();
    });

    it('is hidden while the method is off', async () => {
      arrange(manage, accountFixture({ emailCodeEnabled: false }));
      expect(await screen.findByRole('button', { name: 'Turn on' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send sign-in code' })).not.toBeInTheDocument();
    });
  });

  it('validates and submits direct PIN setup while preserving the setup-link alternative', async () => {
    const account = accountFixture({
      loginEmail: null,
      status: 'disabled',
      passwordStatus: 'not_set',
      authIdentities: [],
    });
    let pinRequest: SetAccountPinRequest | undefined;
    let setupLinkRequested = false;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountspinenrollall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
      http.put('*/api/v1/accounts/:accountId/pin', async ({ request }) => {
        pinRequest = (await request.json()) as SetAccountPinRequest;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/accounts/:accountId/pin-enrollment', () => {
        setupLinkRequested = true;
        return HttpResponse.json(
          {
            account: { ...account, version: 2 },
            expiresAt: '2026-01-01T00:30:00Z',
            deliveryStatus: 'manual',
            setupUrl: '/complete-pin-setup#account=example&code=secret',
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    await user.click(await screen.findByRole('button', { name: 'Actions for Username and PIN' }));
    const addPINOptions = await screen.findAllByText('Add username and PIN');
    await user.click(addPINOptions.at(-1)!);
    const pinDialog = screen.getByRole('dialog');
    await user.type(within(pinDialog).getByLabelText('Username'), 'phone.only');
    await user.type(within(pinDialog).getByLabelText('PIN'), '123456');
    await user.type(within(pinDialog).getByLabelText('Confirm PIN'), '654321');
    await user.click(within(pinDialog).getByRole('button', { name: 'Set PIN login' }));
    expect(await within(pinDialog).findByText('The PINs do not match.')).toBeInTheDocument();
    await user.clear(within(pinDialog).getByLabelText('Confirm PIN'));
    await user.type(within(pinDialog).getByLabelText('Confirm PIN'), '123456');
    await user.click(within(pinDialog).getByRole('button', { name: 'Set PIN login' }));
    await waitFor(() => expect(pinRequest).toEqual({ loginName: 'phone.only', pin: '123456', expectedVersion: 1 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Actions for Username and PIN' }));
    await user.click(await screen.findByText('Create setup link instead'));
    const setupDialog = screen.getByRole('dialog');
    await user.click(within(setupDialog).getByRole('button', { name: 'Create PIN setup link' }));
    await waitFor(() => expect(setupLinkRequested).toBe(true));
    const manualLinkDialog = await screen.findByRole('dialog', { name: 'Manual setup link created' });
    expect(within(manualLinkDialog).getByLabelText('One-time setup link')).toHaveValue(
      `${window.location.origin}/complete-pin-setup#account=example&code=secret`,
    );
    await user.click(within(manualLinkDialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByLabelText('One-time setup link')).not.toBeInTheDocument());
  });

  it('separates account, authentication, personal, role, and Makerspace information', async () => {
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
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a907',
          kind: 'pin',
          displayIdentifier: 'grace',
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

    const accountHeading = await screen.findByRole('heading', { name: 'Account access' });
    const authenticationHeading = screen.getByRole('heading', { name: 'Authentication methods' });
    expect(accountHeading).toBeInTheDocument();
    expect(authenticationHeading).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Personal information' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Profile picture' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Roles' })).toBeInTheDocument();
    expect(
      within(accountHeading.closest('.person-detail-card') as HTMLElement).queryByText('grace.login@example.test'),
    ).not.toBeInTheDocument();
    expect(
      within(authenticationHeading.closest('.person-detail-card') as HTMLElement).getByText('grace.login@example.test'),
    ).toBeInTheDocument();
    expect(screen.getByText('Username: grace')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper · TU Graz')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Makerspace status' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lab Rules' })).toBeInTheDocument();
    expect(screen.getByText('2026-09')).toBeInTheDocument();
    expect(screen.getByText('2025-09')).toBeInTheDocument();
    expect(screen.getByText('Autumn Open Days')).toBeInTheDocument();
    expect(screen.getByText('Winter Open Days')).toBeInTheDocument();
    expect(screen.getByText('Supervisor')).toBeInTheDocument();
    expect(screen.queryByText(/Included in supervisor staffing through/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Supervisor staffing' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage roles' })).toBeInTheDocument();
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

    expect(await screen.findByRole('tab', { name: 'Account access' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Authentication methods' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Profile picture' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Personal information' }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=personal-information&from=directory'));
    const profileHeading = screen.getByRole('heading', { name: 'Profile picture' });
    const profileSection = profileHeading.closest('.person-detail-card') as HTMLElement;
    expect(within(profileSection).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Personal information' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Account access' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    await waitFor(() => expect(router.state.location.search).toBe('?from=directory'));
    expect(screen.getByRole('heading', { name: 'Account access' })).toBeInTheDocument();
  });

  it('keeps Person roles visible while hiding Account-only tabs and normalizes an unauthorized deep link', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account: undefined }))),
    );
    const { router } = renderRoute(<App />, `/people/${otherPersonId}?tab=account-access&keep=1`);

    expect(await screen.findByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Personal information' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Account access' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Roles & permissions' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Makerspace status' })).not.toBeInTheDocument();
    expect(await screen.findByText('Account details unavailable')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe('?keep=1'));
  });

  it('copies the account ID and exposes only supported authentication action menus', async () => {
    const account = accountFixture({
      authIdentities: [
        ...accountFixture().authIdentities,
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a907',
          kind: 'pin',
          displayIdentifier: 'grace',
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
            PermissionId.accountsread,
            PermissionId.accountspasswordreset,
            PermissionId.accountspasswordremoveall,
            PermissionId.accountspinreset,
            PermissionId.accountspinremoveall,
            PermissionId.identitiesoidcunlinkall,
          ]),
        ),
      ),
      http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture({ account }))),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    const copyButton = await screen.findByRole('button', { name: 'Copy account ID' });
    await user.click(copyButton);
    expect(await navigator.clipboard.readText()).toBe(account.id);

    expect(screen.getByRole('button', { name: 'Actions for Local password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Username and PIN' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Grace Hopper · TU Graz' })).toBeInTheDocument();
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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);

    await user.click(await screen.findByRole('button', { name: 'Actions for Local password' }));
    const items = await screen.findAllByText('Set password');
    await user.click(items.at(-1)!);
    const dialog = await screen.findByRole('dialog');
    const loginEmail = within(dialog).getByLabelText('Login email');
    await user.clear(loginEmail);
    await user.type(loginEmail, 'new.login@example.test');
    await user.type(within(dialog).getByLabelText('New password'), 'Workbench aurora circuit 58');
    await user.type(within(dialog).getByLabelText('Confirm password'), 'Workbench aurora circuit 58');
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }));
    console.log(
      'DBG',
      requests,
      Array.from(document.querySelectorAll('input')).map((i) => i.id + '=' + i.value),
      document.querySelectorAll('[role=alert],.cds--form-requirement,.cds--inline-notification').length,
      document.body.textContent?.match(/Password not set.{0,100}/),
    );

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
    renderRoute(<App />, `/people/${otherPersonId}?tab=account-access`);
    await screen.findByText('Authentication methods');
    expect(screen.queryByRole('button', { name: 'Actions for Local password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Set password' })).not.toBeInTheDocument();
  });
});
