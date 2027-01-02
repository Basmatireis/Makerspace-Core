import { delay, http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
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

const rowPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a9ff';

function peoplePage(items: ReturnType<typeof personFixture>[]) {
  return { items, page: 1, pageSize: 25, total: items.length };
}

describe('People page', () => {
  it('redirects the legacy directory URL and preserves its filters', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', () => HttpResponse.json(peoplePage([]))),
    );

    const { router } = renderRoute(<App />, '/settings/users?search=Ada&page=2');

    expect(await screen.findByRole('heading', { name: 'People' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/people');
    expect(router.state.location.search).toBe('?search=Ada&page=2');
  });

  it('renders permitted table columns and actions', async () => {
    const supervisorRole = roleFixture({ systemKey: 'supervisor' });
    const user = userEvent.setup();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.peoplecreate,
            PermissionId.peoplereadmatriculation,
            PermissionId.accountsread,
            PermissionId.rolesread,
            PermissionId.laborordnungconfirmationsread,
            PermissionId.supervisor_dashboardread,
          ]),
        ),
      ),
      http.get('*/api/v1/roles', () => HttpResponse.json({ items: [supervisorRole], nextCursor: null })),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({
              matriculationNumber: 'M-0042',
              account: accountFixture(),
              roles: [supervisorRole],
              profileImage: {
                fileId: '0192f6f8-743e-7c77-a349-cd07c3e8a920',
                source: 'admin_upload',
                downloadUrl: `/api/v1/people/${otherPersonId}/profile-image`,
              },
            }),
          ]),
        ),
      ),
      http.get('*/api/v1/people/role-options', () => HttpResponse.json({ items: [supervisorRole] })),
    );

    renderRoute(<App />, '/people');

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('href', '/people');
    const addPersonButton = screen.getByRole('button', { name: 'Add person' });
    expect(addPersonButton).toBeInTheDocument();
    expect(screen.getByLabelText('People table toolbar')).toContainElement(addPersonButton);
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Profile',
      expect.stringMatching(/Name$/),
      expect.stringMatching(/Contact$/),
      expect.stringMatching(/Roles$/),
    ]);
    expect(screen.queryByRole('columnheader', { name: /Matriculation number/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Supervisor' })).not.toBeInTheDocument();
    expect(screen.queryByText('M-0042')).not.toBeInTheDocument();
    const personRow = screen.getByRole('row', { name: /Grace Hopper/ });
    // The account status is the second line under the name, as plain text.
    const status = within(personRow).getByText('Active');
    expect(status.closest('td')).toHaveClass('list-name');
    expect(status.closest('.cds--tag')).toBeNull();
    const supervisorRoleTag = screen.getByText('Workshop supervisors').closest('.cds--tag');
    expect(supervisorRoleTag).toHaveClass('cds--tag--blue');
    expect(supervisorRoleTag).toHaveAttribute('aria-label', 'Workshop supervisors, supervisor role');
    const filtersButton = screen.getByRole('button', { name: 'Filters' });
    expect(filtersButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(filtersButton);
    const filters = screen.getByRole('group', { name: 'People filters' });
    expect(filtersButton).toHaveAttribute('aria-expanded', 'true');
    expect(await within(filters).findByRole('group', { name: 'Role' })).toBeInTheDocument();
    expect(within(filters).getByRole('group', { name: 'Lab Rules' })).toBeInTheDocument();
    expect(within(filters).getByRole('group', { name: 'Status' })).toBeInTheDocument();
    const membersButton = screen.getByRole('button', { name: 'Members' });
    const tableToolbar = screen.getByLabelText('People table toolbar');
    expect(tableToolbar).toContainElement(membersButton);
    expect(membersButton.querySelector('svg')).toBeInTheDocument();
    // Side actions stand before the main action, which is the last of the toolbar.
    const mainAction = screen.getByRole('button', { name: 'Add person' });
    expect(mainAction).toBe(tableToolbar.querySelector('.cds--toolbar-content')?.lastElementChild);
    expect(membersButton.nextElementSibling).toBe(mainAction);
    expect(document.querySelector('.people-table__avatar-cell img')).toHaveAttribute(
      'src',
      `/api/v1/people/${otherPersonId}/profile-image`,
    );
  });

  it('shows the phone number before the e-mail address', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({ id: otherPersonId, firstName: 'Ada', phone: '+43 660 1', email: 'ada@example.test' }),
            personFixture({ id: rowPersonId, firstName: 'Zoe', phone: null, email: 'zoe@example.test' }),
          ]),
        ),
      ),
    );

    renderRoute(<App />, '/people');

    const both = within(await screen.findByRole('row', { name: /Ada/ }));
    expect(both.getByText('+43 660 1').nextElementSibling).toHaveTextContent('ada@example.test');
    const onlyEmail = within(screen.getByRole('row', { name: /Zoe/ })).getByText('zoe@example.test');
    expect(onlyEmail.parentElement?.children).toHaveLength(1);
    expect(onlyEmail.tagName).toBe('SPAN');
  });

  it('opens a person from anywhere in the row, except from its checkbox', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountscreate]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(peoplePage([personFixture({ account: null, email: 'grace@example.test' })])),
      ),
    );
    const user = userEvent.setup();

    const { router } = renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    const checkbox = screen.getByRole('checkbox', { name: /select row/i });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    await user.click(checkbox.closest('td')!);
    expect(router.state.location.pathname).toBe('/people');

    await user.click(screen.getByText('grace@example.test'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/people/${otherPersonId}`));
  });

  it('passes selected role, Lab Rules, and status filters to the people API', async () => {
    const secondRole = roleFixture({
      id: '0192f6f8-743e-7c77-a349-cd07c3e8a921',
      name: 'Trainees',
    });
    let requestedRoleIds: string[] = [];
    let requestedAccountStatuses: string[] = [];
    let requestedLaborordnungStatuses: string[] = [];
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.rolesread,
            PermissionId.laborordnungconfirmationsread,
          ]),
        ),
      ),
      http.get('*/api/v1/people/role-options', () => HttpResponse.json({ items: [roleFixture(), secondRole] })),
      http.get('*/api/v1/people', ({ request }) => {
        const params = new URL(request.url).searchParams;
        requestedRoleIds = params.getAll('roleIds');
        requestedAccountStatuses = params.getAll('accountStatuses');
        requestedLaborordnungStatuses = params.getAll('laborordnungStatuses');
        return HttpResponse.json(peoplePage([]));
      }),
    );

    const { router } = renderRoute(
      <App />,
      `/people?role=${roleFixture().id}&role=${secondRole.id}&labRules=current&labRules=outdated&status=enabled&status=no_account`,
    );
    const user = userEvent.setup();

    await waitFor(() => expect(requestedRoleIds).toEqual([roleFixture().id, secondRole.id]));
    expect(requestedAccountStatuses).toEqual(['enabled', 'no_account']);
    expect(requestedLaborordnungStatuses).toEqual(['current', 'outdated']);

    await user.click(screen.getByRole('button', { name: 'Filters (6 applied)' }));
    const filters = screen.getByRole('group', { name: 'People filters' });
    expect(within(filters).getAllByRole('checkbox', { checked: true })).toHaveLength(6);

    await user.click(within(filters).getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => expect(router.state.location.search).toBe('?page=1'));
  });

  it('sorts the whole list on the server and returns to the first page', async () => {
    const requests: { sort: string | null; order: string | null; page: string | null }[] = [];
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', ({ request }) => {
        const params = new URL(request.url).searchParams;
        requests.push({ sort: params.get('sort'), order: params.get('order'), page: params.get('page') });
        // The server's order is kept as is, even where it differs from a client-side sort of the page.
        return HttpResponse.json({
          ...peoplePage([
            personFixture({ id: otherPersonId, firstName: 'Zoe', lastName: 'Zuse' }),
            personFixture({ id: '0192f6f8-743e-7c77-a349-cd07c3e8a9ff', firstName: 'Ada', lastName: 'Lovelace' }),
          ]),
          page: Number(params.get('page')),
          total: 60,
        });
      }),
    );

    const { router } = renderRoute(<App />, '/people?page=2&sort=labRules:DESC');
    const user = userEvent.setup();

    expect(await screen.findByText('Zoe Zuse')).toBeInTheDocument();
    // Lab Rules is no column of the list, so an old link with that order shows the default one.
    expect(requests.at(-1)).toEqual({ sort: 'name', order: 'asc', page: '2' });
    const names = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).queryByText(/Zoe Zuse|Ada Lovelace/)?.textContent);
    expect(names()).toEqual(['Zoe Zuse', 'Ada Lovelace']);

    await user.click(screen.getByRole('button', { name: /Roles/ }));
    await waitFor(() => expect(requests.at(-1)).toEqual({ sort: 'roles', order: 'asc', page: '1' }));
    expect(router.state.location.search).toBe('?page=1&sort=roles%3AASC');
    expect(names()).toEqual(['Zoe Zuse', 'Ada Lovelace']);

    await user.click(screen.getByRole('button', { name: /Roles/ }));
    await waitFor(() => expect(requests.at(-1)).toEqual({ sort: 'roles', order: 'desc', page: '1' }));
    expect(screen.getByRole('columnheader', { name: /Roles/ })).toHaveAttribute('aria-sort', 'descending');

    await user.click(screen.getByRole('button', { name: /Name/ }));
    await waitFor(() => expect(requests.at(-1)).toEqual({ sort: 'name', order: 'asc', page: '1' }));
    expect(screen.queryByRole('button', { name: /Profile/ })).not.toBeInTheDocument();
  });

  it('keeps Person roles visible while omitting sensitive and Account columns', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({
              matriculationNumber: undefined,
              account: undefined,
            }),
          ]),
        ),
      ),
    );

    renderRoute(<App />, '/people');

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Matriculation number/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Status/ })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Roles/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Lab Rules/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument();
  });

  it('lets a viewer without roles.read filter by the roles shown in the list', async () => {
    const trainees = roleFixture({ id: '0192f6f8-743e-7c77-a349-cd07c3e8a921', name: 'Trainee', systemKey: 'trainee' });
    let requestedRoleIds: string[] = [];
    let roleCatalogRequested = false;
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/roles', () => {
        roleCatalogRequested = true;
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
      http.get('*/api/v1/people/role-options', () =>
        HttpResponse.json({ items: [{ id: trainees.id, name: trainees.name, systemKey: 'trainee' }] }),
      ),
      http.get('*/api/v1/people', ({ request }) => {
        requestedRoleIds = new URL(request.url).searchParams.getAll('roleIds');
        return HttpResponse.json(peoplePage([personFixture({ roles: [trainees], account: undefined })]));
      }),
    );
    const user = userEvent.setup();

    const { router } = renderRoute(<App />, '/people');

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const filters = screen.getByRole('group', { name: 'People filters' });
    const roleGroup = within(filters).getByRole('group', { name: 'Role' });
    expect(within(filters).queryByRole('group', { name: 'Status' })).not.toBeInTheDocument();
    expect(within(filters).queryByRole('group', { name: 'Lab Rules' })).not.toBeInTheDocument();
    await user.click(await within(roleGroup).findByRole('checkbox', { name: 'Trainee' }));
    await user.click(within(filters).getByRole('button', { name: /Apply/ }));

    await waitFor(() => expect(router.state.location.search).toContain(`role=${trainees.id}`));
    await waitFor(() => expect(requestedRoleIds).toEqual([trainees.id]));
    expect(roleCatalogRequested).toBe(false);
  });

  it('creates selected member accounts with the persons own email as login email', async () => {
    let accountRequest: unknown;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountscreate]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([personFixture({ account: null, email: 'grace@example.test', phone: '+43 660 123456' })]),
        ),
      ),
      http.post('*/api/v1/people/:personId/account', async ({ request }) => {
        accountRequest = await request.json();
        return HttpResponse.json(accountMutationFixture(), { status: 201 });
      }),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select row/i }));
    await user.click(screen.getByRole('button', { name: 'Create accounts' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/This creates active accounts/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/without one, the person cannot sign in/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Create accounts' }));

    await waitFor(() =>
      expect(accountRequest).toEqual({
        loginEmail: 'grace@example.test',
        expectedVersion: 1,
      }),
    );
  });

  it('assigns an allowed role to selected people', async () => {
    let roleRequest: unknown;
    const role = roleFixture();
    const account = accountFixture();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.peoplerolesassign,
            PermissionId.rolesread,
          ]),
        ),
      ),
      http.get('*/api/v1/people', () => HttpResponse.json(peoplePage([personFixture({ account, roles: [] })]))),
      http.get('*/api/v1/roles', () => HttpResponse.json({ items: [role], nextCursor: null })),
      http.put('*/api/v1/people/:personId/roles/:roleId', async ({ request }) => {
        roleRequest = await request.json();
        return HttpResponse.json(personFixture({ account, roles: [role] }));
      }),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select row/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assign role' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assign role' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: 'Role' }));
    await user.click(await screen.findByText('Workshop supervisors'));
    await user.click(within(dialog).getByRole('button', { name: 'Assign role' }));

    await waitFor(() => expect(roleRequest).toEqual({ expectedVersion: 1 }));
  });

  it('permanently deletes selected accounts while retaining their people', async () => {
    const account = accountFixture();
    let accountDeleted = false;
    let deleteRequest: unknown;
    let deletedAccountId: string | undefined;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.accountsdelete]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(peoplePage([personFixture({ account: accountDeleted ? null : account })])),
      ),
      http.delete('*/api/v1/accounts/:accountId', async ({ params, request }) => {
        deletedAccountId = String(params.accountId);
        deleteRequest = await request.json();
        accountDeleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select row/i }));
    await user.click(screen.getByRole('button', { name: 'Delete accounts' }));
    let dialog = screen.getByRole('dialog', {
      name: 'Delete accounts permanently?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const launcher = screen.getByRole('button', { name: 'Delete accounts' });
    await waitFor(() => expect(launcher).toHaveFocus());
    await user.click(launcher);
    dialog = screen.getByRole('dialog', { name: 'Delete accounts permanently?' });
    expect(within(dialog).getByText(/people records and their assigned roles remain/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete accounts' }));

    await waitFor(() => {
      expect(deletedAccountId).toBe(account.id);
      expect(deleteRequest).toEqual({ expectedVersion: account.version });
    });
    expect(await screen.findByText('Accounts deleted')).toBeInTheDocument();
    expect(screen.getByText('No account')).toBeInTheDocument();
  });

  it('permanently deletes multiple selected people', async () => {
    const secondPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a922';
    const account = accountFixture();
    let people = [
      personFixture({ account: null }),
      personFixture({
        id: secondPersonId,
        firstName: 'Katherine',
        lastName: 'Johnson',
        account,
      }),
    ];
    const deleteRequests = new Map<string, unknown>();
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountsdelete,
            PermissionId.peopledelete,
          ]),
        ),
      ),
      http.get('*/api/v1/people', () => HttpResponse.json(peoplePage(people))),
      http.delete('*/api/v1/people/:personId', async ({ params, request }) => {
        const personId = String(params.personId);
        deleteRequests.set(personId, await request.json());
        people = people.filter((person) => person.id !== personId);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select all/i }));
    await user.click(screen.getByRole('button', { name: 'Delete people' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Delete people permanently?',
    });
    expect(within(dialog).getByText(/permanently deletes 2 selected people/i)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/order customer and external-invoice recipient snapshots are retained/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete people' }));

    await waitFor(() => expect(deleteRequests.size).toBe(2));
    expect(deleteRequests.get(otherPersonId)).toEqual({ expectedVersion: 1 });
    expect(deleteRequests.get(secondPersonId)).toEqual({ expectedVersion: 1 });
    expect(await screen.findByText('People deleted')).toBeInTheDocument();
  });

  it('skips people with accounts when account deletion is not permitted', async () => {
    const accountPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a923';
    const deletedPersonIds: string[] = [];
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.peoplereadall, PermissionId.accountsread, PermissionId.peopledelete]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({ account: null }),
            personFixture({
              id: accountPersonId,
              firstName: 'Katherine',
              lastName: 'Johnson',
              account: accountFixture(),
            }),
          ]),
        ),
      ),
      http.delete('*/api/v1/people/:personId', ({ params }) => {
        deletedPersonIds.push(String(params.personId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select all/i }));
    await user.click(screen.getByRole('button', { name: 'Delete people' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Delete people permanently?',
    });
    expect(within(dialog).getByText(/permanently deletes 1 selected person/i)).toBeInTheDocument();
    expect(within(dialog).getByText('Some people will be skipped')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete people' }));

    await waitFor(() => expect(deletedPersonIds).toEqual([otherPersonId]));
    expect(await screen.findByText(/1 skipped because deleting their account is not permitted/i)).toBeInTheDocument();
  });

  it('explains why individual people could not be deleted', async () => {
    const scimPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a924';
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountsdelete,
            PermissionId.peopledelete,
          ]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({ account: null }),
            personFixture({ id: scimPersonId, firstName: 'Katherine', lastName: 'Johnson', account: accountFixture() }),
          ]),
        ),
      ),
      http.delete('*/api/v1/people/:personId', ({ params }) =>
        params.personId === scimPersonId
          ? HttpResponse.json(
              { code: 'person_scim_managed', message: 'This person is provisioned through SCIM.', requestId: 'req-1' },
              { status: 409 },
            )
          : new HttpResponse(null, { status: 204 }),
      ),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Katherine Johnson');
    await user.click(screen.getByRole('checkbox', { name: /select all/i }));
    await user.click(screen.getByRole('button', { name: 'Delete people' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete people permanently?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete people' }));

    const title = await screen.findByText('Some people were not deleted');
    expect(title).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /Katherine Johnson — Provisioned through SCIM\. Remove them in the identity provider instead\./,
      }),
    ).toBeInTheDocument();
  });

  it('lists every reason when a person deletion is blocked for several reasons', async () => {
    const blockedId = '019df000-0000-7000-8000-00000000b10c';
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([
            PermissionId.peoplereadall,
            PermissionId.accountsread,
            PermissionId.accountsdelete,
            PermissionId.peopledelete,
          ]),
        ),
      ),
      http.get('*/api/v1/people', () =>
        HttpResponse.json(
          peoplePage([
            personFixture({ id: blockedId, firstName: 'Grace', lastName: 'Hopper', account: accountFixture() }),
          ]),
        ),
      ),
      http.delete('*/api/v1/people/:personId', () =>
        HttpResponse.json(
          {
            code: 'person_deletion_blocked',
            message: 'Deletion blocked.',
            requestId: 'req-2',
            details: {
              reasons: [
                { code: 'account_scim_managed', message: 'Account is SCIM managed.' },
                { code: 'deletion_referenced', message: 'Still referenced by open orders.' },
              ],
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();

    renderRoute(<App />, '/people');

    await screen.findByText('Grace Hopper');
    await user.click(screen.getByRole('checkbox', { name: /select all/i }));
    await user.click(screen.getByRole('button', { name: 'Delete people' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete people permanently?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete people' }));

    await screen.findByText('People were not deleted');
    await user.click(screen.getByRole('button', { name: 'Grace Hopper — 2 reasons' }));
    expect(
      screen.getByText('Provisioned through SCIM. Remove the account in the identity provider instead.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Still referenced by open orders.')).toBeInTheDocument();
  });

  it('moves from the loading state to the empty state', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', async () => {
        await delay(75);
        return HttpResponse.json(peoplePage([]));
      }),
    );

    renderRoute(<App />, '/people');

    expect(await screen.findByText('Loading people')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No people found' })).toBeInTheDocument();
    expect(screen.getByText('No people have been added yet.')).toBeInTheDocument();
  });

  it('shows a retryable error state', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.peoplereadall]))),
      http.get('*/api/v1/people', () =>
        HttpResponse.json({ code: 'server_error', message: 'Unavailable' }, { status: 500 }),
      ),
    );

    renderRoute(<App />, '/people');

    expect(await screen.findByText('Unable to load people')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
