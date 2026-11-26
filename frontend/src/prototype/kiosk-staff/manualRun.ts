// Shape and wording of a manual run in the New job wizard.

export type Outcome = 'succeeded' | 'failed' | 'running';

export interface ManualRun {
  id: string;
  minutes: number;
  outcome: Outcome;
  material: { kind: 'spool'; spoolId: string; grams: number } | { kind: 'own'; text: string };
}

export const outcomeLabels: Record<Outcome, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
  running: 'Still running',
};

export function describeManualRun(run: ManualRun) {
  const time = `${Math.floor(run.minutes / 60)} h ${String(run.minutes % 60).padStart(2, '0')} min`;
  const material =
    run.material.kind === 'spool'
      ? `${run.material.grams} g from ${run.material.spoolId}`
      : `own material: ${run.material.text}`;
  return `${time} · ${outcomeLabels[run.outcome]} · ${material}`;
}
