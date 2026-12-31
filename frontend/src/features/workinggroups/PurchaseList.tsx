import type { ReactNode } from 'react';
import { Button } from '@carbon/react';
import type { WorkingGroupBooking, WorkingGroupPurchase } from '../../api/generated/models';
import { formatCents, toCents } from '../orders/money';
import {
  COUNTS_LABEL,
  PURCHASE_BUCKETS,
  amountCents,
  bucketOf,
  countsAs,
  type FinanceRow,
  type PurchaseBucket,
} from './financeModel';
import { HOW_LABEL, nextPurchase, purchaseSteps, stageLabel, type Viewer } from './purchaseModel';
import { firstName, formatDateOnly } from './taskModel';
import type { PurchaseActions } from './usePurchaseActions';
import { WayTrack } from './Way';

interface Props {
  rows: readonly FinanceRow[];
  showGroup: boolean;
  viewer: Viewer;
  actions: PurchaseActions;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const BUCKET_CLASS: Record<PurchaseBucket, string> = {
  back: 'wg-bk-overdue',
  wanted: 'wg-bk-inbox',
  approved: 'wg-bk-week',
  running: '',
  finished: 'wg-bk-done',
};

const bucketOfRow = (row: FinanceRow): PurchaseBucket =>
  row.kind === 'purchase' ? bucketOf(row.purchase) : 'finished';

const sortKey = (row: FinanceRow) => (row.kind === 'purchase' ? row.purchase.createdAt : row.booking.bookedOn);

/** Rows grouped under Declined … Finished; the next step stands at the end of a row when it is the viewer's turn. */
export function PurchaseList({ rows, showGroup, viewer, actions, selectedId, onSelect }: Props) {
  const sections = PURCHASE_BUCKETS.map((bucket) => ({
    ...bucket,
    items: rows.filter((row) => bucketOfRow(row) === bucket.key).sort((a, b) => sortKey(b).localeCompare(sortKey(a))),
  })).filter((section) => section.items.length > 0);

  if (sections.length === 0) return <p className="wg-empty">Nothing matches.</p>;
  const modifier = showGroup ? ' wg-prow--group' : '';
  return (
    <div className="wg-list">
      <div className="wg-line wg-line--head" aria-hidden="true">
        <div className={`wg-lrow wg-prow wg-lrow--head${modifier}`}>
          <span>Amount</span>
          <span>What</span>
          {showGroup && <span>Group</span>}
          <span>Stage</span>
        </div>
        <span className="wg-line__do">Next step</span>
      </div>
      {sections.map((section) => (
        <section key={section.key} aria-labelledby={`wg-pgroup-${section.key}`}>
          <h3 id={`wg-pgroup-${section.key}`} className={`wg-lweek ${BUCKET_CLASS[section.key]}`}>
            {section.label} <small>{section.items.length}</small>
          </h3>
          <ul className="wg-llist">
            {section.items.map((row) => (
              <RowLine
                key={row.id}
                selected={row.id === selectedId}
                next={
                  row.kind === 'purchase' && (
                    <NextStepButton purchase={row.purchase} viewer={viewer} actions={actions} />
                  )
                }
              >
                {row.kind === 'purchase' ? (
                  <PurchaseRow
                    purchase={row.purchase}
                    bucket={section.key}
                    showGroup={showGroup}
                    selected={row.id === selectedId}
                    onSelect={onSelect}
                  />
                ) : (
                  <BookingRow
                    booking={row.booking}
                    showGroup={showGroup}
                    selected={row.id === selectedId}
                    onSelect={onSelect}
                  />
                )}
              </RowLine>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A row of a list and, beside it, what the viewer does next with it. */
export function RowLine({
  selected,
  sub,
  tone = '',
  next,
  children,
}: {
  selected: boolean;
  sub?: boolean;
  tone?: string;
  next: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className={`wg-line${tone && ` ${tone}`}${sub ? ' wg-line--sub' : ''}${selected ? ' is-selected' : ''}`}>
      {children}
      <span className="wg-line__do">{next}</span>
    </li>
  );
}

/** The next step of a purchase as a button, when it is the viewer's turn. */
export function NextStepButton({
  purchase,
  viewer,
  actions,
}: {
  purchase: WorkingGroupPurchase;
  viewer: Viewer;
  actions: PurchaseActions;
}) {
  const next = nextPurchase(purchase, viewer);
  const { action } = next;
  if (!next.mine || !action) return null;
  const label = actions.label(purchase, action);
  return (
    <Button
      kind="ghost"
      size="sm"
      aria-label={`${label}: ${purchase.item}`}
      disabled={actions.busy}
      onClick={() => actions.run(purchase, action)}
    >
      {label}
    </Button>
  );
}

function PurchaseRow({
  purchase,
  bucket,
  showGroup,
  selected,
  onSelect,
}: {
  purchase: WorkingGroupPurchase;
  bucket: PurchaseBucket;
  showGroup: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const counts = countsAs(purchase);
  const who = purchase.requester ? firstName(purchase.requester) : 'Former member';
  return (
    <button
      type="button"
      className={`wg-lrow wg-prow${showGroup ? ' wg-prow--group' : ''} ${BUCKET_CLASS[bucket]}${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={() => onSelect(purchase.id)}
    >
      <span className="wg-pamount">
        <strong>{formatCents(amountCents(purchase))}</strong>
        <small>{COUNTS_LABEL[counts]}</small>
      </span>
      <span className="wg-lwhat">
        <span className="wg-lwhat__title">{purchase.item}</span>
        <small>
          {purchase.quantity} × · {who} · {HOW_LABEL[purchase.how]}
        </small>
      </span>
      {showGroup && <span className="wg-lfrom">{purchase.groupName}</span>}
      <PurchaseTrack purchase={purchase} />
    </button>
  );
}

/** A purchase below the project or the cost plan item it belongs to. */
export function PurchaseSubRow({
  purchase,
  viewer,
  actions,
  selected,
  onSelect,
}: {
  purchase: WorkingGroupPurchase;
  viewer: Viewer;
  actions: PurchaseActions;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const who = purchase.requester ? firstName(purchase.requester) : 'Former member';
  return (
    <RowLine sub selected={selected} next={<NextStepButton purchase={purchase} viewer={viewer} actions={actions} />}>
      <button
        type="button"
        className={`wg-lrow wg-prow wg-prow--group wg-subrow${selected ? ' is-selected' : ''}`}
        aria-pressed={selected}
        onClick={() => onSelect(purchase.id)}
      >
        <span className="wg-pamount">
          <strong>{formatCents(amountCents(purchase))}</strong>
          <small>{COUNTS_LABEL[countsAs(purchase)]}</small>
        </span>
        <span className="wg-lwhat wg-tree">
          <span className="wg-lwhat__title">{purchase.item}</span>
          <small>
            {purchase.quantity} × · {who}
          </small>
        </span>
        <span className="wg-lfrom">{HOW_LABEL[purchase.how]}</span>
        <PurchaseTrack purchase={purchase} />
      </button>
    </RowLine>
  );
}

const PurchaseTrack = ({ purchase }: { purchase: WorkingGroupPurchase }) => (
  <WayTrack steps={purchaseSteps(purchase)} label={stageLabel(purchase)} />
);

function BookingRow({
  booking,
  showGroup,
  selected,
  onSelect,
}: {
  booking: WorkingGroupBooking;
  showGroup: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={`wg-lrow wg-prow${showGroup ? ' wg-prow--group' : ''} wg-bk-done${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={() => onSelect(booking.id)}
    >
      <span className="wg-pamount">
        <strong>{formatCents(toCents(booking.amount))}</strong>
        <small>{COUNTS_LABEL.spent}</small>
      </span>
      <span className="wg-lwhat">
        <span className="wg-lwhat__title">{booking.text}</span>
        <small>Booked directly · {formatDateOnly(booking.bookedOn)}</small>
      </span>
      {showGroup && <span className="wg-lfrom">{booking.groupName}</span>}
      <span className="wg-muted">–</span>
    </button>
  );
}
