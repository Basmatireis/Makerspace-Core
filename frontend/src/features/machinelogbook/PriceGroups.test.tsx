import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type Material, type PricingGroup } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { articleLevel, isBelowCost, levelsOfArticle, priceBook, rateFor } from './inventory/prices';
import { InventoryPage } from './InventoryPage';
import { ToastProvider } from './shared/toasts';
import { machineLogbookPaths } from './shared/paths';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));

const id = (n: number) => `0192f6f8-743e-7c77-a349-cd07c3e7${String(n).padStart(4, '0')}`;
const groupOf = (n: number, name: string, over: Partial<PricingGroup> = {}) =>
  ({
    id: id(n),
    name,
    description: null,
    active: true,
    isDefault: false,
    rules: [],
    version: 5,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...over,
  }) as PricingGroup;
const staff = groupOf(1, 'Staff');
const members = groupOf(2, 'Members');
const normal = groupOf(3, 'Everyone', { isDefault: true });
const role = { roleId: id(11), name: 'Trainer', pricingGroupId: staff.id };
const guest = { roleId: id(12), name: 'Guest', pricingGroupId: null };
const atelier = { organizationId: id(21), name: 'Atelier GmbH', pricingGroupId: members.id, version: 4 };

function serve() {
  const sent: [string, unknown][] = [];
  const log = (what: string, answer: object = {}) =>
    async function reply({ request }: { request: Request }) {
      sent.push([what, await request.json()]);
      return HttpResponse.json(answer);
    };
  server.use(
    http.get('*/api/v1/pricing-groups', () => HttpResponse.json({ items: [staff, members, normal] })),
    http.get('*/api/v1/pricing-members', () =>
      HttpResponse.json({
        roles: [role, guest],
        organizationKinds: [{ kind: 'institute', pricingGroupId: members.id }],
        organizations: [atelier],
      }),
    ),
    http.put('*/api/v1/pricing-members', log('member')),
    http.put('*/api/v1/pricing-groups/order', log('order', { items: [members, staff, normal] })),
    http.put('*/api/v1/billing-party-pricing-group', log('organization')),
  );
  return sent;
}
const open = async () => {
  renderRoute(
    <ToastProvider>
      <InventoryPage />
    </ToastProvider>,
    machineLogbookPaths.inventory('groups'),
  );
  return screen.findByRole('table', { name: 'Who pays what' }, { timeout: 5000 });
};
const details = () => screen.findByRole('region', { name: 'Price group details' });

describe('Inventory › Price groups', () => {
  it('lists everyone under the group they pay as, and says when each group counts', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread];
    serve();
    const table = await open();
    const lines = within(table)
      .getAllByRole('row')
      .map((row) => row.textContent);
    const at = (text: string) => lines.findIndex((line) => line?.startsWith(text));
    expect(at('Staff')).toBeLessThan(at('Trainer'));
    expect(at('Trainer')).toBeLessThan(at('Members'));
    expect(at('Members')).toBeLessThan(at('Atelier GmbH'));
    expect(at('Atelier GmbH')).toBeLessThan(at('Everyone'));
    expect(at('Everyone')).toBeLessThan(at('Guest'));
    expect(lines[at('Staff')]).toContain('counts first');
    expect(lines[at('Members')]).toContain('counts second');
    expect(lines[at('Everyone')]).toContain('normal prices');
    expect(screen.queryByRole('button', { name: 'New group' })).not.toBeInTheDocument();
  });

  it('moves a role to another group, and only shows the group without pricing.manage', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread, PermissionId.pricingmanage];
    const sent = serve();
    const user = userEvent.setup();
    await user.click(within(await open()).getByRole('button', { name: 'Guest' }));
    const panel = await details();
    expect(within(panel).getByRole('radio', { name: /^Everyone/ })).toBeChecked();
    await user.click(within(panel).getByRole('radio', { name: /^Members/ }));
    await waitFor(() => expect(sent).toEqual([['member', { roleId: guest.roleId, pricingGroupId: members.id }]]));
  });

  it('removes the exception of an organization with its version', async () => {
    auth.permissions = [PermissionId.inventoryread, PermissionId.pricingread, PermissionId.pricingmanage];
    const sent = serve();
    const user = userEvent.setup();
    await user.click(within(await open()).getByRole('button', { name: 'Atelier GmbH' }));
    const panel = await details();
    await user.click(
      within(panel)
        .getByText('More actions', { selector: '.cds--tooltip-content' })
        .closest('.cds--popover-container')!
        .querySelector('button')!,
    );
    await user.click(
      await screen.findByText('Remove exception', { selector: '.cds--overflow-menu-options__option-content' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        [
          'organization',
          { party: { kind: 'organization', id: atelier.organizationId }, pricingGroupId: null, expectedVersion: 4 },
        ],
      ]),
    );
  });
});

describe('what a group pays', () => {
  const type = { id: id(31), unit: 'g' as const };
  const article = { id: id(32), variantId: id(33), unit: 'g' } as unknown as Material;
  const rule = (over: object) => ({ active: true, kind: 'material', materialTypeId: type.id, rate: '1', ...over });
  const bookOf = (own: object[], usual: object[]) =>
    priceBook([
      { ...staff, rules: own as never },
      { ...normal, rules: usual as never },
    ]);
  const levels = levelsOfArticle(article, type);
  const rate = (own: object[], usual: object[]) =>
    rateFor(bookOf(own, usual), levels, { ...staff, rules: own as never });

  it('is the most specific price there is, its own before the normal one at each level', () => {
    const byType = rule({ rate: '1' });
    const byVariant = rule({ rate: '2', materialTypeVariantId: article.variantId });
    const byArticle = rule({ rate: '3', kind: 'stock_article', materialTypeId: null, materialId: article.id });
    expect(rate([], [])).toBeNull();
    expect(rate([], [byType])).toBe(1);
    expect(rate([{ ...byType, rate: '0.5' }], [byType])).toBe(0.5);
    // The normal price of the article is more specific than the group's price for all of them.
    expect(rate([{ ...byType, rate: '0.5' }], [byType, byVariant, byArticle])).toBe(3);
    expect(rate([{ ...byVariant, rate: '0' }], [byType, byVariant])).toBe(0);
    expect(rate([{ ...byVariant, active: false }], [byType])).toBe(1);
  });

  it('is written in the unit of the article', () => {
    const perKilo = rule({ rate: '30', materialUnit: 'kg' });
    expect(rate([], [perKilo])).toBeCloseTo(0.03);
    expect(articleLevel(article).unit).toBe('g');
  });

  it('is below cost when either the average or the last purchase was dearer, but free is meant', () => {
    const last = { cost: 5, occurredAt: '2026-12-01T10:00:00Z' };
    expect(isBelowCost(4, { average: 3, last })).toBe(true);
    expect(isBelowCost(5, { average: 3, last })).toBe(false);
    expect(isBelowCost(0, { average: 3, last })).toBe(false);
    expect(isBelowCost(null, { average: 3, last })).toBe(false);
    expect(isBelowCost(1, { average: null, last: null })).toBe(false);
  });
});
