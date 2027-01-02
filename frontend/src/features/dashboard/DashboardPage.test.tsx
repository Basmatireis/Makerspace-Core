import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PersonalDashboard, PersonalDashboardStaffing, RoomAccessConditionId } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const openDayId = '0192f6f8-743e-7c77-a349-cd07c3e8b001';
const otherOpenDayId = '0192f6f8-743e-7c77-a349-cd07c3e8b002';
const requirementId = '0192f6f8-743e-7c77-a349-cd07c3e8b003';
const periodId = '0192f6f8-743e-7c77-a349-cd07c3e8b005';
const shiftId = '0192f6f8-743e-7c77-a349-cd07c3e8b004';

/** Instants relative to the real clock: the page compares them with "now". */
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const semester = {
  periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a932',
  name: 'Autumn',
  startsOn: '2026-10-01',
  endsOn: '2027-01-31',
  signUpBy: '2026-11-15',
};

function staffing(overrides: Partial<PersonalDashboardStaffing> = {}): PersonalDashboardStaffing {
  return {
    kind: 'supervisor',
    semester,
    minimum: 2,
    minimumSource: 'membership',
    traineeThreshold: 3,
    warningWindowDays: 14,
    staffed: 1,
    booked: 0,
    staffedAsTrainee: 0,
    days: [{ openDayId, startsAt: '2026-10-15T14:00:00Z', ended: true, asTrainee: false }],
    status: 'missing',
    missing: 1,
    nextOpenPlace: null,
    nextOpenDay: null,
    ...overrides,
  };
}

function dashboard(overrides: Partial<PersonalDashboard> = {}): PersonalDashboard {
  return {
    person: { firstName: 'Ada', memberSince: '2025-01-01T00:00:00Z' },
    ...overrides,
  };
}

const labRulesCurrent = {
  mode: 'warning',
  state: 'current',
  actionRequired: false,
  currentVersion: null,
  latestConfirmedVersion: null,
  latestConfirmedAt: null,
};

function serve(data: PersonalDashboard, permissions: PermissionId[], labRules: object = labRulesCurrent) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/me/dashboard', () => HttpResponse.json(data)),
    http.get('*/api/v1/laborordnung/status/me', () => HttpResponse.json(labRules)),
  );
}

const timeslotId = '0192f6f8-743e-7c77-a349-cd07c3e8b0ff';

const mate = (displayName: string) => ({
  id: displayName,
  personId: displayName,
  displayName,
  profileImageUrl: null,
  isCurrentUser: false,
});

const supervisorPermissions = [PermissionId.open_daysread, PermissionId.open_dayssignup];

