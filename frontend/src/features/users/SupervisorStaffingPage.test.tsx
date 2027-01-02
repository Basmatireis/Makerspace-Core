import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, otherPersonId } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const rules = {
  supervisorMinimum: 2,
  traineeMinimum: 2,
  traineeReadyAfter: 3,
  warningWindowDays: 14,
  countBy: 'timeslot',
  defaultDeadline: 'period_end',
  exceptions: [],
  roomAccess: { trainees: true, openDays: true, labRules: true, profilePhoto: false },
  version: 7,
  updatedAt: '2026-10-01T00:00:00Z',
};

function access(hasAccess: boolean | null, todo: 'none' | 'give' | 'take' = 'none') {
  return {
    hasAccess,
    since: hasAccess === null ? null : '2026-10-05T10:00:00Z',
    earned: todo !== 'take',
    todo,
    conditions: [
      { id: 'membership', met: true },
      { id: 'open_days', met: todo !== 'take' },
    ],
    openDays: { semester: 'Autumn', signedUp: todo === 'take' ? 1 : 2, minimum: 2, excused: false },
    missedSemester: null,
  };
}

function member(index: number, overrides: Record<string, unknown> = {}) {
  return {
    personId: index === 1 ? otherPersonId : `0192f6f8-743e-7c77-a349-cd07c3e9${String(index).padStart(4, '0')}`,
    personVersion: 3,
    name: `Member ${String(index).padStart(2, '0')}`,
    membership: 'supervisor',
    extraRoles: [],
    competencies: [],
    hasProfileImage: true,
    laborordnungState: 'current',
    staffed: 2,
    booked: 0,
    staffedAsTrainee: 0,
    minimum: 2,
    minimumSource: 'membership',
    minimumExceptionRole: null,
    excused: false,
    excusalReason: null,
    status: 'fulfilled',
    missing: 0,
    lastOpenDayAt: null,
    nextAssignment: null,
    memberSince: '2026-01-01',
    workingGroups: [],
    roomAccess: access(true),
    ...overrides,
  };
}

function serve(rows: ReturnType<typeof member>[], permissions: PermissionId[]) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/supervisor-dashboard', () =>
      HttpResponse.json({
        semester: {
          periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a932',
          name: 'Autumn',
          startsOn: '2026-10-01',
          endsOn: '2027-01-31',
          signUpBy: '2026-12-15',
        },
        rules,
        supervisors: rows,
        totals: { supervisors: rows.length, profileImagesComplete: 0, laborordnungCurrent: 0, laborordnungOutdated: 0 },
      }),
    ),
    http.get('*/api/v1/supervisor-dashboard/people/:personId', () =>
      HttpResponse.json({
        email: null,
        roomAccessHistory: [
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8a999',
            hasAccess: false,
            note: 'Semester abroad',
            recordedAt: '2026-10-05T10:00:00Z',
            recordedBy: 'Grace Hopper',
          },
        ],
        earlierSemesters: [
          { periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a998', name: 'Summer', staffed: 3, excused: false },
        ],
      }),
    ),
    http.get('*/api/v1/staffing-rules', () => HttpResponse.json(rules)),
  );
}

const members = [
  member(1, { status: 'missing', missing: 1, staffed: 1 }),
  member(2, { laborordnungState: 'outdated' }),
  member(3, { membership: 'trainee', status: 'ready', staffedAsTrainee: 3 }),
];
const bodyRows = () => screen.getAllByRole('row').slice(1);
/** The table's button that opens the person; a to-do card may offer the same person too. */
const rowButton = async (name: string) =>
  within(await screen.findByRole('table', { name: 'People this semester' })).findByRole('button', {
    name: new RegExp(`^${name}`),
  });
const read = [PermissionId.supervisor_dashboardread];

