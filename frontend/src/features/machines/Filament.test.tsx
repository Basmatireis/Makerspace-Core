import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type FilamentSpool, type PrinterLiveStatusTray } from '../../api/generated/models';
import { server } from '../../test/server';
import { liveStatusKey } from '../machinelogbook/connectorQueries';
import { h2dUnits, liveStatusOf, renderPage, templateProfile, tray } from '../machinelogbook/printerTestData';
import { byFit, fitOf, readingKey, readingOf } from './filamentModel';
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
  it('shows what the printer reads under the mounted spool, and how full it says the slot is', async () => {
    auth.permissions = [machinesread, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ materialType: 'PETG', subBrand: 'PETG HF', remainPercent: 40 }),
      spools: [spoolOf({ mounted: true })],
    });
    show();
    const table = await slots();
    expect(await within(table).findByRole('link', { name: 'PLA Black' })).toHaveAttribute(
      'href',
      '/workshop/inventory?tab=spools&selected=spool-1',
    );
    expect(within(table).getByText('S-0001')).toBeInTheDocument();
    expect(await within(table).findByText('PETG HF')).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /850 g/ })).toBeInTheDocument();
    expect(within(table).getByRole('img', { name: 'Printer reports 40 %' })).toBeInTheDocument();
    // Reading alone offers nothing to change.
    expect(within(table).queryByRole('button')).not.toBeInTheDocument();
  });

  it('remounts the registered spool whose tag the printer reads', async () => {
    auth.permissions = [machinesread, printer_slotsassign, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ tagUid: 'TAG-1' }),
      spools: [spoolOf({ mounted: true }), tagged('TAG-1', { id: 'spool-2', displayId: 'S-0002' })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Remount: Slot 1' }, { timeout: 5000 }));
    await waitFor(() =>
      expect(sent).toEqual([
        ['unmount slot-1', undefined],
        ['mount slot-1', { spoolId: 'spool-2' }],
      ]),
    );
  });

  it('asks which spool it is where the printer reads other filament without a tag, those that fit first', async () => {
    auth.permissions = [machinesread, printer_slotsassign, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ materialType: 'PETG', subBrand: 'PETG HF' }),
      spools: [
        spoolOf({ mounted: true }),
        spoolOf({ id: 'spool-2', displayId: 'S-0002' }),
        spoolOf({
          id: 'spool-3',
          displayId: 'S-0003',
          materialName: 'PETG White',
          materialTypeName: 'PETG',
          colorHex: '#ffffff',
        }),
        spoolOf({ id: 'spool-4', displayId: 'S-0004', materialName: 'PETG Black', materialTypeName: 'PETG' }),
      ],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Change: Slot 1' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Bambu H2D, Slot 1' });
    const fits = await within(dialog).findByRole('button', { name: /PETG Black.*Fits/ });
    expect(within(dialog).getByRole('button', { name: /PETG White.*Other colour/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /S-0002/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Show all/ }));
    expect(within(dialog).getByRole('button', { name: /S-0002.*Other material/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Mount' }));
    expect(await within(dialog).findByText('Choose a spool.')).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.click(fits);
    expect(fits).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Mount' }));
    await waitFor(() =>
      expect(sent).toEqual([
        ['unmount slot-1', undefined],
        ['mount slot-1', { spoolId: 'spool-4' }],
      ]),
    );
  });

  it('unmounts a spool where all is well, and where the printer reports the slot empty', async () => {
    auth.permissions = [machinesread, printer_slotsassign, inventoryread];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: tray('1'),
      spools: [spoolOf({ mounted: true })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    expect(await within(await slots()).findByText('nothing')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Unmount: Slot 1' }));
    await waitFor(() => expect(sent).toEqual([['unmount slot-1', undefined]]));
    await openMenu(user);
    expect(
      await screen.findAllByText('Unmount', { selector: '.cds--overflow-menu-options__option-content' }),
    ).toHaveLength(1);
  });

  it('never asks for spools without inventory.read, but still offers customer filament', async () => {
    auth.permissions = [machinesread, printer_slotsassign];
    const asked = serveWorld();
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Customer filament: Slot 1' }, { timeout: 5000 }));
    expect(screen.queryByRole('button', { name: /^Mount:/ })).not.toBeInTheDocument();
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
  });

  it('links a tag that nobody registered to a mounted spool without one that fits', async () => {
    auth.permissions = [machinesread, inventoryread, PermissionId.filament_spoolsmanage];
    serveWorld({
      profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
      tray: reads({ tagUid: 'TAG-9' }),
      spools: [spoolOf({ mounted: true })],
    });
    const sent = record();
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Link tag: Slot 1' }, { timeout: 5000 }));
    await waitFor(() => expect(sent).toEqual([['identifier spool-1', { kind: 'nfc', value: 'TAG-9' }]]));
  });

  describe('the tag of the mounted spool with another filament', () => {
    const petg = {
      id: 'material-2',
      displayId: 'A-0002',
      name: 'PETG HF Black',
      kind: 'filament',
      materialTypeId: 'type-2',
      materialTypeName: 'PETG',
      materialTypeCode: 'PETG',
      machineUse: true,
      colorName: 'Black',
      colorHex: '#111111',
      packageSize: '1000',
      unit: 'g',
      active: true,
      unassignedQuantity: '0',
      inventoryVersion: 2,
    };
    const open = async (user: ReturnType<typeof userEvent.setup>) => {
      serveWorld({
        profile: withSlot({ assignmentId: 'a', spoolId: 'spool-1', spoolDisplayId: 'S-0001' }),
        tray: reads({ materialType: 'PETG', subBrand: 'PETG HF', tagUid: 'TAG-1' }),
        spools: [tagged('TAG-1', { mounted: true, materialId: 'material-1' as never })],
      });
      const sent: [string, unknown][] = [];
      server.use(
        http.get('*/api/v1/materials', () => HttpResponse.json({ items: [petg], page: 1, pageSize: 100, total: 1 })),
        http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [] })),
        http.put('*/api/v1/filament-spools/spool-1/:what', async ({ request, params }) => {
          sent.push([String(params.what), await request.json()]);
          return HttpResponse.json(tagged('TAG-1', { displayId: 'S-0005', materialName: 'PETG HF Black' }));
        }),
      );
      show();
      await user.click(await screen.findByRole('button', { name: 'Check: Slot 1' }, { timeout: 5000 }));
      return { sent, dialog: await screen.findByRole('dialog', { name: 'S-0001, Bambu H2D, Slot 1' }) };
    };

    it('moves the spool to the right article', async () => {
      auth.permissions = [
        machinesread,
        printer_slotsassign,
        inventoryread,
        PermissionId.filament_spoolsmanage,
        PermissionId.inventorycorrect,
        PermissionId.machine_jobsedit,
      ];
      const user = userEvent.setup();
      const { sent, dialog } = await open(user);
      await user.click(await within(dialog).findByRole('combobox', { name: 'Right article' }));
      await user.click(await screen.findByRole('option', { name: /PETG HF Black/ }));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(sent).toEqual([['article', { materialId: 'material-2', expectedVersion: 1 }]]));
      expect(await screen.findByText('Now S-0005')).toBeInTheDocument();
    });

    it('leaves everything as it is, which is all that people without inventory.correct can say', async () => {
      auth.permissions = [machinesread, inventoryread, PermissionId.filament_spoolsmanage];
      const user = userEvent.setup();
      const { sent, dialog } = await open(user);
      expect(await within(dialog).findByRole('radio', { name: /^Core\./ })).toBeChecked();
      expect(within(dialog).getByRole('radio', { name: /^The printer\./ })).toBeDisabled();
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(sent).toEqual([['accepted-reading', { reading: 'PETG HF|111111', expectedVersion: 1 }]]),
      );
    });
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
    expect(within(table).getByText('Empty')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'PLA Black' }, { timeout: 7000 })).toBeInTheDocument();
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
        PermissionId.filament_spoolsmanage,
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
        variant: 'Basic',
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
        http.get('*/api/v1/material-types', () =>
          HttpResponse.json({
            items: [
              { id: 'type-1', name: 'PLA', code: 'PLA', kind: 'filament', unit: 'g', active: true, variants: [] },
            ],
          }),
        ),
        http.get('*/api/v1/inventory/suggestions', () => HttpResponse.json({ items: [] })),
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
      const dialog = await screen.findByRole('dialog', { name: 'Bambu H2D, Slot 1' });
      // The article matching type and colour is suggested; half a roll is left.
      expect(await within(dialog).findByRole('heading', { name: 'Is it PLA Basic Black?' })).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Left on it now in g')).toHaveValue('500');
      await user.click(within(dialog).getByRole('button', { name: /register/i }));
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

