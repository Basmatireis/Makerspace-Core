import type {
  WorkingGroupProject,
  WorkingGroupProjectItem,
  WorkingGroupProjectStatus,
} from '../../api/generated/models';
import { toCents } from '../orders/money';
import { firstName } from './taskModel';
import { byWhom, laySteps, type WayLabel, type WayStep } from './wayModel';

export const PROJECT_STATUS_LABEL: Record<WorkingGroupProjectStatus, string> = {
  draft: 'Draft',
  submitted: 'Waiting for approval',
  returned: 'Change asked for',
  declined: 'Declined',
  wiref: 'At HTU',
  running: 'Running',
  completed: 'Closed',
  stopped: 'Stopped',
};

export type ProjectBucket = 'waiting' | 'drafts' | 'back' | 'running' | 'finished';

export const PROJECT_BUCKETS: { key: ProjectBucket; label: string; tone: string }[] = [
  { key: 'waiting', label: 'Waiting for approval', tone: 'wg-bk-inbox' },
  { key: 'back', label: 'Declined or sent back', tone: 'wg-bk-overdue' },
  { key: 'drafts', label: 'Drafts', tone: '' },
  { key: 'running', label: 'Running', tone: '' },
  { key: 'finished', label: 'Finished', tone: 'wg-bk-done' },
];

export const projectBucket = (project: WorkingGroupProject): ProjectBucket =>
  (
    ({
      submitted: 'waiting',
      wiref: 'waiting',
      draft: 'drafts',
      returned: 'back',
      declined: 'back',
      running: 'running',
      completed: 'finished',
      stopped: 'finished',
    }) as const
  )[project.status];

/** The Projektantrag that counts: the newest one HTU has not turned down. */
export const requestForm = (project: WorkingGroupProject) =>
  project.forms.find((form) => form.kind === 'project_request' && !['returned', 'declined'].includes(form.status));

/** The advance that goes to HTU together with the Projektantrag. */
export const advanceWithRequest = (project: WorkingGroupProject) => project.forms.find((form) => form.withRequest);

const lastEntry = (project: WorkingGroupProject, ...statuses: string[]) =>
  [...project.history].reverse().find((entry) => statuses.includes(entry.status));

/** Why a project was sent back, declined or stopped, by whom. */
export function lastReason(project: WorkingGroupProject): { reason: string; by: string } | null {
  const statuses = {
    returned: ['returned', 'htu_returned'],
    declined: ['declined', 'htu_declined'],
    stopped: ['stopped'],
  }[project.status as string];
  const entry = statuses && lastEntry(project, ...statuses);
  if (!entry?.reason) return null;
  return {
    reason: entry.reason,
    by: entry.status.startsWith('htu_') ? 'HTU' : (byWhom(entry.actor, entry.at) ?? ''),
  };
}

/** The way of a project. Signing and HTU are left out when it is small enough for management alone. */
export function projectSteps(project: WorkingGroupProject): WayStep[] {
  const form = requestForm(project);
  const htu = project.wirefNeeded || Boolean(form) || Boolean(project.wirefNumber) || project.status === 'wiref';
  const { status } = project;
  const byHtu = Boolean(
    (status === 'returned' || status === 'declined') &&
    lastEntry(project, 'returned', 'declined', 'htu_returned', 'htu_declined')?.status.startsWith('htu_'),
  );
  const mark = (...statuses: string[]) => {
    const entry = lastEntry(project, ...statuses);
    return entry && byWhom(entry.actor, entry.at);
  };
  const steps: { key: string; label: WayLabel }[] = [
    { key: 'plan', label: ['Plan written', mark('submitted')] },
    { key: 'management', label: ['Approved by management', mark('wiref', 'running')] },
    ...(htu
      ? [
          { key: 'sign', label: ['Form signed', mark('htu_request_sent')] as WayLabel },
          { key: 'htu', label: ['HTU approved', mark('htu_approved')] as WayLabel },
        ]
      : []),
    { key: 'buy', label: ['Buying'] },
    { key: 'closed', label: ['Closed', mark('completed')] },
  ];
  const toSign = form?.status === 'sign';
  const now: Record<WorkingGroupProjectStatus, [key: string, state: WayStep['state'], label: string]> = {
    draft: ['plan', 'now', 'Write the plan'],
    returned: ['plan', 'ask', byHtu ? 'HTU wants changes' : 'Please change it'],
    submitted: ['management', 'now', 'Management decides'],
    declined: [byHtu ? 'htu' : 'management', 'bad', byHtu ? 'Declined by HTU' : 'Declined'],
    wiref: toSign ? ['sign', 'now', 'Sign the form'] : ['htu', 'now', 'At HTU'],
    running: ['buy', 'now', 'Buying'],
    completed: ['closed', 'done', 'Closed'],
    stopped: ['buy', 'bad', 'Stopped'],
  };
  const [key, state, label] = now[status];
  const at = Math.max(
    0,
    steps.findIndex((step) => step.key === key),
  );
  const way = laySteps(
    steps.map((step) => step.label),
    at,
    state,
  ).map((step, index) => (index === at ? { ...step, label } : step));
  return state === 'bad' ? way.slice(0, at + 1) : way;
}

