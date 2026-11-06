/**
 * Brother P-touch raster protocol for the PT-D600 (USB 04f9:2074, 180 dpi, 128-pin head), as used by the open-source
 * ptouch-print driver: ESC @, PackBits mode, raster mode, one raster line per tape column, then print and cut.
 */

export const BROTHER_VENDOR_ID = 0x04f9;
export const PT_D600_PRODUCT_ID = 0x2074;
/** Pins of the print head; every raster line carries this many bits. */
export const HEAD_PINS = 128;
export const DOTS_PER_MM = 180 / 25.4;

/** Printable pins per tape width in mm; the print area is centred on the head. */
const TAPE_PINS: Record<number, number> = { 4: 24, 6: 32, 9: 52, 12: 76, 18: 120, 24: 128 };

export const tapePins = (widthMm: number): number | null => TAPE_PINS[widthMm] ?? null;

export const INIT = [0x1b, 0x40];
export const STATUS_REQUEST = [0x1b, 0x69, 0x53];
const PACKBITS = [0x4d, 0x02];
const RASTER_MODE = [0x1b, 0x69, 0x52, 0x01];
const BLANK_LINE = 0x5a;
const PRINT_AND_CUT = 0x1a;

/** A one-bit image, row-major, `1` for a printed dot. Rows run across the tape, columns along it. */
export type Bitmap = { width: number; height: number; dots: Uint8Array };

/** Encodes one label as a complete print job. */
export function encodeJob(bitmap: Bitmap): Uint8Array<ArrayBuffer> {
  if (bitmap.height > HEAD_PINS) throw new Error('The label is higher than the print head.');
  const bytesPerLine = HEAD_PINS / 8;
  const offset = HEAD_PINS / 2 - Math.floor(bitmap.height / 2);
  const out: number[] = [...INIT, ...PACKBITS, ...RASTER_MODE];
  const line = new Uint8Array(bytesPerLine);
  for (let x = 0; x < bitmap.width; x++) {
    line.fill(0);
    let blank = true;
    for (let y = 0; y < bitmap.height; y++) {
      if (!bitmap.dots[y * bitmap.width + x]) continue;
      // The top row of the image goes to the highest pin, which is the most significant bit of the first byte.
      const pin = offset + (bitmap.height - 1 - y);
      line[bytesPerLine - 1 - (pin >> 3)] |= 1 << (pin & 7);
      blank = false;
    }
    if (blank) {
      out.push(BLANK_LINE);
    } else {
      // A single literal PackBits run: G, payload length (2 bytes, little endian), run header, data.
      out.push(0x47, bytesPerLine + 1, 0x00, bytesPerLine - 1, ...line);
    }
  }
  out.push(PRINT_AND_CUT);
  return Uint8Array.from(out);
}

export type PrinterStatus = {
  /** Loaded tape width in mm, 0 without tape. */
  tapeWidthMm: number;
  /** Status type: 0 reply to a request, 1 printing completed, 2 error, 6 phase change. */
  type: number;
  errors: string[];
};

const ERRORS_1: [number, string][] = [
  [0x01, 'No tape is loaded.'],
  [0x02, 'The tape has run out.'],
  [0x04, 'The cutter is jammed.'],
  [0x08, 'The batteries are weak.'],
  [0x10, 'The printer is busy.'],
  [0x40, 'The wrong power adapter is connected.'],
];
const ERRORS_2: [number, string][] = [
  [0x01, 'The tape cassette must be replaced.'],
  [0x04, 'A communication error occurred.'],
  [0x10, 'The cassette cover is open.'],
  [0x20, 'The printer is overheated.'],
  [0x80, 'The printer reports a system error.'],
];

/** Parses the 32-byte status block; null for anything else. */
export function parseStatus(bytes: Uint8Array): PrinterStatus | null {
  if (bytes.length < 32 || bytes[0] !== 0x80 || bytes[1] !== 0x20) return null;
  const errors = [
    ...ERRORS_1.filter(([bit]) => bytes[8] & bit).map(([, text]) => text),
    ...ERRORS_2.filter(([bit]) => bytes[9] & bit).map(([, text]) => text),
  ];
  return { tapeWidthMm: bytes[10], type: bytes[18], errors };
}
