import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { server } from '../../test/server';
import { machineOf, renderPage } from '../machinelogbook/printerTestData';
import { bambu, laser, mill, planOf, profile, serveWorld } from './testWorld';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({
    permissions: auth.permissions,
    person: { id: 'me', firstName: 'Ada', lastName: 'Lovelace' },
  }),
}));

const manager = [PermissionId.machinesread, PermissionId.machinesmanage];
const open = (id: string, tab = '') => renderPage(`/workshop/machines/${id}${tab && `?tab=${tab}`}`);
const heading = (name: string) => screen.findByRole('heading', { name, level: 1 }, { timeout: 5000 });
const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

describe('A machine', () => {
  it('shows its tabs and actions by permission', async () => {
    auth.permissions = [PermissionId.machinesread];
    serveWorld();
    const reader = open(bambu.id);
    await heading('Bambu H2D');
    expect(tabs()).toEqual(['Overview', 'Maintenance']);
    expect(screen.queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update the hours' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();
    reader.unmount();

    auth.permissions = [PermissionId.machinesread, PermissionId.working_groupsread, PermissionId.machine_jobsread];
    serveWorld({ mayChange: [bambu.id] });
    const member = open(bambu.id);
    await heading('Bambu H2D');
    expect(tabs()).toEqual(['Overview', 'Runs', 'Maintenance']);
    expect(await screen.findByRole('button', { name: 'Change status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Report a problem' })).toBeInTheDocument();
    member.unmount();

    auth.permissions = manager;
    serveWorld();
    open(laser.id);
    await heading('Laser cutter');
    expect(tabs()).toEqual(['Overview', 'Maintenance', 'Settings']);
    // Only a printer has filament.
    expect(screen.queryByRole('heading', { name: 'Filament' })).not.toBeInTheDocument();
  });

  it('says when the machine does not exist', async () => {
    auth.permissions = [PermissionId.machinesread];
    serveWorld();
    server.use(
      http.get('*/api/v1/machines/gone', () => HttpResponse.json({ code: 'not_found' }, { status: 404 })),
      http.get('*/api/v1/machines/gone/printer', () => HttpResponse.json({ code: 'not_found' }, { status: 404 })),
    );
    open('gone');
    expect(await heading('Machine not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to machines' })).toHaveAttribute('href', '/workshop/machines');
  });

  it('opens the runs for a link to the former jobs tab', async () => {
    auth.permissions = [PermissionId.machinesread, PermissionId.machine_jobsread];
    serveWorld();
    open(bambu.id, 'jobs');
    expect(await screen.findByRole('tab', { name: 'Runs', selected: true }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('takes a reading of the hours and says what it changes', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.get(`*/api/v1/machines/${laser.id}/hours`, () =>
        HttpResponse.json({ hours: 1262, runHours: 40, reading: { hours: 1250, readAt: '2026-12-01T10:00:00Z' } }),
      ),
      http.post(`*/api/v1/machines/${laser.id}/hours`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ hours: 1300, runHours: 40 });
      }),
      http.put(`*/api/v1/machines/${laser.id}/hours`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ hours: 1300, runHours: 40 });
      }),
    );
    const user = userEvent.setup();
    open(laser.id);
    expect(
      await screen.findByText('1,250 h read off on 01.12.2026, 12 h from runs since', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update the hours' }));
    const dialog = await screen.findByRole('dialog', { name: 'Update the hours' });
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Hours the machine shows now'), '1300');
    expect(within(dialog).getByText(/^38 h more than the app counted/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toEqual({ hours: 1300 }));
  });

  it('names the next maintenance when there is nothing to do', async () => {
    auth.permissions = [PermissionId.machinesread];
    serveWorld({ plans: [planOf({ due: { state: 'later', by: 'days', days: 40 } })] });
    open(bambu.id);
    expect(
      await screen.findByText('Nothing to do. Next maintenance: Grease the screws, in 40 days.', undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
  });
});

describe('The settings of a machine', () => {
  it('retires a machine and keeps everything else about it', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.patch(`*/api/v1/machines/${mill.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...mill, status: 'retired' });
      }),
    );
    const user = userEvent.setup();
    open(mill.id, 'settings');
    await user.click(await screen.findByRole('button', { name: 'Retire' }, { timeout: 5000 }));
    await waitFor(() =>
      expect(body).toMatchObject({ name: 'CNC mill', status: 'retired', automaticCollectionEnabled: false }),
    );
  });

  it('sends the icon only when it was chosen', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.patch(`*/api/v1/machines/${mill.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...mill, icon: 'saw' });
      }),
    );
    const user = userEvent.setup();
    open(mill.id, 'settings');
    await user.click(await screen.findByRole('button', { name: 'Change icon' }, { timeout: 5000 }));
    await user.click(screen.getByRole('radio', { name: 'Saw' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toMatchObject({ name: 'CNC mill', icon: 'saw' }));
  });

  it('deletes a machine that was never used, with its version', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.delete(`*/api/v1/machines/${mill.id}`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    open(mill.id, 'settings');
    await user.click(await screen.findByRole('button', { name: 'Delete' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this machine?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete machine' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: mill.version }));
    expect(await heading('Machines')).toBeInTheDocument();
    expect(screen.getByText('CNC mill was deleted.')).toBeInTheDocument();
  });

  it('offers no deletion of a machine with jobs, and explains a history found only by the API', async () => {
    auth.permissions = manager;
    const used = machineOf(mill.id, 'CNC mill', { jobCount: 3 });
    serveWorld({ machines: [used] });
    const first = open(mill.id, 'settings');
    await screen.findByRole('button', { name: 'Retire' }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    first.unmount();

    serveWorld();
    server.use(
      http.delete(`*/api/v1/machines/${mill.id}`, () =>
        HttpResponse.json({ code: 'machine_in_use', message: 'in use' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    open(mill.id, 'settings');
    await user.click(await screen.findByRole('button', { name: 'Delete' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this machine?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete machine' }));
    expect(await within(dialog).findByText('Machine has history')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete machine' })).toBeDisabled();
  });

  it('switches recording with the version of the machine', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.patch(`*/api/v1/machines/${bambu.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(bambu);
      }),
    );
    const user = userEvent.setup();
    open(bambu.id, 'settings');
    await user.click(await screen.findByRole('switch', { name: 'Record prints' }, { timeout: 5000 }));
    await waitFor(() =>
      expect(body).toMatchObject({ automaticCollectionEnabled: true, expectedVersion: bambu.version }),
    );
  });

  it('asks before the printer takes no more prints', async () => {
    auth.permissions = manager;
    serveWorld();
    let body: unknown;
    server.use(
      http.put(`*/api/v1/machines/${bambu.id}/printer`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...profile, enabled: false });
      }),
    );
    const user = userEvent.setup();
    open(bambu.id, 'settings');
    await user.click(await screen.findByRole('switch', { name: 'Take prints' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Take no more prints?' });
    expect(body).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Take no prints' }));
    await waitFor(() => expect(body).toEqual({ enabled: false, expectedVersion: 4 }));
  });
});
