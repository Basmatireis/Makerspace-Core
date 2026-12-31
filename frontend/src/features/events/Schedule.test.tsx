import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import {
  assignmentId,
  attendanceId,
  eventFixture,
  eventId,
  invitedAttendanceFixture,
  participationFixture,
  positionId,
  sessionFixture,
  shiftFixture,
  shiftId,
} from './testData';

const member = [PermissionId.eventsread, PermissionId.eventssignup];

function mockEvent(permissions: PermissionId[], participation = participationFixture(), event = eventFixture()) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get(`*/api/v1/events/${eventId}`, () => HttpResponse.json(event)),
    http.get(`*/api/v1/events/${eventId}/participation`, () => HttpResponse.json(participation)),
    http.get(`*/api/v1/events/${eventId}/attendance`, () => HttpResponse.json({ items: [] })),
    http.get(`*/api/v1/events/${eventId}/sessions`, () => HttpResponse.json({ items: participation.sessions })),
    http.get(`*/api/v1/events/${eventId}/shifts`, () => HttpResponse.json({ items: [shiftFixture()] })),
    http.get('*/api/v1/event-eligibility-roles', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/event-people', () => HttpResponse.json({ items: [] })),
  );
}

const mine = {
  assignmentId,
  shiftId,
  requirementId: positionId,
  shiftName: 'Bar',
  requirementName: 'Bartender',
  startsAt: '2026-11-02T16:00:00Z',
  endsAt: '2026-11-02T20:00:00Z',
  shiftStatus: 'open' as const,
  version: 7,
  canLeave: true,
};

