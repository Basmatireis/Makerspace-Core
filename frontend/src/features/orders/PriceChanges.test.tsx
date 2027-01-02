import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId, type Order } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { priceChangeText, priceChangeValueError } from './priceChange';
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
const priceOf = (what: string) => screen.findByLabelText(`Change the price of ${what}`, undefined, { timeout: 5000 });

describe('prices of an order', () => {
  it('changes the price of an item once it has a reason, and keeps the order from being finalized until then', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.type(await priceOf('Machine service'), '10');
    await user.tab();
    await user.tab();
    expect(await screen.findByText('Needed to change the price')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finalize and take payment' })).toBeDisabled();
    await user.type(screen.getByLabelText('Reason for Machine service'), 'Member of the board{Enter}');
    await waitFor(() => expect(sent).toEqual([['item', { expectedVersion: 2, change: itemChange }]]));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finalize and take payment' })).toBeEnabled());
  });

  it('gives a fixed price for the whole order', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.type(await priceOf('the total'), '7,5');
    await user.selectOptions(screen.getByLabelText('How to change the total'), 'fixed');
    await user.type(screen.getByLabelText('Reason for the total'), 'Agreed offer');
    await user.click(document.body);
    await waitFor(() =>
      expect(sent).toEqual([
        ['order', { expectedVersion: 2, change: { kind: 'fixed', value: '7.5', reason: 'Agreed offer' } }],
      ]),
    );
  });

  it('takes a change away when the amount is cleared, and drops what was typed on Escape', async () => {
    as(mayChange);
    const sent = serve(changed());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    const amount = await priceOf('Machine service');
    expect(amount).toHaveValue('10');
    await user.type(amount, '0{Escape}');
    expect(amount).toHaveValue('10');
    await user.clear(amount);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent).toEqual([['item', { expectedVersion: 3, change: null }]]));
  });

  it('lets the order pay as another price group', async () => {
    as(mayChange);
    const sent = serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    const paysAs = await screen.findByRole('combobox', { name: 'Pays as' }, { timeout: 5000 });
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
    expect(screen.queryByLabelText(/^Change the price of/)).not.toBeInTheDocument();
    unmount();

    as(mayChange);
    serve(changed({ status: 'finalized' }));
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('10 % off', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Change the price of/)).not.toBeInTheDocument();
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
