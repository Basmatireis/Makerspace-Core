import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type Machine } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { quietMachine } from './printerTestData';

const machineId = '0192f6f8-743e-7c77-a349-cd07c3e8a911';
const typeId = '0192f6f8-743e-7c77-a349-cd07c3e8a910';
const now = '2026-09-15T11:26:00Z';
const machine: Machine = {
  id: machineId,
  name: 'Laser cutter',
  process: {
    id: typeId,
    name: 'Laser',
    active: true,
    integration: 'none',
    measures: [],
    version: 3,
    createdAt: now,
    updatedAt: now,
  },
  status: 'active',
  condition: { status: 'ok' },
  automaticCollectionEnabled: false,
  jobCount: 3,
  runtimeSeconds: 600,
  failureRate: '0',
  attention: [],
  version: 7,
  createdAt: now,
  updatedAt: now,
};
function auth(permissions: PermissionId[]) {
  server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))));
}
function catalog() {
  server.use(
    ...quietMachine(),
    http.get(`*/api/v1/machines/${machineId}`, () => HttpResponse.json(machine)),
    http.get(`*/api/v1/machines/${machineId}/printer`, () => HttpResponse.json({ code: 'not_found' }, { status: 404 })),
    http.get('*/api/v1/processes', () => HttpResponse.json({ items: [machine.process] })),
    http.get('*/api/v1/machine-logbook/machine-activity', () =>
      HttpResponse.json({ items: [{ machineId, availability: 'available' }] }),
    ),
  );
}

describe('Machine catalog and printer workflows', () => {
  it('opens the general machine detail with read access and hides management actions', async () => {
    auth([PermissionId.machinesread]);
    catalog();
    renderRoute(<App />, `/workshop/machines/${machineId}`);
    expect(await screen.findByRole('heading', { name: machine.name }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Settings' })).not.toBeInTheDocument();
  });
  it('denies the new detail route without machine read permission before querying it', async () => {
    auth([PermissionId.machinesmanage]);
    let reads = 0;
    server.use(
      http.get(`*/api/v1/machines/${machineId}`, () => {
        reads++;
        return HttpResponse.json(machine);
      }),
    );
    const { router } = renderRoute(<App />, `/workshop/machines/${machineId}`);
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(reads).toBe(0);
  });
  const openSettings = async () => {
    renderRoute(<App />, `/workshop/machines/${machineId}?tab=settings`);
    return screen.findByLabelText('Name', undefined, { timeout: 5000 });
  };
  it('shows Save only after a change, keeps the edits on errors and sends the version it opened with', async () => {
    auth([PermissionId.machinesread, PermissionId.machinesmanage]);
    catalog();
    let input: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/machines/${machineId}`, async ({ request }) => {
        input = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ code: 'stale_write' }, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    const name = await openSettings();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'New cutter');
    await user.type(screen.getByLabelText('Serial number'), 'LC-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/changed/i, { selector: '.mc-error' })).toBeInTheDocument();
    expect(input).toEqual({
      name: 'New cutter',
      processId: typeId,
      status: 'active',
      externalIdentifier: null,
      automaticCollectionEnabled: false,
      serialNumber: 'LC-1',
      inventoryNumber: null,
      boughtOn: null,
      warrantyUntil: null,
      expectedVersion: 7,
    });
    expect(name).toHaveValue('New cutter');
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Laser cutter'));
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
  it('prevents duplicate submissions while a machine save is pending', async () => {
    auth([PermissionId.machinesread, PermissionId.machinesmanage]);
    catalog();
    let requests = 0;
    let release: (() => void) | undefined;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.patch(`*/api/v1/machines/${machineId}`, async () => {
        requests++;
        await response;
        return HttpResponse.json({ code: 'stale_write' }, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    const name = await openSettings();
    await user.type(name, ' edited');
    await user.dblClick(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(requests).toBe(1));
    release?.();
    await waitFor(() => expect(document.querySelector('.mc-error')).not.toBeNull());
    expect(requests).toBe(1);
    expect(name).toHaveValue('Laser cutter edited');
  });
  it('changes only the working group when that is all that changed', async () => {
    auth([PermissionId.machinesread, PermissionId.working_groupsread, PermissionId.working_groupsmanage]);
    catalog();
    let sent: unknown;
    let patched = false;
    server.use(
      http.get('*/api/v1/working-groups', () => HttpResponse.json({ items: [{ id: 'group-1', name: 'Laser team' }] })),
      http.get('*/api/v1/working-group-status', () => HttpResponse.json({ items: [] })),
      http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ items: [] })),
      http.put(`*/api/v1/machines/${machineId}/working-group`, async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.patch(`*/api/v1/machines/${machineId}`, () => {
        patched = true;
        return HttpResponse.json(machine);
      }),
    );
    const user = userEvent.setup();
    const name = await openSettings();
    // Managing working groups is enough for the group, but not for the machine itself.
    expect(name).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Retire' })).not.toBeInTheDocument();
    await screen.findByRole('option', { name: 'Laser team' });
    await user.selectOptions(screen.getByLabelText('Working group'), 'group-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual({ groupId: 'group-1' }));
    expect(patched).toBe(false);
  });
});
