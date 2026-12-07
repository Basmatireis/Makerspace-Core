import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  TerminalStaffMaterialCatalog,
  TerminalStaffPrinter,
  TerminalStaffPrinterSlot,
  TerminalStaffSlotSpool,
} from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const staffPin = '246810';
const ids = {
  h2d: '0192f6f8-743e-7c77-a349-cd07c3e8a960',
  x1c: '0192f6f8-743e-7c77-a349-cd07c3e8a961',
  slot1: '0192f6f8-743e-7c77-a349-cd07c3e8a962',
  slot2: '0192f6f8-743e-7c77-a349-cd07c3e8a963',
  slot3: '0192f6f8-743e-7c77-a349-cd07c3e8a964',
  slot4: '0192f6f8-743e-7c77-a349-cd07c3e8a965',
  x1cSlot: '0192f6f8-743e-7c77-a349-cd07c3e8a966',
  spool131: '0192f6f8-743e-7c77-a349-cd07c3e8a967',
  spool135: '0192f6f8-743e-7c77-a349-cd07c3e8a968',
  material: '0192f6f8-743e-7c77-a349-cd07c3e8a969',
  type: '0192f6f8-743e-7c77-a349-cd07c3e8a96a',
};

const spool = (id: string, displayId: string, colorName: string, colorHex: string): TerminalStaffSlotSpool => ({
  id,
  displayId,
  materialName: `PLA Basic ${colorName}`,
  materialTypeName: 'PLA',
  variant: 'Basic',
  manufacturer: 'Bambu',
  colorName,
  colorHex,
  remainingG: '640',
  initialG: '1000',
});

const slot = (id: string, name: string, extra: Partial<TerminalStaffPrinterSlot>): TerminalStaffPrinterSlot => ({
  id,
  inputUnitName: 'AMS 1',
  name,
  condition: 'empty',
  spool: null,
  ownFilament: null,
  report: null,
  ...extra,
});

const tag = (key: string, extra: { spool?: TerminalStaffSlotSpool | null } = {}) => ({
  key,
  tagged: true,
  materialType: 'PLA',
  subBrand: 'PLA Basic',
  colorHex: '#E8EFE9',
  remainPercent: 80,
  spool: extra.spool ?? null,
});

const printers: TerminalStaffPrinter[] = [
  {
    id: ids.x1c,
    name: 'Bambu X1C',
    state: 'idle',
    progressPercent: null,
    remainingMinutes: null,
    errorText: null,
    slots: [
      slot(ids.x1cSlot, 'Slot 1', { condition: 'fine', spool: spool(ids.spool131, 'S-0131', 'Black', '#000000') }),
    ],
  },
  {
    id: ids.h2d,
    name: 'Bambu H2D',
    state: 'printing',
    progressPercent: 42,
    remainingMinutes: 95,
    errorText: null,
    slots: [
      slot(ids.slot1, 'Slot 1', {
        condition: 'mismatch',
        spool: spool('0192f6f8-743e-7c77-a349-cd07c3e8a96b', 'S-0140', 'Orange', '#E8741E'),
        report: tag('tray_uuid:aaaa', { spool: spool(ids.spool135, 'S-0135', 'Jade White', '#E8EFE9') }),
      }),
      slot(ids.slot2, 'Slot 2', {
        condition: 'detected_spool',
        report: tag('tray_uuid:bbbb', { spool: spool(ids.spool135, 'S-0135', 'Jade White', '#E8EFE9') }),
      }),
      slot(ids.slot3, 'Slot 3', { condition: 'new_tag', report: tag('tray_uuid:cccc0000000000000000000000000003') }),
      slot(ids.slot4, 'Slot 4', {}),
    ],
  },
];

