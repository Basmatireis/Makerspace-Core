import type { ReactNode } from 'react';
import { Dropdown, Link as CarbonLink } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { Order, OrderPriceChange } from '../../api/generated/models';
import { StackCard } from '../../app/components/CardList';
import { RefLink } from '../../app/RefLink';
import { formatDateTime } from '../../app/dateTime';
import { pricingQuery } from '../machinelogbook/queries';
import { addressLine } from '../users/personAddress';
import { PersonPhoto } from '../users/PersonIdentity';
import { customerKindLabel, methodLabel, requestStateLabel } from './labels';
import { customerIdentity, customerLabel } from './logic';
import { formatCents, toCents } from './money';
import type { PaymentRow } from './paymentRows';
import { priceChangeText } from './priceChange';
import { PriceChangeFields } from './PriceChangeFields';

/** What is owed: the hero amount (outstanding, or the total of a draft) and how it is made up. */
export function BalanceCard({
  order,
  rows,
  action,
  onChangeTotal,
  onUnsavedChange,
}: {
  order: Order;
  rows: PaymentRow[];
  action?: ReactNode;
  /** Set for people who may change prices while the order is a draft. */
  onChangeTotal?: (change: OrderPriceChange | null) => Promise<unknown>;
  onUnsavedChange: (id: string, unsaved: boolean) => void;
}) {
  const draft = order.status === 'draft';
  const total = toCents(order.totalAmount);
  const items = toCents(order.itemsAmount);
  const outstanding = toCents(order.outstandingAmount);
  const state = order.activeExternalRequestState;
  const line = draft
    ? 'Draft · prices are frozen when you finalize'
    : order.status === 'cancelled'
      ? 'Cancelled · never charged'
      : order.status === 'reversed'
        ? 'Reversed · nothing owed'
        : outstanding > 0
          ? order.activeExternalRequestId
            ? `Open · invoice ${order.activeExternalRequestReference} ${(requestStateLabel[state as keyof typeof requestStateLabel] ?? state ?? '').toLowerCase()}`
            : 'Open · take payment in cash or by card'
          : toCents(order.netCharge) === 0
            ? 'No payment due'
            : 'Settled';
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
    <StackCard title="Balance" action={action} className="sales-balance">
      <p className="sales-hero">{formatCents(draft ? total : outstanding)}</p>
      <p className="sales-secondary">{line}</p>
      <dl className="sales-summary sales-summary--amounts">
        <div>
          <dt>Items</dt>
          <dd>{formatCents(items)}</dd>
        </div>
        {onChangeTotal ? (
          <div className="sales-summary__change">
            <dt>Change the total</dt>
            <dd>
              <PriceChangeFields
                id={order.id}
                name="the total"
                change={order.change}
                onSave={onChangeTotal}
                onUnsavedChange={onUnsavedChange}
              />
            </dd>
          </div>
        ) : (
          order.change && (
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
          )
        )}
        {order.adjustments.map((adjustment) => (
          <div key={adjustment.id}>
            <dt>Reversal {adjustment.reference}</dt>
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
          <dt>{draft ? 'Total' : 'Outstanding'}</dt>
          <dd>{formatCents(draft ? total : outstanding)}</dd>
        </div>
      </dl>
    </StackCard>
  );
}

/** Whose prices an order uses: those of its customer, unless another group was picked for this order. */
function PaysAs({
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
      titleText="Pays as"
      hideLabel
      label="Pays as"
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

/** Who pays and the history. */
export function CustomerCard({
  order,
  action,
  canReadPrices,
  busy,
  onPaysAs,
}: {
  order: Order;
  action?: ReactNode;
  canReadPrices: boolean;
  busy: boolean;
  /** Set for people who may change prices while the order is a draft. */
  onPaysAs?: (pricingGroupId: string | null) => void;
}) {
  const address = addressLine(customerIdentity(order));
  return (
    <StackCard title="Customer" action={action}>
      <dl className="sales-summary">
        <div>
          <dt>Name</dt>
          <dd className={order.customerKind === 'person' ? 'sales-customer' : undefined}>
            {order.customerKind === 'person' && <PersonPhoto person={customerIdentity(order)} />}
            <span>
              {order.customer ? (
                <CarbonLink as={Link} to={`/orders?customer=${order.customer.id}`}>
                  {customerLabel(order)}
                </CarbonLink>
              ) : (
                customerLabel(order)
              )}
              {address && <span className="sales-secondary sales-customer__address">{address}</span>}
            </span>
          </dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{customerKindLabel(order.customerKind)}</dd>
        </div>
        {canReadPrices && (onPaysAs || order.pricingGroupId) && (
          <div className="sales-summary__field">
            <dt>Pays as</dt>
            <dd>
              <PaysAs order={order} busy={busy} onChange={onPaysAs} />
            </dd>
          </div>
        )}
        <div>
          <dt>Created</dt>
          <dd>
            {formatDateTime(order.createdAt)}
            {order.createdBy && <span className="sales-secondary"> · {order.createdBy.displayName}</span>}
          </dd>
        </div>
        <div>
          <dt>Last change</dt>
          <dd>{formatDateTime(order.updatedAt)}</dd>
        </div>
        {order.replacesOrderId && (
          <div>
            <dt>Replaces</dt>
            <dd>
              <RefLink reference={order.replacesOrderReference ?? ''} id={order.replacesOrderId} kind="order" />
            </dd>
          </div>
        )}
        {order.replacedByOrderId && (
          <div>
            <dt>Replaced by</dt>
            <dd>
              <RefLink reference={order.replacedByOrderReference ?? ''} id={order.replacedByOrderId} kind="order" />
            </dd>
          </div>
        )}
        {order.latestExternalRequestReference && (
          <div>
            <dt>Invoice request</dt>
            <dd>
              {order.latestExternalRequestReference}
              {order.latestExternalRequestState === 'cancelled' && (
                <span className="sales-secondary"> · cancelled</span>
              )}
            </dd>
          </div>
        )}
        {order.adjustments.map((adjustment) => (
          <div key={adjustment.id}>
            <dt>{adjustment.reference}</dt>
            <dd>
              Full reversal · {formatCents(toCents(adjustment.amount))}
              <br />
              <span className="sales-secondary">{adjustment.reason}</span>
            </dd>
          </div>
        ))}
      </dl>
    </StackCard>
  );
}
