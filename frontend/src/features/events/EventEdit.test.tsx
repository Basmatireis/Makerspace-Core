import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import type { Event } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { eventFixture, eventId, participationFixture, sessionFixture, shiftFixture } from './testData';

const organizer = [
  PermissionId.eventsread,
  PermissionId.eventsmanage,
  PermissionId.eventsstaffingmanage,
  PermissionId.eventsassign,
];

function mockEdit(permissions: PermissionId[], event: Event = eventFixture()) {
  const requests: URL[] = [];
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get(`*/api/v1/events/${eventId}`, () => HttpResponse.json(event)),
    http.get(`*/api/v1/events/${eventId}/sessions`, () => HttpResponse.json({ items: [sessionFixture()] })),
    http.get(`*/api/v1/events/${eventId}/shifts`, () => HttpResponse.json({ items: [shiftFixture()] })),
    http.get(`*/api/v1/events/${eventId}/participation`, () => HttpResponse.json(participationFixture())),
    http.get(`*/api/v1/events/${eventId}/attendance`, () => HttpResponse.json({ items: [] })),
    http.get(`*/api/v1/events/${eventId}/invitations`, () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/event-trainings', () => HttpResponse.json({ items: [] })),
    http.get(`*/api/v1/events/${eventId}/task-lists`, () =>
      HttpResponse.json({
        items: [
          {
            id: 'list-1',
            eventId,
            name: 'Before the event',
            description: null,
            sortOrder: 0,
            version: 1,
            createdAt: '2026-10-04T12:00:00Z',
            updatedAt: '2026-10-04T12:00:00Z',
          },
        ],
      }),
    ),
    http.get(`*/api/v1/events/${eventId}/tasks`, ({ request }) => {
      requests.push(new URL(request.url));
      return HttpResponse.json({
        items: [
          {
            id: 'task-1',
            eventId,
            taskListId: 'list-1',
            title: 'Order posters',
            description: null,
            status: 'open',
            important: true,
            assigneePersonId: null,
            dueAt: '2026-10-01T10:00:00Z',
            sortOrder: 0,
            completedAt: null,
            completedByAccountId: null,
            version: 1,
            createdAt: '2026-10-04T12:00:00Z',
            updatedAt: '2026-10-04T12:00:00Z',
          },
        ],
      });
    }),
    http.get(`*/api/v1/events/${eventId}/files`, () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/event-eligibility-roles', () =>
      HttpResponse.json({ items: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8b030', name: 'First aider' }] }),
    ),
    http.get('*/api/v1/event-people', () => HttpResponse.json({ items: [] })),
  );
  return requests;
}

// The page settles once its queries are in; a row menu opened before that can be replaced by the re-render.
async function openMenu(user: ReturnType<typeof userEvent.setup>, label: string) {
  await screen.findByLabelText(label, { selector: 'button' });
  await new Promise((resolve) => setTimeout(resolve, 150));
  await user.click(screen.getByLabelText(label, { selector: 'button' }));
}

/** Opens a shift in the side panel, where its actions are. */
async function openShift(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('listitem', { name: new RegExp(`^${name},`) }));
}

async function openAdd(user: ReturnType<typeof userEvent.setup>, what: 'Programme item' | 'Shift') {
  await user.click(await screen.findByRole('button', { name: 'Add' }));
  if (what === 'Shift') await user.click(await screen.findByRole('tab', { name: 'Shift' }));
}

describe('Event page', () => {
  it('shows the tabs a person may use and falls back for the rest', async () => {
    mockEdit(organizer);
    const first = renderRoute(<App />, `/events/${eventId}`);
    expect(await screen.findByRole('tab', { name: 'Schedule' }, { timeout: 5000 })).toBeInTheDocument();
    for (const name of [/Tasks/, 'Properties']) expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    first.unmount();

    // Assign-only coordinators and helpers get the schedule alone: no tabs, no planning toolbar.
    mockEdit([PermissionId.eventsread, PermissionId.eventsassign]);
    renderRoute(<App />, `/events/${eventId}?tab=tasks`);
    expect(await screen.findByRole('listitem', { name: /^Bar,/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
  });

  it('turns the server readiness into a Go live checklist', async () => {
    const draft = eventFixture({
      status: 'draft',
      ownerPersonId: null,
      ownerName: null,
      publicTitle: null,
      isPublic: false,
      publicSignupEnabled: false,
      goLive: {
        publicPage: { state: 'off', unmet: ['owner_missing', 'public_title_missing'] },
        helperSignup: {
          state: 'off',
          opensAt: null,
          unmet: ['public_page_off', 'signup_disabled', 'event_not_confirmed'],
        },
        shifts: { accepting: 0, total: 1, notPublic: 0 },
        confirmUnmet: ['owner_missing'],
      },
    });
    mockEdit(organizer, draft);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click(await screen.findByRole('button', { name: 'Go live' }));
    const panel = await screen.findByRole('heading', { name: 'Go live' });
    expect(panel).toBeInTheDocument();
    expect(screen.getByText('An owner is assigned')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Public page' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Helper signup' })).toBeDisabled();
    expect(screen.getAllByText('The switch stays off until every item is done.')).toHaveLength(2);
  });

  it('switches the public page off and rotates nothing without confirmation', async () => {
    mockEdit(organizer);
    let unpublished: unknown;
    server.use(
      http.post(`*/api/v1/events/${eventId}/unpublish`, async ({ request }) => {
        unpublished = await request.json();
        return HttpResponse.json(eventFixture({ isPublic: false }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click(await screen.findByRole('button', { name: 'Public link & signup' }));
    const toggle = await screen.findByRole('switch', { name: 'Public page' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(unpublished).toEqual({ expectedVersion: 3 }));
    await user.click(screen.getByRole('button', { name: 'Rotate link' }));
    expect(await screen.findByRole('heading', { name: 'Rotate public link' })).toBeInTheDocument();
  });

  it('blocks confirming an incomplete draft and explains why', async () => {
    mockEdit(
      organizer,
      eventFixture({
        status: 'draft',
        goLive: { ...eventFixture().goLive, confirmUnmet: ['owner_missing', 'programme_missing'] },
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click((await screen.findAllByRole('button', { name: 'Confirm event' }))[0]);
    expect(
      await screen.findByText(/Before confirming: an owner is assigned and at least one session or shift exists/),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Confirm event' }).at(-1)).toBeDisabled();
  });

  it('explains why an event with history cannot be deleted', async () => {
    mockEdit(organizer, eventFixture({ status: 'draft', hasAssignmentHistory: true }));
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click(await screen.findByLabelText('Event actions', { selector: 'button' }));
    await user.click(await screen.findByText('Delete event'));
    expect(await screen.findByText(/assignment history/)).toBeInTheDocument();
  });

  it('saves a shift with its positions in one request and rejects duplicate names', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/events/${eventId}/shifts`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(shiftFixture(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openAdd(user, 'Shift');
    await user.type(await screen.findByLabelText('Name (optional)'), 'Kitchen');
    await user.click(screen.getByRole('button', { name: 'Add position' }));
    await user.click(screen.getByRole('button', { name: 'Add position' }));
    const names = screen.getAllByLabelText(/Name of position/);
    await user.type(names[0], 'Cook');
    await user.type(names[1], 'cook');
    await user.click(screen.getAllByRole('button', { name: 'Add shift' }).at(-1)!);
    expect((await screen.findAllByText('Position names must be different.')).length).toBeGreaterThan(0);
    expect(body).toBeUndefined();
    await user.clear(names[1]);
    await user.type(names[1], 'Dishes');
    await user.click(screen.getAllByRole('button', { name: 'Add shift' }).at(-1)!);
    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      name: 'Kitchen',
      status: 'draft',
      isPublic: false,
      requirements: [
        { id: null, name: 'Cook', requiredCount: 1, eligibilityMode: 'anyone', eligibleRoleIds: [] },
        { id: null, name: 'Dishes', requiredCount: 1, eligibilityMode: 'anyone', eligibleRoleIds: [] },
      ],
    });
  });

  it('saves a shift that ends after midnight on the next day', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/events/${eventId}/shifts`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(shiftFixture(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openAdd(user, 'Shift');
    await user.type(await screen.findByLabelText('Name (optional)'), 'Cleanup');
    const start = screen.getByLabelText('Start time (24-hour)');
    const end = screen.getByLabelText('End time (24-hour)');
    await user.clear(start);
    await user.type(start, '23:00');
    await user.clear(end);
    await user.type(end, '01:00');
    expect(await screen.findByText(/^Ends the next day, /)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Add shift' }).at(-1)!);
    await waitFor(() => expect(body).toBeDefined());
    const length = Date.parse(body!.endsAt as string) - Date.parse(body!.startsAt as string);
    expect(length).toBe(2 * 3_600_000);
  });

  it('saves a programme item that runs over several days', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/events/${eventId}/sessions`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(body, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openAdd(user, 'Programme item');
    const startDay = (await screen.findByLabelText('Start day')) as HTMLInputElement;
    const [day, month, year] = startDay.value.split('.').map(Number);
    const later = new Date(Date.UTC(year, month - 1, day + 2));
    const endText = `${String(later.getUTCDate()).padStart(2, '0')}.${String(later.getUTCMonth() + 1).padStart(2, '0')}.${later.getUTCFullYear()}`;
    fireEvent.change(screen.getByLabelText('End day'), { target: { value: endText } });
    const start = screen.getByLabelText('Start time (24-hour)');
    const end = screen.getByLabelText('End time (24-hour)');
    await user.clear(start);
    await user.type(start, '10:00');
    await user.clear(end);
    await user.type(end, '18:00');
    await user.click(screen.getAllByRole('button', { name: 'Add programme item' }).at(-1)!);
    await waitFor(() => expect(body).toBeDefined());
    const length = Date.parse(body!.endsAt as string) - Date.parse(body!.startsAt as string);
    expect(length).toBe(2 * 24 * 3_600_000 + 8 * 3_600_000);
  });

  it('keeps positions that already have helpers from being removed', async () => {
    mockEdit(organizer);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openShift(user, 'Bar');
    await openMenu(user, 'Actions for shift Bar');
    await user.click(await screen.findByText('Edit', { exact: true }));
    const remove = await screen.findAllByLabelText('Has helpers and cannot be removed', { selector: 'button' });
    expect(remove.length).toBe(2);
    expect(remove[0]).toBeDisabled();
  });

  it('creates a new shift from an existing one used as template', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/events/${eventId}/shifts`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(shiftFixture(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openShift(user, 'Bar');
    await openMenu(user, 'Actions for shift Bar');
    await user.click(await screen.findByText('Use as template'));
    expect(await screen.findByRole('heading', { name: 'Add shift' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name (optional)')).toHaveValue('Bar');
    const start = screen.getByLabelText('Start time (24-hour)');
    await user.clear(start);
    await user.type(start, '09:00');
    await user.click(screen.getAllByRole('button', { name: 'Add shift' }).at(-1)!);
    await waitFor(() => expect(body).toBeDefined());
    const requirements = body!.requirements as Array<{ id: string | null; name: string }>;
    expect(requirements.length).toBeGreaterThan(0);
    expect(requirements.every((requirement) => requirement.id === null)).toBe(true);
    expect(body!.status).toBe('draft');
  });

  it('closes signup of the selected shifts from the schedule toolbar', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.put(`*/api/v1/events/${eventId}/shifts/:shiftId`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(shiftFixture());
      }),
      http.patch(`*/api/v1/events/${eventId}/shifts/:shiftId`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(shiftFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('button', { name: 'Select' }));
    await user.click(await screen.findByLabelText(/^Select Bar /));
    expect(screen.getByRole('button', { name: 'Open signup' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close signup (1)' }));
    await waitFor(() => expect(body?.status).toBe('closed'));
  });

  it('shows a shift in the side panel with its open places and Assign', async () => {
    mockEdit(organizer);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await openShift(user, 'Bar');
    expect(await screen.findByRole('heading', { name: 'Bar' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Assign' }).length).toBeGreaterThan(0);
    expect(screen.getByText(/Who can sign up: Members with role First aider/)).toBeInTheDocument();
  });

  it('shows a programme item in the side panel with its linked shifts', async () => {
    mockEdit(organizer);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('listitem', { name: 'Programme: Exhibition' }));
    expect(await screen.findByRole('heading', { name: 'Exhibition' })).toBeInTheDocument();
    expect(screen.getByLabelText('Edit programme item', { selector: 'button' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Bar · / }));
    expect(await screen.findByRole('heading', { name: 'Bar' })).toBeInTheDocument();
  });

  it('changes the registration of a programme item in its side panel', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/events/${eventId}/attendance`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}`);
    await user.click(await screen.findByRole('listitem', { name: 'Programme: Exhibition' }));
    await user.click(await screen.findByRole('switch', { name: 'Take registrations' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body?.sessionId).toBeTruthy());
    expect(body?.shiftId).toBeNull();
  });

  it('invites everyone with a role to a registration and shows the answers in the Invitations tab', async () => {
    mockEdit(organizer);
    const attendanceId = '0192f6f8-743e-7c77-a349-cd07c3e8b0aa';
    const invitation = (id: string, firstName: string, response: 'pending' | 'accepted' | 'declined') => ({
      id,
      attendanceId,
      personId: id,
      firstName,
      lastName: 'Avery',
      roleId: null,
      roleName: 'First aider',
      response,
      respondedAt: response === 'pending' ? null : '2026-10-05T12:00:00Z',
      createdAt: '2026-10-04T12:00:00Z',
    });
    let body: Record<string, unknown> | undefined;
    server.use(
      http.get(`*/api/v1/events/${eventId}/attendance`, () =>
        HttpResponse.json({
          items: [
            {
              id: attendanceId,
              eventId,
              sessionId: null,
              shiftId: null,
              capacity: null,
              eligibilityMode: 'anyone',
              roles: [],
              trainings: [],
              publicSignup: 'none',
              isPublic: false,
              attendeeCount: 1,
              myAttendeeId: null,
              missingRoles: false,
              missingTrainings: [],
              invitation: null,
              attendees: null,
              version: 1,
              createdAt: '2026-10-04T12:00:00Z',
              updatedAt: '2026-10-04T12:00:00Z',
            },
          ],
        }),
      ),
      http.get(`*/api/v1/events/${eventId}/invitations`, () =>
        HttpResponse.json({
          items: [
            invitation('0192f6f8-743e-7c77-a349-cd07c3e8b0b1', 'Jo', 'accepted'),
            invitation('0192f6f8-743e-7c77-a349-cd07c3e8b0b2', 'Kim', 'declined'),
            invitation('0192f6f8-743e-7c77-a349-cd07c3e8b0b3', 'Lee', 'pending'),
          ],
        }),
      ),
      http.post(`*/api/v1/events/${eventId}/invitations`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ invited: 3, alreadyInvited: 0, withoutAccess: 0 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=invitations`);
    const list = await screen.findByRole('list', { name: 'Invited people' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Declined (1)' }));
    const rows = within(screen.getByRole('list', { name: 'Invited people' })).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    await user.click(rows[0]);
    expect(await screen.findByRole('heading', { name: 'Kim Avery' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw invitation' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Invite people' }));
    await screen.findByText('Send invitations');
    const dialog = screen
      .getAllByRole('dialog')
      .find((element) => within(element).queryByRole('button', { name: 'Send invitations' }))!;
    await user.click(within(dialog).getAllByRole('combobox')[0]);
    await user.click(await within(dialog).findByRole('option', { name: /First aider/ }));
    await user.type(within(dialog).getByLabelText('Message (optional)'), 'Join us!');
    await user.click(within(dialog).getByRole('button', { name: 'Send invitations' }));
    await waitFor(() => expect(body?.roleIds).toHaveLength(1));
    expect(body?.attendanceId).toBe(attendanceId);
    expect(body?.message).toBe('Join us!');
    expect(body?.personIds).toEqual([]);
  });

  it('saves the event colour from Edit details', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/events/${eventId}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(eventFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click(await screen.findByRole('button', { name: /Edit details/ }));
    fireEvent.input(await screen.findByLabelText('Colour'), { target: { value: '#005d5d' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body?.color).toBe('#005d5d'));
  });

  it('groups tasks by due date and searches them', async () => {
    mockEdit(organizer);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=tasks`);
    expect(await screen.findByRole('heading', { name: /Overdue/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Order posters/ })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search tasks', { selector: 'input' }), 'van');
    expect(await screen.findByText('Nothing matches.')).toBeInTheDocument();
  });

  it('shows the assignee name of a task', async () => {
    mockEdit(organizer);
    server.use(
      http.get(`*/api/v1/events/${eventId}/tasks`, () =>
        HttpResponse.json({
          items: [
            {
              id: 'task-2',
              eventId,
              taskListId: 'list-1',
              title: 'Book the van',
              description: null,
              status: 'open',
              important: false,
              assigneePersonId: '0192f6f8-743e-7c77-a349-cd07c3e8b031',
              assigneeName: 'Robin Example',
              dueAt: null,
              sortOrder: 0,
              completedAt: null,
              completedByAccountId: null,
              version: 1,
              createdAt: '2026-10-04T12:00:00Z',
              updatedAt: '2026-10-04T12:00:00Z',
            },
          ],
        }),
      ),
    );
    renderRoute(<App />, `/events/${eventId}?tab=tasks`);
    expect(await screen.findByText('Book the van')).toBeInTheDocument();
    expect(screen.getByText('Robin Example')).toBeInTheDocument();
  });

  it('ticks a task done with the full task body and its version', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/events/${eventId}/tasks/task-1`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({});
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=tasks`);
    await user.click(await screen.findByRole('button', { name: /Order posters/ }));
    await user.click(await screen.findByRole('button', { name: 'Mark done' }));
    await waitFor(() =>
      expect(body).toMatchObject({ status: 'done', title: 'Order posters', important: true, expectedVersion: 1 }),
    );
  });

  it('previews the public page with the typed title', async () => {
    mockEdit(organizer);
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    const title = await screen.findByLabelText('Public title (German)');
    await user.clear(title);
    await user.type(title, 'Autumn fair');
    expect(await screen.findByRole('heading', { name: 'Autumn fair' })).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'App page' }));
    expect(screen.getByRole('heading', { name: 'Autumn fair' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Help us' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Member' }));
    expect(screen.getByRole('tab', { name: 'Member' })).toHaveAttribute('aria-selected', 'true');
  });

  it('chooses a drawing for the overview and an image for the event page', async () => {
    const image = {
      id: '0192f6f8-743e-7c77-a349-cd07c3e8b0f1',
      eventId,
      fileId: '0192f6f8-743e-7c77-a349-cd07c3e8b0f2',
      description: null,
      visibility: 'internal',
      isBanner: false,
      isOverviewBanner: false,
      originalFilename: 'poster.png',
      contentType: 'image/png',
      sizeBytes: 1000,
      version: 1,
      createdAt: '2026-10-04T12:00:00Z',
      updatedAt: '2026-10-04T12:00:00Z',
    };
    mockEdit(organizer);
    const sent: { place: unknown; body: unknown }[] = [];
    server.use(
      http.get(`*/api/v1/events/${eventId}/files`, () => HttpResponse.json({ items: [image] })),
      http.put(`*/api/v1/events/${eventId}/banners/:place`, async ({ request, params }) => {
        sent.push({ place: params.place, body: await request.json() });
        return HttpResponse.json(eventFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.click(await screen.findByRole('button', { name: 'Change banner in the overview' }));
    expect(await screen.findByRole('radio', { name: 'Automatic' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Lathe' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: 'Change banner on the event page' }));
    expect(await screen.findByRole('radio', { name: 'Same as in the overview' })).toBeChecked();
    await user.click(await screen.findByRole('radio', { name: 'poster.png' }));
    expect(screen.getByRole('radio', { name: 'Fills the whole banner' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    await user.click(screen.getByRole('radio', { name: 'Colour' }));
    fireEvent.change(screen.getByLabelText('Choose text background'), { target: { value: '#70d9d6' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          place: 'overview',
          body: { drawing: 'lathe', eventFileId: null, textColor: null, backgroundColor: null, expectedVersion: 3 },
        },
        {
          place: 'page',
          body: {
            drawing: null,
            eventFileId: image.id,
            textColor: '#171131',
            backgroundColor: '#70d9d6',
            expectedVersion: 3,
          },
        },
      ]),
    );
  });

  it('saves the English public texts and asks for the German one first', async () => {
    mockEdit(organizer);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/events/${eventId}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(eventFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/events/${eventId}?tab=properties`);
    await user.type(await screen.findByLabelText('Public title (English, optional)'), 'Open workshop');
    const location = screen.getByLabelText('Public location (German)');
    await user.clear(location);
    await user.type(screen.getByLabelText('Public location (English, optional)'), 'Yard');
    await user.click(screen.getByRole('button', { name: 'Save texts' }));
    expect(await screen.findByText('Enter the German text too')).toBeInTheDocument();
    expect(body).toBeUndefined();
    await user.type(location, 'Hof');
    await user.click(screen.getByRole('button', { name: 'Save texts' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        publicTitleEn: 'Open workshop',
        publicLocationEn: 'Yard',
        publicDescriptionEn: null,
      }),
    );
  });
});
