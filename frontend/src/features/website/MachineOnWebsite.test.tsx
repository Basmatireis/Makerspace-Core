import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { WebsiteMachine } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { PermissionId } from '../auth/permissions';
import { MachineOnWebsite } from './MachineOnWebsite';
import { machinesFixture } from './testFixtures';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));

const machine = (id: string, device: string, patch: Partial<WebsiteMachine> = {}): WebsiteMachine => ({
  id,
  name: id,
  device,
  status: 'available',
  ...patch,
});

describe('A machine on the website', () => {
  it('saves the chosen device at once and tells what visitors see', async () => {
    auth.permissions = [PermissionId.websiteread, PermissionId.websitemanage, PermissionId.websitepublish];
    let device: string | null = null;
    server.use(
      http.get('*/api/v1/website/machines', () =>
        HttpResponse.json(
          machinesFixture({
            machines: [machine('b', 'p1s', { status: 'in_use' }), ...(device ? [machine('a', device)] : [])],
          }),
        ),
      ),
      http.put('*/api/v1/website/machines/a', async ({ request }) => {
        ({ device } = (await request.json()) as { device: string | null });
        return HttpResponse.json(machine('a', device ?? ''));
      }),
    );
    renderRoute(<MachineOnWebsite machineId="a" />, '/');
    const select = await screen.findByLabelText('Shows its state at');
    expect(select).toHaveValue('');
    await waitFor(() => expect(select).toBeEnabled());
    await userEvent.selectOptions(select, 'p1s');
    expect(await screen.findByText('Visitors see 1 of 2 free there.')).toBeInTheDocument();
    expect(device).toBe('p1s');
  });

  it('is only readable without the right to publish', async () => {
    auth.permissions = [PermissionId.websiteread, PermissionId.websitemanage];
    server.use(http.get('*/api/v1/website/machines', () => HttpResponse.json(machinesFixture())));
    renderRoute(<MachineOnWebsite machineId="a" />, '/');
    expect(await screen.findByLabelText('Shows its state at')).toBeDisabled();
  });
});
