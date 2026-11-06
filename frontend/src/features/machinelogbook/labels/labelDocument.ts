import QRCode from 'qrcode';
import { qrModulesToPath } from '../../auth/mfa/qrPath';
import { printableMm, type SpoolLabel, type TapeMm } from './spoolLabels';

const FONT = 'Arial, Helvetica, sans-serif';
const PAD = 2;
const GAP = 2;
/** The text column stays this short so labels do not grow too long; long IDs get a smaller font. */
const MAX_TEXT = 52;
const MIN_FONT = 1.6;
const PX_PER_MM = 96 / 25.4;
const SVG_NS = 'http://www.w3.org/2000/svg';

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Text width in mm; estimated where the browser cannot measure (tests). */
function textWidth(text: string, sizeMm: number, weight: number) {
  if (measureContext === undefined) measureContext = document.createElement('canvas').getContext('2d');
  if (!measureContext) return text.length * sizeMm * 0.6;
  measureContext.font = `${weight} ${sizeMm * PX_PER_MM}px ${FONT}`;
  return measureContext.measureText(text).width / PX_PER_MM;
}

function fit(text: string, sizeMm: number, weight: number) {
  let size = sizeMm;
  while (size > MIN_FONT && textWidth(text, size, weight) > MAX_TEXT) size -= 0.2;
  return size;
}

function ellipsize(text: string, sizeMm: number, weight: number) {
  if (textWidth(text, sizeMm, weight) <= MAX_TEXT) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}…`, sizeMm, weight) > MAX_TEXT) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

type Layout = {
  label: SpoolLabel;
  tape: TapeMm;
  printable: number;
  qr: { path: string; extent: number } | null;
  id: { size: number };
  title: { text: string; size: number } | null;
  length: number;
};

/** Sizes in mm: the QR code (on 18 and 24 mm tape, where it scans) fills the printable height, the text follows. */
function layout(label: SpoolLabel, tape: TapeMm): Layout {
  const printable = printableMm(tape);
  let qr: Layout['qr'] = null;
  if (tape >= 18) {
    const { modules } = QRCode.create(label.url, { errorCorrectionLevel: 'L' });
    qr = { path: qrModulesToPath(modules.data, modules.size, 0), extent: modules.size };
  }
  const twoLines = tape >= 12 && Boolean(label.title);
  const id = { size: fit(label.displayId, printable * (twoLines ? 0.44 : 0.8), 700) };
  let title: Layout['title'] = null;
  if (twoLines) {
    const size = Math.min(printable * 0.3, id.size * 0.8);
    title = { text: ellipsize(label.title, size, 400), size };
  }
  const text = Math.max(textWidth(label.displayId, id.size, 700), title ? textWidth(title.text, title.size, 400) : 0);
  const length = Math.ceil(PAD + (qr ? printable + GAP : 0) + text + PAD);
  return { label, tape, printable, qr, id, title, length };
}

const mm = (value: number, scale: number) => `${(value * scale).toFixed(2)}mm`;

/** One label as elements of `doc`, `scale` times its printed size. */
function labelElement(doc: Document, item: Layout, length: number, scale: number) {
  const page = doc.createElement('div');
  page.className = 'spool-label';
  Object.assign(page.style, {
    width: mm(length, scale),
    height: mm(item.tape, scale),
    padding: `${mm((item.tape - item.printable) / 2, scale)} ${mm(PAD, scale)}`,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    gap: mm(GAP, scale),
    overflow: 'hidden',
    background: '#fff',
    color: '#000',
    fontFamily: FONT,
  });
  if (item.qr) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${item.qr.extent} ${item.qr.extent}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `QR code for ${item.label.displayId}`);
    Object.assign(svg.style, { width: mm(item.printable, scale), height: mm(item.printable, scale), flex: 'none' });
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', item.qr.path);
    path.setAttribute('fill', '#000');
    svg.append(path);
    page.append(svg);
  }
  const text = doc.createElement('div');
  Object.assign(text.style, { display: 'flex', flexDirection: 'column', whiteSpace: 'nowrap', lineHeight: '1.1' });
  const id = doc.createElement('div');
  id.textContent = item.label.displayId;
  Object.assign(id.style, { fontWeight: '700', fontSize: mm(item.id.size, scale) });
  text.append(id);
  if (item.title) {
    const title = doc.createElement('div');
    title.textContent = item.title.text;
    title.style.fontSize = mm(item.title.size, scale);
    text.append(title);
  }
  page.append(text);
  return page;
}

/** Preview elements of the labels, twice their printed size. */
export function previewLabels(doc: Document, labels: SpoolLabel[], tape: TapeMm): HTMLElement[] {
  return labels.map((label) => {
    const item = layout(label, tape);
    return labelElement(doc, item, item.length, 2);
  });
}

/**
 * Opens the browser's print dialog with one page per label, sized to the tape: the Brother driver prints each page as
 * one label. All pages share the longest label's length, since a print job has one page size.
 */
export function printLabels(labels: SpoolLabel[], tape: TapeMm): Promise<void> {
  const items = labels.map((label) => layout(label, tape));
  const length = Math.max(...items.map((item) => item.length));
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = 'Spool labels';
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (!doc || !view) {
    frame.remove();
    return Promise.reject(new Error('The print dialog could not be opened.'));
  }
  doc.title = 'Spool labels';
  const style = doc.createElement('style');
  style.textContent = `@page { size: ${length}mm ${tape}mm; margin: 0; }
html, body { margin: 0; padding: 0; }
.spool-label { break-after: page; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.spool-label:last-child { break-after: auto; }`;
  doc.head.append(style);
  doc.body.append(...items.map((item) => labelElement(doc, item, length, 1)));
  return new Promise((resolve) => {
    // Chrome returns from print() when the dialog closes, Firefox right away; afterprint covers both.
    const done = () => {
      window.setTimeout(() => frame.remove(), 0);
      resolve();
    };
    view.addEventListener('afterprint', done, { once: true });
    view.focus();
    view.print();
  });
}