const catalog: TerminalStaffMaterialCatalog = {
  materials: [
    {
      id: ids.material,
      name: 'PLA Basic Jade White',
      kind: 'filament',
      materialTypeId: ids.type,
      materialTypeName: 'PLA',
      manufacturer: 'Bambu',
      colorName: 'Jade White',
      colorHex: '#E8EFE9',
      storageLocation: 'Shelf A',
      unit: 'g',
      countLabel: null,
      quantity: '3000',
      stockState: 'in_stock',
      packageSize: '1000',
    },
  ],
  spools: [],
  materialTypes: [{ id: ids.type, name: 'PLA', unit: 'g' }],
};

function mockKiosk() {
  const calls = { mounted: [] as unknown[], kept: [] as unknown[], created: [] as unknown[], own: [] as unknown[] };
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: false,
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: ['password'],
        checkOutMethods: ['password'],
        capabilities: [],
        staffDestination: 'login',
        staffToolsEnabled: true,
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () => HttpResponse.json({ items: [], count: 0 })),
    http.post('*/api/v1/terminal/staff/unlock', () =>
      HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() }),
    ),
    http.get('*/api/v1/terminal/staff/session', () =>
      HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() }),
    ),
    http.post('*/api/v1/terminal/staff/lock', () => new HttpResponse(null, { status: 204 })),
    http.get('*/api/v1/terminal/staff/printers', () => HttpResponse.json({ printers })),
    http.get('*/api/v1/terminal/staff/filament-articles', () => HttpResponse.json(catalog)),
    http.get(`*/api/v1/terminal/staff/printer-slots/${ids.slot4}/spools`, () =>
      HttpResponse.json({ spools: [{ ...spool(ids.spool131, 'S-0131', 'Black', '#000000'), matchesReport: false }] }),
    ),
    http.post('*/api/v1/terminal/staff/printer-slots/:slotId/mount', async ({ request, params }) => {
      calls.mounted.push({ slotId: params.slotId, ...((await request.json()) as object) });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/v1/terminal/staff/printer-slots/:slotId/mount-own', async ({ request, params }) => {
      calls.own.push({ slotId: params.slotId, ...((await request.json()) as object) });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/v1/terminal/staff/printer-slots/:slotId/keep', async ({ request, params }) => {
      calls.kept.push({ slotId: params.slotId, ...((await request.json()) as object) });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/v1/terminal/staff/spools', async ({ request }) => {
      calls.created.push(await request.json());
      return HttpResponse.json({ id: ids.spool135, displayId: 'S-0150' }, { status: 201 });
    }),
  );
  return calls;
}

async function openMachinesAndSpools(user: ReturnType<typeof userEvent.setup>) {
  renderRoute(<App />, '/kiosk');
  await user.click(await screen.findByRole('button', { name: 'Staff' }));
  for (const digit of staffPin) await user.click(screen.getByRole('button', { name: digit }));
  await user.click(screen.getByRole('button', { name: 'Unlock' }));
  await user.click(await screen.findByRole('button', { name: 'Machines & spools' }));
}

