import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type Visit, type VoidVisitRequest } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, personFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const visit: Visit = {
  id: '01995ea6-6d00-7000-8000-000000000201',
  personId: '01995ea6-6d00-7000-8000-000000000202',
  displayName: 'Grace Hopper',
  checkedInAt: '2026-10-11T08:00:00Z',
  checkedOutAt: null,
  status: 'checked_in',
  checkInMethod: 'supervisor',
  checkOutMethod: null,
  admissionDecision: 'admitted',
  correctionReason: null,
  version: 3,
};

async function openVoidDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Grace Hopper/ }));
  await user.click(await screen.findByRole('button', { name: 'More for Grace Hopper' }));
  await user.click(await screen.findByText('Remove check-in', { selector: '.cds--overflow-menu-options *' }));
}

const secondPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8d098';

describe('Attendance corrections', () => {
  it('requires a reason and confirmation before voiding a visible visit', async () => {
    let currentVisits = [visit];
    let submitted: VoidVisitRequest | undefined;
    let finishRequest!: () => void;
    const responseReady = new Promise<void>((resolve) => {
      finishRequest = resolve;
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.attendanceread, PermissionId.attendancecorrect])),
      ),
      http.get('*/api/v1/visits', () => HttpResponse.json({ items: currentVisits })),
      http.post('*/api/v1/visits/:visitId/void', async ({ request }) => {
        submitted = (await request.json()) as VoidVisitRequest;
        await responseReady;
        currentVisits = [];
        return HttpResponse.json({ ...visit, status: 'voided', correctionReason: submitted.reason, version: 4 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/attendance');

    await openVoidDialog(user);
    const dialog = await screen.findByRole('dialog', { name: 'Remove the check-in of Grace Hopper?' });
    expect(within(dialog).getByText(/does not count in the statistics/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Remove check-in' })).toBeDisabled();
    expect(submitted).toBeUndefined();

    await user.type(within(dialog).getByLabelText('Reason'), 'Duplicate check-in');
    await user.click(within(dialog).getByRole('button', { name: 'Remove check-in' }));

    await waitFor(() => expect(submitted).toEqual({ expectedVersion: 3, reason: 'Duplicate check-in' }));
    await user.keyboard('{Escape}');
    expect(dialog.closest('.cds--modal')).toHaveClass('is-visible');
    expect(within(dialog).getByLabelText('Reason')).toHaveValue('Duplicate check-in');
    finishRequest();
    await waitFor(() => expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument());
  });

  it('removes a visit from the table after checking it out', async () => {
    let currentVisits = [visit];
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.attendanceread, PermissionId.attendanceassist])),
      ),
      http.get('*/api/v1/visits', () => HttpResponse.json({ items: currentVisits })),
      http.post('*/api/v1/visits/:visitId/check-out', () => {
        currentVisits = [];
        return HttpResponse.json({ ...visit, status: 'checked_out', checkedOutAt: '2026-10-11T10:00:00Z' });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/attendance');

    await user.click(await screen.findByRole('button', { name: 'Check out Grace Hopper' }));
    // Without the right to see files the page cannot know whether some get lost, so it asks.
    const dialog = await screen.findByRole('alertdialog', { name: 'Check out Grace Hopper?' });
    await user.click(within(dialog).getByRole('button', { name: 'Check out' }));

    expect(await screen.findByRole('heading', { name: 'Nobody is here' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check out Grace Hopper' })).not.toBeInTheDocument();
  });

  it('does not expose correction or check-out without their permissions', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.attendanceread]))),
      http.get('*/api/v1/visits', () => HttpResponse.json({ items: [visit] })),
    );
    renderRoute(<App />, '/attendance');

    await user.click(await screen.findByRole('button', { name: /Grace Hopper/ }));
    expect(await screen.findByRole('heading', { name: 'Grace Hopper' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More for Grace Hopper' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Check out/ })).not.toBeInTheDocument();
  });

  it('tells people with the same name apart by their photos', async () => {
    const here = [visit, { ...visit, id: '0192f6f8-743e-7c77-a349-cd07c3e8d099', personId: secondPersonId }];
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.attendanceread, PermissionId.peoplereadall])),
      ),
      http.get('*/api/v1/visits', () => HttpResponse.json({ items: here })),
      http.get('*/api/v1/people', ({ request }) => {
        expect(new URL(request.url).searchParams.get('checkedIn')).toBe('true');
        const items = here.map(({ personId }) =>
          personFixture({ id: personId, profileImage: { downloadUrl: `/photo/${personId}` } as never }),
        );
        return HttpResponse.json({ items, page: 1, pageSize: 100, total: 2 });
      }),
    );
    renderRoute(<App />, '/attendance');
    const rows = await screen.findAllByRole('row', { name: /Grace Hopper/ });
    await waitFor(() =>
      expect(rows.map((row) => row.querySelector('img')?.getAttribute('src')).sort()).toEqual(
        here.map(({ personId }) => `/photo/${personId}`).sort(),
      ),
    );
  });

  it('does not fetch private visit details for assist-only access', async () => {
    let visitListRequested = false;
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.attendanceassist]))),
      http.get('*/api/v1/visits', () => {
        visitListRequested = true;
        return HttpResponse.json({ items: [visit] });
      }),
    );
    renderRoute(<App />, '/attendance');

    expect(await screen.findByRole('heading', { name: 'Attendance' })).toBeInTheDocument();
    expect(visitListRequested).toBe(false);
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });
});

