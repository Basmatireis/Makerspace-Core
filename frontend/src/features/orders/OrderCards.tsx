import { Dropdown } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { Order } from '../../api/generated/models';
import { StackCard } from '../../app/components/CardList';
import { formatDateTime } from '../../app/dateTime';
import { pricingQuery } from '../machinelogbook/queries';
import { methodLabel } from './labels';
import { formatCents, toCents } from './money';
import type { PaymentRow } from './paymentRows';
import { priceChangeText } from './priceChange';

/** The amounts of an order that no longer counts (cancelled or reversed): how it was made up and what came off. */
export function ClosedOrderCard({ order, rows }: { order: Order; rows: PaymentRow[] }) {
  const total = toCents(order.totalAmount);
  const items = toCents(order.itemsAmount);
  const outstanding = toCents(order.outstandingAmount);
  // Each payment counts with what is allocated to this order, so moved and reversed receipts drop out.
  const counted = rows
    .filter((row) => !row.reversal)
    .map((row) => ({
      row,
      net: order.allocations
        .filter((entry) => entry.paymentId === row.paymentId)
        .reduce((sum, entry) => sum + toCents(entry.amount), 0),
    }))
    .filter((entry) => entry.net !== 0);
  return (
    <StackCard title="Balance">
      <p className="sales-hero">{formatCents(outstanding)}</p>
      <p className="sales-secondary">
        {order.status === 'cancelled' ? 'Cancelled · never charged' : 'Reversed · nothing owed'}
      </p>
      <dl className="sales-summary sales-summary--amounts">
        <AmountRows order={order} items={items} total={total} />
        {order.adjustments.map((adjustment) => (
          <div key={adjustment.id}>
            <dt>
              Reversal {adjustment.reference}
              <br />
              <span className="sales-secondary">{adjustment.reason}</span>
            </dt>
            <dd>−{formatCents(Math.abs(toCents(adjustment.amount)))}</dd>
          </div>
        ))}
        {counted.map(({ row, net }) => (
          <div key={row.id}>
            <dt>
              {row.payment ? methodLabel(row.payment.method) : row.reference}
              {row.payment && ` · ${formatDateTime(row.payment.occurredAt)}`}
            </dt>
            <dd>{net > 0 ? `−${formatCents(net)}` : `+${formatCents(-net)}`}</dd>
          </div>
        ))}
        <div className="sales-summary__total">
          <dt>Outstanding</dt>
          <dd>{formatCents(outstanding)}</dd>
        </div>
      </dl>
    </StackCard>
  );
}

/** The items and, when the whole order has one, the change of their total. */
export function AmountRows({ order, items, total }: { order: Order; items: number; total: number }) {
  return (
    <>
      <div>
        <dt>Items</dt>
        <dd>{formatCents(items)}</dd>
      </div>
      {order.change && (
        <div>
          <dt>
            {priceChangeText(order.change)}
            <br />
            <span className="sales-secondary">{order.change.reason}</span>
          </dt>
          <dd>
            {total < items ? '−' : '+'}
            {formatCents(Math.abs(total - items))}
          </dd>
        </div>
      )}
    </>
  );
}

/** Whose prices an order uses: those of its customer, unless another group was picked for this order. */
export function PaysAs({
  order,
  busy,
  onChange,
}: {
  order: Order;
  busy: boolean;
  onChange?: (pricingGroupId: string | null) => void;
}) {
  const groups = useQuery(pricingQuery());
  const picked = groups.data?.items.find((group) => group.id === order.pricingGroupId);
  if (!onChange) return <>{picked?.name ?? order.automaticPricingGroupName ?? '—'}</>;
  const choices = [
    { id: null as string | null, name: `${order.automaticPricingGroupName ?? 'Customer’s group'} (automatic)` },
    ...(groups.data?.items ?? []).map(({ id, name }) => ({ id: id as string | null, name })),
  ];
  return (
    <Dropdown
      id="order-pays-as"
      titleText="Price group"
      hideLabel
      label="Price group"
      size="sm"
      disabled={busy || groups.isPending}
      items={choices}
      itemToString={(choice) => choice?.name ?? ''}
      selectedItem={choices.find((choice) => choice.id === order.pricingGroupId) ?? choices[0]}
      onChange={({ selectedItem }) => {
        if (selectedItem && selectedItem.id !== order.pricingGroupId) onChange(selectedItem.id);
      }}
    />
  );
}
