import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type UpdatePersonRequest } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

describe('Profile page', () => {
  it('edits the current person with optimistic concurrency and refreshes the profile', async () => {
    let currentUser = currentUserFixture([
      PermissionId.peopleupdateself,
      PermissionId.peoplereadmatriculation,
      PermissionId.peopleupdatematriculation,
    ]);
    let submitted: UpdatePersonRequest | undefined;
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)),
      http.patch('*/api/v1/people/:personId', async ({ request }) => {
        submitted = (await request.json()) as UpdatePersonRequest;
        currentUser = {
          ...currentUser,
          person: {
            ...currentUser.person,
            firstName: submitted.firstName ?? currentUser.person.firstName,
            version: 2,
          },
        };
        return HttpResponse.json(currentUser.person);
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/profile');

    const firstName = await screen.findByLabelText('First name');
    await user.clear(firstName);
    await user.type(firstName, 'Augusta');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(submitted).toEqual({ expectedVersion: 1, firstName: 'Augusta' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Augusta Lovelace' })).toBeInTheDocument();
    expect(screen.getByLabelText('Matriculation number')).toBeInTheDocument();
    expect(screen.getByLabelText('First name')).toHaveValue('Augusta');
  });

  it('does not render the sensitive matriculation field without read permission', async () => {
    const currentUser = currentUserFixture([PermissionId.peopleupdateself]);
    currentUser.person.matriculationNumber = 'SECRET-42';
    server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)));

    renderRoute(<App />, '/profile');

    expect(await screen.findByRole('heading', { name: 'Your details' })).toBeInTheDocument();
    expect(screen.queryByText('Matriculation number')).not.toBeInTheDocument();
    expect(screen.queryByText('SECRET-42')).not.toBeInTheDocument();
  });

  it('opens sign-in and security after coming back from the sign-in provider', async () => {
    server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture())));
    renderRoute(<App />, '/profile?oidc=linked');
    expect(await screen.findByRole('tab', { name: 'Sign-in & security', selected: true })).toBeInTheDocument();
  });

  it('changes the picture at the picture', async () => {
    let currentUser = currentUserFixture([
      PermissionId.peopleprofile_imageupdateself,
      PermissionId.peopleprofile_imageremoveself,
    ]);
    currentUser.person.profileImage = {
      fileId: '0192f6f8-743e-7c77-a349-cd07c3e8a920',
      source: 'self_upload',
      downloadUrl: `/api/v1/people/${currentUser.person.id}/profile-image`,
    };
    let removed = false;
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)),
      http.delete('*/api/v1/people/:personId/profile-image', () => {
        removed = true;
        currentUser = { ...currentUser, person: { ...currentUser.person, profileImage: undefined, version: 2 } };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Change picture' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit profile picture' });
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByText('Drag an image here or click to upload')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove picture' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Remove profile picture for Ada Lovelace?' });
    expect(within(confirmation).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(removed).toBe(false);
    await user.click(within(confirmation).getByRole('button', { name: 'Remove picture' }));
    await waitFor(() => expect(removed).toBe(true));
  });

  it('says when no way to sign in is set up', async () => {
    const currentUser = currentUserFixture();
    currentUser.account.authIdentities = [];
    currentUser.account.loginEmail = null;
    currentUser.account.passwordStatus = 'not_set';
    currentUser.person.account = currentUser.account;
    server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)));

    renderRoute(<App />, '/profile?tab=security');

    expect(await screen.findByText('No way to sign in is set up')).toBeInTheDocument();
  });

  it('allows the only password method to be removed', async () => {
    const currentUser = currentUserFixture([PermissionId.accountspasswordremoveself]);
    server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)));

    renderRoute(<App />, '/profile?tab=security');

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'More for the password' }));
    const entries = await screen.findAllByText('Remove password');
    await user.click(entries.find((entry) => entry.closest('.cds--overflow-menu-options'))!);
    expect(screen.getByRole('dialog', { name: 'Remove password' })).toBeInTheDocument();
  });
});

describe('Profile email code sign-in', () => {
  it('turns emailed-code sign-in on for a person holding the self permission', async () => {
    const currentUser = currentUserFixture([PermissionId.accountsemail_codemanageself]);
    let enabled = false;
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)),
      http.put('*/api/v1/auth/methods/email-code', () => {
        enabled = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/profile?tab=security');

    const user = userEvent.setup();
    await user.click(await screen.findByRole('switch', { name: 'Code by email' }));
    await waitFor(() => expect(enabled).toBe(true));
  });

  it('explains that a recent sign-in is needed when the backend refuses', async () => {
    const currentUser = currentUserFixture([PermissionId.accountsemail_codemanageself]);
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUser)),
      http.put('*/api/v1/auth/methods/email-code', () =>
        HttpResponse.json({ code: 'fresh_authentication_required', message: 'Sign in again' }, { status: 403 }),
      ),
    );
    renderRoute(<App />, '/profile?tab=security');

    const user = userEvent.setup();
    await user.click(await screen.findByRole('switch', { name: 'Code by email' }));
    expect(await screen.findByText(/Sign in again with your password/)).toBeInTheDocument();
  });

  it('shows no switch without the self permission', async () => {
    server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture())));
    renderRoute(<App />, '/profile?tab=security');

    expect(await screen.findByRole('heading', { name: 'How you sign in' })).toBeInTheDocument();
    expect(screen.queryByText('Code by email')).not.toBeInTheDocument();
  });
});

