import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { server } from '../../test/server';
import { laserProcessId as laserTypeId, processes as types, renderPage } from '../machinelogbook/printerTestData';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));

const embroideryStitches = { key: 'stitches', label: 'Stitches', unit: 'stitch', blockSize: 1000 };

function setup(permissions: PermissionId[]) {
  auth.permissions = permissions;
  server.use(http.get('*/api/v1/processes', () => HttpResponse.json({ items: types })));
}
/** Opens the panel of a process, whose menu has the actions. */
async function openActions(user: ReturnType<typeof userEvent.setup>, process: string) {
  if (!screen.queryByRole('region', { name: 'Process details' }))
    await user.click(await screen.findByRole('button', { name: process }, { timeout: 5000 }));
  const panel = await screen.findByRole('region', { name: 'Process details' });
  await user.click(
    within(panel)
      .getByText('More actions', { selector: '.cds--tooltip-content' })
      .closest('.cds--popover-container')!
      .querySelector('button')!,
  );
}
const action = (name: string) => screen.findByText(name, { selector: '.cds--overflow-menu-options__option-content' });

describe('Settings › Machine setup › Processes', () => {
  it('lists the processes with their measures and offers changes only with machines.manage', async () => {
    const withEmbroidery = () => {
      server.use(
        http.get('*/api/v1/processes', () =>
          HttpResponse.json({
            items: [...types, { ...types[0], id: 'emb', name: 'Embroidery', measures: [embroideryStitches] }],
          }),
        ),
      );
    };
    setup([PermissionId.machinesread]);
    withEmbroidery();
    const readOnly = renderPage('/settings/machines');
    const table = await screen.findByRole('table', { name: 'Processes' }, { timeout: 5000 });
    expect(await within(table).findByText('Embroidery')).toBeInTheDocument();
    expect(within(table).getByText('Laser')).toBeInTheDocument();
    expect(within(table).getByText('Stitches · per 1000 stitch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add process' })).not.toBeInTheDocument();
    const reader = userEvent.setup();
    await reader.click(within(table).getByRole('button', { name: 'Embroidery' }));
    const panel = await screen.findByRole('region', { name: 'Process details' });
    expect(within(panel).queryByText('More actions')).not.toBeInTheDocument();
    expect(within(panel).getByText('You need permission to see price groups.')).toBeInTheDocument();
    readOnly.unmount();

    setup([PermissionId.machinesread, PermissionId.machinesmanage]);
    withEmbroidery();
    renderPage('/settings/machines');
    expect(await screen.findByRole('button', { name: 'Add process' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('creates a process with a measure, renames and deactivates processes with their version', async () => {
    setup([PermissionId.machinesread, PermissionId.machinesmanage]);
    const patches: unknown[] = [];
    let created: unknown;
    server.use(
      http.post('*/api/v1/processes', async ({ request }) => {
        created = await request.json();
        return HttpResponse.json({ ...types[0], id: 'new-process', name: 'Embroidery', version: 1 }, { status: 201 });
      }),
      http.patch(`*/api/v1/processes/${laserTypeId}`, async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json(types[0]);
      }),
    );
    const user = userEvent.setup();
    renderPage('/settings/machines');
    await screen.findByRole('table', { name: 'Processes' }, { timeout: 5000 });
    await openActions(user, 'Laser');
    await user.click(await action('Deactivate'));
    await waitFor(() => expect(patches).toContainEqual({ active: false, expectedVersion: 3 }));

    await openActions(user, 'Laser');
    await user.click(await action('Edit process'));
    const rename = await screen.findByRole('dialog', { name: 'Edit process' });
    await user.clear(within(rename).getByLabelText('Name'));
    await user.type(within(rename).getByLabelText('Name'), 'Laser line');
    await user.click(within(rename).getByRole('button', { name: 'Save' }));
    // Unchanged measures are left out so the stored list stays as it is.
    await waitFor(() =>
      expect(patches).toContainEqual({ name: 'Laser line', integration: 'none', active: true, expectedVersion: 3 }),
    );

    await user.click(screen.getByText('Close panel').closest('.cds--popover-container')!.querySelector('button')!);
    await user.click(await screen.findByRole('button', { name: 'Add process' }));
    const add = await screen.findByRole('dialog', { name: 'Add process' });
    await user.type(within(add).getByLabelText('Name'), 'Embroidery');
    await user.click(within(add).getByRole('button', { name: 'Add measure' }));
    await user.type(within(add).getByLabelText('Key'), 'Bad Key');
    await user.type(within(add).getByLabelText('Label'), 'Stitches');
    await user.type(within(add).getByLabelText('Unit'), 'stitch');
    await user.clear(within(add).getByLabelText('Block size'));
    await user.type(within(add).getByLabelText('Block size'), '1000');
    await user.click(within(add).getByRole('button', { name: 'Add process' }));
    expect(await within(add).findByText(/Use 2 to 40 lowercase letters/)).toBeInTheDocument();
    expect(created).toBeUndefined();
    await user.clear(within(add).getByLabelText('Key'));
    await user.type(within(add).getByLabelText('Key'), 'stitches');
    await user.click(within(add).getByRole('button', { name: 'Add process' }));
    await waitFor(() =>
      expect(created).toEqual({
        name: 'Embroidery',
        integration: 'none',
        measures: [embroideryStitches],
      }),
    );
  });

  it('names the measure when removing it is refused because pricing rules or runs use it', async () => {
    setup([PermissionId.machinesread, PermissionId.machinesmanage]);
    const embroidery = { ...types[0], id: 'emb', name: 'Embroidery', measures: [embroideryStitches] };
    server.use(
      http.get('*/api/v1/processes', () => HttpResponse.json({ items: [embroidery] })),
      http.patch('*/api/v1/processes/emb', () =>
        HttpResponse.json(
          {
            code: 'measure_in_use',
            message: 'The measure "Stitches" is used by pricing rules or runs and cannot be removed',
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderPage('/settings/machines');
    await screen.findByRole('table', { name: 'Processes' }, { timeout: 5000 });
    await openActions(user, 'Embroidery');
    await user.click(await action('Edit process'));
    const dialog = await screen.findByRole('dialog', { name: 'Edit process' });
    expect(within(dialog).getByLabelText('Key')).toHaveValue('stitches');
    await user.click(
      within(dialog)
        .getByText('Remove measure 1', { selector: '.cds--tooltip-content' })
        .closest('.cds--popover-container')!
        .querySelector('button') as HTMLElement,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/The measure "Stitches" is used/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit process' })).toBeInTheDocument();
  });

  it('rejects a process name that is already used', async () => {
    setup([PermissionId.machinesread, PermissionId.machinesmanage]);
    const user = userEvent.setup();
    renderPage('/settings/machines');
    await user.click(await screen.findByRole('button', { name: 'Add process' }, { timeout: 5000 }));
    const add = await screen.findByRole('dialog', { name: 'Add process' });
    await user.type(within(add).getByLabelText('Name'), 'laser');
    await user.click(within(add).getByRole('button', { name: 'Add process' }));
    expect(await within(add).findByText('This name is already used.')).toBeInTheDocument();
  });
});
