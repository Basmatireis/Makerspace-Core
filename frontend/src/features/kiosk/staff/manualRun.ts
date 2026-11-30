// A manual run as the kiosk enters it, following the app's run fields: it either starts now and runs for a while (no
// outcome yet), or is already done, with a start, a duration and an outcome. Exactly one material per run.
import type {
  TerminalStaffMaterial,
  TerminalStaffMaterialType,
  TerminalStaffRun,
  TerminalStaffRunInput,
  TerminalStaffSpool,
} from '../../../api/generated/models';
import { articleUnitLabel, unitSymbol } from '../../machinelogbook/units';
import { amountToDecimal, decimalToAmount } from './timeDigits';

export type When = 'now' | 'past';
export type Outcome = 'successful' | 'failed';

/** What the material picker hands back: an article of the stock, or material the recipient brought. */
export type PickedMaterial =
  | { kind: 'stock'; material: TerminalStaffMaterial }
  | { kind: 'own'; label: string; materialType: TerminalStaffMaterialType | null };

export interface ManualRunDraft {
  when: When;
  startsAt: Date;
  minutes: number;
  /** Null while the run is still going (it starts now). */
  outcome: Outcome | null;
  material: PickedMaterial;
  /** The typed amount, with a decimal comma. */
  amount: string;
  /** For filament from stock: the spool it came from (required). */
  spool: TerminalStaffSpool | null;
}

export const whenLabels: Record<When, string> = {
  now: 'Starts now',
  past: 'Already done',
};

export const outcomeLabels: Record<Outcome, string> = {
  successful: 'Succeeded',
  failed: 'Failed',
};

export function materialName(material: PickedMaterial) {
  return material.kind === 'stock'
    ? material.material.name
    : `own: ${material.label || material.materialType?.name || 'material'}`;
}

export function materialUnit(material: PickedMaterial) {
  if (material.kind === 'stock') return articleUnitLabel(material.material.unit, material.material.countLabel);
  return material.materialType ? unitSymbol(material.materialType.unit) : 'g';
}

/** Filament from stock is always booked from a spool on the kiosk. */
export function needsSpool(material: PickedMaterial | null) {
  return material?.kind === 'stock' && material.material.kind === 'filament';
}

const dateTime = (date: Date) =>
  date.toLocaleString([], { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export function describeManualRun(run: ManualRunDraft) {
  const start = run.when === 'now' ? new Date() : run.startsAt;
  const end = new Date(start.getTime() + run.minutes * 60_000);
  const time =
    run.when === 'now'
      ? `runs until ${dateTime(end)}`
      : `${dateTime(start)} – ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const from = run.spool ? ` from ${run.spool.displayId}` : '';
  const outcome = run.outcome ? ` · ${outcomeLabels[run.outcome]}` : '';
  return `${time}${outcome} · ${run.amount} ${materialUnit(run.material)} ${materialName(run.material)}${from}`;
}

/** The API input of a finished draft. */
export function toRunInput(run: ManualRunDraft): TerminalStaffRunInput {
  const quantity = amountToDecimal(run.amount) ?? '0';
  return {
    ...(run.when === 'past' ? { startsAt: run.startsAt.toISOString() } : {}),
    durationMinutes: run.minutes,
    ...(run.when === 'past' && run.outcome ? { outcome: run.outcome } : {}),
    usage:
      run.material.kind === 'stock'
        ? {
            source: 'stock',
            materialId: run.material.material.id,
            ...(run.spool ? { spoolId: run.spool.id } : {}),
            quantity,
          }
        : {
            source: 'own',
            ...(run.material.label ? { label: run.material.label } : {}),
            ...(run.material.materialType ? { materialTypeId: run.material.materialType.id } : {}),
            quantity,
          },
  };
}

/** The draft of a stored manual run, for changing it; null when its material is no longer offered. */
export function draftFromRun(
  run: TerminalStaffRun,
  catalog: {
    materials: TerminalStaffMaterial[];
    spools: TerminalStaffSpool[];
    materialTypes: TerminalStaffMaterialType[];
  },
): Partial<ManualRunDraft> {
  const startsAt = new Date(run.startedAt);
  const minutes = Math.max(1, Math.round(run.durationSeconds / 60));
  const outcome = run.outcome === 'successful' || run.outcome === 'failed' ? run.outcome : null;
  const draft: Partial<ManualRunDraft> = {
    when: run.state === 'running' && !run.outcome ? 'now' : 'past',
    startsAt,
    minutes,
    outcome,
  };
  const usage = run.usages[0];
  if (!usage) return draft;
  draft.amount = decimalToAmount(usage.quantity);
  if (usage.ownership === 'external') {
    draft.material = {
      kind: 'own',
      label: usage.name,
      materialType: catalog.materialTypes.find((type) => type.id === usage.materialTypeId) ?? null,
    };
  } else {
    const material = catalog.materials.find((item) => item.id === usage.materialId);
    if (material) draft.material = { kind: 'stock', material };
    draft.spool = catalog.spools.find((spool) => spool.id === usage.spoolId) ?? null;
  }
  return draft;
}
