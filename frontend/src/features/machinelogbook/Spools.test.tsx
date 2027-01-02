import { http, HttpResponse } from 'msw';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CorrectSpoolStockRequest,
  CreateFilamentSpoolRequest,
  DetectedSpoolTag,
  FilamentSpool,
  MountSpoolRequest,
  RebookFilamentSpoolPrintsRequest,
  RetireFilamentSpoolRequest,
  UnregisteredFilamentSpool,
  VersionRequest,
} from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { renderRoute, testQueryClient } from '../../test/render';
import { server } from '../../test/server';
import { profile, wideScreen } from '../machines/testWorld';
import { FilamentSpoolDetailPage } from './FilamentSpoolDetailPage';
import { InventoryPage } from './InventoryPage';
import {
  detectedTag,
  invId,
  material,
  page,
  plaType,
  spool,
  transaction,
  unregisteredSpool,
} from './inventoryTestData';
import { ToastProvider } from './shared/toasts';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));

const READ = [PermissionId.inventoryread, PermissionId.machinesread];
const MANAGE = [
  ...READ,
  PermissionId.inventoryarticlesmanage,
  PermissionId.inventoryreceive,
  PermissionId.inventoryconsume,
  PermissionId.inventorycorrect,
  PermissionId.filament_spoolsmanage,
  PermissionId.printer_slotsassign,
  PermissionId.inventorydelete,
];

const blue = material();
const stored = spool({
  id: invId(21),
  displayId: 'S-PLA-BASIC-DARK BLUE-02',
  remainingQuantity: '60',
  mounted: false,
  mountedOn: null,
  identifiers: [],
  attention: [{ code: 'remainder_low', message: 'Almost empty · 60 g left' }],
  version: 2,
});
const mounted = spool();

function serve({
  spools = [mounted, stored],
  detected = [] as DetectedSpoolTag[],
  used = [] as UnregisteredFilamentSpool[],
}: { spools?: FilamentSpool[]; detected?: DetectedSpoolTag[]; used?: UnregisteredFilamentSpool[] } = {}) {
  server.use(
    http.get('*/api/v1/filament-spools/unregistered', () => HttpResponse.json({ items: used })),
    http.get('*/api/v1/filament-spools', () => HttpResponse.json(page(spools))),
    http.get('*/api/v1/materials', () => HttpResponse.json({ ...page([blue]), totalInventoryValue: '32.24' })),
    http.get('*/api/v1/materials/:id', () => HttpResponse.json(blue)),
    http.get('*/api/v1/machines', () => HttpResponse.json(page([]))),
    http.get('*/api/v1/machine-logbook/machine-activity', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/machines/:id/printer', () => HttpResponse.json({ code: 'not_found' }, { status: 404 })),
    http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [plaType] })),
    http.get('*/api/v1/printers/detected-spool-tags', () => HttpResponse.json({ items: detected })),
    http.get('*/api/v1/filament-spools/:id/transactions', () =>
      HttpResponse.json(
        page([
          transaction({
            id: invId(61),
            kind: 'machine_run_consumption',
            quantityDelta: '-37',
            spoolId: mounted.id,
            spoolDisplayId: mounted.displayId,
            machineJobDisplayId: 'J-2026-000412',
            totalPurchasePrice: null,
            supplier: null,
          }),
        ]),
      ),
    ),
    http.get('*/api/v1/inventory/suggestions', () =>
      HttpResponse.json({ variants: [], manufacturers: [], suppliers: [], storageLocations: [] }),
    ),
  );
}

const renderTab = () =>
  renderRoute(
    <ToastProvider>
      <InventoryPage />
    </ToastProvider>,
    '/workshop/inventory?tab=spools',
  );

afterEach(() => wideScreen(false));

const spoolRow = async (label: string) => {
  const table = await screen.findByRole('table', { name: 'Spools' });
  return (await within(table).findByText(label)).closest('tr') as HTMLElement;
};
const details = () => screen.findByRole('region', { name: 'Spool details' });

