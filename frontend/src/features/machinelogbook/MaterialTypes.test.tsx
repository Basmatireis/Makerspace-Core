import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Material, MaterialType } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { server } from '../../test/server';
import { testQueryClient } from '../../test/render';
import { InventoryPage } from './InventoryPage';
import { MaterialFormModal } from './dialogs/MaterialFormModal';
import { laserProcessId, printerProcessId, processes } from './printerTestData';
import { machineLogbookPaths } from './shared/paths';
import { ToastProvider } from './shared/toasts';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));

const now = '2026-09-15T11:26:00Z';
const type = (overrides: Partial<MaterialType>): MaterialType => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f001',
  name: 'PLA',
  code: 'PLAX',
  kind: 'filament',
  machineUse: true,
  unit: 'g',
  dimension: 'mass',
  processIds: [printerProcessId],
  active: true,
  materialCount: 3,
  pricingRuleCount: 2,
  variants: [],
  version: 2,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const pla = type({});
const plywood = type({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f002',
  name: 'Plywood',
  code: 'PLYWOOD',
  kind: 'consumable',
  unit: 'm2',
  dimension: 'area',
  processIds: [laserProcessId],
  materialCount: 0,
  pricingRuleCount: 0,
  version: 1,
});
const retired = type({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f003',
  name: 'ABS',
  code: 'ABSX',
  active: false,
  materialCount: 0,
  pricingRuleCount: 0,
});
const fasteners = type({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f004',
  name: 'Fasteners',
  code: 'FASTENERS',
  kind: 'part',
  machineUse: false,
  unit: 'piece',
  dimension: 'count',
  processIds: [],
  materialCount: 2,
  pricingRuleCount: 0,
  version: 1,
});

function renderWithProviders(node: ReactNode, path: string) {
  const router = createMemoryRouter([{ path: '*', element: node }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={testQueryClient()}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

function serveTypes(items: MaterialType[] = [pla, plywood, retired, fasteners]) {
  server.use(
    http.get('*/api/v1/material-types', () => HttpResponse.json({ items })),
    http.get('*/api/v1/processes', () => HttpResponse.json({ items: processes })),
    http.get('*/api/v1/materials', () =>
      HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalInventoryValue: '0' }),
    ),
    http.get('*/api/v1/inventory/suggestions', () =>
      HttpResponse.json({ variants: [], manufacturers: [], suppliers: [], storageLocations: [] }),
    ),
  );
}

async function openTypes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Categories' }));
  return screen.findByRole('table', { name: 'Types and categories' });
}

/** Chooses a type and opens its dialog from the menu of the panel. */
async function editType(user: ReturnType<typeof userEvent.setup>, table: HTMLElement, name: string, action = 'Edit') {
  await user.click(await within(table).findByRole('button', { name }));
  const panel = await screen.findByRole('region', { name: 'Category details' });
  await user.click(within(panel).getByLabelText('More actions', { selector: 'button' }));
  await user.click(await screen.findByText(action, { selector: '.cds--overflow-menu-options__option-content' }));
}

async function newType(user: ReturnType<typeof userEvent.setup>, kindLabel: string) {
  await user.click(await screen.findByRole('button', { name: 'New type or category' }));
  const choice = await screen.findByRole('dialog', { name: 'New type or category' });
  await user.click(within(choice).getByRole('radio', { name: kindLabel }));
  await user.click(within(choice).getByRole('button', { name: 'Continue' }));
}

