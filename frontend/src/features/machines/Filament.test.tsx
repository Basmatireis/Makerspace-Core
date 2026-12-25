import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type FilamentSpool, type PrinterLiveStatusTray } from '../../api/generated/models';
import { server } from '../../test/server';
import { liveStatusKey } from '../machinelogbook/connectorQueries';
import { h2dUnits, liveStatusOf, renderPage, templateProfile, tray } from '../machinelogbook/printerTestData';
import { byFit, mismatchOf } from './filamentModel';
import { bambu, profile, reads, serveWorld, spoolOf, withSlot } from './testWorld';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({
    permissions: auth.permissions,
    person: { id: 'me', firstName: 'Ada', lastName: 'Lovelace' },
  }),
}));

const { machinesread, printer_slotsassign, inventoryread } = PermissionId;
const show = () => renderPage(`/workshop/machines/${bambu.id}`);
const slots = () => screen.findByRole('table', { name: 'Filament' }, { timeout: 5000 });
/** The menu button is named by its tooltip text, which sits next to it. */
const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  const label = await screen.findByText('More for Slot 1', { selector: '.cds--tooltip-content' }, { timeout: 5000 });
  await user.click(label.closest('.cds--popover-container')!.querySelector('button')!);
};
/** Everything that is sent while a test runs, as "POST printer-slots/slot-1/mount" with its body. */
function record() {
  const sent: [string, unknown][] = [];
  server.use(
    http.post('*/api/v1/printer-slots/:id/:what', async ({ request, params }) => {
      const text = await request.text();
      sent.push([`${String(params.what)} ${String(params.id)}`, text ? JSON.parse(text) : undefined]);
      return HttpResponse.json(profile.slots[0]);
    }),
    http.post('*/api/v1/filament-spools/:id/identifiers', async ({ request, params }) => {
      sent.push([`identifier ${String(params.id)}`, await request.json()]);
      return HttpResponse.json(spoolOf());
    }),
  );
  return sent;
}
const tagged = (value: string, over: Partial<FilamentSpool> = {}) =>
  spoolOf({ identifiers: [{ id: 'i', kind: 'nfc', value }] as never, ...over });

