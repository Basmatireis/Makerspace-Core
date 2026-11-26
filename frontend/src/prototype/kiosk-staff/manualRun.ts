// Shape and wording of a manual run in the New job wizard.
import type { PickedMaterial } from './materials';

export type Outcome = 'succeeded' | 'failed' | 'running';

export interface ManualRun {
  id: string;
  minutes: number;
  outcome: Outcome;
  material: PickedMaterial;
  quantity: number;
  /** For filament from stock: the spool it came from, if known. */
  spoolId: string | null;
}

export const outcomeLabels: Record<Outcome, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
  running: 'Still running',
};

export function materialName(material: PickedMaterial) {
  return material.kind === 'stock' ? material.item.name : `own: ${material.label || material.category || 'material'}`;
}

export function describeManualRun(run: ManualRun) {
  const time = `${Math.floor(run.minutes / 60)} h ${String(run.minutes % 60).padStart(2, '0')} min`;
  const unit = run.material.kind === 'stock' ? run.material.item.unit : 'g';
  const from = run.spoolId ? ` from ${run.spoolId}` : '';
  return `${time} · ${outcomeLabels[run.outcome]} · ${run.quantity} ${unit} ${materialName(run.material)}${from}`;
}