describe('Spools tab', () => {
  it('lists active spools under their material with what is left and where they are', async () => {
    auth.permissions = READ;
    wideScreen(true);
    serve();
    renderTab();
    const row = await spoolRow('S-PLA-BASIC-DARK BLUE-01');
    expect(screen.getByRole('heading', { name: 'PLA' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'PLA Basic · Dark Blue · Bambu Lab' })).toBeInTheDocument();
    expect(row).toHaveTextContent('612 g');
    expect(row).toHaveTextContent('61 %');
    expect(within(row).getAllByText('H2D').length).toBeGreaterThan(0);
    expect(await spoolRow('S-PLA-BASIC-DARK BLUE-02')).toHaveTextContent('Shelf B2');
    // Nothing is chosen: the panel says what needs somebody.
    const panel = await screen.findByRole('complementary', { name: 'Spool details' });
    expect(within(panel).getByRole('heading', { name: /^Almost empty/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register spool' })).not.toBeInTheDocument();
  });

  it('registers a spool a printer reads beside the list and mounts it there', async () => {
    auth.permissions = MANAGE;
    const tag = detectedTag();
    serve({
      detected: [tag, detectedTag({ tagUid: 'KNOWN', spool: { id: mounted.id, displayId: mounted.displayId } })],
    });
    let created: CreateFilamentSpoolRequest | undefined;
    let mountedBody: MountSpoolRequest | undefined;
    server.use(
      http.get(`*/api/v1/machines/${tag.machineId}/printer`, () =>
        HttpResponse.json({ ...profile, slots: [{ ...profile.slots[0], id: tag.slotId, name: 'Slot 2' }] }),
      ),
      http.post('*/api/v1/filament-spools', async ({ request }) => {
        created = (await request.json()) as CreateFilamentSpoolRequest;
        return HttpResponse.json(spool({ id: invId(25), displayId: 'S-PLA-BASIC-DARK BLUE-03', mounted: false }), {
          status: 201,
        });
      }),
      http.post('*/api/v1/printer-slots/:slotId/mount', async ({ request, params }) => {
        mountedBody = (await request.json()) as MountSpoolRequest;
        expect(params.slotId).toBe(tag.slotId);
        return HttpResponse.json({});
      }),
    );
    const user = userEvent.setup();
    renderTab();
    const block = await screen.findByRole('region', { name: 'Not registered yet' });
    expect(within(block).getAllByRole('listitem')).toHaveLength(1);
    expect(within(block).getByText('Fits the reported colour')).toBeInTheDocument();
    await user.click(within(block).getByRole('button'));

    const panel = await details();
    expect(
      await within(panel).findByRole('heading', { name: 'Is it PLA Basic · Dark Blue · Bambu Lab?' }),
    ).toBeInTheDocument();
    expect(within(panel).getByLabelText('Left on it now in g')).toHaveValue('680');
    expect(within(panel).getByText('It is mounted in H2D, Slot 2.')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Yes, register' }));
    await waitFor(() => expect(mountedBody).toEqual({ spoolId: invId(25) }));
    expect(created).toMatchObject({
      materialId: blue.id,
      initialNetWeightG: '680',
      stockMode: 'existing_stock',
      expectedInventoryVersion: blue.inventoryVersion,
      identifiers: [{ kind: 'nfc', value: 'A1C4D77E' }],
    });
    expect(created).not.toHaveProperty('totalPrice');
  });

  describe('spools that printed before anybody registered them', () => {
    const CONFIRM = [...MANAGE, PermissionId.machine_jobsread, PermissionId.machine_jobsedit];

    it('registers one that is no longer loaded, on top of what its prints used', async () => {
      auth.permissions = CONFIRM;
      serve({ used: [unregisteredSpool()] });
      let created: CreateFilamentSpoolRequest | undefined;
      server.use(
        http.post('*/api/v1/filament-spools', async ({ request }) => {
          created = (await request.json()) as CreateFilamentSpoolRequest;
          return HttpResponse.json(spool({ id: invId(27) }), { status: 201 });
        }),
      );
      const user = userEvent.setup();
      renderTab();
      const block = await screen.findByRole('region', { name: 'Not registered yet' });
      expect(within(block).getByText(/52.5 g are waiting to be booked/)).toBeInTheDocument();
      expect(within(block).getByText('Last in H2D')).toBeInTheDocument();
      await user.click(within(block).getByRole('button'));

      const panel = await details();
      expect(await within(panel).findByText('R-2026-000401')).toBeInTheDocument();
      expect(within(panel).getByText('used in 2 prints')).toBeInTheDocument();
      const weight = await within(panel).findByLabelText('Left on it now in g');
      expect(weight).toHaveValue('947');
      // The prints may have emptied the spool.
      await user.clear(weight);
      await user.type(weight, '0');
      await user.click(within(panel).getByRole('button', { name: 'Yes, register' }));
      await waitFor(() =>
        expect(created).toMatchObject({
          materialId: blue.id,
          initialNetWeightG: '0',
          identifiers: [{ kind: 'nfc', value: 'A1C4D77E' }],
        }),
      );
    });

    it('lists a spool that is still loaded once, with its slot', async () => {
      auth.permissions = CONFIRM;
      serve({ detected: [detectedTag()], used: [unregisteredSpool({ tagUid: 'a1c4d77e' })] });
      renderTab();
      const block = await screen.findByRole('region', { name: 'Not registered yet' });
      expect(await within(block).findByText('52.5 g')).toBeInTheDocument();
      expect(within(block).getAllByRole('listitem')).toHaveLength(1);
      expect(within(block).getByText(/^H2D/)).toBeInTheDocument();
    });

    it('marks one as a customer’s after asking, only for people who may edit jobs', async () => {
      auth.permissions = CONFIRM;
      serve({ used: [unregisteredSpool()] });
      const marked = vi.fn();
      server.use(
        http.post('*/api/v1/filament-spools/unregistered/:id/customer', ({ params }) => {
          marked(params.id);
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = userEvent.setup();
      const open = async () => {
        await user.click(within(await screen.findByRole('region', { name: 'Not registered yet' })).getByRole('button'));
        const panel = await details();
        await within(panel).findByLabelText('Left on it now in g');
        return panel;
      };
      const { unmount } = renderTab();
      let panel = await open();
      await user.click(within(panel).getByRole('button', { name: 'Not ours' }));
      expect(within(panel).getByRole('heading', { name: 'Does this spool belong to a customer?' })).toBeInTheDocument();
      expect(marked).not.toHaveBeenCalled();
      await user.click(within(panel).getByRole('button', { name: 'Not ours' }));
      await waitFor(() => expect(marked).toHaveBeenCalledWith(invId(71)));
      unmount();

      auth.permissions = CONFIRM.filter((permission) => permission !== PermissionId.machine_jobsedit);
      renderTab();
      panel = await open();
      expect(within(panel).queryByRole('button', { name: 'Not ours' })).not.toBeInTheDocument();
    });
  });

  it('registers a bought spool with its price when the article has no loose stock', async () => {
    auth.permissions = MANAGE;
    serve();
    server.use(
      http.get('*/api/v1/materials', () =>
        HttpResponse.json({
          ...page([{ ...blue, unassignedQuantity: '0', quantity: '612' }]),
          totalInventoryValue: '12',
        }),
      ),
    );
    let created: CreateFilamentSpoolRequest | undefined;
    server.use(
      http.post('*/api/v1/filament-spools', async ({ request }) => {
        created = (await request.json()) as CreateFilamentSpoolRequest;
        return HttpResponse.json(spool({ id: invId(26) }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Register spool' }));
    const panel = await details();
    await user.click(await within(panel).findByRole('combobox', { name: 'Article' }));
    await user.click(await screen.findByRole('option', { name: /PLA Basic.*A-0001/ }));
    expect(within(panel).queryByLabelText('Where it comes from')).not.toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Register' }));
    expect(await within(panel).findByText('Enter what it cost, 0 if free.')).toBeInTheDocument();
    await user.type(within(panel).getByLabelText('Paid in €'), '19.99');
    await user.click(within(panel).getByRole('button', { name: 'Register' }));
    await waitFor(() =>
      expect(created).toMatchObject({
        materialId: blue.id,
        stockMode: 'new_acquisition',
        totalPrice: '19.99',
        initialNetWeightG: '1000',
      }),
    );
  });

  it('shows a spool in the panel and retires it from there', async () => {
    auth.permissions = MANAGE;
    serve();
    let retired: RetireFilamentSpoolRequest | undefined;
    server.use(
      http.post('*/api/v1/filament-spools/:id/retire', async ({ request }) => {
        retired = (await request.json()) as RetireFilamentSpoolRequest;
        return HttpResponse.json(stored);
      }),
    );
    const user = userEvent.setup();
    renderTab();
    await user.click(within(await spoolRow('S-PLA-BASIC-DARK BLUE-01')).getByRole('button', { name: /^PLA Basic/ }));
    const panel = await details();
    expect(within(panel).getByText('61 % left')).toBeInTheDocument();
    expect(within(panel).getByText('388 g of 1,000 g used')).toBeInTheDocument();
    expect(await within(panel).findByText(/J-2026-000412/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Used up' }));
    expect(within(panel).getByText(/Still 612 g on record/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('radio', { name: 'The rest was thrown away' }));
    await user.click(within(panel).getByRole('button', { name: 'Retire spool' }));
    await waitFor(() => expect(retired).toEqual({ expectedVersion: mounted.version, outcome: 'discarded' }));
  });

  it('books prints on another spool, as far as there is enough on it', async () => {
    auth.permissions = [...MANAGE, PermissionId.machine_jobsedit];
    serve();
    let sent: RebookFilamentSpoolPrintsRequest | undefined;
    const print = (n: number, quantityG: string) => ({
      runId: invId(80 + n),
      runDisplayId: `R-2026-00050${n}`,
      machineJobId: null,
      machineJobDisplayId: null,
      fileName: null,
      printedAt: '2026-11-01T09:00:00Z',
      quantityG,
    });
    server.use(
      http.get(`*/api/v1/filament-spools/${mounted.id}/prints`, () =>
        HttpResponse.json({ items: [print(1, '37'), print(2, '45')] }),
      ),
      http.post(`*/api/v1/filament-spools/${mounted.id}/prints/rebook`, async ({ request }) => {
        sent = (await request.json()) as RebookFilamentSpoolPrintsRequest;
        return HttpResponse.json(mounted);
      }),
    );
    const user = userEvent.setup();
    renderTab();
    await user.click(within(await spoolRow('S-PLA-BASIC-DARK BLUE-01')).getByRole('button', { name: /^PLA Basic/ }));
    const panel = await details();
    await user.click(await within(panel).findByRole('button', { name: 'Rebook prints' }));
    await user.click(await within(panel).findByRole('checkbox', { name: /R-2026-000501/ }));
    await user.click(within(panel).getByRole('checkbox', { name: /R-2026-000502/ }));
    await user.click(within(panel).getByRole('combobox', { name: 'Book them on' }));
    await user.click(await screen.findByRole('option', { name: /DARK BLUE-02/ }));
    // Both prints used 82 g, the other spool has 60 g.
    expect(within(panel).getByText('Only 60 g are on record there. Weigh it first.')).toBeInTheDocument();
    await user.click(within(panel).getByRole('checkbox', { name: /R-2026-000502/ }));
    await user.click(within(panel).getByRole('button', { name: 'Rebook 37 g' }));
    await waitFor(() => expect(sent).toEqual({ runIds: [invId(81)], targetSpoolId: stored.id }));
  });
});

function renderPageAt(spoolId: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/workshop/inventory/spools/:spoolId',
        element: (
          <ToastProvider>
            <FilamentSpoolDetailPage />
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [`/workshop/inventory/spools/${spoolId}`] },
  );
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const renderPage = (target: FilamentSpool) => {
  server.use(http.get(`*/api/v1/filament-spools/${target.id}`, () => HttpResponse.json(target)));
  return renderPageAt(target.id);
};

describe('Spool page', () => {
  it('weighs the spool and books the difference as an inventory count', async () => {
    auth.permissions = MANAGE;
    serve();
    let correction: CorrectSpoolStockRequest | undefined;
    server.use(
      http.post('*/api/v1/filament-spools/:id/corrections', async ({ request }) => {
        correction = (await request.json()) as CorrectSpoolStockRequest;
        return HttpResponse.json({});
      }),
    );
    const user = userEvent.setup();
    renderPage(mounted);
    expect(await screen.findByRole('heading', { name: 'S-PLA-BASIC-DARK BLUE-01' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weigh' }));
    const dialog = await screen.findByRole('dialog', { name: /^S-PLA-BASIC-DARK BLUE-01/ });
    expect(within(dialog).getByLabelText('Empty spool in g')).toHaveValue('250');
    await user.type(within(dialog).getByLabelText('On the scale in g'), '800');
    expect(within(dialog).getByText('−62 g')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save weight' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: 'Save weight' }));
    await waitFor(() =>
      expect(correction).toMatchObject({
        physicalQuantity: '550',
        reason: 'inventory_count',
        expectedInventoryVersion: blue.inventoryVersion,
        expectedSpoolVersion: mounted.version,
      }),
    );
  });

  it('suggests weighing or retiring a spool that ran out during a print, by permission', async () => {
    const ranOut = spool({
      id: invId(31),
      mounted: false,
      mountedOn: null,
      attention: [{ code: 'ran_out_during_run', message: 'Ran out during RN-2026-000007 · Core still holds 12 g' }],
    });
    auth.permissions = MANAGE;
    serve();
    const user = userEvent.setup();
    const view = renderPage(ranOut);
    const notice = await screen.findByText(/Core still holds 12 g/);
    const banner = notice.closest('[role="status"]') as HTMLElement;
    expect(within(banner).getByRole('button', { name: 'Weigh' })).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Retire' }));
    expect(await screen.findByRole('button', { name: 'Retire spool' })).toBeInTheDocument();
    view.unmount();

    auth.permissions = READ;
    renderPage(ranOut);
    const readOnly = (await screen.findByText(/Core still holds 12 g/)).closest('[role="status"]') as HTMLElement;
    expect(within(readOnly).queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers Restore and Delete permanently for a retired spool', async () => {
    auth.permissions = MANAGE;
    serve();
    let restored: VersionRequest | undefined;
    server.use(
      http.post('*/api/v1/inventory/recycle-bin/spools/:id/restore', async ({ request }) => {
        restored = (await request.json()) as VersionRequest;
        return HttpResponse.json(mounted);
      }),
    );
    const retired = spool({
      lifecycle: 'archived',
      mounted: false,
      mountedOn: null,
      archivedAt: '2026-10-28T12:00:00Z',
      retiredOutcome: 'discarded',
      retiredQuantity: '40',
      retiredByName: 'Lena Hofer',
      remainingQuantity: '0',
      version: 9,
    });
    const user = userEvent.setup();
    renderPage(retired);
    expect(await screen.findByText(/40 g thrown away/, { selector: 'div' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Weigh' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('img', { name: 'More spool actions' }));
    expect(await screen.findByText('Delete permanently')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    const dialog = await screen.findByRole('dialog', { name: /Restore S-PLA-BASIC-DARK BLUE-01/ });
    expect(within(dialog).getByText('The 40 g written off come back as stock.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(restored).toEqual({ expectedVersion: 9 }));
  });

  it('gives readers no actions and explains a spool that no longer exists', async () => {
    auth.permissions = READ;
    serve();
    server.use(
      http.get(`*/api/v1/filament-spools/${invId(99)}`, () =>
        HttpResponse.json({ code: 'not_found', message: 'Not found.' }, { status: 404 }),
      ),
    );
    renderPageAt(invId(99));
    expect(await screen.findByText('This spool does not exist')).toBeInTheDocument();
  });
});