describe('Assisted check-in', () => {
  const candidate = personFixture({ id: visit.personId, firstName: 'Katherine', lastName: 'Johnson' });

  async function checkInFromTheSearch(user: ReturnType<typeof userEvent.setup>) {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          currentUserFixture([PermissionId.attendanceread, PermissionId.attendanceassist, PermissionId.peoplereadall]),
        ),
      ),
      http.get('*/api/v1/visits', () => HttpResponse.json({ items: [] })),
      http.get('*/api/v1/people', () => HttpResponse.json({ items: [candidate], page: 1, pageSize: 25, total: 1 })),
    );
    renderRoute(<App />, '/attendance');
    await user.type(await screen.findByRole('searchbox', { name: 'Find a person' }), 'kath');
    await user.click(await screen.findByRole('button', { name: 'Check in Katherine Johnson' }));
  }

  it('tells staff that a person who must confirm the Lab Rules has to do it themselves', async () => {
    server.use(
      http.post('*/api/v1/visits', () =>
        HttpResponse.json(
          { code: 'lab_rules_confirmation_required', message: 'Lab Rules confirmation required' },
          { status: 409 },
        ),
      ),
    );
    await checkInFromTheSearch(userEvent.setup());

    expect(await screen.findByText('Katherine Johnson is not checked in')).toBeInTheDocument();
    expect(screen.getByText('They must confirm the Lab Rules at the kiosk or in the app first.')).toBeInTheDocument();
  });

  it('confirms the check-in and clears the search', async () => {
    server.use(http.post('*/api/v1/visits', () => HttpResponse.json({ ...visit, personId: candidate.id })));
    await checkInFromTheSearch(userEvent.setup());

    expect(await screen.findByText('Katherine Johnson is checked in')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Find a person' })).toHaveValue('');
  });
});

describe('What the list shows about a person', () => {
  const balance = {
    unpaidOrders: [
      {
        id: '01995ea6-6d00-7000-8000-000000000401',
        reference: 'O-2026-0102',
        itemSummary: 'Vinyl, 40 cm',
        createdAt: '2026-10-01T08:00:00Z',
        outstandingAmount: '4.50',
      },
    ],
    unbilledJobs: [],
    unpaidOrdersTotal: '4.50',
    unbilledJobsTotal: '0.00',
    total: '4.50',
  };

  function serve(permissions: PermissionId[]) {
    const requested = { balances: 0 };
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
      http.get('*/api/v1/visits', () =>
        HttpResponse.json({ items: [{ ...visit, membership: 'visitor', labRulesOpen: true }] }),
      ),
      http.get('*/api/v1/people/:personId/balance', () => {
        requested.balances += 1;
        return HttpResponse.json(balance);
      }),
    );
    return requested;
  }

  it('warns about open Lab Rules and unpaid amounts', async () => {
    serve([PermissionId.attendanceread, PermissionId.peoplereadall, PermissionId.ordersread]);
    renderRoute(<App />, '/attendance');

    expect(await screen.findByRole('rowheader', { name: /Visitors/ })).toBeInTheDocument();
    expect(screen.getByText('Lab Rules open')).toBeInTheDocument();
    expect(await screen.findByText('€4.50 unpaid')).toBeInTheDocument();
  });

  it('finds somebody who is here by their email', async () => {
    serve([PermissionId.attendanceread, PermissionId.peoplereadall]);
    server.use(
      http.get('*/api/v1/people', () =>
        HttpResponse.json({
          items: [personFixture({ id: visit.personId })],
          page: 1,
          pageSize: 25,
          total: 1,
        }),
      ),
    );
    renderRoute(<App />, '/attendance');
    await userEvent.setup().type(await screen.findByRole('searchbox', { name: 'Find a person' }), 'mail@example.test');

    expect(await screen.findByRole('rowheader', { name: /^Here/ })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Not here/ })).not.toBeInTheDocument();
  });

  it('shows only the sum of jobs whose details may not be read', async () => {
    serve([PermissionId.attendanceread, PermissionId.peoplereadall, PermissionId.ordersread]);
    server.use(
      http.get('*/api/v1/people/:personId/balance', () =>
        HttpResponse.json({ ...balance, unpaidOrders: [], unbilledJobsTotal: '4.00', total: '4.00' }),
      ),
    );
    renderRoute(<App />, '/attendance');

    await userEvent.setup().click(await screen.findByRole('button', { name: /Grace Hopper/ }));
    expect(await screen.findByText('Machine jobs')).toBeInTheDocument();
    expect(screen.getByText('Not on an order yet')).toBeInTheDocument();
  });

  it('does not ask for balances without the right to read orders', async () => {
    const requested = serve([PermissionId.attendanceread, PermissionId.peoplereadall]);
    renderRoute(<App />, '/attendance');

    expect(await screen.findByText('Lab Rules open')).toBeInTheDocument();
    expect(requested.balances).toBe(0);
  });
});
