import { Button, Tile } from '@carbon/react';
import { Currency } from '@carbon/icons-react';
import type { PersonalBalance } from '../../api/generated/models';
import { formatMoney } from '../orders/formatting';
import { toCents } from '../orders/money';
import { plural } from './format';
import { Row } from './StatisticsSection';

type Props = {
  balance: PersonalBalance;
  /** Payments are allowed (orders.read, payments.read and payments.record). */
  canPay: boolean;
  /** Jobs can be put on an order and paid (orders.write and orders.finalize on top). */
  canPayJobs: boolean;
  /** At least one order or job can be selected in the pay dialog. */
  hasPayable: boolean;
  onPay: () => void;
};

/**
 * What the person owes: unpaid orders and own jobs that are on no order yet. Shown at 0.00 as well. It is one of the
 * small tiles of the statistics row, so it looks like them.
 */
export function BalanceTile({ balance, canPay, canPayJobs, hasPayable, onPay }: Props) {
  const total = toCents(balance.total);
  const orders = balance.unpaidOrders.length;
  const jobs = balance.unbilledJobs.length;
  const jobsBlocked = canPay && jobs > 0 && !canPayJobs;
  return (
    <Tile className="db-stat db-stat--balance" aria-labelledby="db-balance-title">
      <Currency size={20} className="db-stat__icon" aria-hidden />
      <span className="db-stat__value">{formatMoney(balance.total)}</span>
      <span className="db-stat__label" id="db-balance-title">
        Open balance
      </span>
      {total === 0 && <span className="db-stat__detail">Nothing to pay. Thanks!</span>}
      <dl className="db-stat__more">
        <Row
          label={orders === 0 ? 'Unpaid orders' : `Unpaid orders (${orders})`}
          value={formatMoney(balance.unpaidOrdersTotal)}
        />
        <Row
          label={jobs === 0 ? 'Jobs not on an order' : `${plural(jobs, 'job')} not on an order`}
          value={formatMoney(balance.unbilledJobsTotal)}
        />
      </dl>
      {jobsBlocked && (
        <span className="db-stat__detail">
          Jobs without an order can only be paid by someone who may create and finalize orders.
        </span>
      )}
      {canPay && hasPayable && (
        <Button kind="primary" size="sm" onClick={onPay}>
          Pay now
        </Button>
      )}
    </Tile>
  );
}