describe('kiosk machines and spools', () => {
  it('shows printers needing a hand first and settles a mismatch and a detected spool', async () => {
    const calls = mockKiosk();
    const user = userEvent.setup();
    await openMachinesAndSpools(user);

    expect(await screen.findByRole('heading', { name: 'Printers' })).toBeInTheDocument();
    const names = screen.getAllByText(/^Bambu (H2D|X1C)$/).map((node) => node.textContent);
    expect(names).toEqual(['Bambu H2D', 'Bambu X1C']);
    expect(screen.getByText('3 slots need a hand')).toBeInTheDocument();
    expect(screen.getByText('All slots fine')).toBeInTheDocument();
    expect(screen.getByText('Printing 42 %')).toBeInTheDocument();

    await user.click(screen.getByText('Bambu H2D'));
    expect(await screen.findByRole('button', { name: 'All printers' })).toBeInTheDocument();
    expect(screen.getByText('Mismatch')).toBeInTheDocument();
    expect(screen.getByText('Detected spool')).toBeInTheDocument();
    expect(screen.getByText('New tag')).toBeInTheDocument();

    const system = screen.getByRole('region', { name: 'In the system' });
    await user.click(within(system).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(calls.kept).toEqual([{ slotId: ids.slot1, reportKey: 'tray_uuid:aaaa' }]));

    const reported = screen.getByRole('region', { name: 'Printer reports' });
    await user.click(within(reported).getByRole('button', { name: 'Use this' }));
    await user.click(screen.getByRole('button', { name: 'Mount' }));
    await waitFor(() =>
      expect(calls.mounted).toEqual([
        { slotId: ids.slot1, spoolId: ids.spool135, replace: true },
        { slotId: ids.slot2, spoolId: ids.spool135, replace: true },
      ]),
    );
    expect(document.body.textContent).not.toMatch(/€|price/i);
  });

  it('mounts a spool from the table or the recipient’s own filament in an empty slot', async () => {
    const calls = mockKiosk();
    const user = userEvent.setup();
    await openMachinesAndSpools(user);
    await user.click(await screen.findByText('Bambu H2D'));
    await user.click(await screen.findByRole('button', { name: 'Mount spool' }));

    expect(await screen.findByRole('heading', { name: /Mount a spool/ })).toBeInTheDocument();
    await user.click(await screen.findByText('S-0131'));
    await user.click(screen.getByRole('button', { name: 'Mount S-0131' }));
    await waitFor(() => expect(calls.mounted).toEqual([{ slotId: ids.slot4, spoolId: ids.spool131, replace: false }]));

    await user.click(await screen.findByRole('button', { name: 'Mount spool' }));
    await user.click(await screen.findByText('Recipient’s own filament'));
    await user.type(screen.getByLabelText('Label'), 'Sunlu red');
    await user.click(screen.getByRole('button', { name: 'Mount own filament' }));
    await waitFor(() => expect(calls.own).toEqual([{ slotId: ids.slot4, label: 'Sunlu red', materialTypeId: null }]));
  });

  it('creates a spool with the tag the printer detected and mounts it in that slot', async () => {
    const calls = mockKiosk();
    const user = userEvent.setup();
    await openMachinesAndSpools(user);
    await user.click(await screen.findByText('Bambu H2D'));
    await user.click(await screen.findByRole('button', { name: 'Create spool' }));

    expect(await screen.findByRole('heading', { name: 'New spool' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(await screen.findByText('PLA Basic Jade White'));
    // The package size is the suggestion; the first key replaces it.
    expect(screen.getByText('1000 g')).toBeInTheDocument();
    for (const key of ['7', '5', '0']) await user.click(screen.getByRole('button', { name: key }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByText('750 g net')).toBeInTheDocument();
    const tagSelect = screen.getByLabelText('Detected tag');
    expect(within(tagSelect).getAllByRole('option')).toHaveLength(2);
    expect(screen.getByLabelText('Slot')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save spool' }));
    await waitFor(() =>
      expect(calls.created).toEqual([
        { materialId: ids.material, netWeightG: 750, slotId: ids.slot3, withDetectedTag: true, replace: false },
      ]),
    );
    expect(await screen.findByText('S-0150 is registered and mounted.')).toBeInTheDocument();
  });

  it('keeps the number pad in view before a filament is chosen and saves a spool without a slot', async () => {
    const calls = mockKiosk();
    const user = userEvent.setup();
    await openMachinesAndSpools(user);
    await user.click(await screen.findByRole('button', { name: 'New spool' }));

    expect(await screen.findByRole('heading', { name: 'New spool' })).toBeInTheDocument();
    expect(screen.getByText('Choose a filament first')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '7' })).toBeDisabled();
    await user.click(await screen.findByText('PLA Basic Jade White'));
    expect(screen.queryByText('Choose a filament first')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '7' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByLabelText('Slot')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Save without tag' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save spool' }));
    await waitFor(() =>
      expect(calls.created).toEqual([
        { materialId: ids.material, netWeightG: 1000, withDetectedTag: false, replace: false },
      ]),
    );
    expect(await screen.findByText('S-0150 is registered.')).toBeInTheDocument();
  });
});
