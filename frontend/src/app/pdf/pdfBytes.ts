/** Thrown when a PDF URL answered with something else, typically an HTML page a kiosk browser put in its place. */
export class NotAPdfError extends Error {
  constructor() {
    super('The response is not a PDF document');
    this.name = 'NotAPdfError';
  }
}

const signature = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/**
 * Throws NotAPdfError unless the bytes carry the PDF signature, which readers accept anywhere in the first 1024 bytes.
 * Fully Kiosk's "View Remote PDF Files" option, for example, answers every request for a URL ending in .pdf with its
 * own HTML viewer page, which pdf.js would otherwise report only as a broken document.
 */
export function assertPdfBytes(data: Uint8Array) {
  const end = Math.min(data.length, 1024) - signature.length;
  for (let start = 0; start <= end; start += 1) {
    if (signature.every((byte, offset) => data[start + offset] === byte)) return;
  }
  throw new NotAPdfError();
}
