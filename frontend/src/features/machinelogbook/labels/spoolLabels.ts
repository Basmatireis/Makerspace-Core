import { useSyncExternalStore } from 'react';
import type { FilamentSpool } from '../../../api/generated/models';
import { machineLogbookPaths } from '../shared/paths';
import { BROTHER_VENDOR_ID, PT_D600_PRODUCT_ID } from './ptouch';

/** What a spool label shows. `url` opens the spool page and becomes the QR code. */
export type SpoolLabel = { displayId: string; title: string; url: string };

export const spoolLabel = (spool: Pick<FilamentSpool, 'id' | 'displayId' | 'materialName'>): SpoolLabel => ({
  displayId: spool.displayId,
  title: spool.materialName,
  url: new URL(machineLogbookPaths.spool(spool.id), window.location.origin).href,
});

// WebUSB is in Chromium browsers only and not in TypeScript's DOM library; these are the parts used here.
type UsbEndpoint = { endpointNumber: number; direction: 'in' | 'out'; type: string };
type UsbInterface = { interfaceNumber: number; alternate: { endpoints: UsbEndpoint[] } };
export type UsbDevice = {
  vendorId: number;
  productId: number;
  opened: boolean;
  configuration: { interfaces: UsbInterface[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(number: number): Promise<void>;
  releaseInterface(number: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status: string }>;
  transferIn(endpoint: number, length: number): Promise<{ status: string; data?: DataView }>;
};
type Usb = {
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(options: { filters: { vendorId: number; productId?: number }[] }): Promise<UsbDevice>;
};

const usb = (): Usb | undefined => (navigator as Navigator & { usb?: Usb }).usb;

/** Whether this browser can talk to a USB label printer (Chrome and Edge on Windows, macOS and Linux). */
export const labelPrintingSupported = () => typeof navigator !== 'undefined' && Boolean(usb());

/** A failure the person can act on; its message is shown as is. */
export class LabelPrintError extends Error {}

/**
 * The connected PT-D600. A printer this browser was allowed to use before is found without asking; otherwise, with
 * `prompt`, the browser's device chooser opens, which only works directly in a click.
 */
export async function findPrinter({ prompt }: { prompt: boolean }): Promise<UsbDevice | null> {
  const api = usb();
  if (!api) throw new LabelPrintError('Label printing needs Chrome or Edge.');
  const known = (await api.getDevices()).find(
    (device) => device.vendorId === BROTHER_VENDOR_ID && device.productId === PT_D600_PRODUCT_ID,
  );
  if (known) return known;
  if (!prompt) return null;
  try {
    return await api.requestDevice({ filters: [{ vendorId: BROTHER_VENDOR_ID, productId: PT_D600_PRODUCT_ID }] });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return null;
    throw new LabelPrintError('The browser did not allow access to the label printer.');
  }
}

/**
 * Prints one label per spool on the PT-D600. Returns false when no printer was chosen. Throws `LabelPrintError` with a
 * message for the person.
 */
export async function printSpoolLabels(
  spools: Pick<FilamentSpool, 'id' | 'displayId' | 'materialName'>[],
  { prompt }: { prompt: boolean },
): Promise<boolean> {
  const device = await findPrinter({ prompt });
  if (!device) return false;
  const { printLabels } = await import('./printJob');
  const tape = await printLabels(device, spools.map(spoolLabel));
  rememberTape(tape);
  return true;
}

// Preferences ------------------------------------------------------------------------------------------------------

// Both are per-browser conveniences (whether to print after saving, the tape last seen for the preview), never
// private data.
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

let auto = read(AUTO_KEY) !== 'false';

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Whether labels print right after spools are created; on unless the person turned it off in this browser. */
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

/** The tape width the printer reported last, for previews; 24 mm until a printer was seen. */
export const lastTapeMm = () => Number(read(TAPE_KEY)) || 24;

const rememberTape = (widthMm: number) => write(TAPE_KEY, String(widthMm));
