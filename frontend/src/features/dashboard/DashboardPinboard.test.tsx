import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, fixturePersonId, otherPersonId } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { addDays, todayOn } from '../workinggroups/taskModel';
import { participationFixture, sessionFixture } from '../events/testData';

const printId = '0192f6f8-743e-7c77-a349-cd07c3e8e001';
const woodId = '0192f6f8-743e-7c77-a349-cd07c3e8e002';
const ada = { personId: fixturePersonId, displayName: 'Ada Lovelace' };
const grace = { personId: otherPersonId, displayName: 'Grace Hopper' };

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
    http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-todos', () =>
      HttpResponse.json({
        items: [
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
  it('puts pinned events at the top for people who read events', async () => {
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
    await waitFor(() => expect(within(table).getAllByRole('row')[1].textContent).toContain('Christmas party'));
    expect(within(table).getByRole('link', { name: 'Christmas party' })).toHaveAttribute(
      'href',
      expect.stringContaining('/events/'),
    );
    expect(within(table).queryByText('Not pinned')).not.toBeInTheDocument();
  });

  it('lists what is yours, then what is not ok, then notes, and expands a machine row', async () => {
    const user = userEvent.setup();
    serve([PermissionId.working_groupsread]);
    renderRoute(<App />, '/dashboard');

    const table = await screen.findByRole('table', { name: 'Pinboard' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent ?? '');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('For you');
    expect(rows[0]).toContain('Clean the bed');
    expect(rows[1]).toContain('Table saw');
    expect(rows[1]).toContain('Out of order');
    expect(rows[2]).toContain('Printer room closed on Monday');
    expect(rows[2]).toContain('Printing');

    const toggle = within(table).getByRole('button', { name: 'Table saw' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const controlled = toggle.getAttribute('aria-controls') ?? '';
    expect(document.getElementById(controlled)).toHaveTextContent('Status since');
    expect(within(table).getByText('Status since')).toBeInTheDocument();
    expect(within(table).getByText('Changed by')).toBeInTheDocument();
    expect(within(table).getAllByText('Grace Hopper').length).toBeGreaterThan(1);
    // Not inside Woodworking and no management: no way to change the status.
    expect(within(table).queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();

    // Every machine and place, per group, with how many of them work.
    const all = screen.getByRole('heading', { name: /^All machines and places/ }).parentElement as HTMLElement;
    expect(all).toHaveTextContent(/2 of 3 working/);
    const names = within(all)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '');
    expect(names.some((name) => name.includes('Table saw') && name.includes('Out of order'))).toBe(true);
    expect(names.some((name) => name.includes('Prusa CORE One'))).toBe(true);
    // A machine without a working group is listed too, under its own heading, after the groups.
    const headings = within(all)
      .getAllByRole('heading', { level: 4 })
      .map((heading) => heading.firstChild?.textContent);
    expect(headings).toEqual(['Printing', 'Woodworking', 'No working group']);
    expect(within(all).getByText('Laser engraver')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write a ticket' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All tickets' })).toHaveAttribute('href', '/working-groups/tasks');
  });

  it('sets the status of a machine from the list of all machines, where the caller may', async () => {
    const user = userEvent.setup();
    serve([PermissionId.working_groupsread]);
    let saved: unknown;
    server.use(
      http.put('*/api/v1/machines/0192f6f8-743e-7c77-a349-cd07c3e8e101/condition', async ({ request }) => {
        saved = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/dashboard');
    const all = (await screen.findByRole('heading', { name: /^All machines and places/ })).parentElement as HTMLElement;
    expect(all).toHaveTextContent('select a name to change its status');
    // Only Prusa CORE One is the caller's to change: a member of Printing, no machine or group management.
    expect(within(all).queryByRole('button', { name: /Laser engraver/ })).not.toBeInTheDocument();
    expect(within(all).queryByRole('button', { name: /^Table saw: change/ })).not.toBeInTheDocument();
    await user.click(within(all).getByRole('button', { name: 'Prusa CORE One: change status' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change status of Prusa CORE One' });
    await user.click(within(dialog).getByLabelText('Out of order'));
    await user.type(within(dialog).getByLabelText('Note'), 'Heater fault');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual({ status: 'out_of_order', note: 'Heater fault' }));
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
    expect(screen.queryByRole('heading', { name: 'All machines and places' })).not.toBeInTheDocument();
  });
});
