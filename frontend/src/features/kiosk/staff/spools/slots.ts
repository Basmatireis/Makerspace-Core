import type {
  TerminalStaffMaterial,
  TerminalStaffPrinter,
  TerminalStaffPrinterSlot,
  TerminalStaffPrinterState,
  TerminalStaffSlotCondition,
  TerminalStaffSlotSpool,
  TerminalStaffTrayReport,
} from '../../../../api/generated/models';
import { colorsClearlyDiffer } from '../../../machinelogbook/colors';

export const stateTag: Record<
  TerminalStaffPrinterState,
  { type: 'blue' | 'green' | 'red' | 'gray' | 'purple'; label: string }
> = {
  printing: { type: 'blue', label: 'Printing' },
  paused: { type: 'purple', label: 'Paused' },
  idle: { type: 'green', label: 'Idle' },
  error: { type: 'red', label: 'Error' },
  offline: { type: 'gray', label: 'Offline' },
};

/** Slots that need a hand, with the colour of how urgent: red mismatch, yellow untagged filament, blue a tag. */
export const attentionKind: Partial<Record<TerminalStaffSlotCondition, 'error' | 'warning' | 'info'>> = {
  mismatch: 'error',
  untagged: 'warning',
  new_tag: 'info',
  detected_spool: 'info',
};

export const needsHand = (slot: TerminalStaffPrinterSlot) => attentionKind[slot.condition] !== undefined;

export const attentionCount = (printer: TerminalStaffPrinter) => printer.slots.filter(needsHand).length;

/** Printers that need a hand (an error or a slot) first, otherwise in the server's order (by name). */
export function orderPrinters(printers: TerminalStaffPrinter[]) {
  const urgent = (printer: TerminalStaffPrinter) => printer.state === 'error' || attentionCount(printer) > 0;
  return [...printers].sort((a, b) => Number(urgent(b)) - Number(urgent(a)));
}

/** The slot as a card names it: input unit and slot. */
export const slotLabel = (slot: Pick<TerminalStaffPrinterSlot, 'inputUnitName' | 'name'>) =>
  `${slot.inputUnitName} · ${slot.name}`;

/** The short label under a slot's colour dot on a printer tile: "1" for "Slot 1", "Ext" for "External". */
export function shortSlotLabel(slot: Pick<TerminalStaffPrinterSlot, 'name'>) {
  const name = slot.name.trim();
  if (/^external/i.test(name)) return 'Ext';
  if (/^spool holder/i.test(name)) return 'Spool';
  return name.replace(/^(slot|ams|tray)\s+/i, '');
}

/** A spool as a card shows it: the colour as headline, material and brand below. */
export function describeSpool(spool: TerminalStaffSlotSpool) {
  return {
    colour: spool.colorName ?? spool.materialName,
    detail: [[spool.materialTypeName, spool.variant].filter(Boolean).join(' '), spool.manufacturer]
      .filter(Boolean)
      .join(' · '),
    hex: spool.colorHex ?? undefined,
  };
}

/** What the printer reports, shown like a spool: the known spool, or the material and colour it reads. */
export function describeReport(report: TerminalStaffTrayReport) {
  if (report.spool) return describeSpool(report.spool);
  return {
    colour: report.subBrand ?? report.materialType ?? 'Unknown filament',
    detail: [report.materialType, 'reported by the printer'].filter(Boolean).join(' · '),
    hex: report.colorHex ?? undefined,
  };
}

/** The colour a slot shows on the overview: the mounted spool's, else what the printer reports. */
export function slotHex(slot: TerminalStaffPrinterSlot) {
  if (slot.spool) return slot.spool.colorHex ?? undefined;
  if (slot.ownFilament) return undefined;
  return slot.report?.spool?.colorHex ?? slot.report?.colorHex ?? undefined;
}

/**
 * Whether a tag the printer reports can belong to an article: same material (its first word starts the article's
 * material type) and no clearly different colour. A tag that reports neither fits any article. The server compares
 * a mounted spool with the printer's report by the same rule.
 */
export function reportFitsArticle(
  report: Pick<TerminalStaffTrayReport, 'materialType' | 'colorHex'>,
  article: Pick<TerminalStaffMaterial, 'materialTypeName' | 'colorHex'>,
) {
  const word = (report.materialType ?? '').toLowerCase().split(/[\s-]/)[0];
  const sameType = !word || article.materialTypeName.toLowerCase().startsWith(word);
  return sameType && !colorsClearlyDiffer(article.colorHex, report.colorHex);
}

/** The material type of the catalog a reported material belongs to, to preselect it in the article table. */
export function reportedCategory(
  materialType: string | null | undefined,
  types: Array<{ id: string; name: string }>,
): string | null {
  const word = (materialType ?? '').toLowerCase().split(/[\s-]/)[0];
  if (!word) return null;
  return types.find((type) => type.name.toLowerCase().startsWith(word))?.id ?? null;
}