it('lets an OIDC-only account request reauthentication and link without a password', async () => {
  const current = currentUserFixture([PermissionId.identitiesoidclinkself]);
  current.account.passwordStatus = 'not_set';
  current.account.loginEmail = null;
  current.account.authIdentities = [
    {
      id: current.account.id,
      kind: 'oidc',
      providerSlug: 'linked',
      displayIdentifier: 'Linked provider',
      verifiedAt: current.account.createdAt,
      disabledAt: null,
      usable: true,
      createdAt: current.account.createdAt,
    },
  ];
  let reauthenticated = false;
  let linkBody: unknown;
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(current)),
    http.get('*/api/v1/auth/oidc/providers', () =>
      HttpResponse.json({
        items: [
          { slug: 'linked', displayName: 'Linked provider' },
          { slug: 'another', displayName: 'Another provider' },
        ],
      }),
    ),
    http.post('*/api/v1/auth/oidc/linked/reauthenticate', () => {
      reauthenticated = true;
      return HttpResponse.json({ code: 'oidc_provider_unavailable', message: 'Try again later' }, { status: 403 });
    }),
    http.post('*/api/v1/auth/oidc/another/link', async ({ request }) => {
      linkBody = await request.json();
      return HttpResponse.json(
        { code: 'reauthentication_required', message: 'Authenticate again before linking' },
        { status: 403 },
      );
    }),
  );
  const user = userEvent.setup();
  renderRoute(<App />, '/profile?tab=security');
  await user.click(await screen.findByRole('button', { name: 'More for Linked provider' }));
  await user.click(await screen.findByText('Sign in again'));
  expect(await screen.findByText('Signing in again failed')).toBeInTheDocument();
  expect(reauthenticated).toBe(true);
  expect(screen.queryByLabelText('Current password (optional)')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Connect Another provider' }));
  const linkDialog = screen.getByRole('dialog', { name: 'Connect Another provider' });
  await user.click(within(linkDialog).getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(linkBody).toEqual({}));
  expect(await screen.findByText('Authenticate again before linking')).toBeInTheDocument();
});

it('confirms unlinking an OIDC identity before changing sign-in access', async () => {
  let current = currentUserFixture([PermissionId.identitiesoidcunlinkself]);
  const identity = {
    id: current.account.id,
    kind: 'oidc' as const,
    providerSlug: 'linked',
    displayIdentifier: 'Linked provider',
    verifiedAt: current.account.createdAt,
    disabledAt: null,
    usable: true,
    createdAt: current.account.createdAt,
  };
  current.account.authIdentities = [identity];
  let removed = false;
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(current)),
    http.delete('*/api/v1/auth/methods/oidc/:identityId', () => {
      removed = true;
      current = { ...current, account: { ...current.account, authIdentities: [] } };
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderRoute(<App />, '/profile?tab=security');

  await user.click(await screen.findByRole('button', { name: 'More for Linked provider' }));
  await user.click(await screen.findByText('Disconnect'));
  let dialog = screen.getByRole('alertdialog', { name: 'Disconnect Linked provider?' });
  expect(within(dialog).getByText(/other authentication methods remain unchanged/i)).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  expect(removed).toBe(false);
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  const launcher = screen.getByRole('button', { name: 'More for Linked provider' });
  await waitFor(() => expect(launcher).toHaveFocus());
  await user.click(launcher);
  await user.click(await screen.findByText('Disconnect'));
  dialog = screen.getByRole('alertdialog', { name: 'Disconnect Linked provider?' });

  await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
  await waitFor(() => expect(removed).toBe(true));
  await waitFor(() => expect(screen.queryByText('Linked provider')).not.toBeInTheDocument());
});

it('leads old addresses of the notifications to their tab', async () => {
  server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture())));
  const { router } = renderRoute(<App />, '/profile/notifications');

  expect(await screen.findByRole('tab', { name: 'Notifications' })).toHaveAttribute('aria-selected', 'true');
  expect(router.state.location.search).toBe('?tab=notifications');
});
