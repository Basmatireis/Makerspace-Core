import { useSyncExternalStore } from 'react';
import type { FilamentSpool } from '../../../api/generated/models';
import { machineLogbookPaths } from '../shared/paths';

/** What a spool label shows. `url` opens the spool page and becomes the QR code. */
export type SpoolLabel = { displayId: string; title: string; url: string };
export type LabelSpool = Pick<FilamentSpool, 'id' | 'displayId' | 'materialName'>;

export const spoolLabel = (spool: LabelSpool): SpoolLabel => ({
  displayId: spool.displayId,
  title: spool.materialName,
  url: new URL(machineLogbookPaths.spool(spool.id), window.location.origin).href,
});

/** Tape widths of the Brother P-touch D600. */
export const tapeWidths = [6, 9, 12, 18, 24] as const;
export type TapeMm = (typeof tapeWidths)[number];

/** The height the D600 prints on a tape: its 128-pin head covers 18 mm, narrower tapes keep a margin. */
const PRINTABLE: Record<TapeMm, number> = { 6: 4.5, 9: 7.3, 12: 10.7, 18: 16.9, 24: 18 };
export const printableMm = (tape: TapeMm) => PRINTABLE[tape];

/** Opens the print dialog with one label per spool, sized to the chosen tape. */
export async function printSpoolLabels(spools: LabelSpool[]): Promise<void> {
  const { printLabels } = await import('./labelDocument');
  await printLabels(spools.map(spoolLabel), tape);
}

// Preferences ------------------------------------------------------------------------------------------------------

// Both are per-browser conveniences (whether to print after saving, the loaded tape), never private data.
const AUTO_KEY = 'makerspace.spoolLabels.auto';
const TAPE_KEY = 'makerspace.spoolLabels.tapeMm';
const listeners = new Set<() => void>();

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked; the choice holds for this page only.
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

let auto = read(AUTO_KEY) !== 'false';
const storedTape = Number(read(TAPE_KEY));
let tape: TapeMm = tapeWidths.find((width) => width === storedTape) ?? 24;

/** Whether the print dialog opens right after spools are created; on unless turned off in this browser. */
export function useAutoPrintLabels(): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(subscribe, () => auto);
  return [
    value,
    (next) => {
      auto = next;
      write(AUTO_KEY, String(next));
    },
  ];
}

/** The tape loaded in the printer used from this browser; 24 mm until someone chooses another. */
export function useLabelTape(): [TapeMm, (value: TapeMm) => void] {
  const value = useSyncExternalStore(subscribe, () => tape);
  return [
    value,
    (next) => {
      tape = next;
      write(TAPE_KEY, String(next));
    },
  ];
}