describe('What a slot needs', () => {
  const [slot] = withSlot({ assignmentId: 'a', spoolId: 'spool-1' }).slots;
  const [free] = profile.slots;
  const other = tagged('TAG-2', { id: 'spool-2', displayId: 'S-0002' });
  const step = (over: Partial<PrinterLiveStatusTray>, spool: FilamentSpool, spools = [spool, other]) =>
    readingOf({ slot, tray: reads(over), spool }, spools);

  it('is nothing while the reading fits or says nothing', () => {
    expect(readingOf({ slot, tray: null, spool: spoolOf() }, [])).toBeNull();
    expect(step({}, spoolOf())).toBeNull();
    expect(step({ materialType: 'PLA-CF' }, spoolOf())).toBeNull();
    expect(step({ tagUid: 'TAG-1' }, tagged('TAG-1'))).toBeNull();
    // The mounted spool is not known yet, or tags cannot be judged while the spools load.
    expect(readingOf({ slot, tray: reads({ materialType: 'PETG' }) }, [])).toBeNull();
    expect(readingOf({ slot, tray: reads({ tagUid: 'TAG-9' }), spool: spoolOf() }, undefined)).toBeNull();
  });

  it.each([
    ['another registered spool', { tagUid: 'TAG-2' }, spoolOf(), 'spool', 'Remount'],
    ['another registered spool in place of a tagged one', { tagUid: 'TAG-2' }, tagged('TAG-1'), 'spool', 'Remount'],
    ['other material without a tag', { materialType: 'PETG' }, spoolOf(), 'none', 'Change'],
    ['another colour without a tag', { colorHex: 'FFFFFF' }, spoolOf(), 'none', 'Change'],
    ['an empty slot', { empty: true }, spoolOf(), 'empty', 'Unmount'],
    ['an unknown tag that fits a spool without one', { tagUid: 'TAG-9' }, spoolOf(), 'link', 'Link tag'],
    ['an unknown tag on a tagged spool', { tagUid: 'TAG-9' }, tagged('TAG-1'), 'tag', 'Unmount & register'],
    [
      'an unknown tag with other material',
      { tagUid: 'TAG-9', materialType: 'PETG' },
      spoolOf(),
      'tag',
      'Unmount & register',
    ],
    [
      'the same tag with other material',
      { tagUid: 'TAG-1', materialType: 'PETG' },
      tagged('TAG-1'),
      'changed',
      'Check',
    ],
  ] as const)('is one step for %s', (_name, over, spool, how, text) => {
    expect(step(over, spool)).toMatchObject({ how, step: text });
  });

  it('is to register or mount what is read in a free slot', () => {
    expect(readingOf({ slot: free, tray: reads({ tagUid: 'TAG-9' }) }, [])).toMatchObject({
      how: 'tag',
      step: 'Register',
    });
    expect(readingOf({ slot: free, tray: reads({ tagUid: 'TAG-2' }) }, [other])).toMatchObject({
      own: other,
      step: 'Mount',
    });
    expect(readingOf({ slot: free, tray: reads({}) }, [])).toMatchObject({ how: 'none', step: 'Mount' });
  });

  it('never takes customer filament for one of our spools', () => {
    const customer = withSlot({ assignmentId: 'a', mountKind: 'customer' }).slots[0];
    expect(readingOf({ slot: customer, tray: reads({ tagUid: 'TAG-9' }) }, [other])).toBeNull();
  });

  it('is nothing again once somebody accepted the reading, until it changes', () => {
    const read = { tagUid: 'TAG-1', materialType: 'PETG' };
    const accepted = tagged('TAG-1', { acceptedReading: readingKey(reads(read)) });
    expect(step(read, accepted)).toBeNull();
    expect(step({ ...read, subBrand: 'PETG HF' }, accepted)).toMatchObject({ how: 'changed' });
  });

  it('puts the spools that fit first', () => {
    const spools = [
      spoolOf({ displayId: 'S-1', materialTypeName: 'PETG' }),
      spoolOf({ displayId: 'S-2', colorHex: '#ffffff' }),
      spoolOf({ displayId: 'S-10' }),
      spoolOf({ displayId: 'S-9' }),
      tagged('TAG-1', { displayId: 'S-11' }),
    ];
    expect(spools.map((spool) => fitOf(reads({}), spool))).toEqual([2, 1, 0, 0, 0]);
    const order = [...spools].sort(byFit(reads({ tagUid: 'TAG-1' }))).map((spool) => spool.displayId);
    expect(order).toEqual(['S-11', 'S-9', 'S-10', 'S-2', 'S-1']);
  });
});
