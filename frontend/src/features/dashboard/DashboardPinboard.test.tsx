import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type MaintenancePlan } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, fixturePersonId, otherPersonId } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { machineOf } from '../machinelogbook/printerTestData';
import { addDays, todayOn } from '../workinggroups/taskModel';
import { participationFixture, sessionFixture } from '../events/testData';

const printId = '0192f6f8-743e-7c77-a349-cd07c3e8e001';
const woodId = '0192f6f8-743e-7c77-a349-cd07c3e8e002';
const ada = { personId: fixturePersonId, displayName: 'Ada Lovelace' };
const grace = { personId: otherPersonId, displayName: 'Grace Hopper' };

const machineIds = {
  prusa: '0192f6f8-743e-7c77-a349-cd07c3e8e101',
  saw: '0192f6f8-743e-7c77-a349-cd07c3e8e102',
  laser: '0192f6f8-743e-7c77-a349-cd07c3e8e103',
};
const plan = (n: number, task: string, over: Partial<MaintenancePlan> = {}): MaintenancePlan => ({
  id: `0192f6f8-743e-7c77-a349-cd07c3e8a10${n}`,
  machineId: machineIds.prusa,
  machineName: 'Prusa CORE One',
  workingGroup: { id: printId, name: 'Printing' },
  task,
  everyDays: 30,
  steps: [],
  blocksUse: true,
  aheadDays: 7,
  due: { state: 'late', by: 'days', days: -3 },
  records: [],
  isMine: false,
  canChange: true,
  version: 1,
  ...over,
});