describe('Event invitation', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const upcoming = [sessionFixture({ startsAt: inDays(3), endsAt: inDays(3.1) })];

  it('asks for the answer on top of the event, with or without the link from the notification', async () => {
    let attendance = invitedAttendanceFixture();
    mockEvent(member);
    let declined = 0;
    server.use(
      http.get(`*/api/v1/events/${eventId}/participation`, () =>
        HttpResponse.json(participationFixture({ sessions: upcoming, attendance: [attendance] })),
      ),
      http.post(`*/api/v1/events/${eventId}/attendance/${attendanceId}/decline`, () => {
        declined += 1;
        attendance = invitedAttendanceFixture({ invitation: 'declined' });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const { unmount } = renderRoute(<App />, `/events/${eventId}`);
    const banner = await screen.findByRole('region', { name: 'Your invitations' });
    expect(within(banner).getByRole('heading', { name: "You're invited: Exhibition" })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Decline' }));
    expect(await within(banner).findByText('You declined')).toBeInTheDocument();
    expect(declined).toBe(1);
    unmount();

    // Answered: only the link still shows it, with the way back.
    const plain = renderRoute(<App />, `/events/${eventId}`);
    expect(await screen.findByRole('listitem', { name: 'Programme: Exhibition' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your invitations' })).not.toBeInTheDocument();
    plain.unmount();
    renderRoute(<App />, `/events/${eventId}?invitation=${attendanceId}`);
    const linked = await screen.findByRole('region', { name: 'Your invitations' });
    expect(within(linked).getByText('You declined')).toBeInTheDocument();
    expect(within(linked).getByRole('button', { name: 'Accept' })).toBeInTheDocument();
  });

  it('says when the invitation is over or full instead of offering what cannot work', async () => {
    const past = [sessionFixture({ startsAt: inDays(-3), endsAt: inDays(-2.9) })];
    mockEvent(member, participationFixture({ sessions: past, attendance: [invitedAttendanceFixture()] }));
    const { unmount } = renderRoute(<App />, `/events/${eventId}?invitation=${attendanceId}`);
    const over = await screen.findByRole('region', { name: 'Your invitations' });
    expect(within(over).getByText('This is already over.')).toBeInTheDocument();
    expect(within(over).queryByRole('button')).not.toBeInTheDocument();
    unmount();

    const full = invitedAttendanceFixture({ capacity: 2, attendeeCount: 2 });
    mockEvent(member, participationFixture({ sessions: upcoming, attendance: [full] }));
    renderRoute(<App />, `/events/${eventId}?invitation=${attendanceId}`);
    const banner = await screen.findByRole('region', { name: 'Your invitations' });
    expect(within(banner).getByText('Full')).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Decline' })).toBeInTheDocument();
  });
});

describe('Event schedule', () => {
  it('lists the programme with its shifts and says why a position cannot be joined', async () => {
    mockEvent(member);
    renderRoute(<App />, `/events/${eventId}`);
    expect(await screen.findByRole('heading', { name: 'Autumn exhibition' })).toBeInTheDocument();
    expect(await screen.findByRole('listitem', { name: 'Programme: Exhibition' })).toBeInTheDocument();
    const bartender = screen.getByRole('listitem', { name: 'Bar: Bartender' });
    expect(within(bartender).getByText('1/3')).toBeInTheDocument();
    expect(within(bartender).getByRole('button', { name: 'Join' })).toBeInTheDocument();
    const firstAid = screen.getByRole('listitem', { name: 'Bar: First aid' });
    expect(within(firstAid).getByText('Members with role First aider only')).toBeInTheDocument();
    // Helpers get the schedule alone: no planning tabs or toolbar.
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
  });

  it('joins a place with one click and reports a full position', async () => {
    mockEvent(member);
    let joined = 0;
    server.use(
      http.post(`*/api/v1/events/${eventId}/shifts/${shiftId}/requirements/${positionId}/join`, () => {
        joined += 1;
        return joined === 1
          ? HttpResponse.json(mine, { status: 201 })
          : HttpResponse.json({ code: 'requirement_full', message: 'Full' }, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    await waitFor(() => expect(joined).toBe(1));
    expect(await screen.findByText("You're in: Bar")).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByText('This position was just filled by someone else.')).toBeInTheDocument();
  });

  it('leaves with one click, sends the assignment version and offers Undo', async () => {
    const participation = participationFixture({ myAssignments: [mine] });
    participation.shifts[0].positions[0].myAssignmentId = assignmentId;
    participation.shifts[0].positions[0].joinable = false;
    mockEvent(member, participation);
    let body: unknown;
    server.use(
      http.post(`*/api/v1/events/${eventId}/assignments/${assignmentId}/leave`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    const row = await screen.findByRole('listitem', { name: 'Bar: Bartender' });
    await user.click(within(row).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: 7 }));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('shows helper names in the shift panel only when the server sent them', async () => {
    const participation = participationFixture({ canSeeNames: true });
    participation.shifts[0].positions[0].helpers = [
      { displayName: 'Alan Turing', isMe: false, isAnonymous: false },
      { displayName: 'Ada Lovelace', isMe: true, isAnonymous: false },
    ];
    mockEvent([...member, PermissionId.eventsread_assignments], participation);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('listitem', { name: /^Bar,/ }));
    expect(await screen.findByText('Alan Turing')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
  });

  it('lets an assign-only coordinator assign open places but not join', async () => {
    mockEvent([PermissionId.eventsread, PermissionId.eventsassign], participationFixture({ canSignup: false }));
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('listitem', { name: /^Bar,/ }));
    expect((await screen.findAllByRole('button', { name: 'Assign' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });

  it('marks drafts for organizers', async () => {
    mockEvent(
      [PermissionId.eventsread, PermissionId.eventsmanage],
      participationFixture({ status: 'draft' }),
      eventFixture({ status: 'draft' }),
    );
    renderRoute(<App />, `/events/${eventId}`);
    expect(await screen.findByText('Helpers cannot see this event or sign up yet.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Properties' })).toBeInTheDocument();
  });

  it('shows closed events as read-only without Join or Leave', async () => {
    const participation = participationFixture({
      status: 'completed',
      myAssignments: [{ ...mine, canLeave: false, leaveBlockedReason: 'event_closed' }],
    });
    participation.shifts[0].positions[0].myAssignmentId = assignmentId;
    participation.shifts[0].positions[0].joinable = false;
    participation.shifts[0].positions[0].reason = 'closed';
    mockEvent(member, participation, eventFixture({ status: 'completed' }));
    renderRoute(<App />, `/events/${eventId}`);
    expect(await screen.findByText("You're in")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
  });
});