type Paid = Pick<WorkingGroupProject, 'budgetSource' | 'budgetName'>;

export const SHARED_BUDGET = 'Shared budget';
export const EXTERNAL_BUDGET = 'HTU, not from our budget';

export const budgetLabel = (project: Paid) =>
  project.budgetSource === 'external'
    ? EXTERNAL_BUDGET
    : project.budgetSource === 'shared'
      ? SHARED_BUDGET
      : project.budgetName || 'Group budget';

export const missingOffers = (item: WorkingGroupProjectItem) =>
  item.needsOffers ? Math.max(0, 3 - item.offers.length) : 0;

export interface ChecklistRow {
  key: string;
  label: string;
  done: boolean;
}

/** The checklist of the API as rows: what is done and what is still open. */
export function checklistRows(project: WorkingGroupProject): ChecklistRow[] {
  const open = new Set(project.checklist.open);
  return [
    { key: 'goal', label: 'What it is for', done: !open.has('goal_missing') },
    { key: 'dates', label: 'From and until', done: !open.has('dates_missing') },
    { key: 'items', label: 'At least one item', done: !open.has('items_missing') },
    ...project.items
      .filter((item) => item.needsOffers)
      .map((item) => {
        const missing = missingOffers(item);
        return {
          key: item.id,
          label:
            missing > 0
              ? `${missing} more ${missing === 1 ? 'offer' : 'offers'} for ${item.text}`
              : `Three offers for ${item.text}`,
          done: missing === 0,
        };
      }),
    ...(project.wirefNeeded && project.advanceRequested
      ? [
          {
            key: 'advance',
            label: open.has('advance_outdated')
              ? 'Correct the Vorschussantrag: more than the plan, or its day is over'
              : 'Vorschussantrag for the advance',
            done: !open.has('advance_missing') && !open.has('advance_outdated'),
          },
        ]
      : []),
  ];
}

export function dateRange(project: WorkingGroupProject, format: (d: string) => string): string {
  if (project.startsOn && project.endsOn && project.startsOn !== project.endsOn) {
    return `${format(project.startsOn)}–${format(project.endsOn)}`;
  }
  return project.startsOn ? format(project.startsOn) : '';
}

/** Who at HTU decides, and how long it takes: only worth a word for large sums. */
export function boardHint(project: WorkingGroupProject): string | null {
  const planned = toCents(project.totals.planned);
  if (planned >= 1200000) {
    return 'From €12,000 on the Universitätsvertretung decides. It meets about twice a semester.';
  }
  return planned >= 600000 ? 'From €6,000 on the Wirtschaftsausschuss decides. Allow a few weeks.' : null;
}

export const who = (project: WorkingGroupProject) =>
  project.requester ? firstName(project.requester) : 'Former member';

export interface CostPartition {
  spent: number;
  requested: number;
  /** Planned money nobody has asked for yet; never negative. */
  notRequested: number;
  /** Money asked for or spent beyond the plan; zero within the plan. */
  over: number;
  /** The width the bar stands for: the larger of the plan and what was asked for or spent. */
  barTotal: number;
}

/**
 * Splits the plan into parts that add up to it: spent, requested or approved (in purchases, not spent yet) and not
 * requested yet. Beyond the plan the surplus is shown as "over plan" and the bar grows to fit.
 */
export function costPartition(planned: number, spent: number, inPurchases: number): CostPartition {
  const spentPart = Math.max(0, spent);
  const requested = Math.max(0, inPurchases - spentPart);
  const used = spentPart + requested;
  return {
    spent: spentPart,
    requested,
    notRequested: Math.max(0, planned - used),
    over: Math.max(0, used - planned),
    barTotal: Math.max(1, planned, used),
  };
}