describe('Staffing people', () => {
  it('keeps its title, and shows photos only to people who may see them', async () => {
    serve([...members, member(4, { hasProfileImage: false })], [...read, PermissionId.peoplereadall]);
    const first = renderRoute(<App />, '/people/staffing');
    expect((await rowButton('Member 01')).querySelector('img')).toHaveAttribute(
      'src',
      `/api/v1/people/${otherPersonId}/profile-image`,
    );
    expect((await rowButton('Member 04')).querySelector('[data-drawn-picture]')).toBeInTheDocument();
    expect(document.title).toMatch(/^Staffing · /);
    first.unmount();

    serve(members, read);
    renderRoute(<App />, '/people/staffing');
    const button = await rowButton('Member 01');
    expect(button.querySelector('img')).toBeNull();
    expect(button.querySelector('[data-drawn-picture]')).toBeInTheDocument();
  });

  it('lists people with their access first where something is to do, and filters them', async () => {
    const user = userEvent.setup();
    serve([...members, member(4, { roomAccess: access(false, 'give') })], read);
    renderRoute(<App />, '/people/staffing');

    expect(await screen.findByRole('heading', { name: 'Staffing' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'People this semester' });
    expect(within(bodyRows()[0]).getByText('Member 04')).toBeInTheDocument();
    expect(within(bodyRows()[0]).getByText('Has earned it')).toBeInTheDocument();
    // Without open_days.manage or people.roles.assign the page only informs.
    expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Give room access/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark as given/ })).not.toBeInTheDocument();

    const below = screen.getByRole('button', { name: 'Below minimum' });
    await user.click(below);
    expect(below).toHaveAttribute('aria-pressed', 'true');
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('1');
    await user.click(below);
    expect(bodyRows()).toHaveLength(4);
  });

  it('shows three people of a to-do and the rest in the table', async () => {
    const user = userEvent.setup();
    const waiting = [4, 5, 6, 7].map((index) => member(index, { roomAccess: access(true, 'take') }));
    serve([...members, ...waiting], read);
    renderRoute(<App />, '/people/staffing');
    const card = within(await screen.findByRole('region', { name: /Take room access away/ }));
    expect(card.getAllByText('1 of 2 open days')).toHaveLength(3);
    await user.click(card.getByRole('button', { name: 'Show all 4 in the table' }));
    expect(bodyRows()).toHaveLength(4);
    await user.click(card.getByRole('button', { name: 'Show everyone again' }));
    expect(bodyRows()).toHaveLength(7);
  });

  it('keeps its filters in the address and forgets a to-do list nobody is on', async () => {
    serve(members, read);
    const { router } = renderRoute(<App />, '/people/staffing?days=missing&todo=take');
    await screen.findByRole('table', { name: 'People this semester' });
    expect(screen.getByRole('button', { name: 'Below minimum' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(router.state.location.search).toBe('?days=missing'));
    expect(bodyRows()).toHaveLength(1);
  });

  it('records access from a to-do and undoes it from the confirmation', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    const entryId = '0192f6f8-743e-7c77-a349-cd07c3e8a997';
    const waiting = member(4, { roomAccess: access(false, 'give') });
    serve([...members, waiting], [...read, PermissionId.open_daysmanage]);
    server.use(
      http.get('*/api/v1/open-day-periods', () => HttpResponse.json({ items: [] })),
      http.post('*/api/v1/room-access-entries', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ entryIds: [entryId] });
      }),
      http.post('*/api/v1/room-access-entries/withdraw', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/people/staffing');
    await user.click(await screen.findByRole('button', { name: 'Mark as given: Member 04' }));
    expect(await screen.findByText('Member 04: access given')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(bodies).toEqual([{ personIds: [waiting.personId], hasAccess: true }, { entryIds: [entryId] }]),
    );
  });

  it('records access for the selected people and keeps the note with a single person', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    serve(members, [...read, PermissionId.open_daysmanage]);
    server.use(
      http.get('*/api/v1/open-day-periods', () => HttpResponse.json({ items: [] })),
      http.post('*/api/v1/room-access-entries', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ entryIds: [] });
      }),
    );
    renderRoute(<App />, '/people/staffing');
    await user.click(await screen.findByRole('checkbox', { name: 'Select Member 01' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Member 02' }));
    expect(screen.queryByRole('button', { name: /Make supervisor/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Access taken away' }));
    await waitFor(() =>
      expect(bodies).toEqual([{ personIds: [members[0].personId, members[1].personId], hasAccess: false }]),
    );

    await user.click(await rowButton('Member 02'));
    expect(await screen.findByText('Grace Hopper: Semester abroad')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Open days' }));
    expect(screen.getByText('Summer')).toBeInTheDocument();
    // The tab stays when another person is picked.
    await user.click(await rowButton('Member 03'));
    expect(await screen.findByRole('heading', { name: 'Member 03' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Open days' })).toHaveAttribute('aria-selected', 'true');
    await user.click(await rowButton('Member 02'));
    await user.click(await screen.findByRole('button', { name: 'Mark as taken away' }));
    await user.type(screen.getByLabelText('Note (optional)'), ' Card 12 ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(bodies[1]).toEqual({ personIds: [members[1].personId], hasAccess: false, note: 'Card 12' }),
    );
  });

  it('makes several trainees supervisors, only the ready ones without a deliberate tick', async () => {
    const user = userEvent.setup();
    const changed: unknown[] = [];
    const trainees = [
      member(3, { membership: 'trainee', status: 'ready', staffedAsTrainee: 3 }),
      member(4, { membership: 'trainee', staffedAsTrainee: 1 }),
      member(5, { membership: 'trainee', status: 'ready', staffedAsTrainee: 4, personVersion: 8 }),
    ];
    serve([members[0], ...trainees], [...read, PermissionId.peoplerolesassign]);
    server.use(
      http.put('*/api/v1/people/:personId/membership', async ({ request, params }) => {
        if (params.personId === trainees[2].personId)
          return HttpResponse.json({ code: 'stale_write', message: 'Changed meanwhile.' }, { status: 409 });
        changed.push([params.personId, await request.json()]);
        return HttpResponse.json({});
      }),
    );
    renderRoute(<App />, '/people/staffing');
    await user.click(await screen.findByRole('checkbox', { name: 'Select everyone on this page' }));
    await user.click(screen.getByRole('button', { name: 'Make supervisor (3)' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Make trainees supervisors' }));
    expect(dialog.getByRole('checkbox', { name: /Member 04/ })).not.toBeChecked();
    expect(dialog.getByText('Not ready yet, 1 of 3 open days as trainee')).toBeInTheDocument();
    expect(dialog.getByText('1 selected person is not a trainee and stays as they are.')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Make 2 supervisors' }));
    expect(await dialog.findByText('Not changed: Member 05')).toBeInTheDocument();
    expect(changed).toEqual([[trainees[0].personId, { membership: 'supervisor', expectedVersion: 3 }]]);
  });

  it('sorts a column and searches', async () => {
    const user = userEvent.setup();
    serve(members, read);
    renderRoute(<App />, '/people/staffing');
    await rowButton('Member 03');

    await user.click(screen.getByRole('button', { name: /^Person/ }));
    await user.click(screen.getByRole('button', { name: /^Person/ }));
    expect(within(bodyRows()[0]).getByText('Member 03')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'Member 02');
    expect(bodyRows()).toHaveLength(1);
  });

  it('shows membership and excuse actions only to people who may use them', async () => {
    const user = userEvent.setup();
    serve(members, read);
    const view = renderRoute(<App />, '/people/staffing');
    await user.click(await rowButton('Member 03'));
    expect(await screen.findByRole('heading', { name: 'Member 03' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for Member 03' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    view.unmount();

    serve(members, [...read, PermissionId.peoplerolesassign, PermissionId.open_daysmanage]);
    renderRoute(<App />, '/people/staffing');
    await user.click(await rowButton('Member 03'));
    await user.click(await screen.findByRole('button', { name: 'Actions for Member 03' }));
    expect(screen.getByText('Make supervisor', { selector: '[role="menu"] *' })).toBeInTheDocument();
    expect(screen.queryByText('Make trainee')).not.toBeInTheDocument();
    expect(screen.getByText('Make visitor')).toBeInTheDocument();
    expect(screen.getByText('Excuse for this semester')).toBeInTheDocument();
  });

  it('changes the membership after a confirmation with the person version', async () => {
    const user = userEvent.setup();
    let body: unknown;
    serve(members, [...read, PermissionId.peoplerolesassign]);
    server.use(
      http.put('*/api/v1/people/:personId/membership', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({});
      }),
    );
    renderRoute(<App />, '/people/staffing');
    await user.click(await rowButton('Member 03'));
    await user.click(await screen.findByRole('button', { name: 'Actions for Member 03' }));
    await user.click(screen.getByText('Make supervisor', { selector: '[role="menu"] *' }));
    await user.click(await screen.findByRole('button', { name: 'Make supervisor' }));
    await waitFor(() => expect(body).toEqual({ membership: 'supervisor', expectedVersion: 3 }));
  });
});

describe('Staffing rules', () => {
  const edit = [...read, PermissionId.open_daysmanage];

  async function openRules(permissions: PermissionId[]) {
    serve(members, permissions);
    server.use(http.get('*/api/v1/open-day-eligibility-roles', () => HttpResponse.json({ items: [] })));
    renderRoute(<App />, '/people/staffing?tab=rules');
    return screen.findByLabelText(/Open days per semester/, { selector: '#staffing-supervisorMinimum' });
  }

  it('is read-only without open_days.manage', async () => {
    const field = await openRules(read);
    expect(field).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save rules' })).not.toBeInTheDocument();
  });

  it('enables Discard and Save only while the draft differs and saves with the loaded version', async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> | undefined;
    const field = await openRules(edit);
    server.use(
      http.put('*/api/v1/staffing-rules', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...rules, supervisorMinimum: 4, version: 8 });
      }),
    );
    const save = screen.getByRole('button', { name: 'Save rules' });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: '4' } });
    expect(save).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: /Profile photo uploaded/ }));
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: '4' } });
    await user.click(screen.getByRole('checkbox', { name: /Profile photo uploaded/ }));
    await user.click(save);
    await waitFor(() =>
      expect(body).toMatchObject({
        supervisorMinimum: 4,
        roomAccess: { trainees: true, openDays: true, labRules: true, profilePhoto: true },
        expectedVersion: 7,
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save rules' })).toBeDisabled());
  });

  it('refuses invalid numbers and explains a version conflict', async () => {
    const user = userEvent.setup();
    const field = await openRules(edit);
    server.use(
      http.put('*/api/v1/staffing-rules', () =>
        HttpResponse.json({ code: 'version_conflict', message: 'Stale.' }, { status: 409 }),
      ),
    );
    fireEvent.change(field, { target: { value: '99' } });
    expect(screen.getByRole('button', { name: 'Save rules' })).toBeDisabled();
    fireEvent.change(field, { target: { value: '5' } });
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    expect(await screen.findByText('The rules changed meanwhile')).toBeInTheDocument();
  });
});
