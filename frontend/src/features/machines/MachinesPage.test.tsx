import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { server } from '../../test/server';
import { laserProcessId, machineOf, renderPage } from '../machinelogbook/printerTestData';
import {
  ada,
  bambu,
  booth,
  laser,
  mill,
  planOf,
  printing,
  runId,
  serveWorld,
  ticketOf,
  wideScreen,
  wood,
} from './testWorld';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({
    permissions: auth.permissions,
    person: { id: 'me', firstName: 'Ada', lastName: 'Lovelace' },
  }),
}));

const reader = [PermissionId.machinesread, PermissionId.working_groupsread];
const table = () => screen.findByRole('table', { name: 'Machines' }, { timeout: 5000 });
const panel = () => screen.getByRole('complementary', { name: 'Machine details' });
const iconButton = (label: string) =>
  screen
    .getByText(label, { selector: '.cds--tooltip-content' })
    .closest('.cds--popover-container')!
    .querySelector('button') as HTMLElement;

beforeEach(() => void wideScreen(true));
afterEach(() => void wideScreen(false));

describe('Workshop › Machines', () => {
  it('groups machines and places by working group, says what each is doing, and hides retired ones', async () => {
    auth.permissions = [...reader, PermissionId.machine_jobsread];
    serveWorld({
      activity: {
        [bambu.id]: {
          availability: 'in_use',
          current: {
            kind: 'run',
            id: runId,
            displayId: 'RN-1',
            fileName: 'gearbox_housing_v3.gcode',
            startedAt: '2026-09-15T11:26:00Z',
            endsAt: '2099-01-01T12:00:00Z',
            silent: false,
          },
        },
      },
      plans: [planOf()],
      tickets: [ticketOf()],
    });
    renderPage('/workshop/machines');
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent ?? '');
    const expected = [
      'Printing1',
      'Bambu H2D',
      'Woodworking2',
      'Laser cutter',
      'Paint booth',
      'Without a working',
      'CNC mill',
    ];
    expect(rows).toHaveLength(expected.length);
    expected.forEach((text, index) => expect(rows[index]).toContain(text));
    expect(rows[1]).toContain('In use');
    expect(rows[1]).toContain('Gearbox housing v3');
    expect(rows[3]).toContain('Out of order');
    expect(rows[3]).toContain('The pump is broken, back around 3 Dec');
    expect(rows[4]).toContain('Usable');
    expect(rows[6]).toContain('Free');
    const printerRow = within(screen.getByRole('button', { name: 'Bambu H2D' }).closest('tr')!);
    expect(await printerRow.findByTitle('Problems')).toHaveTextContent('1');
    expect(await printerRow.findByTitle('Maintenance is due')).toHaveTextContent('1');
    expect(screen.queryByText('Old saw')).not.toBeInTheDocument();
  });

  it('always has a machine in the panel, the first one to begin with', async () => {
    auth.permissions = reader;
    serveWorld();
    const user = userEvent.setup();
    const { router } = renderPage('/workshop/machines');
    await table();
    expect(within(panel()).getByRole('heading', { name: 'Bambu H2D' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Laser cutter' }));
    expect(within(panel()).getByRole('heading', { name: 'Laser cutter' })).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?machine=${laser.id}`);
    await user.click(within(panel()).getByRole('button', { name: 'Open' }));
    expect(router.state.location.pathname).toBe(`/workshop/machines/${laser.id}`);
  });

  it('opens the page of a machine from its row on narrow screens, and a place in a dialog', async () => {
    wideScreen(false);
    auth.permissions = reader;
    serveWorld();
    const user = userEvent.setup();
    const { router } = renderPage('/workshop/machines');
    await table();
    await user.click(screen.getByRole('button', { name: 'Paint booth' }));
    expect(await screen.findByRole('dialog', { name: 'Paint booth' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'CNC mill' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/workshop/machines/${mill.id}`));
  });

  it('searches and filters, and lists retired machines when asked for them', async () => {
    auth.permissions = reader;
    serveWorld();
    const user = userEvent.setup();
    renderPage('/workshop/machines');
    await table();
    await user.type(screen.getByLabelText('Search machines', { selector: 'input' }), 'pump');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Bambu H2D' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Laser cutter' })).toBeInTheDocument();
    // The panel follows: it never shows a machine that is not in the list.
    expect(within(panel()).getByRole('heading', { name: 'Laser cutter' })).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search machines', { selector: 'input' }));

    await user.click(iconButton('Filters'));
    await user.click(screen.getByRole('checkbox', { name: 'Retired' }));
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByRole('button', { name: 'Old saw' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Laser cutter' })).not.toBeInTheDocument();
  });

  it('offers a status only for machines the caller may change', async () => {
    auth.permissions = reader;
    serveWorld({ mayChange: [bambu.id] });
    const user = userEvent.setup();
    renderPage('/workshop/machines');
    await table();
    expect(within(panel()).getByRole('button', { name: 'Change status' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Laser cutter' }));
    expect(within(panel()).queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Paint booth' }));
    expect(within(panel()).queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Remove place' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('reads no tickets and no places without working_groups.read', async () => {
    auth.permissions = [PermissionId.machinesread];
    const asked = serveWorld({ tickets: [ticketOf()] });
    renderPage('/workshop/machines');
    await table();
    expect(screen.queryByRole('button', { name: 'Paint booth' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    expect(asked.filter((path) => path.includes('/working-group'))).toEqual([]);
  });

  it('sets the status and closes the problems that are solved with it', async () => {
    auth.permissions = reader;
    const broken = ticketOf({ machineId: laser.id, subject: 'Pump leaks', useStatus: 'out_of_order' });
    const small = ticketOf({
      id: '0192f6f8-743e-7c77-a349-cd07c3e8d102',
      machineId: laser.id,
      subject: 'Scratched lid',
    });
    serveWorld({ mayChange: [laser.id], tickets: [broken, small] });
    const closed: unknown[] = [];
    let body: unknown;
    server.use(
      http.post('*/api/v1/working-group-tickets/:id/close', async ({ request, params }) => {
        closed.push([params.id, await request.json()]);
        return HttpResponse.json({ ticket: broken, followers: [], comments: [] });
      }),
      http.put(`*/api/v1/machines/${laser.id}/condition`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage(`/workshop/machines?machine=${laser.id}`);
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Change status' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change status' });
    expect(within(dialog).getByLabelText('What is wrong?')).toHaveValue('The pump is broken');
    await user.click(within(dialog).getByLabelText('Can be used'));
    expect(within(dialog).queryByLabelText('What is wrong?')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Pump leaks' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Scratched lid' })).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toEqual({ status: 'ok' }));
    expect(closed).toEqual([[broken.id, { outcome: 'done' }]]);
  });

  it('reports a problem without naming a group, and once for a double click', async () => {
    auth.permissions = reader;
    serveWorld();
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/v1/working-group-tickets', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ ticket: ticketOf(), followers: [], comments: [] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderPage(`/workshop/machines?machine=${mill.id}`);
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Report a problem' }));
    const dialog = await screen.findByRole('dialog', { name: 'Report a problem' });
    await user.type(within(dialog).getByLabelText('What is wrong?'), 'Spindle is loud');
    await user.click(within(dialog).getByLabelText('No, take it out of use'));
    await user.dblClick(within(dialog).getByRole('button', { name: 'Report' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Report a problem' })).not.toBeInTheDocument());
    expect(sent).toEqual([
      { machineId: mill.id, kind: 'problem', subject: 'Spindle is loud', useStatus: 'out_of_order' },
    ]);
  });

  it('takes a problem and gives it back', async () => {
    auth.permissions = reader;
    serveWorld({ tickets: [ticketOf({ status: 'planned', assignee: { ...ada, personId: 'me' }, isMine: true })] });
    let body: unknown;
    server.use(
      http.patch('*/api/v1/working-group-tickets/:id', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ticket: ticketOf(), followers: [], comments: [] });
      }),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines');
    await table();
    await user.click(await screen.findByRole('button', { name: 'Give back: The door is loose' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: 2, assigneePersonId: null }));
  });

  it('offers nothing on a problem to somebody outside the group', async () => {
    auth.permissions = reader;
    serveWorld({ tickets: [ticketOf({ inside: false })] });
    renderPage('/workshop/machines');
    expect(await screen.findByRole('link', { name: 'The door is loose' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I'll do it|Solved|Take over/ })).not.toBeInTheDocument();
  });

  it('lets somebody with machine_jobs.edit end a print the silent printer never ended', async () => {
    const endsAt = '2026-09-15T12:00:00Z';
    const current = {
      kind: 'run' as const,
      id: runId,
      displayId: 'RN-1',
      fileName: 'lid.gcode',
      startedAt: endsAt,
      endsAt,
      silent: true,
    };
    const world = {
      activity: {
        [bambu.id]: {
          availability: 'in_use' as const,
          current,
          connector: { runtimeState: 'disconnected' as const, lastHeartbeatAt: endsAt },
        },
      },
    };
    auth.permissions = [...reader, PermissionId.machine_jobsread];
    serveWorld(world);
    const readOnly = renderPage('/workshop/machines');
    expect(
      await screen.findByText(/The printer has not reported since/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'It has ended' })).not.toBeInTheDocument();
    readOnly.unmount();

    auth.permissions = [...reader, PermissionId.machine_jobsread, PermissionId.machine_jobsedit];
    serveWorld(world);
    let body: unknown;
    server.use(
      http.get('*/api/v1/machine-runs', () =>
        HttpResponse.json({ items: [{ id: runId, version: 6 }], page: 1, pageSize: 5, total: 1 }),
      ),
      http.post(`*/api/v1/machine-runs/${runId}/end`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines');
    await user.click(await screen.findByRole('button', { name: 'It has ended' }, { timeout: 5000 }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: 6 }));
  });

  it('offers to end a print the connected printer has forgotten', async () => {
    const endsAt = '2026-09-15T12:00:00Z';
    auth.permissions = [...reader, PermissionId.machine_jobsread];
    const serve = (silent: boolean) =>
      serveWorld({
        activity: {
          [bambu.id]: {
            availability: 'in_use',
            current: { kind: 'run', id: runId, displayId: 'RN-1', startedAt: endsAt, endsAt, silent },
            connector: { runtimeState: 'connected', lastHeartbeatAt: new Date().toISOString() },
          },
        },
      });
    serve(false);
    const reporting = renderPage('/workshop/machines');
    await table();
    expect(screen.queryByText(/The printer has not reported since/)).not.toBeInTheDocument();
    reporting.unmount();
    serve(true);
    renderPage('/workshop/machines');
    expect(
      await screen.findByText(/The printer has not reported since/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('opens a linked place on narrow screens', async () => {
    wideScreen(false);
    auth.permissions = reader;
    serveWorld();
    renderPage(`/workshop/machines?machine=${booth.id}`);
    expect(await screen.findByRole('dialog', { name: 'Paint booth' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('says that a problem was not reported although the last thing to do is gone', async () => {
    auth.permissions = reader;
    serveWorld({ plans: [planOf()] });
    let done = false;
    server.use(
      http.get('*/api/v1/machine-maintenance', () => HttpResponse.json({ items: done ? [] : [planOf()] })),
      http.post('*/api/v1/machine-maintenance/:id/done', () => {
        done = true;
        return HttpResponse.json(planOf());
      }),
      http.post('*/api/v1/working-group-tickets', () => HttpResponse.json({ code: 'internal' }, { status: 500 })),
    );
    const user = userEvent.setup();
    renderPage('/workshop/machines');
    await table();
    await user.click(await within(panel()).findByRole('button', { name: 'Start: Grease the screws' }));
    const dialog = await screen.findByRole('dialog', { name: 'Grease the screws' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'I found a problem' }));
    await user.type(within(dialog).getByLabelText('What is wrong?'), 'Screw is bent');
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Problem not reported')).toBeInTheDocument();
    expect(await within(panel()).findByText(/Nothing to do/)).toBeInTheDocument();
  });

  it('does not claim that nothing is to do when the tickets could not be read', async () => {
    auth.permissions = reader;
    serveWorld();
    server.use(
      http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ code: 'internal' }, { status: 500 })),
    );
    renderPage('/workshop/machines');
    await table();
    expect(await within(panel()).findByText(/Not everything could be loaded/)).toBeInTheDocument();
    expect(within(panel()).queryByText(/Nothing to do/)).not.toBeInTheDocument();
  });

  it('adds and removes places with working_groups.manage only', async () => {
    auth.permissions = [...reader, PermissionId.working_groupsmanage];
    serveWorld({ places: [{ ...booth, canChange: true }] });
    let added: unknown;
    let removed = false;
    server.use(
      http.post(`*/api/v1/working-groups/${wood.id}/places`, async ({ request }) => {
        added = await request.json();
        return HttpResponse.json({}, { status: 201 });
      }),
      http.delete(`*/api/v1/working-groups/${wood.id}/places/${booth.id}`, () => {
        removed = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage(`/workshop/machines?machine=${booth.id}`);
    await table();
    await user.click(screen.getByRole('button', { name: 'Add place' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a place' });
    await user.type(within(dialog).getByLabelText('Name'), 'Sanding corner');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Choose a working group.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Looked after by'), wood.id);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(added).toEqual({ name: 'Sanding corner' }));

    await user.click(within(panel()).getByRole('button', { name: 'Remove place' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove this place?' });
    expect(removed).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Remove place' }));
    await waitFor(() => expect(removed).toBe(true));
  });

  it('changes name, group and icon of a place', async () => {
    auth.permissions = [...reader, PermissionId.working_groupsmanage];
    serveWorld({ places: [{ ...booth, canChange: true, icon: 'painting' }] });
    const sent: unknown[] = [];
    server.use(
      http.put(`*/api/v1/working-groups/${wood.id}/places/${booth.id}`, async ({ request }) => {
        sent.push(await request.json());
        return sent.length === 1
          ? HttpResponse.json({ code: 'working_group_place_exists', message: 'exists' }, { status: 409 })
          : HttpResponse.json({});
      }),
    );
    const user = userEvent.setup();
    renderPage(`/workshop/machines?machine=${booth.id}`);
    await table();
    await user.click(within(panel()).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit place' });
    const name = within(dialog).getByLabelText('Name');
    expect(name).toHaveValue('Paint booth');
    await waitFor(() => expect(within(dialog).getByLabelText('Looked after by')).toHaveValue(wood.id));
    await user.clear(name);
    await user.type(name, 'Cupboard');
    await user.selectOptions(within(dialog).getByLabelText('Looked after by'), printing.id);
    await user.click(within(dialog).getByRole('button', { name: 'Change icon' }));
    expect(within(dialog).getByRole('radio', { name: 'Painting' })).toBeChecked();
    await user.click(within(dialog).getByRole('radio', { name: 'Shelf' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('The group already has a place with this name.')).toBeInTheDocument();
    expect(sent[0]).toEqual({ name: 'Cupboard', groupId: printing.id, icon: 'shelf' });

    await user.click(within(dialog).getByRole('button', { name: 'Use suggestion' }));
    expect(within(dialog).getByRole('radio', { name: 'Cupboard' })).toBeChecked();
    expect(within(dialog).getByRole('button', { name: 'Close icon selection' })).toHaveFocus();
    await user.click(within(dialog).getByText('Cupboard', { selector: '.cds--tile span' }));
    await user.click(within(dialog).getByRole('button', { name: 'Use suggestion' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent[1]).toEqual({ name: 'Cupboard', groupId: printing.id }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit place' })).not.toBeInTheDocument());
  });

  it('creates a machine that is no printer with the wizard, without connection and spool inputs', async () => {
    auth.permissions = [PermissionId.machinesread, PermissionId.machinesmanage];
    const created = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c009', 'Vinyl cutter');
    serveWorld();
    let body: unknown;
    server.use(
      http.post('*/api/v1/machines', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(created, { status: 201 });
      }),
      http.get(`*/api/v1/machines/${created.id}`, () => HttpResponse.json(created)),
      http.get(`*/api/v1/machines/${created.id}/printer`, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderPage('/workshop/machines');
    await table();
    await user.click(screen.getByRole('button', { name: 'Add machine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add machine' });
    await user.type(within(dialog).getByLabelText('Name'), ' Vinyl cutter ');
    await within(dialog).findByRole('option', { name: 'Laser' });
    await user.selectOptions(within(dialog).getByLabelText('Process'), laserProcessId);
    expect(within(dialog).queryByText('Model')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Create and continue' }));
    await waitFor(() =>
      expect(body).toEqual({
        name: 'Vinyl cutter',
        processId: laserProcessId,
        status: 'active',
        externalIdentifier: null,
        automaticCollectionEnabled: false,
      }),
    );
    expect(await within(dialog).findByLabelText('Machine summary')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Connection summary')).not.toBeInTheDocument();
    await user.click(await within(dialog).findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/workshop/machines/${created.id}`));
  });

  it.each([
    ['processes', '/settings/machines'],
    ['types', '/settings/machines'],
    ['printers', '/settings/machines?tab=errors'],
    ['connectors', '/settings/local-services?tab=connectors'],
  ])('sends links to the former tab %s to %s', async (tab, to) => {
    auth.permissions = [PermissionId.machinesread];
    serveWorld();
    server.use(
      http.get('*/api/v1/printer-connectors', () => HttpResponse.json({ items: [], coreVersion: '0.8.3' })),
      http.get('*/api/v1/printer-error-codes', () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 25, total: 0, sync: { enabled: false, importedCount: 0 } }),
      ),
    );
    const { router } = renderPage(`/workshop/machines?tab=${tab}`);
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe(to));
  });
});
