import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const deviceId = '0192f6f8-743e-7c77-a349-cd07c3e8a921';

function serve(permissions: PermissionId[], overrides: Record<string, unknown> = {}) {
  let device: Record<string, unknown> = {
    id: deviceId,
    name: 'Entrance tablet',
    deviceTypeId: '0192f6f8-743e-7c77-a349-cd07c3e8a920',
    deviceTypeName: 'Tablet',
    status: 'active',
    expiresAt: null,
    revokedAt: null,
    lastSeenAt: null,
    sessionPolicyId: null,
    terminalEnabled: true,
    allowedApplicationModes: ['visitor_terminal'],
    checkInMethods: ['pin'],
    checkOutMethods: ['pin'],
    allowTapCheckout: false,
    offerSurveysAtCheckout: false,
    kioskResetSeconds: 60,
    staffToolsEnabled: false,
    staffPinSet: false,
    visitorUploads: {
      enabled: false,
      maxFileBytes: 100_000_000,
      maxFilesPerVisit: 10,
      allowedExtensions: ['stl', 'pdf'],
    },
    capabilities: [],
    version: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
  const patches: Record<string, unknown>[] = [];
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/managed-devices/:deviceId', () => HttpResponse.json(device)),
    http.get('*/api/v1/managed-devices/:deviceId/hardware', () =>
      HttpResponse.json({
        deviceId,
        deviceName: 'Entrance tablet',
        terminalEnabled: true,
        allowedApplicationModes: ['visitor_terminal'],
        sessionPolicyId: null,
        configuredCapabilities: [],
        reportedCapabilities: [],
        effectiveCapabilities: [],
        platform: null,
        bridgeVersion: null,
        reportedAt: null,
      }),
    ),
    http.get('*/api/v1/managed-device-types', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/session-policies', () => HttpResponse.json({ items: [] })),
    http.patch('*/api/v1/managed-devices/:deviceId', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      patches.push(body);
      device = {
        ...device,
        version: (device.version as number) + 1,
        staffToolsEnabled: body.staffToolsEnabled ?? device.staffToolsEnabled,
        staffPinSet: body.staffPin === undefined ? device.staffPinSet : body.staffPin !== null,
      };
      return HttpResponse.json(device);
    }),
  );
  return patches;
}

describe('kiosk staff tools settings', () => {
  it('sets a staff PIN before staff tools can be switched on', async () => {
    const patches = serve([PermissionId.managed_devicesread, PermissionId.managed_devicesmanage]);
    const user = userEvent.setup();
    renderRoute(<App />, `/settings/devices-sessions/devices/${deviceId}`);

    const toggle = await screen.findByRole('switch', { name: /Staff tools on this kiosk/ });
    expect(toggle).toBeDisabled();
    expect(screen.getByText('Set a staff PIN first.')).toBeInTheDocument();

    // Cancelling returns focus to the button that opened the dialog.
    await user.click(screen.getByRole('button', { name: 'Set PIN' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Set PIN' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Set PIN' }));
    await user.type(screen.getByLabelText('New staff PIN'), '12345');
    await user.type(screen.getByLabelText('Repeat the PIN'), '12345');
    await user.click(screen.getByRole('button', { name: 'Save PIN' }));
    expect(screen.getByText('Use 6 to 12 digits.')).toBeInTheDocument();
    expect(patches).toHaveLength(0);

    await user.clear(screen.getByLabelText('New staff PIN'));
    await user.type(screen.getByLabelText('New staff PIN'), '246810');
    await user.clear(screen.getByLabelText('Repeat the PIN'));
    await user.type(screen.getByLabelText('Repeat the PIN'), '246810');
    await user.click(screen.getByRole('button', { name: 'Save PIN' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ staffPin: '246810', expectedVersion: 3, terminalEnabled: true });
    expect(patches[0]).not.toHaveProperty('staffToolsEnabled');

    await waitFor(() => expect(screen.getByRole('switch', { name: /Staff tools on this kiosk/ })).toBeEnabled());
    await user.click(screen.getByRole('switch', { name: /Staff tools on this kiosk/ }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ staffToolsEnabled: true });
    expect(patches[1]).not.toHaveProperty('staffPin');
  });

  it('removes the PIN together with staff tools after confirmation', async () => {
    const patches = serve([PermissionId.managed_devicesread, PermissionId.managed_devicesmanage], {
      staffToolsEnabled: true,
      staffPinSet: true,
    });
    const user = userEvent.setup();
    renderRoute(<App />, `/settings/devices-sessions/devices/${deviceId}`);

    await user.click(await screen.findByRole('button', { name: 'Remove PIN' }));
    expect(await screen.findByText('Remove the staff PIN?')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Remove PIN' }).at(-1) as HTMLElement);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ staffToolsEnabled: false, staffPin: null });
  });

  it('shows the settings read-only without the manage permission', async () => {
    serve([PermissionId.managed_devicesread], { staffToolsEnabled: true, staffPinSet: true });
    renderRoute(<App />, `/settings/devices-sessions/devices/${deviceId}`);
    expect(await screen.findByRole('switch', { name: /Staff tools on this kiosk/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Change PIN' })).not.toBeInTheDocument();
  });
});

describe('kiosk visitor upload settings', () => {
  it('switches visitor uploads on with the limits and the accepted types', async () => {
    const patches = serve([PermissionId.managed_devicesread, PermissionId.managed_devicesmanage]);
    const user = userEvent.setup();
    renderRoute(<App />, `/settings/devices-sessions/devices/${deviceId}`);

    const toggle = await screen.findByRole('switch', { name: /Visitor uploads on this kiosk/ });
    const save = screen.getByRole('button', { name: 'Save visitor uploads' });
    expect(save).toBeDisabled();
    await user.click(toggle);
    const count = screen.getByLabelText('Files per visit');
    await user.clear(count);
    await user.type(count, '5');
    const types = screen.getByLabelText('Accepted file types');
    await user.clear(types);
    await user.type(types, 'STL, .3mf, stl');
    await user.click(save);

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      expectedVersion: 3,
      visitorUploads: {
        enabled: true,
        maxFileBytes: 100_000_000,
        maxFilesPerVisit: 5,
        allowedExtensions: ['stl', '3mf'],
      },
    });
    expect(patches[0]).not.toHaveProperty('staffPin');
  });

  it('refuses extensions with other characters before saving', async () => {
    const patches = serve([PermissionId.managed_devicesread, PermissionId.managed_devicesmanage]);
    const user = userEvent.setup();
    renderRoute(<App />, `/settings/devices-sessions/devices/${deviceId}`);

    const types = await screen.findByLabelText('Accepted file types');
    await user.clear(types);
    await user.type(types, 'st*l');
    await user.click(screen.getByRole('button', { name: 'Save visitor uploads' }));
    expect(await screen.findByText('List 1 to 50 extensions of letters and digits.')).toBeInTheDocument();
    expect(patches).toHaveLength(0);
  });
});