describe('Types and categories', () => {
  it('lists filament and consumable types and part categories in one table', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.machinesread];
    serveTypes();
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    expect(await within(table).findByText('PLA')).toBeInTheDocument();
    expect(within(table).getByText('ABS')).toBeInTheDocument();
    expect(within(table).getByText('Plywood')).toBeInTheDocument();
    expect(within(table).getByText('Fasteners')).toBeInTheDocument();
    // Under a heading per kind, with the machines they are for.
    expect(within(table).getByRole('heading', { name: 'Filament' })).toBeInTheDocument();
    expect(within(table).getByRole('heading', { name: 'Consumable' })).toBeInTheDocument();
    const plaRow = within(table).getByRole('button', { name: 'PLA' }).closest('tr') as HTMLElement;
    expect(await within(plaRow).findByText('3D printer')).toBeInTheDocument();
    // Readers can look, but not add or change.
    expect(screen.queryByRole('button', { name: 'New type or category' })).not.toBeInTheDocument();
    await user.click(within(plaRow).getByRole('button', { name: 'PLA' }));
    const panel = await screen.findByRole('region', { name: 'Category details' });
    expect(within(panel).getByRole('heading', { name: 'PLA' })).toBeInTheDocument();
    expect(within(panel).queryByLabelText('More actions')).not.toBeInTheDocument();
  });

  it('searches the kind, unit and process names the columns show', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.machinesread];
    serveTypes();
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    expect(await within(table).findByText('PLA')).toBeInTheDocument();
    await within(table).findAllByText('Laser');
    await user.type(screen.getByLabelText('Search types and categories', { selector: 'input' }), 'laser');
    await waitFor(() => expect(within(table).queryByText('PLA')).not.toBeInTheDocument());
    expect(within(table).getByText('Plywood')).toBeInTheDocument();
  });

  it('narrows the types by their status and offers no Process filter', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.machinesread];
    serveTypes();
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await within(table).findByText('PLA');
    await within(table).findAllByText('Laser');
    await user.click(screen.getByLabelText('Filters', { selector: 'button' }));
    expect(screen.queryByRole('checkbox', { name: 'Laser' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Inactive' }));
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(screen.queryByText('PLA')).not.toBeInTheDocument());
    expect(screen.getByRole('group', { name: 'Applied filters' })).toHaveTextContent('Inactive');
  });

  it('creates a filament type in grams without asking for processes', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
      PermissionId.machinesread,
    ];
    serveTypes();
    let submitted: unknown;
    server.use(
      http.post('*/api/v1/material-types', async ({ request }) => {
        submitted = await request.json();
        return HttpResponse.json(
          type({ ...(submitted as object), id: pla.id, materialCount: 0, pricingRuleCount: 0, version: 1 }),
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    await newType(user, 'Filament material type');
    const dialog = await screen.findByRole('dialog', { name: 'Add material type' });
    expect(within(dialog).getByLabelText('Unit')).toBeDisabled();
    expect(within(dialog).queryByText('Used for processes')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add material type' }));
    expect(await within(dialog).findByText('Enter a name.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), 'PETG-CF');
    await user.click(within(dialog).getByRole('button', { name: 'Add material type' }));
    await waitFor(() => expect(submitted).toEqual({ name: 'PETG-CF', kind: 'filament', machineUse: true, unit: 'g' }));
    expect(await screen.findByText('Material type added')).toBeInTheDocument();
  });

  it('creates a consumable type with its processes and a part category without any', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
      PermissionId.machinesread,
    ];
    serveTypes();
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/v1/material-types', async ({ request }) => {
        const body = (await request.json()) as object;
        bodies.push(body);
        return HttpResponse.json(type({ ...body, id: pla.id, materialCount: 0, pricingRuleCount: 0, version: 1 }), {
          status: 201,
        });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    await newType(user, 'Consumable material type');
    let dialog = await screen.findByRole('dialog', { name: 'Add material type' });
    await user.type(within(dialog).getByLabelText('Name'), 'Vinyl foil');
    await user.selectOptions(within(dialog).getByLabelText('Unit'), 'm2');
    // At least one process is required.
    await user.click(await within(dialog).findByRole('button', { name: 'Add material type' }));
    expect(await within(dialog).findByText('Choose at least one process.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /Used for processes/ }));
    await user.click(await within(dialog).findByText('Laser'));
    await user.click(within(dialog).getByRole('button', { name: 'Add material type' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      name: 'Vinyl foil',
      kind: 'consumable',
      machineUse: true,
      unit: 'm2',
      processIds: [laserProcessId],
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add material type' })).not.toBeInTheDocument());

    await newType(user, 'Part category');
    dialog = await screen.findByRole('dialog', { name: 'Add category' });
    expect(within(dialog).queryByText('Used for processes')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), 'Bike');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ name: 'Bike', kind: 'part', machineUse: false, unit: 'piece' });
  });

  it('opens the edit dialog from the panel and saves code and machine use', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/material-types/${fasteners.id}`, async ({ request }) => {
        submitted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(fasteners);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'Fasteners');
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    expect(within(dialog).getByLabelText('Kind')).toBeDisabled();
    const code = within(dialog).getByLabelText('Code (optional)');
    await user.clear(code);
    await user.type(code, 'fix');
    await user.click(within(dialog).getByRole('switch', { name: 'Machine use' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(submitted).toMatchObject({ name: 'Fasteners', code: 'FIX', machineUse: true }));
    expect(submitted).not.toHaveProperty('kind');
  });

  it('locks the unit of a used type and explains a refused delete', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    server.use(
      http.delete(`*/api/v1/material-types/${pla.id}`, () =>
        HttpResponse.json({ code: 'material_type_in_use', message: 'in use' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'PLA');
    const dialog = await screen.findByRole('dialog', { name: 'Edit material type' });
    expect(within(dialog).getByLabelText('Unit')).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await screen.findByText('Delete this material type?');
    await user.click(await screen.findByRole('button', { name: 'Delete material type' }));
    expect(await screen.findByText('In use')).toBeInTheDocument();
  });
  it('offers only units of the same kind for a used type and no units across kinds', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    const usedPlywood = { ...plywood, materialCount: 2 };
    serveTypes([pla, usedPlywood, retired, fasteners]);
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'Plywood');
    const dialog = await screen.findByRole('dialog', { name: 'Edit material type' });
    const select = within(dialog).getByLabelText('Unit');
    expect(select).toBeEnabled();
    const options = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['Square centimetres (cm²)', 'Square metres (m²)']);
  });

  it('offers every unit grouped by kind for an unused type', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'Plywood');
    const dialog = await screen.findByRole('dialog', { name: 'Edit material type' });
    const options = within(within(dialog).getByLabelText('Unit')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Grams (g)',
      'Kilograms (kg)',
      'Millimetres (mm)',
      'Centimetres (cm)',
      'Metres (m)',
      'Square centimetres (cm²)',
      'Square metres (m²)',
      'Millilitres (ml)',
      'Litres (l)',
      'Pieces',
    ]);
  });
});

describe('Order of the types', () => {
  it('keeps the order staff set and saves a new one with every type', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.inventoryarticlesmanage];
    serveTypes();
    let sent: unknown;
    server.use(
      http.put('*/api/v1/material-types/order', async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await within(table).findByText('PLA');
    const names = within(table)
      .getAllByRole('button', { name: /^(PLA|Plywood|ABS|Fasteners)$/ })
      .map((button) => button.textContent);
    expect(names).toEqual(['PLA', 'ABS', 'Plywood', 'Fasteners']);
    await user.click(screen.getByRole('button', { name: 'Change order' }));
    const dialog = await screen.findByRole('dialog', { name: 'Order of types and categories' });
    await user.click(within(dialog).getByLabelText('Move Fasteners up', { selector: 'button' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(sent).toEqual({ materialTypeIds: [pla.id, plywood.id, fasteners.id, retired.id] }));
  });
});

describe('Deleting a type', () => {
  const user0 = () => userEvent.setup();

  async function openDelete(row: string, heading: string, name: string) {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes([
      {
        ...pla,
        materialCount: 0,
        variants: [{ id: 'v1', materialTypeId: pla.id, name: 'Matte', materialCount: 0, pricingRuleCount: 1 }],
      },
      fasteners,
    ]);
    const user = user0();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, row);
    const dialog = await screen.findByRole('dialog', { name: heading });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    return { user, name };
  }

  it('deletes a type that has pricing rules but no articles and names what goes with it', async () => {
    let deleted = false;
    server.use(
      http.delete(`*/api/v1/material-types/${pla.id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = await openDelete('PLA', 'Edit material type', 'PLA');
    await screen.findByText('Delete this material type?');
    expect(screen.getByText('Its 2 price rules and 1 variant are deleted with it.')).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Delete material type' });
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(deleted).toBe(true));
  });

  it('keeps refusing a type that still has articles', async () => {
    server.use(
      http.delete(`*/api/v1/material-types/${fasteners.id}`, () =>
        HttpResponse.json({ code: 'material_type_in_use', message: 'in use' }, { status: 409 }),
      ),
    );
    const { user } = await openDelete('Fasteners', 'Edit category', 'Fasteners');
    await screen.findByText('Delete this category?');
    expect(screen.queryByText(/deleted with it/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete category' }));
    expect(await screen.findByText('In use')).toBeInTheDocument();
    expect(screen.getByText(/Articles use it/)).toBeInTheDocument();
  });
});

describe('Variants of a type', () => {
  const variantOf = (n: number, name: string, materialCount = 0, pricingRuleCount = 0) => ({
    id: `0192f6f8-743e-7c77-a349-cd07c3e8f9${String(n).padStart(2, '0')}`,
    materialTypeId: pla.id,
    name,
    materialCount,
    pricingRuleCount,
  });
  const basic = variantOf(1, 'Basic', 3, 1);
  const matte = variantOf(2, 'Matte');
  const group = (rules: object[]) => ({
    id: '0192f6f8-743e-7c77-a349-cd07c3e8fa01',
    name: 'Partner',
    description: null,
    active: true,
    isDefault: false,
    rules,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  const rule = (overrides: object) => ({
    id: '0192f6f8-743e-7c77-a349-cd07c3e8fb01',
    pricingGroupId: '0192f6f8-743e-7c77-a349-cd07c3e8fa01',
    kind: 'material',
    materialTypeId: pla.id,
    materialTypeVariantId: null,
    rate: '0.040000',
    active: true,
    version: 1,
    ...overrides,
  });

  async function openPla(user: ReturnType<typeof userEvent.setup>) {
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'PLA');
    return screen.findByRole('dialog', { name: 'Edit material type' });
  }

  it('lists variants in the table, adds and renames them, and blocks deleting a used one', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    let variants = [basic, matte];
    serveTypes();
    server.use(http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [{ ...pla, variants }] })));
    const bodies: { method: string; url: string; body: unknown }[] = [];
    server.use(
      http.post(`*/api/v1/material-types/${pla.id}/variants`, async ({ request }) => {
        const body = (await request.json()) as { name: string };
        bodies.push({ method: 'POST', url: request.url, body });
        const created = variantOf(3, body.name);
        variants = [...variants, created];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch(`*/api/v1/material-types/${pla.id}/variants/${matte.id}`, async ({ request }) => {
        const body = (await request.json()) as { name: string };
        bodies.push({ method: 'PATCH', url: request.url, body });
        variants = variants.map((item) => (item.id === matte.id ? { ...item, name: body.name } : item));
        return HttpResponse.json({ ...matte, name: body.name });
      }),
    );
    const user = userEvent.setup();
    const table = await (async () => {
      renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
      return openTypes(user);
    })();
    const plaRow = (await within(table).findByRole('button', { name: 'PLA' })).closest('tr') as HTMLElement;
    expect(await within(plaRow).findByText('Basic, Matte')).toBeInTheDocument();
    await editType(user, table, 'PLA');
    const dialog = await screen.findByRole('dialog', { name: 'Edit material type' });
    expect(within(dialog).getByText(/only saves the type itself/)).toBeInTheDocument();
    expect(within(dialog).getByText('Used by 3 articles and 1 price rule.')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText('Basic is in use and cannot be deleted', { selector: 'button' }),
    ).toBeDisabled();
    expect(within(dialog).getByLabelText('Delete Matte', { selector: 'button' })).toBeEnabled();

    await user.type(within(dialog).getByLabelText('New variant'), 'Silk');
    await user.click(within(dialog).getByRole('button', { name: 'Add variant' }));
    await waitFor(() =>
      expect(bodies).toContainEqual(expect.objectContaining({ method: 'POST', body: { name: 'Silk' } })),
    );
    expect(await within(dialog).findByLabelText('Name of variant Silk')).toBeInTheDocument();

    const field = within(dialog).getByLabelText('Name of variant Matte');
    await user.clear(field);
    await user.type(field, 'Satin');
    await user.click(within(dialog).getByLabelText('Save name of Matte', { selector: 'button' }));
    await waitFor(() =>
      expect(bodies).toContainEqual(expect.objectContaining({ method: 'PATCH', body: { name: 'Satin' } })),
    );
  });

  it('makes a variant a type of its own', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.inventoryarticlesmanage];
    serveTypes();
    let sent: unknown;
    server.use(
      http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [{ ...pla, variants: [basic, matte] }] })),
      http.post(`*/api/v1/material-types/${pla.id}/variants/${matte.id}/split`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(type({ name: 'PLA Matte' }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'PLA');
    const dialog = await screen.findByRole('dialog', { name: /^Edit/ });
    await user.click(within(dialog).getByLabelText('Make Matte a type of its own', { selector: 'button' }));
    const name = within(dialog).getByLabelText('Name of the new type for Matte');
    expect(name).toHaveValue('Matte');
    await user.clear(name);
    await user.type(name, 'PLA Matte');
    await user.click(within(dialog).getByRole('button', { name: 'Create type' }));
    await waitFor(() => expect(sent).toEqual({ name: 'PLA Matte' }));
  });

  it('deletes an unused variant at once', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    server.use(
      http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [{ ...pla, variants: [basic, matte] }] })),
    );
    let deleted = false;
    server.use(
      http.delete(`*/api/v1/material-types/${pla.id}/variants/${matte.id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const dialog = await openPla(user);
    await user.click(await within(dialog).findByLabelText('Delete Matte', { selector: 'button' }));
    await waitFor(() => expect(deleted).toBe(true));
  });

  const normal = { name: 'Members', isDefault: true };
  const partnerId = '0192f6f8-743e-7c77-a349-cd07c3e8fa02';
  const servePrices = (rules: object[], partnerRules: object[] = []) =>
    server.use(
      http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [{ ...pla, variants: [basic, matte] }] })),
      http.get('*/api/v1/pricing-groups', () =>
        HttpResponse.json({
          items: [
            { ...group(partnerRules), id: partnerId },
            { ...group(rules), ...normal },
          ],
        }),
      ),
    );
  async function openPrices(user: ReturnType<typeof userEvent.setup>, name = 'PLA') {
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await user.click(await within(table).findByRole('button', { name }));
    return screen.findByRole('region', { name: 'Category details' });
  }

  it('shows the shared price, sets one for a variant and takes it away again', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread, PermissionId.pricingmanage];
    serveTypes();
    const ownId = '0192f6f8-743e-7c77-a349-cd07c3e8fb02';
    servePrices(
      [rule({}), rule({ id: ownId, materialTypeVariantId: basic.id, rate: '0.050000', version: 4 })],
      [rule({ id: '0192f6f8-743e-7c77-a349-cd07c3e8fb03', pricingGroupId: partnerId, rate: '0.080000' })],
    );
    let created: unknown;
    let deleted: unknown;
    server.use(
      http.post('*/api/v1/pricing-groups/:groupId/rules', async ({ request, params }) => {
        created = { group: params.groupId, ...((await request.json()) as object) };
        return HttpResponse.json(rule({ materialTypeVariantId: matte.id }), { status: 201 });
      }),
      http.delete(`*/api/v1/pricing-rules/${ownId}`, async ({ request }) => {
        deleted = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const panel = await openPrices(user);
    expect(await within(panel).findByRole('button', { name: 'Normal price: €0.04 / g. Change' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Partner: €0.08 / g. Change' })).toBeInTheDocument();
    const variants = within(panel).getByRole('list', { name: 'Variants' });
    expect(within(variants).getByRole('button', { name: /^Basic/ })).toHaveTextContent('€0.05');
    expect(within(variants).getByRole('button', { name: /^Matte/ })).toHaveTextContent('same price');

    await user.click(within(variants).getByRole('button', { name: /^Matte/ }));
    await user.click(within(panel).getByRole('button', { name: 'Normal price: €0.04 / g. Change' }));
    await user.type(within(panel).getByLabelText('Normal price', { selector: 'input' }), '0,06{Enter}');
    await waitFor(() =>
      expect(created).toEqual({
        group: rule({}).pricingGroupId,
        kind: 'material',
        materialTypeId: pla.id,
        materialTypeVariantId: matte.id,
        rate: '0.06',
      }),
    );

    await user.click(within(variants).getByRole('button', { name: /^Basic/ }));
    await user.click(within(panel).getByRole('button', { name: 'Normal price: €0.05 / g. Change' }));
    await user.clear(within(panel).getByLabelText('Normal price', { selector: 'input' }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(deleted).toEqual({ expectedVersion: 4 }));
  });

  it('lets a part category have a price for all its articles', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread, PermissionId.pricingmanage];
    serveTypes();
    let created: unknown;
    server.use(
      http.get('*/api/v1/pricing-groups', () => HttpResponse.json({ items: [{ ...group([]), ...normal }] })),
      http.post('*/api/v1/pricing-groups/:groupId/rules', async ({ request }) => {
        created = await request.json();
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const panel = await openPrices(user, 'Fasteners');
    await user.click(await within(panel).findByRole('button', { name: 'Normal price: Set price. Change' }));
    await user.type(within(panel).getByLabelText('Normal price', { selector: 'input' }), '5{Enter}');
    await waitFor(() => expect(created).toEqual({ kind: 'material', materialTypeId: fasteners.id, rate: '5' }));
  });

  it('keeps the prices read-only without pricing.manage and hides them without pricing.read', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread];
    serveTypes();
    servePrices([rule({})]);
    const user = userEvent.setup();
    const panel = await openPrices(user);
    expect(await within(panel).findByText('Normal price')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /^Normal price/ })).not.toBeInTheDocument();
  });

  it('says that prices need a permission', async () => {
    auth.permissions = [PermissionId.inventoryread];
    serveTypes();
    const user = userEvent.setup();
    const panel = await openPrices(user);
    expect(within(panel).getByText('You need permission to see price groups.')).toBeInTheDocument();
    expect(within(panel).queryByText('Normal price')).not.toBeInTheDocument();
  });

  it('shows no variants for part categories', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    await editType(user, table, 'Fasteners');
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    expect(within(dialog).queryByText('Variants')).not.toBeInTheDocument();
  });
});

describe('Article form', () => {
  const material = {
    id: '0192f6f8-743e-7c77-a349-cd07c3e8f100',
    displayId: 'A-0100',
    name: 'PLA Red',
    kind: 'filament',
    materialTypeCode: 'PLA',
    machineUse: true,
    prices: [],
    attention: [],
    materialTypeId: pla.id,
    materialTypeName: 'PLA',
    colorName: 'Red',
    colorHex: '#C62828',
    unit: 'g',
    dimension: 'mass',
    active: true,
    lowStockThreshold: null,
    quantity: '0',
    assignedQuantity: '0',
    unassignedQuantity: '0',
    filamentDiameterMm: '1.75',
    averageUnitCost: '0',
    lastPurchase: null,
    inventoryValue: '0',
    stockState: 'empty',
    inventoryVersion: 1,
    recentConsumption: '0',
    version: 4,
    createdAt: now,
    updatedAt: now,
  } as Material;

  it('validates the colour code, previews it and follows the generated name', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/materials/${material.id}`, async ({ request }) => {
        submitted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(material);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<MaterialFormModal open onClose={() => undefined} material={material} />, '/');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Choose colour code')).toHaveValue('#c62828');
    // "PLA · Red" is not the stored name "PLA Red", so the stored name stays as typed.
    expect(within(dialog).getByLabelText('Name (optional)')).toHaveValue('PLA Red');
    const hex = within(dialog).getByLabelText('Colour code (optional)');
    await user.clear(hex);
    await user.type(hex, 'red');
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    expect(await within(dialog).findByText('Use the form #RRGGBB, for example #C62828.')).toBeInTheDocument();
    expect(submitted).toBeUndefined();
    await user.clear(hex);
    await user.type(hex, '#1a1a1a');
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    await waitFor(() =>
      expect(submitted).toMatchObject({
        materialTypeId: pla.id,
        name: 'PLA Red',
        colorName: 'Red',
        colorHex: '#1A1A1A',
        filamentDiameterMm: '1.75',
        expectedVersion: 4,
      }),
    );
  });

  it('leaves the name out when it is the generated one and takes the reported colour with one click', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    const generated = { ...material, name: 'PLA · Red', variant: null } as Material;
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/materials/${material.id}`, async ({ request }) => {
        submitted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(generated);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <MaterialFormModal open onClose={() => undefined} material={generated} reportedColorHex="1a1a1a" />,
      '/',
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Name (optional)')).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Use reported color (#1A1A1A)' }));
    expect(within(dialog).getByLabelText('Colour code (optional)')).toHaveValue('#1A1A1A');
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    await waitFor(() => expect(submitted).toBeDefined());
    expect(submitted).not.toHaveProperty('name');
  });

  it('limits the unit to the type dimension, warns about the conversion and sends the new unit', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    const tape = type({
      id: '0192f6f8-743e-7c77-a349-cd07c3e8f010',
      name: 'Tape',
      code: 'TAPE',
      kind: 'consumable',
      unit: 'm',
      dimension: 'length',
      processIds: [],
    });
    serveTypes([pla, tape]);
    const tapeRoll = {
      ...material,
      kind: 'consumable',
      materialTypeId: tape.id,
      materialTypeName: 'Tape',
      unit: 'm',
      dimension: 'length',
      colorName: null,
      colorHex: null,
      filamentDiameterMm: null,
      name: 'Tape roll',
      quantity: '5',
    } as Material;
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/materials/${material.id}`, async ({ request }) => {
        submitted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(tapeRoll);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<MaterialFormModal open onClose={() => undefined} material={tapeRoll} />, '/');
    const dialog = await screen.findByRole('dialog');
    const select = await within(dialog).findByLabelText('Unit');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Millimetres (mm)', 'Centimetres (cm)', 'Metres (m)']);
    expect(within(dialog).queryByText('Quantities are converted')).not.toBeInTheDocument();
    await user.selectOptions(select, 'cm');
    expect(await within(dialog).findByText('Quantities are converted')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    await waitFor(() => expect(submitted).toMatchObject({ unit: 'cm', countLabel: null }));
  });

  it('shows the count label only for pieces and sends it', async () => {
    auth.permissions = [
      PermissionId.inventoryread,
      PermissionId.inventoryarticlesmanage,
      PermissionId.inventoryreceive,
      PermissionId.inventoryconsume,
      PermissionId.inventorycorrect,
    ];
    serveTypes();
    const bolts = {
      ...material,
      kind: 'part',
      materialTypeId: fasteners.id,
      materialTypeName: 'Fasteners',
      unit: 'piece',
      dimension: 'count',
      colorName: null,
      colorHex: null,
      filamentDiameterMm: null,
      name: 'M3 bolt',
    } as Material;
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/materials/${material.id}`, async ({ request }) => {
        submitted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(bolts);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<MaterialFormModal open onClose={() => undefined} material={bolts} />, '/');
    const dialog = await screen.findByRole('dialog');
    await user.type(await within(dialog).findByLabelText('Count label (optional)'), 'pair');
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    await waitFor(() => expect(submitted).toMatchObject({ unit: 'piece', countLabel: 'pair' }));
  });
});

describe('Material on the website', () => {
  const matte = { id: '0192f6f8-743e-7c77-a349-cd07c3e8f201', name: 'Matte', usedCount: 0, version: 1 };
  const setup = (permissions: PermissionId[]) => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.inventoryarticlesmanage, ...permissions];
    serveTypes();
    const calls: [string, unknown][] = [];
    const record =
      (name: string, status = 200) =>
      async ({ request }: { request: Request }) => {
        calls.push([name, await request.json()]);
        return HttpResponse.json(status === 200 ? {} : { code: 'conflict' }, { status });
      };
    server.use(
      http.get('*/api/v1/website/material', () =>
        HttpResponse.json({
          groups: [
            { slug: 'filament', name: { de: 'Filament', en: null } },
            { slug: 'folie', name: { de: 'Folien', en: 'Vinyl' } },
          ],
          types: [
            {
              id: pla.id,
              name: 'PLA',
              group: 'filament',
              publicName: null,
              variants: [{ id: matte.id, name: 'Matte', publicName: null }],
            },
            { id: plywood.id, name: 'Plywood', group: null, publicName: null, variants: [] },
          ],
          colors: [{ color: 'red', publicName: { de: 'Rot', en: null } }],
          articles: [],
        }),
      ),
      http.put('*/api/v1/website/material/types/:id', record('website type')),
      http.put('*/api/v1/website/material/colors', record('website colour')),
      http.patch('*/api/v1/material-types/:id', record('type')),
      http.patch('*/api/v1/materials/:id', record('article')),
    );
    return calls;
  };
  const website = [PermissionId.websiteread, PermissionId.websitemanage, PermissionId.websitepublish];

  it('puts a type on the website with its German names from the dialog of the type', async () => {
    const calls = setup(website);
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    const row = within(table).getByRole('button', { name: 'PLA' }).closest('tr') as HTMLElement;
    expect(await within(row).findByText('Filament', { selector: 'td' })).toBeInTheDocument();
    await editType(user, table, 'PLA');
    const dialog = await screen.findByRole('dialog', { name: /^Edit/ });
    await user.type(await within(dialog).findByLabelText('Matte in German'), 'Matt');
    await user.selectOptions(within(dialog).getByLabelText('On the website'), 'folie');
    await user.click(within(dialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]).toEqual([
      'website type',
      { group: 'folie', publicName: null, variants: [{ id: matte.id, publicName: { de: 'Matt', en: null } }] },
    ]);
    expect(calls[1]?.[0]).toBe('type');
  });

  it('leaves the website alone when nothing about it changed, and without its permission', async () => {
    const calls = setup([]);
    const user = userEvent.setup();
    renderWithProviders(<InventoryPage />, machineLogbookPaths.inventory('types'));
    const table = await openTypes(user);
    expect(within(table).queryByText('Website')).not.toBeInTheDocument();
    await editType(user, table, 'PLA');
    const dialog = await screen.findByRole('dialog', { name: /^Edit/ });
    expect(within(dialog).queryByLabelText('On the website')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(calls.map(([name]) => name)).toEqual(['type']));
  });

  it('names the colour in German for all its articles', async () => {
    const calls = setup(website);
    const user = userEvent.setup();
    const article = { id: '0192f6f8-743e-7c77-a349-cd07c3e8f100', name: 'PLA Red', kind: 'filament' };
    const material = {
      ...article,
      materialTypeId: pla.id,
      materialTypeName: 'PLA',
      colorName: 'Red',
      colorHex: '#C62828',
      unit: 'g',
      dimension: 'mass',
      active: true,
      filamentDiameterMm: '1.75',
      version: 4,
    } as Material;
    renderWithProviders(<MaterialFormModal open onClose={() => undefined} material={material} />, '/');
    const dialog = await screen.findByRole('dialog');
    const german = await within(dialog).findByLabelText('Colour in German, on the website');
    await waitFor(() => expect(german).toHaveValue('Rot'));
    await user.clear(german);
    await user.type(german, 'Feuerrot');
    await user.click(within(dialog).getByRole('button', { name: 'Save article' }));
    await waitFor(() => expect(calls.map(([name]) => name)).toEqual(['website colour', 'article']));
    expect(calls[0]?.[1]).toEqual({ color: 'red', publicName: { de: 'Feuerrot', en: null } });
  });
});
