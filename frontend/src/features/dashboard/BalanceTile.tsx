import { Button, Tile } from '@carbon/react';
import { CheckmarkFilled, Currency } from '@carbon/icons-react';
import type { PersonalBalance } from '../../api/generated/models';
import { formatMoney } from '../orders/formatting';
import { toCents } from '../orders/money';
import { plural } from './format';

type Props = {
  balance: PersonalBalance;
  /** Payments are allowed (orders.read, payments.read and payments.record). */
  canPay: boolean;
  /** Jobs can be put on an order and paid (orders.write and orders.finalize on top). */
  canPayJobs: boolean;
  /** At least one order or job can be selected in the pay dialog. */
  hasPayable: boolean;
  onPay: () => void;
  /** Says how to pay to somebody who cannot do it here. */
  hint?: string;
};

/** What the person owes: unpaid orders and own jobs that are on no order yet. Shown at 0.00 as well. */
export function BalanceTile({ balance, canPay, canPayJobs, hasPayable, onPay, hint }: Props) {
  const orders = balance.unpaidOrders.length;
  const jobs = balance.unbilledJobs.length;
  const jobsBlocked = canPay && jobs > 0 && !canPayJobs;
  const parts = [
    { fill: 'is-full', label: plural(orders, 'unpaid order'), amount: balance.unpaidOrdersTotal },
    { fill: 'is-hatched', label: `${plural(jobs, 'job')} not on an order`, amount: balance.unbilledJobsTotal },
  ].filter((part) => toCents(part.amount) > 0);
  return (
    <Tile className="db-tile" aria-labelledby="db-balance-title">
      <h2 className="db-tile__eyebrow" id="db-balance-title">
        <Currency size={16} aria-hidden />
        Open balance
      </h2>
      <p className="db-balance__sum">{formatMoney(balance.total)}</p>
      {parts.length === 0 ? (
        <p className="db-status db-status--ok">
          <CheckmarkFilled size={16} aria-hidden />
          Nothing to pay. Thanks!
        </p>
      ) : (
        <>
          <div className="db-split" aria-hidden>
            {parts.map((part) => (
              <i key={part.fill} className={part.fill} style={{ flexGrow: toCents(part.amount) }} />
            ))}
          </div>
          <dl className="db-balance__parts">
            {parts.map((part) => (
              <div key={part.fill}>
                <dt>
                  <i className={`db-key ${part.fill}`} aria-hidden />
                  {part.label}
                </dt>
                <dd>{formatMoney(part.amount)}</dd>
              </div>
            ))}
          </dl>
          {hint && <p className="db-tile__meta">{hint}</p>}
        </>
      )}
      {jobsBlocked && (
        <p className="db-tile__meta">
          Jobs without an order can only be paid by someone who may create and finalize orders.
        </p>
      )}
      {canPay && hasPayable && (
        <Button className="db-balance__pay" onClick={onPay}>
          Pay now
        </Button>
      )}
    </Tile>
  );
}
