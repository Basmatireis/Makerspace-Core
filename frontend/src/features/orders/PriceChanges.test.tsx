import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type Order } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { changedCents, priceChangeText, priceChangeValueError } from './priceChange';
import { as, everything, ids, order } from './testData';

vi.mock('@carbon/charts-react', () => ({ LineChart: () => <div />, SimpleBarChart: () => <div /> }));

const groups = {
  items: [
    { id: '01995ea6-6d00-7000-8000-000000000301', name: 'Members', active: true, isDefault: false, rules: [] },
    { id: '01995ea6-6d00-7000-8000-000000000302', name: 'Standard', active: true, isDefault: true, rules: [] },
  ],
};
const itemChange = { kind: 'percent_off', value: '10', reason: 'Member of the board' } as const;
const changed = (over: Partial<Order> = {}) => {
  const base = order();
  return order({
    itemsAmount: '9.00',
    totalAmount: '9.00',
    outstandingAmount: '9.00',
    items: [{ ...base.items[0], change: itemChange, amount: '9.00' }],
    version: 3,
    ...over,
  });
};

/** Serves an order whose prices can be changed; returns what was sent, as "item" or "order" with its body. */
function serve(start: Order) {
  let current = start;
  const sent: [string, unknown][] = [];
  const answer = (what: string, next: Order) =>
    async function reply({ request }: { request: Request }) {
      sent.push([what, await request.json()]);
      current = next;
      return HttpResponse.json(next);
    };
  server.use(
    http.get(`*/api/v1/orders/${ids.order}`, () => HttpResponse.json(current)),
    http.get('*/api/v1/orders', () => HttpResponse.json({ items: [current], page: 1, pageSize: 100, total: 1 })),
    http.get('*/api/v1/organizations/:id/invoicing-requirements', () =>
      HttpResponse.json({ requirePurchaseOrderReference: false, version: 1 }),
    ),
    http.get('*/api/v1/pricing-groups', () => HttpResponse.json(groups)),
    http.put(`*/api/v1/orders/${ids.order}/items/${ids.item}/price-change`, answer('item', changed())),
    http.put(`*/api/v1/orders/${ids.order}/price-change`, answer('order', changed())),
    http.put(
      `*/api/v1/orders/${ids.order}/pricing-group`,
      answer('group', changed({ pricingGroupId: groups.items[0].id })),
    ),
  );
  return sent;
}
const mayChange = [...everything, PermissionId.machine_jobsoverride_price, PermissionId.pricingread];
const start = { timeout: 5000 };
type User = ReturnType<typeof userEvent.setup>;
/** Opens the row of the item and returns its fields. */
async function editItem(user: User) {
  await user.click(await screen.findByLabelText('Edit Machine service', undefined, start));
  return within(await screen.findByRole('group', { name: 'Change Machine service' }));
}

