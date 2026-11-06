import QRCode from 'qrcode';
import { DOTS_PER_MM, type Bitmap } from './ptouch';
import type { SpoolLabel } from './spoolLabels';

/** The PT-D600 cuts labels longer than about 73 mm short when sent without a length; stay below that. */
const MAX_LENGTH = Math.floor(70 * DOTS_PER_MM);
const FONT = '"IBM Plex Sans", Arial, Helvetica, sans-serif';
/** Below this tape height a QR code is too small to scan; the label shows text only. */
const MIN_QR_HEIGHT = 64;

function fitFont(context: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number) {
  let px = Math.floor(size);
  for (; px > 10; px--) {
    context.font = `${weight} ${px}px ${FONT}`;
    if (context.measureText(text).width <= maxWidth) break;
  }
  context.font = `${weight} ${px}px ${FONT}`;
  return px;
}

function ellipsize(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/**
 * Draws a spool label for a tape `height` dots high: a QR code to the spool page on the left when the tape is wide
 * enough, then the spool ID in bold and the article below it. Returns the one-bit image the printer takes.
 */
export function renderLabel(label: SpoolLabel, height: number): Bitmap {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw labels.');
  const margin = Math.max(2, Math.round(height * 0.06));

  let qr: { size: number; scale: number; data: Uint8Array } | null = null;
  if (height >= MIN_QR_HEIGHT) {
    const { modules } = QRCode.create(label.url, { errorCorrectionLevel: 'L' });
    const scale = Math.floor((height - 2 * margin) / modules.size);
    if (scale >= 2) qr = { size: modules.size, scale, data: modules.data };
  }
  const qrWidth = qr ? qr.size * qr.scale : 0;
  const textLeft = margin + (qr ? qrWidth + 2 * margin : 0);
  const textMax = MAX_LENGTH - textLeft - margin;

  const twoLines = height >= MIN_QR_HEIGHT && Boolean(label.title);
  const usable = height - 2 * margin;
  const idPx = fitFont(context, label.displayId, 700, twoLines ? usable * 0.5 : usable * 0.8, textMax);
  const idWidth = context.measureText(label.displayId).width;
  let titlePx = 0;
  let title = '';
  let titleWidth = 0;
  if (twoLines) {
    titlePx = fitFont(context, label.title, 400, Math.min(usable * 0.32, idPx * 0.8), textMax);
    title = ellipsize(context, label.title, textMax);
    titleWidth = context.measureText(title).width;
  }

  const width = Math.min(MAX_LENGTH, Math.ceil(textLeft + Math.max(idWidth, titleWidth) + margin));
  canvas.width = width;
  canvas.height = height;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#000';
  if (qr) {
    const top = Math.floor((height - qrWidth) / 2);
    for (let row = 0; row < qr.size; row++)
      for (let column = 0; column < qr.size; column++)
        if (qr.data[row * qr.size + column])
          context.fillRect(margin + column * qr.scale, top + row * qr.scale, qr.scale, qr.scale);
  }
  context.textBaseline = 'middle';
  if (twoLines) {
    const gap = Math.round(usable * 0.06);
    const block = idPx + gap + titlePx;
    const top = margin + (usable - block) / 2;
    context.font = `700 ${idPx}px ${FONT}`;
    context.fillText(label.displayId, textLeft, top + idPx / 2);
    context.font = `400 ${titlePx}px ${FONT}`;
    context.fillText(title, textLeft, top + idPx + gap + titlePx / 2);
  } else {
    context.font = `700 ${idPx}px ${FONT}`;
    context.fillText(label.displayId, textLeft, height / 2);
  }

  const pixels = context.getImageData(0, 0, width, height).data;
  const dots = new Uint8Array(width * height);
  for (let index = 0; index < dots.length; index++) {
    const offset = index * 4;
    dots[index] = pixels[offset] + pixels[offset + 1] + pixels[offset + 2] < 384 ? 1 : 0;
  }
  return { width, height, dots };
}

/** The label as the printer will print it, for a preview image. */
export function bitmapToDataUrl(bitmap: Bitmap): string {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const image = context.createImageData(bitmap.width, bitmap.height);
  for (let index = 0; index < bitmap.dots.length; index++) {
    const value = bitmap.dots[index] ? 0 : 255;
    image.data.set([value, value, value, 255], index * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