describe('Filament of a printer', () => {
  it('shows what the printer reads beside the mounted spool and where they differ', async () => {
    auth.permissions = [machinesread, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ materialType: 'PETG', subBrand: 'PETG HF', tagUid: 'TAG-1' }),
      spools: [spoolOf({ mounted: true })],
    });
    show();
    const table = await slots();
    expect(await within(table).findByText('PETG HF')).toBeInTheDocument();
    expect(within(table).getByText('TAG-1')).toBeInTheDocument();
    expect(await within(table).findByRole('link', { name: 'S-0001' })).toHaveAttribute(
      'href',
      '/workshop/inventory/spools/spool-1',
    );
    expect(await within(table).findByText('Other material')).toBeInTheDocument();
    expect(within(table).getByText('850 g')).toBeInTheDocument();
    // Reading alone offers nothing to change.
    expect(within(table).queryByRole('button')).not.toBeInTheDocument();
  });

  it('mounts the spool that fits, which the dialog has already chosen', async () => {
    auth.permissions = [machinesread, printer_slotsassign, inventoryread];
    serveWorld({
      tray: reads({ tagUid: 'TAG-1' }),
      spools: [spoolOf({ materialTypeName: 'PETG' }), tagged('TAG-1', { id: 'spool-2', displayId: 'S-0002' })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Mount: Slot 1' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Mount spool' });
    const choices = await within(dialog).findAllByRole('radio');
    expect(choices).toHaveLength(2);
    expect(choices[0]).toBeChecked();
    expect(within(dialog).getByText('Matches')).toBeInTheDocument();
    expect(within(dialog).getByText('Other material')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Mount' }));
    await waitFor(() => expect(sent).toEqual([['mount slot-1', { spoolId: 'spool-2' }]]));
  });

  it('unmounts, and changes a spool by unmounting the old one first', async () => {
    auth.permissions = [machinesread, printer_slotsassign, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      spools: [spoolOf({ mounted: true }), spoolOf({ id: 'spool-2', displayId: 'S-0002' })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Unmount: Slot 1' }, { timeout: 5000 }));
    await waitFor(() => expect(sent.map(([what]) => what)).toEqual(['unmount slot-1']));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unmount: Slot 1' })).toBeEnabled());
    sent.length = 0;

    await openMenu(user);
    await user.click(
      await screen.findByText('Change spool', { selector: '.cds--overflow-menu-options__option-content' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change spool' });
    await user.click(await within(dialog).findByRole('radio', { name: /S-0002/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Mount' }));
    await waitFor(() => expect(sent.map(([what]) => what)).toEqual(['unmount slot-1', 'mount slot-1']));
  });

  it('never asks for spools without inventory.read, but still offers customer filament', async () => {
    auth.permissions = [machinesread, printer_slotsassign];
    const asked = serveWorld();
    const sent = record();
    const user = userEvent.setup();
    show();
    await slots();
    expect(screen.queryByRole('button', { name: /^Mount/ })).not.toBeInTheDocument();
    await openMenu(user);
    await user.click(
      await screen.findByText('Customer filament', { selector: '.cds--overflow-menu-options__option-content' }),
    );
    await user.type(await screen.findByLabelText('Colour (optional)'), 'Red');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mount customer filament' }));
    await waitFor(() =>
      expect(sent).toEqual([['mount-customer-filament slot-1', { materialTypeId: null, colorName: 'Red' }]]),
    );
    expect(asked.some((path) => path.includes('filament-spools'))).toBe(false);
  });

  it('shows mounted customer filament and lets printer_slots.assign take it out', async () => {
    auth.permissions = [machinesread, printer_slotsassign];
    serveWorld({ profile: withSlot({ assignmentId: 'a', mountKind: 'customer', customerColorName: 'Galaxy black' }) });
    show();
    const table = await slots();
    expect(within(table).getByText('Galaxy black')).toBeInTheDocument();
    expect(within(table).getByText('Customer filament, not from stock')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Unmount: Slot 1' })).toBeInTheDocument();
    expect(within(table).queryByText('More for Slot 1')).not.toBeInTheDocument();
  });

  it('links an unknown tag to the mounted spool with filament_spools.manage', async () => {
    auth.permissions = [machinesread, inventoryread, PermissionId.filament_spoolsmanage];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ tagUid: 'TAG-9' }),
      spools: [spoolOf({ mounted: true })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await openMenu(user);
    await user.click(
      await screen.findByText('Link the tag to this spool', {
        selector: '.cds--overflow-menu-options__option-content',
      }),
    );
    await waitFor(() => expect(sent).toEqual([['identifier spool-1', { kind: 'nfc', value: 'TAG-9' }]]));
  });

  it('shows a spool the connector mounted without reloading the page', async () => {
    auth.permissions = [machinesread, inventoryread];
    serveWorld({ spools: [spoolOf({ mounted: true })] });
    let asked = 0;
    server.use(
      http.get(`*/api/v1/machines/${bambu.id}/printer`, () => {
        asked += 1;
        return HttpResponse.json(asked === 1 ? profile : withSlot({ spoolId: 'spool-1', spoolDisplayId: 'S-0001' }));
      }),
    );
    show();
    const table = await slots();
    expect(within(table).getByText('None')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'S-0001' }, { timeout: 7000 })).toBeInTheDocument();
  }, 15_000);

  it.each([
    ['only a chip UID', null, { kind: 'nfc', value: 'TAG-1' }],
    [
      'a tray UUID',
      '0123456789ABCDEF0123456789ABCDEF',
      { kind: 'bambu_tray_uuid', value: '0123456789ABCDEF0123456789ABCDEF' },
    ],
  ])(
    'registers the spool a printer reports with %s in a slot and mounts it there',
    async (_name, trayUuid, identifier) => {
      auth.permissions = [
        PermissionId.machinesread,
        PermissionId.printer_slotsassign,
        PermissionId.inventoryread,
        PermissionId.inventoryarticlesmanage,
        PermissionId.inventoryreceive,
        PermissionId.inventoryconsume,
        PermissionId.inventorycorrect,
      ];
      const article = {
        id: 'material-1',
        displayId: 'A-0001',
        name: 'PLA Basic Black',
        kind: 'filament',
        materialTypeId: 'type-1',
        materialTypeName: 'PLA',
        materialTypeCode: 'PLA',
        machineUse: true,
        colorName: 'Black',
        colorHex: '#111111',
        packageSize: '1000',
        unit: 'g',
        active: true,
        unassignedQuantity: '2000',
        inventoryVersion: 9,
      };
      let created: Record<string, unknown> | undefined;
      let mounted: unknown;
      serveWorld({ tray: reads({ tagUid: 'TAG-1', trayUuid, remainPercent: 50 }) });
      server.use(
        http.get('*/api/v1/materials', () => HttpResponse.json({ items: [article], page: 1, pageSize: 100, total: 1 })),
        http.post('*/api/v1/filament-spools', async ({ request }) => {
          created = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(spoolOf({ id: 'spool-9', displayId: 'S-PLA-BLK-01' }), { status: 201 });
        }),
        http.post('*/api/v1/printer-slots/slot-1/mount', async ({ request }) => {
          mounted = await request.json();
          return HttpResponse.json(profile.slots[0]);
        }),
      );
      const user = userEvent.setup();
      show();
      await user.click(await screen.findByRole('button', { name: 'Register: Slot 1' }, { timeout: 5000 }));
      const dialog = await screen.findByRole('dialog', { name: /Bambu H2D/ });
      // The article matching type and colour is suggested; half a roll is left.
      await waitFor(() =>
        expect(within(dialog).getByRole('combobox', { name: 'Article' })).toHaveValue(
          'A-0001 · PLA Basic Black · Black',
        ),
      );
      expect(within(dialog).getByLabelText('Net filament on the spool (g)')).toHaveValue('500');
      await user.click(within(dialog).getByRole('button', { name: 'Register and mount' }));
      await waitFor(() => expect(mounted).toEqual({ spoolId: 'spool-9' }));
      expect(created).toMatchObject({
        materialId: 'material-1',
        initialNetWeightG: '500',
        stockMode: 'existing_stock',
        expectedInventoryVersion: 9,
        identifiers: [identifier],
      });
    },
  );

  it('tells about filament changes, but not about what was there to begin with', async () => {
    auth.permissions = [machinesread];
    const mapped = templateProfile({ machineId: bambu.id });
    // A spool is mounted in the third slot of the AMS; the fourth one has none.
    mapped.slots = mapped.slots.map((slot) => (slot.id === 'slot-ams-2' ? { ...slot, spoolId: 'spool-1' } : slot));
    serveWorld({ profile: mapped, tray: reads({}) });
    let units = h2dUnits;
    server.use(
      http.get(`*/api/v1/machines/${bambu.id}/printer/live-status`, () =>
        HttpResponse.json({ ...liveStatusOf({ units }), machineId: bambu.id }),
      ),
    );
    const { queryClient } = show();
    expect(await within(await slots()).findByText('PLA Basic')).toBeInTheDocument();
    expect(screen.queryByText(/spool removed|loaded|new material|without RFID/)).not.toBeInTheDocument();

    const put = (unitId: string, next: PrinterLiveStatusTray) => {
      units = units.map((unit) =>
        unit.externalId === unitId
          ? { ...unit, trays: unit.trays.map((old) => (old.externalId === next.externalId ? next : old)) }
          : unit,
      );
    };
    put('0', tray('0'));
    put(
      '0',
      tray('2', {
        materialType: 'PLA',
        subBrand: 'PLA Matte',
        colorHex: '112233',
        rfid: true,
        tagUid: 'AA',
        empty: false,
      }),
    );
    put('0', tray('3', { materialType: 'ABS', colorHex: '445566', rfid: true, tagUid: 'BB', empty: false }));
    put('255', tray('255', { materialType: 'PA', colorHex: '778899', empty: false }));
    await queryClient.invalidateQueries({ queryKey: liveStatusKey(bambu.id) });
    expect(await screen.findByText('Slot AMS 2 Pro · 0: spool removed')).toBeInTheDocument();
    expect(await screen.findByText('Slot AMS 2 Pro · 2: PLA Matte loaded')).toBeInTheDocument();
    expect(await screen.findByText('Slot AMS 2 Pro · 3: new material (ABS) without a known spool')).toBeInTheDocument();
    expect(
      await screen.findByText('Slot External spool L · 255: material without RFID tag — assign a spool by hand'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/AMS 2 Pro · 1:/)).not.toBeInTheDocument();
  });
});

describe('Whether a spool fits what the printer reads', () => {
  it('trusts the tag, then the material, then the colour', () => {
    const spool = spoolOf();
    expect(mismatchOf(null, spool)).toBeNull();
    expect(mismatchOf(tray('1'), spool)).toBe('Nothing loaded');
    expect(mismatchOf(reads({}), spool)).toBeNull();
    expect(mismatchOf(reads({ materialType: 'PETG' }), spool)).toBe('Other material');
    expect(mismatchOf(reads({ materialType: 'PLA-CF' }), spool)).toBeNull();
    expect(mismatchOf(reads({ colorHex: 'FFFFFF' }), spool)).toBe('Other colour');
    // The same material and colour with another tag than its own is another spool; without a tag nobody can tell.
    expect(mismatchOf(reads({ tagUid: 'TAG-1' }), tagged('TAG-2'))).toBe('Other spool');
    expect(mismatchOf(reads({ tagUid: 'TAG-1' }), spool)).toBeNull();
    // A known tag counts more than a material that was entered wrongly.
    expect(mismatchOf(reads({ tagUid: 'TAG-1', materialType: 'PETG' }), tagged('TAG-1'))).toBeNull();
  });

  it('puts the spools that fit first', () => {
    const spools = [
      spoolOf({ displayId: 'S-1', materialTypeName: 'PETG' }),
      spoolOf({ displayId: 'S-2', colorHex: '#ffffff' }),
      spoolOf({ displayId: 'S-10' }),
      spoolOf({ displayId: 'S-9' }),
      tagged('TAG-1', { displayId: 'S-11' }),
    ];
    const order = [...spools].sort(byFit(reads({ tagUid: 'TAG-1' }))).map((spool) => spool.displayId);
    expect(order).toEqual(['S-11', 'S-9', 'S-10', 'S-2', 'S-1']);
  });
});
