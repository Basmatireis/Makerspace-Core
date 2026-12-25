import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { server } from '../../test/server';
import { machineOf, renderPage } from '../machinelogbook/printerTestData';
import { ada, bambu, grace, laser, planOf, printing, serveWorld, ticketOf, wideScreen } from './testWorld';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({
    permissions: auth.permissions,
    person: { id: 'me', firstName: 'Ada', lastName: 'Lovelace' },
  }),
}));

const member = [PermissionId.machinesread, PermissionId.working_groupsread];
const table = () => screen.findByRole('table', { name: 'Maintenance' }, { timeout: 5000 });
const panel = () => screen.getByRole('complementary', { name: 'Maintenance details' });

const late = planOf({ steps: ['Move the bed down', 'Wipe it'], assignee: ada });
const soon = planOf({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8a102',
  machineId: laser.id,
  machineName: laser.name,
  task: 'Clean the lenses',
  canChange: false,
  blocksUse: false,
  due: { state: 'soon', by: 'days', days: 4 },
});
const later = planOf({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8a103',
  task: 'Replace the filter',
  due: { state: 'later', by: 'run_hours', used: 120, limit: 500 },
});

beforeEach(() => void wideScreen(true));
afterEach(() => void wideScreen(false));

describe('Maintenance of all machines', () => {
  it('sorts the plans by when they are due and shows the selected one', async () => {
    auth.permissions = member;
    serveWorld({ plans: [later, soon, late] });
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent ?? '');
    ['Due1', 'Grease the screws', 'Soon1', 'Clean the lenses', 'Later1', 'Replace the filter'].forEach((text, index) =>
      expect(rows[index]).toContain(text),
    );
    expect(rows[1]).toContain('2 days late');
    expect(rows[3]).toContain('In 4 days');
    expect(rows[5]).toContain('In 380 h');
    expect(within(panel()).getByRole('heading', { name: 'Grease the screws' })).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Start' })).toBeInTheDocument();

    // The plan of another group is there to read, not to do or change.
    await user.click(screen.getByRole('button', { name: 'Clean the lenses' }));
    expect(within(panel()).getByText('Machine can be used')).toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Edit plan' })).not.toBeInTheDocument();
  });

  it('offers no new plan to somebody who may not change any machine', async () => {
    auth.permissions = member;
    serveWorld({ plans: [soon] });
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    expect(screen.queryByRole('button', { name: 'New plan' })).not.toBeInTheDocument();
  });

  it('does a maintenance: starts it, ticks off steps, and reports what was found', async () => {
    auth.permissions = member;
    serveWorld({ plans: [late] });
    const sent: [string, unknown][] = [];
    server.use(
      http.post('*/api/v1/machine-maintenance/:id/:what', async ({ request, params }) => {
        const text = await request.text();
        sent.push([String(params.what), text ? JSON.parse(text) : undefined]);
        return HttpResponse.json(late);
      }),
      http.post('*/api/v1/working-group-tickets', async ({ request }) => {
        sent.push(['ticket', await request.json()]);
        return HttpResponse.json({ ticket: ticketOf(), followers: [], comments: [] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('dialog', { name: 'Grease the screws' });
    // Opening the dialog changes nothing yet: the machine is only taken out of use on purpose.
    expect(sent).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(sent.map(([what]) => what)).toEqual(['start']));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Wipe it' }));
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Used new grease');
    await user.click(within(dialog).getByRole('checkbox', { name: 'I found a problem' }));
    await user.type(within(dialog).getByLabelText('What is wrong?'), 'Screw is bent');
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.slice(1)).toEqual([
      ['done', { note: 'Used new grease, 1 of 2 steps' }],
      ['ticket', { machineId: bambu.id, kind: 'problem', subject: 'Screw is bent' }],
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Grease the screws' })).not.toBeInTheDocument());
  });

  it('keeps the maintenance when only the problem could not be reported', async () => {
    auth.permissions = member;
    serveWorld({ plans: [late] });
    server.use(
      http.post('*/api/v1/machine-maintenance/:id/done', () => HttpResponse.json(late)),
      http.post('*/api/v1/working-group-tickets', () => HttpResponse.json({ code: 'internal' }, { status: 500 })),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('dialog', { name: 'Grease the screws' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'I found a problem' }));
    await user.type(within(dialog).getByLabelText('What is wrong?'), 'Screw is bent');
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Problem not reported')).toBeInTheDocument();
    expect(screen.getByText('Maintenance done')).toBeInTheDocument();
  });

  it('says why a maintenance cannot start', async () => {
    auth.permissions = member;
    serveWorld({ plans: [late] });
    server.use(
      http.post('*/api/v1/machine-maintenance/:id/start', () =>
        HttpResponse.json({ code: 'machine_maintenance_running', message: 'x' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('dialog', { name: 'Grease the screws' });
    await user.click(within(dialog).getByRole('button', { name: 'Start' }));
    expect(await within(dialog).findByText(/Another maintenance is being done on this machine/)).toBeInTheDocument();
  });

  it('plans the same maintenance for several machines, and only for those the caller may change', async () => {
    auth.permissions = member;
    const second = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c005', 'Bambu X1C', { workingGroup: printing });
    serveWorld({ machines: [bambu, second, laser], mayChange: [bambu.id, second.id], plans: [late] });
    let body: unknown;
    server.use(
      http.post('*/api/v1/machine-maintenance', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ items: [late] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    await user.click(screen.getByRole('button', { name: 'New plan' }));
    const dialog = await screen.findByRole('dialog', { name: 'New maintenance plan' });
    await within(dialog).findByRole('option', { name: 'Bambu X1C' });
    expect(within(dialog).queryByRole('option', { name: 'Laser cutter' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Choose a machine.')).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Machine'), bambu.id);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Bambu X1C' }));
    await user.type(within(dialog).getByLabelText('What has to be done?'), 'Clean the rods');
    await user.clear(within(dialog).getByLabelText('Days'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter at least one of the three.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Operating hours'), '200');
    await user.type(within(dialog).getByLabelText('Steps, one per line (optional)'), 'Wipe{enter}{enter}Oil');
    await within(dialog).findByRole('option', { name: grace.displayName });
    await user.selectOptions(within(dialog).getByLabelText('Who does it?'), grace.personId);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toEqual({
        machineIds: [bambu.id, second.id],
        task: 'Clean the rods',
        everyRunHours: 200,
        steps: ['Wipe', 'Oil'],
        minutes: 15,
        blocksUse: true,
        aheadDays: 7,
        assigneePersonId: grace.personId,
      }),
    );
  });

  it('changes a plan with its version and deletes it only after asking', async () => {
    auth.permissions = member;
    serveWorld({ plans: [late], mayChange: [bambu.id] });
    let body: Record<string, unknown> | undefined;
    let deleted = false;
    server.use(
      http.put(`*/api/v1/machine-maintenance/${late.id}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(late);
      }),
      http.delete(`*/api/v1/machine-maintenance/${late.id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines?tab=maintenance');
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Edit plan' }));
    let dialog = await screen.findByRole('dialog', { name: 'Edit plan' });
    await user.clear(within(dialog).getByLabelText('Days'));
    await user.type(within(dialog).getByLabelText('Days'), '60');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toMatchObject({ everyDays: 60, expectedVersion: 3, assigneePersonId: ada.personId }),
    );

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit plan' })).not.toBeInTheDocument());
    await user.click(within(panel()).getByRole('button', { name: 'Edit plan' }));
    dialog = await screen.findByRole('dialog', { name: 'Edit plan' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete plan' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this plan?' });
    expect(deleted).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Delete plan' }));
    await waitFor(() => expect(deleted).toBe(true));
  });
});

describe('Maintenance of one machine', () => {
  const history = {
    windowStart: new Date(Date.now() - 90 * 86_400_000).toISOString(),
    periods: [
      {
        from: new Date(Date.now() - 20 * 86_400_000).toISOString(),
        to: new Date(Date.now() - 18 * 86_400_000).toISOString(),
        status: 'out_of_order',
      },
    ],
    items: [
      { id: 'h1', kind: 'status', at: '2026-09-10T10:00:00Z', text: '', status: 'ok', person: grace },
      { id: 'h2', kind: 'repair', at: '2026-09-09T10:00:00Z', text: 'New nozzle', person: ada },
      { id: 'h3', kind: 'printer', at: '2026-09-08T10:00:00Z', text: 'Filament is stuck' },
    ],
  };

  it('puts the availability on top and the history below the plans', async () => {
    auth.permissions = member;
    serveWorld({ plans: [late, soon] });
    server.use(http.get(`*/api/v1/machines/${bambu.id}/history`, () => HttpResponse.json(history)));
    const user = userEvent.setup();
    renderPage(`/workshop/machines/${bambu.id}?tab=maintenance`);
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent ?? '');
    ['Due1', 'Grease the screws', 'History3', 'Can be used again', 'New nozzle', 'Filament is stuck'].forEach(
      (text, index) => expect(rows[index]).toContain(text),
    );
    expect(rows).toHaveLength(6);
    expect(screen.getByRole('img', { name: '2 days out of use' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Filament is stuck' }));
    expect(within(panel()).getByText('Reported by the printer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log a repair' })).not.toBeInTheDocument();
  });

  it('lets management remove an entry, but nobody from the group', async () => {
    auth.permissions = member;
    serveWorld({ mayChange: [bambu.id] });
    let removed = '';
    const handlers = [
      http.get(`*/api/v1/machines/${bambu.id}/history`, () => HttpResponse.json(history)),
      http.delete(`*/api/v1/machines/${bambu.id}/history/:entry`, ({ params }) => {
        removed = String(params.entry);
        return new HttpResponse(null, { status: 204 });
      }),
    ];
    server.use(...handlers);
    const user = userEvent.setup();
    const { unmount } = renderPage(`/workshop/machines/${bambu.id}?tab=maintenance`);
    await table();
    await user.click(screen.getByRole('button', { name: 'New nozzle' }));
    expect(screen.queryByRole('button', { name: 'Remove entry' })).not.toBeInTheDocument();
    unmount();

    auth.permissions = [...member, PermissionId.working_groupsmanage];
    renderPage(`/workshop/machines/${bambu.id}?tab=maintenance`);
    await table();
    // A status change without a note has nothing to remove.
    expect(within(panel()).queryByRole('button', { name: 'Remove note' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New nozzle' }));
    await user.click(within(panel()).getByRole('button', { name: 'Remove entry' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove this entry?' });
    await user.click(within(dialog).getByRole('button', { name: /Remove entry/ }));
    await waitFor(() => expect(removed).toBe('h2'));
  });

  it('lets the group log a repair', async () => {
    auth.permissions = member;
    serveWorld({ mayChange: [bambu.id] });
    let body: unknown;
    server.use(
      http.post(`*/api/v1/machines/${bambu.id}/repairs`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage(`/workshop/machines/${bambu.id}?tab=maintenance`);
    await user.click(await screen.findByRole('button', { name: 'Log a repair' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Log a repair' });
    await user.type(within(dialog).getByLabelText('What did you do?'), 'Hotend replaced');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toEqual({ task: 'Hotend replaced' }));
  });
});
