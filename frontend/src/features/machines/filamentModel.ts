import type {
  FilamentSpool,
  PrinterInputUnit,
  PrinterLiveStatusSnapshot,
  PrinterLiveStatusTray,
  PrinterProfile,
  PrinterSlot,
} from '../../api/generated/models';
import { colorsClearlyDiffer, reportedToMaterialHex } from '../machinelogbook/colors';
import { spoolMatchesTag, trayIdentifier } from '../machinelogbook/components/spoolShared';
import { trayFor } from '../machinelogbook/printerSetup';

/** A slot with what the printer reads in it and the spool mounted there. */
export type SlotRow = {
  id: string;
  slot: PrinterSlot;
  unit: PrinterInputUnit;
  /** What the printer reports for it; null when it reports nothing or the slot is not mapped. */
  tray: PrinterLiveStatusTray | null;
  spool?: FilamentSpool;
};

/** A spool or customer filament is mounted in it. */
export const isTaken = (slot: PrinterSlot) => Boolean(slot.assignmentId || slot.spoolId);

/** The slots in use, by input unit and position. */
export function slotRows(
  profile: PrinterProfile,
  detection: PrinterLiveStatusSnapshot | null,
  mounted: readonly FilamentSpool[],
): SlotRow[] {
  return profile.inputUnits
    .filter((unit) => unit.enabled)
    .sort((a, b) => a.position - b.position)
    .flatMap((unit) =>
      profile.slots
        .filter((slot) => slot.inputUnitId === unit.id && slot.status !== 'retired')
        .sort((a, b) => a.position - b.position)
        .map((slot) => ({
          id: slot.id,
          slot,
          unit,
          tray: trayFor(detection, unit.externalIdentifier ?? null, slot.externalIdentifier ?? null),
          spool: slot.spoolId ? mounted.find((spool) => spool.id === slot.spoolId) : undefined,
        })),
    );
}

export const isLoaded = (tray: PrinterLiveStatusTray | null): tray is PrinterLiveStatusTray =>
  Boolean(tray && !tray.empty);
export const trayName = (tray: PrinterLiveStatusTray) => tray.subBrand ?? tray.materialType ?? 'Unknown material';
export const trayColor = (tray: PrinterLiveStatusTray) =>
  tray.colorHex ? reportedToMaterialHex(tray.colorHex) : undefined;

export type Mismatch = 'Nothing loaded' | 'Other spool' | 'Other material' | 'Other colour';

/** "PLA" of "PLA Basic", "PETG" of "PETG-CF": enough to tell materials apart. */
const materialOf = (name: string) => /^[a-z]+/i.exec(name.trim())?.[0].toUpperCase() ?? '';

/** How a spool differs from what the printer reads: the tag decides, without one the material and the colour. */
export function mismatchOf(tray: PrinterLiveStatusTray | null, spool: FilamentSpool): Mismatch | null {
  if (!tray) return null;
  if (tray.empty) return 'Nothing loaded';
  if (spoolMatchesTag(spool, tray)) return null;
  const read = tray.materialType ? materialOf(tray.materialType) : '';
  if (read && read !== materialOf(spool.materialTypeName)) return 'Other material';
  if (colorsClearlyDiffer(spool.colorHex, trayColor(tray))) return 'Other colour';
  // The same material and colour, but the printer reads a tag that is another one than the spool's own.
  const tagged = spool.identifiers.some((item) => item.kind === 'nfc' || item.kind === 'bambu_tray_uuid');
  return trayIdentifier(tray) && tagged ? 'Other spool' : null;
}

/** Spools that fit what the printer reads first. */
export function byFit(tray: PrinterLiveStatusTray | null) {
  const rank = (spool: FilamentSpool) => {
    if (!isLoaded(tray)) return 0;
    if (spoolMatchesTag(spool, tray)) return 0;
    const mismatch = mismatchOf(tray, spool);
    return mismatch === null ? 1 : mismatch === 'Other material' ? 3 : 2;
  };
  return (a: FilamentSpool, b: FilamentSpool) =>
    rank(a) - rank(b) || a.displayId.localeCompare(b.displayId, 'en', { numeric: true });
}
