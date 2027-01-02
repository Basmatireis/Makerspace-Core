import type { WorkingGroupPurchase } from '../../api/generated/models';
import { formStage, formSteps, nextForm, type FormAction, type NextStep } from './formModel';
import { firstName, personName } from './taskModel';
import { byWhom, currentStep, laySteps, type WayLabel, type WayStep } from './wayModel';

export type PurchaseAction =
  FormAction | 'project' | 'approve' | 'again' | 'order' | 'invoice' | 'arrived' | 'refunded';

export const PURCHASE_ACTION_LABEL: Record<Exclude<PurchaseAction, FormAction>, string> = {
  project: 'Make it a project',
  approve: 'Approve',
  again: 'Change and ask again',
  order: 'Order',
  invoice: 'Hand in the invoice',
  arrived: 'It arrived',
  refunded: 'The money arrived',
};

/** The person who looks at the purchases. */
export interface Viewer {
  personId: string;
  finance: boolean;
}

const NOW_LABEL: Record<WorkingGroupPurchase['status'], string> = {
  planned: 'Planned in a project',
  wanted: 'Waiting for approval',
  returned: 'Please change it',
  declined: 'Declined',
  approved: 'Buy it',
  ordered: 'Invoice missing',
  received: 'Invoice missing',
  bought: 'At HTU',
  refunded: 'Money arrived',
};

/** The way of a purchase from the request to the money; with a form for HTU the way of the form goes on from there. */
export function purchaseSteps(purchase: WorkingGroupPurchase): WayStep[] {
  const self = purchase.how === 'self';
  const start: WayLabel[] = [
    ['Requested', byWhom(purchase.requester, purchase.createdAt)],
    ['Approved', byWhom(null, purchase.approvedAt)],
    [self ? 'Bought' : 'Ordered', byWhom(null, purchase.orderedAt ?? purchase.boughtAt)],
  ];
  if (purchase.form) {
    return [...laySteps(start, start.length, 'done'), ...formSteps(purchase.form, 'Invoice form filled in').slice(1)];
  }
  const labels: WayLabel[] = [
    ...start,
    ['Form signed'],
    [self ? 'Money arrived' : 'HTU paid', byWhom(null, purchase.refundedAt)],
  ];
  switch (purchase.status) {
    case 'refunded':
      return laySteps([...start, labels[4]], 3, 'done');
    case 'bought':
      // Handed in before the forms for HTU existed.
      return laySteps([...start, labels[4]], 3, 'now');
    case 'ordered':
    case 'received':
      return named(labels, 3, 'now', NOW_LABEL[purchase.status]);
    case 'approved':
      return named(labels, 2, 'now', self ? 'Buy it' : 'Order it');
    case 'returned':
      return named(labels, 1, 'ask', NOW_LABEL.returned);
    case 'declined':
      return named(labels, 1, 'bad', NOW_LABEL.declined).slice(0, 2);
    default:
      return named(labels, 1, 'now', NOW_LABEL[purchase.status]);
  }
}

const named = (labels: readonly WayLabel[], at: number, state: WayStep['state'], label: string) =>
  laySteps(labels, at, state).map((step, index) => (index === at ? { ...step, label } : step));

/** The word below the bar in a row. */
export function stageLabel(purchase: WorkingGroupPurchase): string {
  if (purchase.form && purchase.form.status !== 'done') return formStage(purchase.form);
  return purchase.status === 'bought' ? NOW_LABEL.bought : currentStep(purchaseSteps(purchase)).label;
}

const wantsProject = (purchase: WorkingGroupPurchase) =>
  purchase.needsProject && !purchase.projectId && ['wanted', 'returned', 'declined'].includes(purchase.status);

/** The one thing that happens next with a purchase, and whether the viewer does it. */
export function nextPurchase(purchase: WorkingGroupPurchase, viewer: Viewer): NextStep<PurchaseAction> {
  const own = purchase.requester?.personId === viewer.personId;
  const name = personName(purchase.requester);
  if (purchase.form && purchase.form.status !== 'done') return nextForm(purchase.form);
  if (wantsProject(purchase) && purchase.status === 'wanted') {
    return purchase.canEdit
      ? { mine: own, text: 'HTU wants a project request for this amount first.', action: 'project' }
      : { mine: false, text: `${name} has to make it a project first.` };
  }
  switch (purchase.status) {
    case 'planned':
      return { mine: false, text: 'Part of a project. It is approved together with the project.' };
    case 'wanted':
      return purchase.canApprove
        ? { mine: true, text: `${name} asks for it.`, action: 'approve' }
        : { mine: false, text: 'Management decides.' };
    case 'returned':
    case 'declined':
      return {
        mine: own && purchase.canEdit,
        text: purchase.status === 'returned' ? `${name} is asked to change it.` : 'Declined.',
        action: purchase.canEdit ? 'again' : undefined,
      };
    case 'approved':
      if (purchase.how === 'central') {
        return viewer.finance && !purchase.periodClosed
          ? { mine: true, text: 'Ready to be ordered.', action: 'order' }
          : { mine: false, text: 'Management orders it.' };
      }
      return {
        mine: own && purchase.canHandInReceipt,
        text: !own
          ? `${firstName(purchase.requester)} buys it.`
          : purchase.how === 'self'
            ? 'Buy it, then hand in the invoice.'
            : 'Order it on the HTU address, then hand in the invoice.',
        action: purchase.canHandInReceipt ? 'invoice' : undefined,
      };
    case 'ordered':
    case 'received':
      if (purchase.canHandInReceipt) {
        return { mine: true, text: 'Ordered. The invoice is still missing.', action: 'invoice' };
      }
      return purchase.canMarkArrived
        ? { mine: false, text: 'Ordered. Tell management when it is there.', action: 'arrived' }
        : { mine: false, text: 'Ordered. Management waits for the invoice.' };
    case 'bought':
      return purchase.canMarkRefunded
        ? { mine: true, text: 'The money is still to be returned.', action: 'refunded' }
        : { mine: false, text: 'The money is still to be returned.' };
    default:
      return { mine: false, text: 'Everything is paid.' };
  }
}

export const HOW_LABEL = {
  self: 'Money back',
  direct: 'HTU pays',
  central: 'Collective order',
} as const;
