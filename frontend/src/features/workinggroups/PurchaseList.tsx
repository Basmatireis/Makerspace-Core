import type { ReactNode } from 'react';
import { Button } from '@carbon/react';
import type { WorkingGroupPurchase } from '../../api/generated/models';
import { formatCents } from '../orders/money';
import { COUNTS_LABEL, amountCents, countsAs } from './financeModel';
import { HOW_LABEL, nextPurchase, purchaseSteps, stageLabel, type Viewer } from './purchaseModel';
import { firstName } from './taskModel';
import type { PurchaseActions } from './usePurchaseActions';
import { WayTrack } from './Way';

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
