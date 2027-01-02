import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { eventFixture, eventId, participationFixture, sessionFixture, positionId, shiftId } from './testData';

function page(items: ReturnType<typeof eventFixture>[]) {
  return { items, page: 1, pageSize: 25, total: items.length };
}

function listRequests() {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/v1/events', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json(page([eventFixture()]));
    }),
  );
  return urls;
}

describe('Event list', () => {
  const future = (fixture: ReturnType<typeof participationFixture>) => ({
    ...fixture,
    shifts: fixture.shifts.map((shift) => ({
      ...shift,
      startsAt: '2030-11-02T16:00:00Z',
      endsAt: '2030-11-02T20:00:00Z',
    })),
  });

  it('shows organizers the events table with a detail panel, drafts included', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.eventsread, PermissionId.eventsmanage])),
      ),
      http.get(`*/api/v1/events/${eventId}/**`, () => HttpResponse.json({ items: [] })),
    );
    const urls = listRequests();
    const user = userEvent.setup();
    renderRoute(<App />, '/events');
    const link = await screen.findByRole('link', { name: 'Autumn exhibition' });
    expect(link).toHaveAttribute('href', `/events/${eventId}`);
    const table = screen.getByRole('table', { name: 'Events' });
    for (const heading of ['Date', 'Event', 'Status', 'Staffing', 'Tasks', 'Owner']) {
      expect(within(table).getByRole('columnheader', { name: heading })).toBeInTheDocument();
    }
    expect(within(table).getByText('2/4 · 1 overdue')).toHaveClass('ev-overdue');
    expect(within(table).getByText('Grace Hopper')).toBeInTheDocument();
    for (const tab of ['Upcoming events', 'Short-staffed', 'Events'])
      expect(screen.getByRole('tab', { name: new RegExp(tab) })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Drafts' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create event' })).toBeInTheDocument();
    expect(urls[0].searchParams.get('scope')).toBe('planned');

    await user.click(within(table).getByText('Grace Hopper'));
    expect(await screen.findByRole('link', { name: 'Open event' })).toHaveAttribute('href', `/events/${eventId}`);

    await user.click(screen.getByRole('button', { name: 'Past events' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('scope')).toBe('past'));
    await user.type(screen.getByLabelText('Search', { selector: 'input' }), 'Autumn');
    await waitFor(() => expect(urls.some((url) => url.searchParams.get('search') === 'Autumn')).toBe(true));
    expect(urls.at(-1)?.searchParams.get('page')).toBe('1');
  });

  it('reads its filters from the address and names the owner from the list', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.eventsread, PermissionId.eventsmanage])),
      ),
      http.get(`*/api/v1/events/${eventId}/**`, () => HttpResponse.json({ items: [] })),
    );
    const urls = listRequests();
    const user = userEvent.setup();
    const owner = eventFixture().ownerPersonId!;
    const { router } = renderRoute(<App />, `/events?past=1&status=cancelled&owner=${owner}`);
    await screen.findByRole('link', { name: 'Autumn exhibition' });
    const query = urls.at(-1)!.searchParams;
    expect([query.get('scope'), query.getAll('status'), query.get('ownerPersonId')]).toEqual([
      'past',
      ['cancelled'],
      owner,
    ]);
    const tags = screen.getByRole('group', { name: 'Applied filters' });
    expect(tags).toHaveTextContent('Cancelled');
    expect(tags).toHaveTextContent('Grace Hopper');
    await user.click(screen.getByRole('button', { name: 'Past events' }));
    await waitFor(() => expect(router.state.location.search).toBe(`?owner=${owner}`));
  });

  it('shows helpers the shifts they can take across events and joins with one click', async () => {
    let joined = false;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.eventsread, PermissionId.eventssignup])),
      ),
      http.get('*/api/v1/event-participation', () => HttpResponse.json({ items: [future(participationFixture())] })),
      http.post(`*/api/v1/events/${eventId}/shifts/${shiftId}/requirements/${positionId}/join`, () => {
        joined = true;
        return HttpResponse.json({
          assignmentId: 'a1',
          shiftId,
          requirementId: positionId,
          shiftName: 'Bar',
          requirementName: 'Bartender',
          startsAt: '2030-11-02T16:00:00Z',
          endsAt: '2030-11-02T20:00:00Z',
          shiftStatus: 'open',
          version: 1,
          canLeave: true,
        });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/events');
    expect(await screen.findByRole('link', { name: 'Repair café' })).toHaveAttribute('href', `/events/${eventId}`);
    // Helpers get no tabs and no events table; every position is listed, also those they cannot take.
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Events' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create event' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/First aid/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Join' }));
    await waitFor(() => expect(joined).toBe(true));
  });

  it('lists registrations of upcoming events with Register and shows attendees beside the list', async () => {
    let registered = false;
    let declined = false;
    const attendance = {
      id: '0192f6f8-743e-7c77-a349-cd07c3e8b0aa',
      eventId,
      sessionId: null,
      shiftId: null,
      capacity: null,
      eligibilityMode: 'anyone' as const,
      roles: [],
      trainings: [],
      publicSignup: 'none' as const,
      isPublic: false,
      attendeeCount: 2,
      myAttendeeId: null,
      missingRoles: false,
      missingTrainings: [],
      invitation: 'pending' as const,
      attendees: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8b0ab',
          attendanceId: '0192f6f8-743e-7c77-a349-cd07c3e8b0aa',
          firstName: 'Jo',
          lastName: 'Avery',
          isAnonymous: false,
          source: 'member' as const,
          version: 1,
          createdAt: '2026-10-04T12:00:00Z',
        },
      ],
      version: 1,
      createdAt: '2026-10-04T12:00:00Z',
      updatedAt: '2026-10-04T12:00:00Z',
    };
    const fixture = participationFixture({
      shifts: [],
      invited: true,
      attendance: [attendance],
      sessions: [sessionFixture({ startsAt: '2030-11-02T16:00:00Z', endsAt: '2030-11-02T20:00:00Z' })],
    });
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.eventsread, PermissionId.eventssignup])),
      ),
      http.get('*/api/v1/event-participation', () => HttpResponse.json({ items: [fixture] })),
      http.post(`*/api/v1/events/${eventId}/attendance/${attendance.id}/register`, () => {
        registered = true;
        return HttpResponse.json({}, { status: 201 });
      }),
      http.post(`*/api/v1/events/${eventId}/attendance/${attendance.id}/decline`, () => {
        declined = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/events');
    const row = await screen.findByRole('listitem', { name: /Repair café: Attend the event/ });
    expect(within(row).getByText('Invited')).toBeInTheDocument();
    expect(within(row).getByText('2 coming')).toBeInTheDocument();
    // Selecting the row shows who is coming by name beside the list.
    await user.click(row);
    expect(await screen.findByRole('heading', { name: 'Attend the event' })).toBeInTheDocument();
    expect(screen.getByText('Jo Avery')).toBeInTheDocument();
    expect(screen.getByText(/You're invited/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(declined).toBe(true));
    await user.click(within(row).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(registered).toBe(true));
  });

  it('creates an event with its first session and opens it', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.eventsread, PermissionId.eventsmanage])),
      ),
      http.get('*/api/v1/events', () => HttpResponse.json(page([]))),
    );
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('*/api/v1/events', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(eventFixture({ status: 'draft' }), { status: 201 });
      }),
      http.get(`*/api/v1/events/${eventId}`, () => HttpResponse.json(eventFixture({ status: 'draft' }))),
      http.get(`*/api/v1/events/${eventId}/**`, () => HttpResponse.json({ items: [] })),
    );
    const user = userEvent.setup();
    const { router } = renderRoute(<App />, '/events');
    await user.click(await screen.findByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('heading', { name: 'Create event' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Internal name'), 'Repair Café');
    await user.type(screen.getByLabelText('Location'), 'Main workshop');
    await user.click(screen.getAllByRole('button', { name: 'Create event' }).at(-1)!);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/events/${eventId}`));
    expect(body).toMatchObject({
      name: 'Repair Café',
      location: 'Main workshop',
      firstSession: { isPublic: true },
    });
    expect((body?.firstSession as { startsAt: string }).startsAt).toMatch(/Z$/);
  });
});
