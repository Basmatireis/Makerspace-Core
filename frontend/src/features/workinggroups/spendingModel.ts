import type { WorkingGroupBooking, WorkingGroupProject, WorkingGroupPurchase } from '../../api/generated/models';
import { toCents } from '../orders/money';
import { bucketOf, countsAs } from './financeModel';
import { nextForm } from './formModel';
import { advanceWithRequest, projectBucket, requestForm } from './projectModel';
import { nextPurchase, type Viewer } from './purchaseModel';

/** A project with those of its `total` purchases that match the filters, a purchase of its own, or a cost management booked. */
export type Entry =
  | { kind: 'project'; id: string; project: WorkingGroupProject; purchases: WorkingGroupPurchase[]; total: number }
  | { kind: 'purchase'; id: string; purchase: WorkingGroupPurchase }
  | { kind: 'booking'; id: string; booking: WorkingGroupBooking };

export type Stage = 'back' | 'wanted' | 'drafts' | 'progress' | 'finished';

export const STAGES: { key: Stage; label: string; tone: string }[] = [
  { key: 'back', label: 'Declined or sent back', tone: 'wg-bk-overdue' },
  { key: 'wanted', label: 'Waiting for approval', tone: 'wg-bk-inbox' },
  { key: 'drafts', label: 'Drafts', tone: '' },
  { key: 'progress', label: 'Approved and buying', tone: 'wg-bk-week' },
  { key: 'finished', label: 'Finished', tone: 'wg-bk-done' },
];

export function stageOf(entry: Entry): Stage {
  if (entry.kind === 'booking') return 'finished';
  if (entry.kind === 'project') {
    const bucket = projectBucket(entry.project);
    return bucket === 'waiting' ? 'wanted' : bucket === 'running' ? 'progress' : bucket;
  }
  const bucket = bucketOf(entry.purchase);
  return bucket === 'approved' || bucket === 'running' ? 'progress' : bucket;
}

export const sortKey = (entry: Entry) =>
  entry.kind === 'booking'
    ? entry.booking.bookedOn
    : entry.kind === 'project'
      ? entry.project.createdAt
      : entry.purchase.createdAt;

export type ProjectStep = 'plan' | 'decide' | 'sign' | 'close';

export const PROJECT_STEP_LABEL: Record<ProjectStep, string> = {
  plan: 'Go on planning',
  decide: 'Decide',
  sign: 'Sign',
  close: 'Close it',
};

/** What the viewer does next with a project itself; its purchases have their own steps. */
export function projectStep(project: WorkingGroupProject, viewer: Viewer): ProjectStep | null {
  const own = project.requester?.personId === viewer.personId;
  switch (project.status) {
    case 'draft':
    case 'returned':
      return own && project.canSubmit ? 'plan' : null;
    case 'submitted':
      return project.canDecide ? 'decide' : null;
    case 'wiref': {
      const advance = advanceWithRequest(project);
      if (advance?.waitingFor === 'recipient') return advance.canSign ? 'sign' : null;
      const form = requestForm(project);
      return form && nextForm(form).mine ? 'sign' : null;
    }
    case 'running':
      return project.canComplete && project.settled && toCents(project.totals.spent) > 0 ? 'close' : null;
    default:
      return null;
  }
}

export const turnsInside = (purchases: readonly WorkingGroupPurchase[], viewer: Viewer) =>
  purchases.filter((purchase) => nextPurchase(purchase, viewer).mine);

export const countsIn = (purchases: readonly WorkingGroupPurchase[], money: 'spent' | 'reserved') =>
  purchases.filter((purchase) => countsAs(purchase) === money);