describe('personal dashboard', () => {
  describe('without room access', () => {
    function serveWithoutAccess(data: PersonalDashboard, conditions: [RoomAccessConditionId, boolean][] | null) {
      const user = {
        ...currentUserFixture([...supervisorPermissions, PermissionId.ordersread, PermissionId.working_groupsread]),
        roomAccessWithdrawn: true,
      };
      serve(data, []);
      server.use(
        http.get('*/api/v1/auth/me', () => HttpResponse.json(user)),
        http.get(`*/api/v1/people/${user.person.id}/makerspace-status`, () =>
          conditions
            ? HttpResponse.json({
                staffing: {
                  roomAccess: {
                    hasAccess: false,
                    since: '2026-12-24T10:00:00Z',
                    earned: conditions.every(([, met]) => met),
                    todo: 'none',
                    conditions: conditions.map(([id, met]) => ({ id, met })),
                    openDays: null,
                    missedSemester: null,
                  },
                },
              })
            : HttpResponse.json({ code: 'permission_denied', message: 'No' }, { status: 403 }),
        ),
      );
    }
    const balance = {
      total: '6.20',
      unpaidOrdersTotal: '0.00',
      unbilledJobsTotal: '6.20',
      unpaidOrders: [],
      unbilledJobs: [
        {
          id: shiftId,
          displayId: 'J-1',
          title: 'Box',
          machineName: 'Laser',
          startedAt: '2026-12-01T10:00:00Z',
          price: '6.20',
        },
      ],
    };

    it('shows only that, how to get it back and the open balance', async () => {
      serveWithoutAccess(dashboard({ staffing: staffing(), comingUp: [], balance }), [
        ['membership', true],
        ['open_days', false],
        ['lab_rules', false],
      ]);
      renderRoute(<App />, '/dashboard');

      expect(await screen.findByRole('heading', { name: 'You have no room access right now' })).toBeInTheDocument();
      expect(screen.getByText(/^Since .*December/)).toBeInTheDocument();
      expect(screen.getByText(/^1 of 2/)).toBeInTheDocument();
      expect(screen.getByText(/^Sign up for 1 more open day\./)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Read and confirm' })).toHaveAttribute('href', '/lab-rules/confirm');
      expect(screen.getByRole('link', { name: 'Find open days' })).toHaveAttribute('href', '/open-days');
      expect(screen.getByText('You can pay on any open day, a supervisor takes the payment.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Pay now' })).not.toBeInTheDocument();
      // Nothing else of the dashboard, and the notice of the other pages would only repeat it.
      expect(document.querySelector('[data-guide="dashboard-next-up"]')).toBeNull();
      expect(screen.queryByText('Pinboard')).not.toBeInTheDocument();
      expect(screen.queryByText('You have no room access at the moment')).not.toBeInTheDocument();
      expect(screen.queryByText(/by the end of the week/)).not.toBeInTheDocument();
    });

    it('says when access comes back once everything is done', async () => {
      serveWithoutAccess(dashboard({ staffing: staffing({ booked: 1, status: 'fulfilled', missing: 0 }) }), [
        ['membership', true],
        ['open_days', true],
        ['lab_rules', true],
      ]);
      renderRoute(<App />, '/dashboard');

      expect(
        await screen.findByText(
          'You will receive access by the end of the week. If you need it sooner, contact us directly.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Sign up for/)).not.toBeInTheDocument();
    });

    it('promises nothing when what is missing cannot be loaded', async () => {
      serveWithoutAccess(dashboard({ staffing: staffing() }), null);
      renderRoute(<App />, '/dashboard');

      expect(await screen.findByRole('heading', { name: 'You have no room access right now' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Find open days' })).toBeInTheDocument();
      expect(screen.queryByText(/by the end of the week/)).not.toBeInTheDocument();
    });
  });

  it('shows a supervisor their semester progress, who else is there and what is coming up', async () => {
    serve(
      dashboard({
        staffing: staffing({
          nextOpenDay: {
            openDayId,
            startsAt: inHours(30),
            endsAt: inHours(34),
            openSupervisorPlaces: 2,
            shortStaffed: true,
          },
          nextOpenPlace: {
            openDayId: otherOpenDayId,
            periodId,
            requirementId,
            startsAt: inHours(200),
            endsAt: inHours(204),
            freePlaces: 1,
          },
        }),
        comingUp: [
          {
            kind: 'open_day',
            id: shiftId,
            openDayId,
            timeslotId,
            title: 'Open day · Autumn',
            startsAt: inHours(30),
            endsAt: inHours(34),
            shortStaffed: true,
          },
          {
            kind: 'event_shift',
            id: otherOpenDayId,
            title: 'Maker Faire – Setup',
            startsAt: inHours(50),
            endsAt: inHours(54),
            eventId: requirementId,
            eventTitle: 'Maker Faire',
            shiftName: 'Setup',
            positionName: 'Helper',
            publicId: 'maker-faire',
          },
        ],
        statistics: {
          openDaysStaffed: 4,
          openDayHours: 16,
          eventShifts: 1,
          eventShiftHours: 4,
          lastStaffedAt: null,
          memberSince: '2025-01-01T00:00:00Z',
          membership: null,
        },
      }),
      [...supervisorPermissions, PermissionId.open_daysread_assignments],
    );
    server.use(
      http.get(`*/api/v1/open-days/${openDayId}`, () =>
        HttpResponse.json({
          timeslots: [
            { id: 'another-slot', requirements: [{ assignments: [mate('Samir Aydin')] }] },
            {
              id: timeslotId,
              requirements: [
                { assignments: [{ ...mate('Ada Lovelace'), isCurrentUser: true }, mate('Noah Berg')] },
                { assignments: [mate('Lena Huber')] },
              ],
            },
          ],
        }),
      ),
    );

    renderRoute(<App />, '/dashboard');

    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)|Still up, Ada$/ }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/^1 of 2/)).toBeInTheDocument();
    // The deadline is the period's sign-up date, not its end date (31 Jan).
    const reminder = screen.getByText(/to keep your room access/);
    expect(reminder).toHaveTextContent(/^1 more/);
    expect(reminder).toHaveTextContent(/15 Nov/);
    expect(reminder).not.toHaveTextContent(/31 Jan/);
    // The open day done is a calendar sheet that leads to its day.
    expect(screen.getByRole('link', { name: 'Oct 15, done' })).toHaveAttribute(
      'href',
      `/open-days/${semester.periodId}/days/${openDayId}`,
    );
    expect(screen.getByText('Supervisor needed')).toBeInTheDocument();
    // The statistics are in the own profile.
    expect(screen.queryByText('In total')).not.toBeInTheDocument();
    expect(screen.queryByText('Member')).not.toBeInTheDocument();
    // Next up lists the open day first and the event shift after it.
    const nextUp = document.querySelector('[data-guide="dashboard-next-up"]') as HTMLElement;
    expect(await within(nextUp).findByText('With Noah and Lena')).toBeInTheDocument();
    expect(within(nextUp).getByText('After that')).toBeInTheDocument();
    // Without event permissions the shift links to the public event page, like the open day links to its day.
    expect(within(nextUp).getByRole('link', { name: 'Maker Faire' })).toHaveAttribute(
      'href',
      '/events/public/maker-faire',
    );
    expect(within(nextUp).getByText('Setup, Helper')).toBeInTheDocument();
    // Leaving a shift needs events.signup.
    expect(within(nextUp).queryByRole('button', { name: /^Leave Maker Faire/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /calendar/i })).not.toBeInTheDocument();
  });

  it('offers a supervisor the next free supervisor place and signs up with its requirement', async () => {
    const user = userEvent.setup();
    let joined: { openDayId: string; body: unknown } | undefined;
    serve(
      dashboard({
        staffing: staffing({
          nextOpenPlace: {
            openDayId: otherOpenDayId,
            periodId,
            requirementId,
            startsAt: inHours(100),
            endsAt: inHours(104),
            freePlaces: 2,
          },
        }),
      }),
      supervisorPermissions,
    );
    server.use(
      http.put('*/api/v1/open-days/:id/assignments/me', async ({ params, request }) => {
        joined = { openDayId: String(params.id), body: await request.json() };
        return HttpResponse.json({}, { status: 201 });
      }),
    );

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('Nothing booked yet')).toBeInTheDocument();
    expect(screen.getByText('Supervisor needed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign up as supervisor' }));
    await waitFor(() => expect(joined).toEqual({ openDayId: otherOpenDayId, body: { requirementId } }));
    expect(await screen.findByText('Signed up')).toBeInTheDocument();
  });

  it('points a trainee at trainee places and their promotion progress, without a sign-up button when signup is not permitted', async () => {
    serve(
      dashboard({
        staffing: staffing({
          kind: 'trainee',
          staffed: 2,
          staffedAsTrainee: 2,
          days: ['2026-10-15T14:00:00Z', '2026-11-12T14:00:00Z'].map((startsAt) => ({
            openDayId,
            startsAt,
            ended: true,
            asTrainee: true,
          })),
          status: 'fulfilled',
          missing: 0,
          nextOpenPlace: {
            openDayId: otherOpenDayId,
            periodId,
            requirementId,
            startsAt: inHours(100),
            endsAt: inHours(104),
            freePlaces: 1,
          },
        }),
      }),
      [PermissionId.open_daysread],
    );

    renderRoute(<App />, '/dashboard');

    const sheets = await screen.findByRole('list', { name: 'Your open days this semester' });
    expect(
      within(sheets)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Oct 15, done', 'Nov 12, done']);
    expect(screen.getByText('Semester minimum reached')).toBeInTheDocument();
    expect(screen.getByText(/^open days as trainee$/)).toBeInTheDocument();
    expect(screen.getByText(/After 3 open days as trainee the Leitung makes you a supervisor/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sign up as/ })).not.toBeInTheDocument();
  });

  it('shows a trainee the free trainee place', async () => {
    serve(
      dashboard({
        staffing: staffing({
          kind: 'trainee',
          nextOpenPlace: {
            openDayId: otherOpenDayId,
            periodId,
            requirementId,
            startsAt: inHours(100),
            endsAt: inHours(104),
            freePlaces: 1,
          },
        }),
      }),
      supervisorPermissions,
    );

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('Trainee place free')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign up as trainee' })).toBeInTheDocument();
  });

  it('lets a person leave an open day only after confirming', async () => {
    const user = userEvent.setup();
    let left: string | undefined;
    serve(
      dashboard({
        staffing: staffing(),
        comingUp: [
          {
            kind: 'open_day',
            id: shiftId,
            openDayId,
            timeslotId,
            title: 'Open day · Autumn',
            startsAt: inHours(30),
            endsAt: inHours(34),
          },
        ],
      }),
      supervisorPermissions,
    );
    server.use(
      http.delete('*/api/v1/open-days/:id/assignments/me', ({ params }) => {
        left = String(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoute(<App />, '/dashboard');

    await user.click(await screen.findByRole('button', { name: /^Leave open day / }));
    expect(left).toBeUndefined();
    const dialog = await screen.findByRole('dialog', { name: 'Leave this open day?' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave open day' }));
    await waitFor(() => expect(left).toBe(openDayId));
  });

  it('shows an event the person attends before a later open day and cancels the registration', async () => {
    const user = userEvent.setup();
    let cancelled: string | undefined;
    const eventId = requirementId;
    serve(
      dashboard({
        staffing: staffing(),
        comingUp: [
          {
            kind: 'event_registration',
            id: shiftId,
            title: 'Monthly meeting',
            eventTitle: 'Monthly meeting',
            startsAt: inHours(30),
            endsAt: inHours(32),
            eventId,
            canCancel: true,
          },
          {
            kind: 'open_day',
            id: otherOpenDayId,
            openDayId,
            timeslotId,
            title: 'Autumn',
            startsAt: inHours(50),
            endsAt: inHours(54),
          },
          {
            kind: 'event_registration',
            id: periodId,
            title: 'Workshop – Basics',
            eventTitle: 'Workshop',
            registrationName: 'Basics',
            startsAt: inHours(60),
            endsAt: inHours(62),
            eventId,
            canCancel: false,
          },
        ],
      }),
      [...supervisorPermissions, PermissionId.eventsread, PermissionId.eventssignup],
    );
    server.use(
      http.get('*/api/v1/event-participation', () => HttpResponse.json({ items: [] })),
      http.post('*/api/v1/events/:eventId/attendees/:id/cancel', ({ params }) => {
        cancelled = `${String(params.eventId)}/${String(params.id)}`;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoute(<App />, '/dashboard');

    const nextUp = await waitFor(() => {
      const tile = document.querySelector<HTMLElement>('[data-guide="dashboard-next-up"]');
      expect(tile).not.toBeNull();
      return tile!;
    });
    const links = within(nextUp).getAllByRole('link');
    expect(links[0]).toHaveTextContent('Monthly meeting');
    expect(links[0]).toHaveAttribute('href', `/events/${eventId}`);
    expect(within(nextUp).getByText('Basics')).toBeInTheDocument();
    expect(within(nextUp).queryByRole('button', { name: /Workshop/ })).not.toBeInTheDocument();
    await user.click(within(nextUp).getByRole('button', { name: /^Cancel registration for Monthly meeting / }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel your registration?' });
    expect(cancelled).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel registration' }));
    await waitFor(() => expect(cancelled).toBe(`${eventId}/${shiftId}`));
  });

  it('names the others on an event shift and lets the person leave it with its version', async () => {
    const user = userEvent.setup();
    let left: { path: string; body: unknown } | undefined;
    const eventId = requirementId;
    serve(
      dashboard({
        staffing: staffing(),
        comingUp: [
          {
            kind: 'event_shift',
            id: otherOpenDayId,
            title: 'Maker Faire – Setup',
            startsAt: inHours(30),
            endsAt: inHours(34),
            eventId,
            assignmentVersion: 3,
          },
          {
            kind: 'event_shift',
            id: shiftId,
            title: 'Completed event – Teardown',
            startsAt: inHours(40),
            endsAt: inHours(44),
            eventId,
          },
        ],
      }),
      [
        ...supervisorPermissions,
        PermissionId.eventsread,
        PermissionId.eventsread_assignments,
        PermissionId.eventssignup,
      ],
    );
    const helper = (displayName: string | null, isMe = false) => ({ displayName, isMe, isAnonymous: !displayName });
    server.use(
      http.get('*/api/v1/event-participation', () => HttpResponse.json({ items: [] })),
      http.get(`*/api/v1/events/${eventId}/participation`, () =>
        HttpResponse.json({
          canSeeNames: true,
          myAssignments: [{ assignmentId: otherOpenDayId, shiftId: 'setup' }],
          shifts: [
            {
              id: 'setup',
              positions: [{ helpers: [helper('Ada Lovelace', true), helper('Noah Berg'), helper(null)] }],
            },
            { id: 'teardown', positions: [{ helpers: [helper('Lena Huber')] }] },
          ],
        }),
      ),
      http.post('*/api/v1/events/:event/assignments/:assignment/leave', async ({ params, request }) => {
        left = { path: `${String(params.event)}/${String(params.assignment)}`, body: await request.json() };
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('With Noah and 1 other')).toBeInTheDocument();
    // The shift of the completed event has no version and cannot be left.
    await user.click(screen.getByRole('button', { name: /^Leave Maker Faire – Setup / }));
    expect(screen.queryByRole('button', { name: /^Leave Completed event/ })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'Leave this shift?' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave shift' }));
    await waitFor(() => expect(left).toEqual({ path: `${eventId}/${otherOpenDayId}`, body: { expectedVersion: 3 } }));
  });

  it('shows a guest the lab rules status and the next open days, without staffing sections', async () => {
    serve(dashboard(), [], { ...labRulesCurrent, state: 'outdated', actionRequired: true });
    server.use(
      http.get('*/api/v1/public/open-days', () =>
        HttpResponse.json({
          items: [
            {
              id: openDayId,
              title: 'Open day',
              startsAt: inHours(40),
              endsAt: inHours(44),
              status: 'scheduled',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: otherOpenDayId,
              title: 'Open day',
              startsAt: inHours(60),
              endsAt: inHours(64),
              status: 'cancelled',
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
        }),
      ),
    );

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('Not confirmed yet')).toBeInTheDocument();
    expect(screen.getByText('Next open day')).toBeInTheDocument();
    const list = screen.getByText('Upcoming open days').closest('.cds--contained-list') as HTMLElement;
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('Your makerspace so far')).not.toBeInTheDocument();
    expect(screen.queryByText('Coming up')).not.toBeInTheDocument();
    expect(screen.queryByText(/open days this semester/)).not.toBeInTheDocument();
  });

  it('shows the lab rules notice to staff only when action is required and leads to the confirm page', async () => {
    const user = userEvent.setup();
    serve(dashboard({ staffing: staffing() }), supervisorPermissions, {
      ...labRulesCurrent,
      state: 'outdated',
      actionRequired: true,
    });

    const { router } = renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('New Lab Rules')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Read and confirm' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/lab-rules/confirm'));
  });

  it('shows no lab rules notice when nothing is required', async () => {
    serve(dashboard({ staffing: staffing() }), supervisorPermissions);

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText(/open days this semester/)).toBeInTheDocument();
    expect(screen.queryByText('New Lab Rules')).not.toBeInTheDocument();
  });

  it('reports an error with a retry when the dashboard cannot load', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(supervisorPermissions))),
      http.get('*/api/v1/me/dashboard', () => HttpResponse.json({ code: 'internal', message: 'x' }, { status: 500 })),
      http.get('*/api/v1/laborordnung/status/me', () => HttpResponse.json(labRulesCurrent)),
    );

    renderRoute(<App />, '/dashboard');

    expect(await screen.findByText('Unable to load your dashboard')).toBeInTheDocument();
  });
});
