import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type PricingGroup, type PricingRule } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

vi.mock('@carbon/charts-react', () => ({ LineChart: () => <div />, SimpleBarChart: () => <div /> }));

const now = '2026-09-15T11:26:00Z';
const group: PricingGroup = {
  id: 'group-1',
  name: 'Partners',
  description: null,
  active: true,
  isDefault: true,
  version: 2,
  createdAt: now,
  updatedAt: now,
  rules: [
    {
      id: 'rule-1',
      pricingGroupId: 'group-1',
      kind: 'machine_runtime',
      processId: 'type-1',
      materialTypeId: null,
      materialTypeName: null,
      materialUnit: null,
      rate: '0.500000',
      active: true,
      version: 3,
    },
    {
      id: 'rule-2',
      pricingGroupId: 'group-1',
      kind: 'machine_measure',
      processId: 'type-emb',
      materialTypeId: null,
      materialTypeName: null,
      materialUnit: null,
      measure: 'stitches',
      blockSize: 1000,
      rate: '0.350000',
      active: true,
      version: 1,
    },
    {
      id: 'rule-3',
      pricingGroupId: 'group-1',
      kind: 'stock_article',
      materialId: 'art-insert',
      materialName: 'Brass insert',
      materialDisplayId: 'A-0001',
      materialUnit: 'piece',
      rate: '0.120000',
      active: true,
      version: 4,
    },
    {
      id: 'rule-5',
      pricingGroupId: 'group-1',
      kind: 'material',
      materialTypeId: 'mat-pla',
      materialTypeName: 'PLA',
      materialTypeVariantId: 'var-silk',
      materialTypeVariantName: 'Silk',
      materialUnit: 'g',
      rate: '0.045000',
      active: true,
      version: 5,
    },
  ],
};
const typeRule: PricingRule = {
  id: 'rule-4',
  pricingGroupId: 'group-1',
  kind: 'material',
  materialTypeId: 'mat-pla',
  materialTypeName: 'PLA',
  materialTypeVariantId: null,
  materialTypeVariantName: null,
  materialUnit: 'g',
  rate: '0.030000',
  active: true,
  version: 2,
};
const withTypeRate: PricingGroup = { ...group, rules: [...group.rules, typeRule] };
const articleOf = (id: string, displayId: string, name: string, extra: Record<string, unknown>) => ({
  id,
  displayId,
  name,
  kind: 'part',
  materialTypeId: 'type-x',
  materialTypeName: 'Parts',
  materialTypeCode: 'PART',
  unit: 'piece',
  active: true,
  quantity: '10',
  assignedQuantity: '0',
  unassignedQuantity: '10',
  attention: [],
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...extra,
});
const processOf = (id: string, name: string, measures: unknown[] = []) => ({
  id,
  name,
  active: true,
  integration: 'none',
  measures,
  version: 1,
  createdAt: now,
  updatedAt: now,
});