function serve(permissions: PermissionId[], ownNote = false) {
  const summary = (id: string, name: string, isMember: boolean) => ({
    id,
    name,
    description: '',
    memberCount: 1,
    machineCount: 1,
    isMember,
    isLead: false,
  });
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/me/dashboard', () =>
      HttpResponse.json({ person: { firstName: 'Ada', memberSince: '2025-01-01T00:00:00Z' } }),
    ),
    http.get('*/api/v1/laborordnung/status/me', () =>
      HttpResponse.json({
        mode: 'warning',
        state: 'current',
        actionRequired: false,
        currentVersion: null,
        latestConfirmedVersion: null,
        latestConfirmedAt: null,
      }),
    ),
    http.get('*/api/v1/public/open-days', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-groups', () =>
      HttpResponse.json({ items: [summary(printId, 'Printing', true), summary(woodId, 'Woodworking', false)] }),
    ),
    http.get('*/api/v1/working-group-status', () =>
      HttpResponse.json({
        items: [
          {
            kind: 'machine',
            id: '0192f6f8-743e-7c77-a349-cd07c3e8e101',
            name: 'Prusa CORE One',
            group: { id: printId, name: 'Printing' },
            status: 'ok',
            daysNotOkLast90: 0,
            canChange: true,
          },
          {
            kind: 'machine',
            id: '0192f6f8-743e-7c77-a349-cd07c3e8e103',
            name: 'Laser engraver',
            status: 'ok',
            daysNotOkLast90: 0,
            canChange: false,
          },
          {
            kind: 'machine',
            id: '0192f6f8-743e-7c77-a349-cd07c3e8e102',
            name: 'Table saw',
            group: { id: woodId, name: 'Woodworking' },
            status: 'out_of_order',
            note: 'Blade broken',
            changedAt: '2026-02-01T10:00:00Z',
            changedBy: grace,
            daysNotOkLast90: 12,
            canChange: false,
          },
        ],
      }),
    ),
    http.get('*/api/v1/working-group-notes', () =>
      HttpResponse.json({
        items: [
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8b001',
            public: true,
            groupId: printId,
            groupName: 'Printing',
            text: 'Printer room closed on Monday',
            createdAt: '2026-03-01T10:00:00Z',
            author: grace,
            canDelete: false,
          },
          ...(ownNote
            ? [
                {
                  id: '0192f6f8-743e-7c77-a349-cd07c3e8b002',
                  public: true,
                  text: 'Makerspace closed on 24 December',
                  createdAt: '2026-02-01T10:00:00Z',
                  author: ada,
                  canDelete: true,
                },
              ]
            : []),
        ],
      }),
    ),
    http.get('*/api/v1/machines', () =>
      HttpResponse.json({
        items: [
          machineOf(machineIds.prusa, 'Prusa CORE One', { workingGroup: { id: printId, name: 'Printing' } }),
          machineOf(machineIds.laser, 'Laser engraver'),
          machineOf(machineIds.saw, 'Table saw', {
            workingGroup: { id: woodId, name: 'Woodworking' },
            condition: { status: 'out_of_order', note: 'Blade broken' },
          }),
        ],
        page: 1,
        pageSize: 100,
        total: 3,
      }),
    ),
    http.get('*/api/v1/machine-logbook/machine-activity', () =>
      HttpResponse.json({
        items: [
          { machineId: machineIds.prusa, availability: 'available' },
          { machineId: machineIds.laser, availability: 'in_use' },
          { machineId: machineIds.saw, availability: 'maintenance' },
        ],
      }),
    ),
    http.get('*/api/v1/machine-maintenance', () =>
      HttpResponse.json({
        items: [
          plan(1, 'Grease the screws', { assignee: ada, isMine: true }),
          plan(2, 'Change the belt', { assignee: grace }),
          plan(3, 'Replace the filter', { assignee: ada, due: { state: 'later', by: 'days', days: 60 } }),
        ],
      }),
    ),
    http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-todos', () =>
      HttpResponse.json({
        items: [
          // To-dos of the whole makerspace; the repeating one comes back two days before its date.
          ...[
            { title: 'Empty the bin' },
            { title: 'Water the plants', dueOn: addDays(todayOn(), 3), repeatEveryDays: 7 },
          ].map((general, index) => ({
            id: `0192f6f8-743e-7c77-a349-cd07c3e8f01${index}`,
            done: false,
            isMine: false,
            commentCount: 0,
            version: 1,
            createdAt: '2026-01-01T10:00:00Z',
            updatedAt: '2026-01-01T10:00:00Z',
            ...general,
          })),
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8f002',
            groupId: printId,
            groupName: 'Printing',
            title: 'Clean the bed',
            dueOn: addDays(todayOn(), -1),
            columnId: '0192f6f8-743e-7c77-a349-cd07c3e8c001',
            done: false,
            isMine: true,
            assignee: ada,
            commentCount: 0,
            version: 1,
            createdAt: '2026-01-01T10:00:00Z',
            updatedAt: '2026-01-01T10:00:00Z',
          },
        ],
      }),
    ),
  );
}

/** Icon-only buttons are named by their tooltip text; the button sits next to it. */
const removeButton = (label: HTMLElement) =>
  label.closest('.cds--popover-container')?.querySelector('button') as HTMLButtonElement;

