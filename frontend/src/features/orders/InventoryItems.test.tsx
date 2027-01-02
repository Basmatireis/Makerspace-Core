import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Material, OrderItem } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { lineAmountCents } from './money';
import { as, at, everything, ids, order } from './testData';

vi.mock('@carbon/charts-react', () => ({ LineChart: () => <div />, SimpleBarChart: () => <div /> }));

const materialId = '01995ea6-6d00-7000-8000-000000000201';
const groupId = '01995ea6-6d00-7000-8000-000000000204';
const withInventory = [...everything, PermissionId.inventoryread];

const article = (overrides: Partial<Material> = {}): Material =>
  ({
    id: materialId,
    displayId: 'A-0007',
    name: 'M3 heat-set insert',
    kind: 'part',
    materialTypeId: '01995ea6-6d00-7000-8000-000000000202',
    materialTypeName: 'Fasteners',
    materialTypeCode: 'FAST',
    machineUse: false,
    variant: null,
    manufacturer: null,
    packageSize: '100',
    storageLocation: null,
    notes: null,
    colorName: null,
    colorHex: null,
    unit: 'piece',
    active: true,
    lowStockThreshold: null,
    quantity: '12',
    assignedQuantity: '0',
    unassignedQuantity: '12',
    filamentDiameterMm: null,
    averageUnitCost: '0.1',
    inventoryValue: '1.2',
    stockState: 'in_stock',
    inventoryVersion: 2,
    recentConsumption: '0',
    prices: [
      {
        pricingGroupId: groupId,
        pricingGroupName: 'Partners',
        rate: '0.25',
        source: 'stock_article',
        pricingRuleId: '01995ea6-6d00-7000-8000-000000000205',
      },
    ],
    attention: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  }) as Material;

const stockItem: OrderItem = {
  id: '01995ea6-6d00-7000-8000-000000000203',
  position: 2,
  kind: 'inventory_item',
  description: 'M3 heat-set insert',
  quantity: '4',
  unit: 'piece',
  unitPrice: '0.25',
  amount: '1.00',
  baseAmount: '1.00',
  change: null,
  sourceChanged: false,
  sourceMaterialId: materialId,
  createdAt: at,
};

function serve(articles: Material[] = [article()], current = order()) {
  server.use(
    http.get(`*/api/v1/orders/${current.id}`, () => HttpResponse.json(current)),
    http.get('*/api/v1/orders', () => HttpResponse.json({ items: [current], page: 1, pageSize: 100, total: 1 })),
    http.get('*/api/v1/materials', () =>
      HttpResponse.json({ items: articles, page: 1, pageSize: 25, total: articles.length, totalInventoryValue: '0' }),
    ),
    // The customer is an organization of the Partners group, so its price is prefilled.
    http.get('*/api/v1/billing-parties', () =>
      HttpResponse.json({
        items: [
          {
            kind: 'organization',
            id: ids.customer,
            displayName: 'Example institute',
            pricingGroup: { id: groupId, name: 'Partners' },
            pricingGroupAssignmentVersion: 1,
          },
        ],
      }),
    ),
    http.get('*/api/v1/machine-logbook/work-items', () =>
      HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0 }),
    ),
  );
}

/** Finds the insert in the search of "Add item" and adds it. */
async function addInsert(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Add item' }));
  await user.type(screen.getByRole('searchbox', { name: 'Search what to add' }), 'insert');
  await user.click(await screen.findByRole('button', { name: 'Add M3 heat-set insert' }));
}

function captureAdd() {
  const captured: { body?: Record<string, unknown> } = {};
  server.use(
    http.post(`*/api/v1/orders/${ids.order}/items`, async ({ request }) => {
      captured.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(order({ version: 3, items: [...order().items, stockItem] }), { status: 201 });
    }),
  );
  return captured;
}

