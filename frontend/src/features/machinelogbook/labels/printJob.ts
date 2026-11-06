import { renderLabel, bitmapToDataUrl } from './labelImage';
import { encodeJob, INIT, parseStatus, STATUS_REQUEST, tapePins, type PrinterStatus } from './ptouch';
import { LabelPrintError, type SpoolLabel, type UsbDevice } from './spoolLabels';

const STATUS_TIMEOUT = 3000;
/** How long one label may take until the printer reports it done; it prints about 20 mm per second. */
const PRINT_TIMEOUT = 20000;

const wait = (ms: number) => new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms));

/** One claimed connection to the printer. Status blocks arrive on the in endpoint, unasked after each label. */
class Connection {
  private pending: Promise<PrinterStatus | null> | null = null;

  constructor(
    private readonly device: UsbDevice,
    private readonly out: number,
    private readonly in_: number,
  ) {}

  send(bytes: Uint8Array<ArrayBuffer>) {
    return this.device.transferOut(this.out, bytes);
  }

  /** The next status block, or null when none arrives in time. A read still running is kept for the next call. */
  async next(timeout: number): Promise<PrinterStatus | null> {
    this.pending ??= this.device.transferIn(this.in_, 32).then(
      (result) =>
        result.data
          ? parseStatus(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength))
          : null,
      // Closing the device cancels a read still running.
      () => null,
    );
    const status = await Promise.race([this.pending, wait(timeout).then(() => undefined)]);
    if (status === undefined) return null;
    this.pending = null;
    return status;
  }

  async status(): Promise<PrinterStatus> {
    await this.send(Uint8Array.from([...INIT, ...STATUS_REQUEST]));
    // Notifications from an earlier print may still be queued before the reply.
    for (let attempt = 0; attempt < 5; attempt++) {
      const status = await this.next(STATUS_TIMEOUT);
      if (!status) break;
      if (status.type === 0) return status;
    }
    throw new LabelPrintError('The label printer does not answer. Switch it off and on and try again.');
  }
}

async function connect(device: UsbDevice) {
  try {
    if (!device.opened) await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
  } catch {
    throw new LabelPrintError('The label printer could not be opened. Check that it is switched on and connected.');
  }
  const iface = device.configuration?.interfaces.find((item) =>
    item.alternate.endpoints.some((endpoint) => endpoint.type === 'bulk'),
  );
  const out = iface?.alternate.endpoints.find((item) => item.type === 'bulk' && item.direction === 'out');
  const in_ = iface?.alternate.endpoints.find((item) => item.type === 'bulk' && item.direction === 'in');
  if (!iface || !out || !in_) throw new LabelPrintError('This USB device is not a supported label printer.');
  try {
    await device.claimInterface(iface.interfaceNumber);
  } catch {
    throw new LabelPrintError(
      'Another program or driver is using the label printer. On Windows it needs the WinUSB driver once; see Help → Inventory and filament spools.',
    );
  }
  return { iface: iface.interfaceNumber, connection: new Connection(device, out.endpointNumber, in_.endpointNumber) };
}

/** Prints the labels one after another and returns the tape width in mm. */
export async function printLabels(device: UsbDevice, labels: SpoolLabel[]): Promise<number> {
  const { iface, connection } = await connect(device);
  try {
    const status = await connection.status();
    if (status.errors.length > 0) throw new LabelPrintError(status.errors.join(' '));
    const pins = tapePins(status.tapeWidthMm);
    if (!pins) throw new LabelPrintError(`Tape of ${status.tapeWidthMm} mm is not supported.`);
    for (const label of labels) {
      await connection.send(encodeJob(renderLabel(label, pins)));
      // Wait for the printer to finish this label before the next; it reports completion or an error.
      for (;;) {
        const report = await connection.next(PRINT_TIMEOUT);
        if (!report || report.type === 1) break;
        if (report.type === 2)
          throw new LabelPrintError(report.errors.join(' ') || 'The printer stopped with an error.');
      }
    }
    return status.tapeWidthMm;
  } finally {
    await device.releaseInterface(iface).catch(() => undefined);
    await device.close().catch(() => undefined);
  }
}

/** Preview images of the labels as they print on tape `tapeMm` wide. */
export function previewLabels(labels: SpoolLabel[], tapeMm: number): string[] {
  const pins = tapePins(tapeMm) ?? 128;
  return labels.map((label) => bitmapToDataUrl(renderLabel(label, pins)));
}