describe('dashboard pinboard', () => {
  it('shows pinned events before the notes for people who read events', async () => {
    serve([PermissionId.working_groupsread, PermissionId.eventsread]);
    const starts = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const ends = new Date(Date.now() + 3 * 86_400_000 + 7_200_000).toISOString();
    server.use(
      http.get('*/api/v1/event-participation', () =>
        HttpResponse.json({
          items: [
            participationFixture({
              eventName: 'Christmas party',
              eventPinned: true,
              sessions: [sessionFixture({ startsAt: starts, endsAt: ends })],
              shifts: [],
            }),
            participationFixture({ eventName: 'Not pinned', eventId: '0192f6f8-743e-7c77-a349-cd07c3e8b0ff' }),
          ],
        }),
      ),
    );
    renderRoute(<App />, '/dashboard');
    const table = await screen.findByRole('table', { name: 'Pinboard' });
    expect(await within(table).findByRole('link', { name: 'Christmas party' })).toHaveAttribute(
      'href',
      expect.stringContaining('/events/'),
    );
    expect(within(table).queryByText('Not pinned')).not.toBeInTheDocument();
    const text = table.textContent ?? '';
    expect(text.indexOf('Christmas party')).toBeLessThan(text.indexOf('Printer room closed on Monday'));
  });

  it('lists what is yours, then the machines something is wrong with, then the notes', async () => {
    serve([PermissionId.working_groupsread]);
    renderRoute(<App />, '/dashboard');

    const table = await screen.findByRole('table', { name: 'Pinboard' });
    await within(table).findByText('Clean the bed');
    const text = table.textContent ?? '';
    const order = [
      'For you',
      'Grease the screws',
      'Clean the bed',
      'To do in the makerspace',
      'Empty the bin',
      'Machines that need attention',
      'Table saw',
      'Pinned',
      'Printer room closed on Monday',
    ].map((part) => text.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // A machine that works is not listed, neither is maintenance somebody else does or that is only due later.
    for (const name of ['Prusa CORE One', 'Laser engraver']) {
      expect(within(table).queryByRole('link', { name })).not.toBeInTheDocument();
    }
    expect(within(table).queryByText('Water the plants')).not.toBeInTheDocument();
    expect(within(table).queryByText('Change the belt')).not.toBeInTheDocument();
    expect(within(table).queryByText('Replace the filter')).not.toBeInTheDocument();
    expect(within(table).getByText('Out of order')).toBeInTheDocument();
    expect(within(table).getByText('Blade broken')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write a ticket' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All tickets' })).toHaveAttribute(
      'href',
      '/working-groups/tasks?group=all',
    );
  });

  it('only shows the status and leads to the machine, where it is set', async () => {
    const user = userEvent.setup();
    serve([PermissionId.working_groupsread, PermissionId.machinesread]);
    const { router } = renderRoute(<App />, '/dashboard');
    const table = await screen.findByRole('table', { name: 'Pinboard' });
    expect(screen.queryByRole('button', { name: /change status/i })).not.toBeInTheDocument();
    expect(screen.getByText('1 machine is free, 1 in use')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All machines' })).toHaveAttribute('href', '/workshop/machines');
    await user.click(within(table).getByRole('link', { name: 'Table saw' }));
    expect(router.state.location.pathname).toBe('/workshop/machines/0192f6f8-743e-7c77-a349-cd07c3e8e102');
  });

  it('lets management pin a makerspace note and remove a note with the trash button', async () => {
    const user = userEvent.setup();
    serve([PermissionId.working_groupsread, PermissionId.working_groupsmanage], true);
    let posted: unknown;
    let removed = 0;
    server.use(
      http.post('*/api/v1/working-group-notes', async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({}, { status: 201 });
      }),
      http.delete('*/api/v1/working-group-notes/:id', () => {
        removed += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/dashboard');
    const table = await screen.findByRole('table', { name: 'Pinboard' });
    await user.click(screen.getByRole('button', { name: 'Pin a note' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Everyone')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Note'), 'Closed for cleaning');
    await user.click(within(dialog).getByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(posted).toEqual({ public: true, text: 'Closed for cleaning' }));

    // Only the note with canDelete has the button; it is the author's own, so it goes without a question.
    const labels = within(table).getAllByText('Remove note');
    expect(labels).toHaveLength(1);
    await user.click(removeButton(labels[0]));
    await waitFor(() => expect(removed).toBe(1));
  });

  it('shows no Pin a note without working_groups.manage', async () => {
    serve([PermissionId.working_groupsread]);
    renderRoute(<App />, '/dashboard');
    await screen.findByRole('table', { name: 'Pinboard' });
    expect(screen.queryByRole('button', { name: 'Pin a note' })).not.toBeInTheDocument();
  });

  it('is hidden without working_groups.read', async () => {
    serve([]);
    renderRoute(<App />, '/dashboard');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)|Still up, Ada$/ });
    expect(screen.queryByRole('heading', { name: 'Pinboard' })).not.toBeInTheDocument();
  });
});
