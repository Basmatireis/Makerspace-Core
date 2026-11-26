// Shape and wording of a manual run in the New job wizard, following the app's run fields: a run either starts now
// and runs for a while (no outcome yet), or is already done, with a start, a duration and an outcome.
import type { PickedMaterial } from './materials';

export type When = 'now' | 'past';
export type Outcome = 'succeeded' | 'failed';

export interface ManualRun {
  id: string;
  when: When;
  startsAt: Date;
  minutes: number;
  /** Null while the run is still going (it started now). */
  outcome: Outcome | null;
  material: PickedMaterial;
  quantity: number;
  /** For filament from stock: the spool it came from, if known. */
  spoolId: string | null;
}

export const whenLabels: Record<When, string> = {
  now: 'Starts now',
  past: 'Already done',
};

export const outcomeLabels: Record<Outcome, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
};

export function materialName(material: PickedMaterial) {
  return material.kind === 'stock' ? material.item.name : `own: ${material.label || material.category || 'material'}`;
}

const dateTime = (date: Date) =>
  date.toLocaleString([], { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export function describeManualRun(run: ManualRun) {
  const end = new Date(run.startsAt.getTime() + run.minutes * 60_000);
  const time =
    run.when === 'now'
      ? `runs until ${dateTime(end)}`
      : `${dateTime(run.startsAt)} – ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const unit = run.material.kind === 'stock' ? run.material.item.unit : 'g';
  const from = run.spoolId ? ` from ${run.spoolId}` : '';
  const outcome = run.outcome ? ` · ${outcomeLabels[run.outcome]}` : '';
  return `${time}${outcome} · ${run.quantity} ${unit} ${materialName(run.material)}${from}`;
}
