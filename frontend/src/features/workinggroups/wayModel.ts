import type { WorkingGroupPerson } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';

/** One step on the way of a purchase, a form or a project. `ask`: somebody has to change something. */
export interface WayStep {
  label: string;
  state: 'done' | 'now' | 'todo' | 'bad' | 'ask';
  /** Who and when; only for steps that are done. */
  meta?: string;
}

export type WayLabel = [label: string, meta?: string];

export const byWhom = (person?: WorkingGroupPerson | null, at?: string | null) =>
  [person?.displayName, at ? formatDate(at) : ''].filter(Boolean).join(', ') || undefined;

/** Everything before `at` is done, the rest is still to come. */
export function laySteps(labels: readonly WayLabel[], at: number, state: WayStep['state']): WayStep[] {
  return labels.map(([label, meta], index) => ({
    label,
    meta: index < at || state === 'done' ? meta : undefined,
    state: index < at ? 'done' : index === at ? state : 'todo',
  }));
}

/** The step where it stands: the first that is neither done nor still to come, else the last one. */
export const currentStep = (steps: readonly WayStep[]) =>
  steps.find((step) => step.state !== 'done' && step.state !== 'todo') ?? steps[steps.length - 1];