function configure(permissions: PermissionId[], pricingGroup: PricingGroup = group) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/pricing-groups', () => HttpResponse.json({ items: [pricingGroup] })),
    http.get('*/api/v1/processes', () =>
      HttpResponse.json({
        items: [
          processOf('type-1', 'Laser'),
          processOf('type-emb', 'Embroidery', [
            { key: 'stitches', label: 'Stitches', unit: 'stitch', blockSize: 1000 },
          ]),
        ],
      }),
    ),
    http.get('*/api/v1/material-types', () =>
      HttpResponse.json({
        items: [
          {
            id: 'mat-pla',
            name: 'PLA',
            unit: 'g',
            code: 'PLA',
            machineUse: true,
            processes: ['fdm_printing'],
            active: true,
            materialCount: 1,
            pricingRuleCount: 2,
            variants: [
              { id: 'var-silk', materialTypeId: 'mat-pla', name: 'Silk', materialCount: 0, pricingRuleCount: 1 },
              { id: 'var-matte', materialTypeId: 'mat-pla', name: 'Matte', materialCount: 0, pricingRuleCount: 0 },
            ],
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'type-x',
            name: 'Parts',
            kind: 'part',
            unit: 'piece',
            code: 'PART',
            machineUse: false,
            processIds: [],
            active: true,
            materialCount: 2,
            pricingRuleCount: 0,
            variants: [],
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }),
    ),
    http.get('*/api/v1/materials', () =>
      HttpResponse.json({
        items: [
          articleOf('art-insert', 'A-0001', 'Brass insert', {
            machineUse: false,
            averageUnitCost: '0.15',
            prices: [
              {
                pricingGroupId: 'group-1',
                pricingGroupName: 'Partners',
                rate: '0.12',
                source: 'stock_article',
                pricingRuleId: 'rule-3',
              },
            ],
          }),
          articleOf('art-screw', 'A-0003', 'Screw', { machineUse: false, averageUnitCost: '0', prices: [] }),
          articleOf('art-pla', 'A-0002', 'PLA Black', {
            unit: 'g',
            materialTypeId: 'mat-pla',
            materialTypeName: 'PLA',
            averageUnitCost: '0.0189',
            machineUse: true,
            prices: [
              {
                pricingGroupId: 'group-1',
                pricingGroupName: 'Partners',
                rate: '0.025',
                source: 'material_type',
                pricingRuleId: 'rule-9',
              },
            ],
          }),
        ],
        page: 1,
        pageSize: 100,
        total: 3,
        totalInventoryValue: '0',
      }),
    ),
    http.get('*/api/v1/pricing-role-groups', () =>
      HttpResponse.json({
        items: [
          {
            roleId: 'role-a',
            roleName: 'Student',
            pricingGroupId: 'group-1',
            pricingGroupName: 'Partners',
            priority: 2,
          },
        ],
      }),
    ),
    http.get('*/api/v1/roles', () =>
      HttpResponse.json({
        items: [
          { id: 'role-a', name: 'Student' },
          { id: 'role-b', name: 'Staff' },
        ],
        nextCursor: null,
      }),
    ),
    http.get('*/api/v1/organizations', () =>
      HttpResponse.json({
        items: [
          {
            id: 'org-1',
            name: 'Institute',
            kind: 'institute',
            active: true,
            pricingGroup: { id: 'group-1', name: 'Partners' },
            memberCount: 0,
          },
        ],
        page: 1,
        pageSize: 100,
        total: 1,
      }),
    ),
  );
}

