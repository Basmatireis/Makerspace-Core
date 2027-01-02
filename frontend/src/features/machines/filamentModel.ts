import type {
  FilamentSpool,
  PrinterInputUnit,
  PrinterLiveStatusSnapshot,
  PrinterLiveStatusTray,
  PrinterProfile,
  PrinterSlot,
} from '../../api/generated/models';
import { colorsClearlyDiffer, reportedToMaterialHex } from '../machinelogbook/colors';
import { nfcTagOf, spoolMatchesTag, trayIdentifier } from '../machinelogbook/components/spoolShared';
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

/** "PLA" of "PLA Basic", "PETG" of "PETG-CF": enough to tell materials apart. */
const materialOf = (name: string) => /^[a-z]+/i.exec(name.trim())?.[0].toUpperCase() ?? '';
/** How well a spool matches the material and colour that a printer reads: 0 fits, 1 another colour, 2 another material. */
export function fitOf(tray: PrinterLiveStatusTray, spool: Pick<FilamentSpool, 'materialTypeName' | 'colorHex'>) {
  const read = tray.materialType ? materialOf(tray.materialType) : '';
  if (read && read !== materialOf(spool.materialTypeName)) return 2;
  return colorsClearlyDiffer(spool.colorHex, trayColor(tray)) ? 1 : 0;
}

/** Filament and colour of a reading as one text, the way Core remembers one that staff accepted for a spool. */
export const readingKey = (tray: PrinterLiveStatusTray) =>
  `${tray.subBrand ?? tray.materialType ?? ''}|${(tray.colorHex ?? '').toUpperCase()}`;

/**
 * Why what a printer reads in a slot needs somebody:
 * `spool` the tag of another registered spool, `tag` a tag that nobody registered, `link` such a tag where a spool
 * without one is mounted that fits, `none` another filament without a tag, `changed` the tag of the mounted spool with
 * another filament, `empty` nothing in the slot although a spool is mounted.
 */
export type Reading = {
  how: 'spool' | 'tag' | 'link' | 'none' | 'changed' | 'empty';
  tray: PrinterLiveStatusTray;
  /** What to say: `lead`, the filament in bold, `tail`. */
  lead: string;
  name: string;
  tail?: string;
  hex?: string;
  /** The step that puts it right. */
  step: string;
  /** The registered spool whose tag it is. */
  own?: FilamentSpool;
};

/**
 * What the printer reads in a slot when that is not what is mounted there, or null when all is well. `spools` are the
 * active spools; while they load, tags are not judged.
 */
export function readingOf(
  { slot, tray, spool }: Pick<SlotRow, 'slot' | 'tray' | 'spool'>,
  spools: readonly FilamentSpool[] | undefined,
): Reading | null {
  if (!tray) return null;
  // The mounted spool is not loaded yet or may not be read.
  if (slot.spoolId && !spool) return null;
  const base = { tray, lead: 'Printer reads', name: trayName(tray), hex: trayColor(tray) };
  if (tray.empty) return spool ? { ...base, how: 'empty', name: 'nothing', hex: undefined, step: 'Unmount' } : null;
  if (spool && spoolMatchesTag(spool, tray)) {
    const accepted = spool.acceptedReading !== null && spool.acceptedReading === readingKey(tray);
    return fitOf(tray, spool) === 0 || accepted
      ? null
      : { ...base, how: 'changed', lead: 'Same tag, but', step: 'Check' };
  }
  const own = spools?.find((item) => spoolMatchesTag(item, tray));
  if (own) return { ...base, how: 'spool', name: own.materialName, own, step: isTaken(slot) ? 'Remount' : 'Mount' };
  // A customer's own filament is never one of our spools.
  if (isTaken(slot) && !spool) return null;
  if (trayIdentifier(tray)) {
    if (!spools) return null;
    if (!spool) return { ...base, how: 'tag', tail: 'not registered', step: 'Register' };
    return !nfcTagOf(spool) && fitOf(tray, spool) === 0
      ? { ...base, how: 'link', name: 'a new tag', hex: undefined, tail: 'that fits this spool', step: 'Link tag' }
      : { ...base, how: 'tag', tail: 'not registered', step: 'Unmount & register' };
  }
  if (spool && fitOf(tray, spool) === 0) return null;
  return { ...base, how: 'none', tail: 'without a tag', step: spool ? 'Change' : 'Mount' };
}

/** The reading in one sentence. */
export const readingText = ({ lead, name, tail }: Reading) => [lead, name, tail].filter(Boolean).join(' ');

/** Spools that fit what the printer reads first. */
export function byFit(tray: PrinterLiveStatusTray | null) {
  const rank = (spool: FilamentSpool) => (!isLoaded(tray) || spoolMatchesTag(spool, tray) ? 0 : 1 + fitOf(tray, spool));
  return (a: FilamentSpool, b: FilamentSpool) =>
    rank(a) - rank(b) || a.displayId.localeCompare(b.displayId, 'en', { numeric: true });
}