describe('prices of an order', () => {
  it('saves the price of an item only with Apply, shows the new amount and holds the order back until then', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    const fields = await editItem(user);
    await user.type(fields.getByLabelText('Discount or extra'), '10');
    expect(fields.getByText('€9.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('A change is not applied yet')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.click(fields.getByRole('button', { name: 'Apply' }));
    expect(fields.getByText('Say why the price changes')).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.type(fields.getByLabelText('Reason'), 'Member of the board');
    await user.click(fields.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(sent).toEqual([['item', { expectedVersion: 2, change: itemChange }]]));
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Change Machine service' })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findAllByRole('radio')).not.toHaveLength(0);
  });

  it('says that it is saving while the answer takes long, and keeps every button usable', async () => {
    as(mayChange);
    serve(order());
    let answer = () => {};
    server.use(
      http.put(`*/api/v1/orders/${ids.order}/items/${ids.item}/price-change`, async () => {
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json(changed());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    const fields = await editItem(user);
    await user.type(fields.getByLabelText('Discount or extra'), '10');
    await user.type(fields.getByLabelText('Reason'), 'Member of the board');
    await user.click(fields.getByRole('button', { name: 'Apply' }));
    expect(await fields.findByRole('button', { name: 'Saving…' })).toBeEnabled();
    expect(fields.getByRole('button', { name: 'Remove' })).toBeEnabled();
    answer();
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Change Machine service' })).not.toBeInTheDocument(),
    );
  });

  it('gives a fixed price for the whole order', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Change the total' }, start));
    const fields = within(screen.getByRole('group', { name: 'Change the total' }));
    await user.type(fields.getByLabelText('Discount or extra'), '7,5');
    await user.selectOptions(fields.getByLabelText('How'), 'fixed');
    await user.type(fields.getByLabelText('Reason'), 'Agreed offer');
    await user.click(document.body);
    expect(sent).toEqual([]);
    await user.click(fields.getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(sent).toEqual([
        ['order', { expectedVersion: 2, change: { kind: 'fixed', value: '7.5', reason: 'Agreed offer' } }],
      ]),
    );
  });

  it('takes a change away when the amount is cleared, and drops what was typed on Escape and Cancel', async () => {
    as(mayChange);
    const sent = serve(changed());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    let fields = await editItem(user);
    expect(fields.getByLabelText('Discount or extra')).toHaveValue('10');
    await user.type(fields.getByLabelText('Discount or extra'), '0{Escape}');
    fields = await editItem(user);
    expect(fields.getByLabelText('Discount or extra')).toHaveValue('10');
    await user.type(fields.getByLabelText('Discount or extra'), '0');
    await user.click(fields.getByRole('button', { name: 'Cancel' }));
    fields = await editItem(user);
    await user.clear(fields.getByLabelText('Discount or extra'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent).toEqual([['item', { expectedVersion: 3, change: null }]]));
  });

  it('lets the order pay as another price group', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    const paysAs = await screen.findByRole('combobox', { name: 'Price group' }, { timeout: 5000 });
    expect(paysAs).toHaveTextContent('Standard (automatic)');
    await waitFor(() => expect(paysAs).toBeEnabled());
    await user.click(paysAs);
    await user.click(await screen.findByRole('option', { name: 'Members' }));
    await waitFor(() =>
      expect(sent).toEqual([
        ['group', expect.objectContaining({ expectedVersion: 2, pricingGroupId: groups.items[0].id })],
      ]),
    );
  });

  it('only shows changes to people without the permission, and on finalized orders', async () => {
    as(everything);
    serve(changed());
    const { unmount } = renderRoute(<App />, `/orders/${ids.order}`);
    const table = await screen.findByRole('table', { name: 'Order items' }, { timeout: 5000 });
    expect(within(table).getByText('10 % off')).toBeInTheDocument();
    expect(within(table).getByText('Member of the board')).toBeInTheDocument();
    // They still change quantity and unit price.
    const fields = await editItem(userEvent.setup());
    expect(fields.getByLabelText('Unit price (€)')).toBeInTheDocument();
    expect(fields.queryByLabelText('Discount or extra')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change the total' })).not.toBeInTheDocument();
    unmount();

    as(mayChange);
    serve(changed({ status: 'finalized' }));
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('10 % off', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit Machine service')).not.toBeInTheDocument();
  });

  it('works out the new amount like the server: half up to cents, never below zero', () => {
    expect(changedCents(1005, { kind: 'percent_off', value: '50' })).toBe(503);
    expect(changedCents(1000, { kind: 'percent_extra', value: '12.5' })).toBe(1125);
    expect(changedCents(1000, { kind: 'amount_off', value: '20' })).toBe(0);
    expect(changedCents(1000, { kind: 'amount_extra', value: '0.5' })).toBe(1050);
    expect(changedCents(1000, { kind: 'fixed', value: '7.5' })).toBe(750);
    expect(changedCents(1000, null)).toBe(1000);
  });

  it('writes changes in words and checks their amounts', () => {
    expect(priceChangeText({ kind: 'percent_off', value: '12.50' })).toBe('12.5 % off');
    expect(priceChangeText({ kind: 'percent_off', value: '100' })).toBe('Free');
    expect(priceChangeText({ kind: 'fixed', value: '0' })).toBe('Free');
    expect(priceChangeText({ kind: 'amount_extra', value: '5' })).toBe('€5.00 extra');
    expect(priceChangeValueError('percent_off', '101')).not.toBeNull();
    expect(priceChangeValueError('amount_off', '0')).not.toBeNull();
    expect(priceChangeValueError('fixed', '0')).toBeNull();
    expect(priceChangeValueError('percent_extra', '150')).toBeNull();
  });
});