describe('order items from inventory', () => {
  it('rounds the line amount half up to cents', () => {
    expect(lineAmountCents('3', '0.25')).toBe(75);
    expect(lineAmountCents('1.5', '0.01')).toBe(2);
    expect(lineAmountCents('0.5', '0.01')).toBe(1);
    expect(lineAmountCents('0.4', '0.01')).toBe(0);
    expect(lineAmountCents('250', '0.018')).toBe(450);
  });

  it('does not offer inventory without inventory.read', async () => {
    as(everything);
    serve();
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search what to add' }), 'insert');
    expect(await screen.findByText('Custom line with your own price')).toBeInTheDocument();
    expect(screen.queryByText('M3 heat-set insert')).not.toBeInTheDocument();
  });

  it('shows stock and the customer’s price, and leaves the price to the server', async () => {
    as(withInventory);
    serve([article()], order({ automaticPricingGroupName: 'Partners' }));
    const captured = captureAdd();
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await addInsert(user);
    await waitFor(() =>
      expect(captured.body).toEqual({ kind: 'inventory_item', materialId, quantity: '1', expectedVersion: 2 }),
    );
  });

  it('asks for a price when the customer’s group has none', async () => {
    as(withInventory);
    serve([article({ prices: [] })]);
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/items`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        return body.unitPrice
          ? HttpResponse.json(order({ version: 3 }), { status: 201 })
          : HttpResponse.json(
              { code: 'article_price_missing', message: 'No price.', details: { pricingGroup: 'Partners' } },
              { status: 422 },
            );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await addInsert(user);
    expect(await screen.findByText('No price for this customer')).toBeInTheDocument();
    expect(screen.getByText(/has no price in the Partners price group/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Inventory' }).at(-1)).toHaveAttribute(
      'href',
      `/workshop/inventory?tab=articles&selected=${materialId}`,
    );
    await user.type(screen.getByLabelText('Unit price (€)'), '0,4');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[0]).not.toHaveProperty('unitPrice');
    expect(bodies[1]).toMatchObject({ kind: 'inventory_item', materialId, quantity: '1', unitPrice: '0.4' });
  });

  it('changes quantity and price of a stock line and warns, without blocking, above the loose stock', async () => {
    as(withInventory);
    serve([article()], order({ items: [stockItem] }));
    let body: Record<string, unknown> | undefined;
    server.use(
      http.get(`*/api/v1/materials/${materialId}`, () => HttpResponse.json(article())),
      http.patch(`*/api/v1/orders/${ids.order}/items/${stockItem.id}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(order({ version: 3, items: [stockItem] }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByLabelText('Edit M3 heat-set insert'));
    expect(await screen.findByRole('link', { name: 'Open article' })).toHaveAttribute(
      'href',
      `/workshop/inventory/materials/${materialId}`,
    );
    expect(screen.queryByText('Low stock')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText(/^Quantity/));
    await user.type(screen.getByLabelText(/^Quantity/), '20');
    expect(await screen.findByText(/Only 12 pcs in loose stock/)).toBeInTheDocument();
    expect(screen.getByText('€5.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(body).toMatchObject({ kind: 'inventory_item', materialId, quantity: '20', unitPrice: '0.25' }),
    );
  });

  it('shows stock lines with a link to the article', async () => {
    as([PermissionId.ordersread, PermissionId.inventoryread]);
    serve([article()], order({ items: [...order().items, stockItem] }));
    renderRoute(<App />, `/orders/${ids.order}`);
    const link = await screen.findByRole('link', { name: 'From inventory' });
    expect(link).toHaveAttribute('href', `/workshop/inventory/materials/${materialId}`);
    expect(screen.getByText('Stock')).toBeInTheDocument();
  });

  it('shows a stock line without a link when the user cannot read inventory', async () => {
    as(everything);
    serve([article()], order({ items: [stockItem] }));
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('M3 heat-set insert')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'From inventory' })).not.toBeInTheDocument();
  });

  it('explains a finalization refused for missing stock and links to the article', async () => {
    as(withInventory.filter((permission) => permission !== PermissionId.paymentsrecord));
    serve([article()], order({ items: [stockItem] }));
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/finalize`, () =>
        HttpResponse.json(
          { code: 'insufficient_stock', message: 'Not enough stock.', details: { materialId, available: '2' } },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    for (let step = 0; step < 3; step += 1) await user.click(await screen.findByRole('button', { name: 'Next' }));
    const messages = await screen.findAllByText(/Not enough loose stock for M3 heat-set insert: 2 pcs available\./);
    expect(messages.length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Open the article' })[0]).toHaveAttribute(
      'href',
      `/workshop/inventory/materials/${materialId}`,
    );
  });
});