describe('pricing page', () => {
  it('shows the rates matrix per pricing group with measure rates and missing rates', async () => {
    configure([PermissionId.pricingread, PermissionId.machinesread, PermissionId.inventoryread]);
    renderRoute(<App />, '/pricing');
    const table = await screen.findByRole('table', { name: 'Rates' });
    expect(within(table).getByText('Laser runtime')).toBeInTheDocument();
    expect(within(table).getByText('Embroidery · Stitches')).toBeInTheDocument();
    expect(within(table).getByText('Per block of 1000 stitch')).toBeInTheDocument();
    expect(within(table).getByText('0,35')).toBeInTheDocument();
    expect(within(table).getAllByText('Missing')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Set rate/ })).not.toBeInTheDocument();
  });

  it('edits an existing rate with its version and creates a missing one', async () => {
    configure([
      PermissionId.pricingread,
      PermissionId.pricingmanage,
      PermissionId.machinesread,
      PermissionId.inventoryread,
    ]);
    let update: Record<string, unknown> | undefined;
    let create: Record<string, unknown> | undefined;
    server.use(
      http.patch('*/api/v1/pricing-rules/rule-1', async ({ request }) => {
        update = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...group.rules[0], ...update });
      }),
      http.post('*/api/v1/pricing-groups/group-1/rules', async ({ request }) => {
        create = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(group.rules[0], { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/pricing');
    const table = await screen.findByRole('table', { name: 'Rates' });
    await user.click(within(table).getByRole('button', { name: /0,5.*for Laser runtime in Partners/ }));
    const input = await screen.findByLabelText(/^Rate for Laser runtime in Partners/);
    await user.clear(input);
    await user.type(input, '0,75');
    await user.click(screen.getByRole('button', { name: 'Save rate' }));
    await waitFor(() =>
      expect(update).toMatchObject({
        expectedVersion: 3,
        kind: 'machine_runtime',
        processId: 'type-1',
        rate: '0.75',
        active: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Set rate' })).not.toBeInTheDocument());
    await user.click(within(table).getByRole('button', { name: /Set rate for PLA in Partners/ }));
    await user.type(await screen.findByLabelText(/^Rate for PLA in Partners/), '0.03');
    await user.click(screen.getByRole('button', { name: 'Save rate' }));
    await waitFor(() =>
      expect(create).toEqual({
        kind: 'material',
        processId: null,
        materialTypeId: 'mat-pla',
        materialTypeVariantId: null,
        materialId: null,
        measure: null,
        rate: '0.03',
      }),
    );
  });

  it('nests the articles of a category under it; machine-use articles follow the type rate', async () => {
    configure([
      PermissionId.pricingread,
      PermissionId.pricingmanage,
      PermissionId.machinesread,
      PermissionId.inventoryread,
    ]);
    let removed: unknown;
    server.use(
      http.delete('*/api/v1/pricing-rules/rule-3', async ({ request }) => {
        removed = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.patch('*/api/v1/pricing-rules/rule-3', () => HttpResponse.json({}, { status: 500 })),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/pricing');
    const table = await screen.findByRole('table', { name: 'Rates' });
    expect(await within(table).findByText('Articles sold from stock · per unit')).toBeInTheDocument();
    expect(within(table).queryByText('A-0001 · Brass insert')).not.toBeInTheDocument();
    expect(within(table).getByText('Parts').closest('tr')).toHaveTextContent('1 without a price');
    await user.click(within(table).getByRole('button', { name: 'Show articles of Parts' }));
    const insert = within(table).getByText('A-0001 · Brass insert').closest('tr')!;
    expect(insert).toHaveTextContent('0,12');
    // PLA is used on machines: its articles sell at the PLA type rate and get no row of their own.
    expect(within(table).queryByText('A-0002 · PLA Black')).not.toBeInTheDocument();

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Set rate' })).not.toBeInTheDocument());
    await user.click(within(insert).getByRole('button', { name: /for A-0001 · Brass insert in Partners/ }));
    await user.clear(await screen.findByLabelText(/^Rate for A-0001 · Brass insert in Partners/));
    await user.click(screen.getByRole('button', { name: 'Remove price' }));
    await waitFor(() => expect(removed).toEqual({ expectedVersion: 4 }));
  });

  it('sets a price for a whole category and shows what its articles were bought for', async () => {
    configure([
      PermissionId.pricingread,
      PermissionId.pricingmanage,
      PermissionId.machinesread,
      PermissionId.inventoryread,
    ]);
    let created: unknown;
    server.use(
      http.post('*/api/v1/pricing-groups/group-1/rules', async ({ request }) => {
        created = await request.json();
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/pricing');
    const table = await screen.findByRole('table', { name: 'Rates' });
    await user.click(await within(table).findByRole('button', { name: 'Set price for Parts in Partners' }));
    const field = await screen.findByLabelText(/^Rate for Parts in Partners/);
    expect(screen.getByText('Purchase cost: 0,15 €/pcs')).toBeInTheDocument();
    expect(screen.getByText('Not recorded for 1 of 2 articles.')).toBeInTheDocument();
    await user.type(field, '0,1');
    expect(screen.getByText('Less than the purchase cost of 0,15 €/pcs.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(created).toMatchObject({ kind: 'material', materialTypeId: 'type-x', rate: '0.1' }));
  });

  describe('variants', () => {
    const manage = [
      PermissionId.pricingread,
      PermissionId.pricingmanage,
      PermissionId.machinesread,
      PermissionId.inventoryread,
    ];

    it('nests variants under their type with their own or the inherited rate', async () => {
      configure(manage, withTypeRate);
      const user = userEvent.setup();
      renderRoute(<App />, '/pricing');
      const table = await screen.findByRole('table', { name: 'Rates' });
      expect(await within(table).findByText('PLA')).toBeInTheDocument();
      expect(within(table).queryByText('Silk')).not.toBeInTheDocument();
      await user.click(within(table).getByRole('button', { name: 'Show variants of PLA' }));
      const silk = within(table).getByText('Silk').closest('tr')!;
      const matte = within(table).getByText('Matte').closest('tr')!;
      expect(silk).toHaveTextContent('0,045');
      expect(silk).not.toHaveTextContent('inherited');
      expect(matte).toHaveTextContent('0,03');
      expect(matte).toHaveTextContent('inherited');
      // Variants are nested after their type row.
      const rows = within(table).getAllByRole('row');
      expect(rows.indexOf(silk)).toBe(rows.indexOf(within(table).getByText('PLA').closest('tr')!) + 1);
    });

    it('finds a variant by name and expands its type', async () => {
      configure(manage, withTypeRate);
      const user = userEvent.setup();
      renderRoute(<App />, '/pricing');
      const table = await screen.findByRole('table', { name: 'Rates' });
      await user.type(await screen.findByRole('searchbox', { name: 'Search rates' }), 'matte');
      expect(within(table).getByText('PLA')).toBeInTheDocument();
      expect(within(table).getByText('Matte')).toBeInTheDocument();
      expect(within(table).queryByText('Silk')).not.toBeInTheDocument();
      expect(within(table).queryByText('Laser runtime')).not.toBeInTheDocument();
    });

    it('creates a variant rate with its variant id', async () => {
      configure(manage, withTypeRate);
      let create: Record<string, unknown> | undefined;
      server.use(
        http.post('*/api/v1/pricing-groups/group-1/rules', async ({ request }) => {
          create = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(typeRule, { status: 201 });
        }),
      );
      const user = userEvent.setup();
      renderRoute(<App />, '/pricing');
      const table = await screen.findByRole('table', { name: 'Rates' });
      await user.click(await within(table).findByRole('button', { name: 'Show variants of PLA' }));
      await user.click(within(table).getByRole('button', { name: /for PLA · Matte in Partners/ }));
      const input = await screen.findByLabelText(/^Rate for PLA · Matte in Partners/);
      expect(input).toHaveAttribute('placeholder', '0,03');
      await user.type(input, '0.05');
      await user.click(screen.getByRole('button', { name: 'Save rate' }));
      await waitFor(() =>
        expect(create).toEqual({
          kind: 'material',
          processId: null,
          materialTypeId: 'mat-pla',
          materialTypeVariantId: 'var-matte',
          materialId: null,
          measure: null,
          rate: '0.05',
        }),
      );
    });

    it('removes a variant rate by deleting it so the variant inherits again', async () => {
      configure(manage, withTypeRate);
      let removed: unknown;
      server.use(
        http.delete('*/api/v1/pricing-rules/rule-5', async ({ request }) => {
          removed = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
        http.patch('*/api/v1/pricing-rules/rule-5', () => HttpResponse.json({}, { status: 500 })),
      );
      const user = userEvent.setup();
      renderRoute(<App />, '/pricing');
      const table = await screen.findByRole('table', { name: 'Rates' });
      await user.click(await within(table).findByRole('button', { name: 'Show variants of PLA' }));
      await user.click(within(table).getByRole('button', { name: /for PLA · Silk in Partners/ }));
      await user.clear(await screen.findByLabelText(/^Rate for PLA · Silk in Partners/));
      await user.click(screen.getByRole('button', { name: 'Remove variant rate' }));
      await waitFor(() => expect(removed).toEqual({ expectedVersion: 5 }));
    });

    it('does not count variants as missing rates', async () => {
      configure([...manage]);
      renderRoute(<App />, '/pricing');
      const table = await screen.findByRole('table', { name: 'Rates' });
      await userEvent.click(await within(table).findByRole('button', { name: 'Show variants of PLA' }));
      // Embroidery runtime and PLA itself; Matte has no rate but inherits, so it is no gap.
      expect(within(table).getAllByText('Missing')).toHaveLength(2);
      expect(within(table).getByText('Matte').closest('tr')).toHaveTextContent('No rate');
    });
  });

  it('saves the role mapping with priorities and links organizations', async () => {
    configure([
      PermissionId.pricingread,
      PermissionId.pricingmanage,
      PermissionId.rolesread,
      PermissionId.organizationsread,
    ]);
    let saved: Record<string, unknown> | undefined;
    server.use(
      http.put('*/api/v1/pricing-role-groups', async ({ request }) => {
        saved = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ items: [] });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/pricing?tab=roles');
    await user.selectOptions(await screen.findByLabelText('Pricing group of the role Staff'), 'group-1');
    await user.click(screen.getByRole('button', { name: 'Save role mapping' }));
    await waitFor(() =>
      expect(saved).toEqual({
        items: [
          { roleId: 'role-a', pricingGroupId: 'group-1', priority: 2 },
          { roleId: 'role-b', pricingGroupId: 'group-1', priority: 1 },
        ],
      }),
    );
    await user.click(screen.getByRole('tab', { name: 'Organizations' }));
    expect(await screen.findByRole('link', { name: 'Institute' })).toHaveAttribute('href', '/organizations/org-1');
  });

  it('keeps the old settings route as a redirect', async () => {
    configure([PermissionId.pricingread]);
    const { router } = renderRoute(<App />, '/settings/machine-logbook');
    await waitFor(() => expect(router.state.location.pathname).toBe('/pricing'));
  });
});
