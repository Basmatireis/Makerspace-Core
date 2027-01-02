// Files made in the browser.
export function saveFile(filename: string, data: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(data);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
/** Text that a spreadsheet would run as a formula stays text. */
const plain = (cell: string) => (/^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell);
/** Semicolons and a byte order mark, so that Excel in German opens it in columns with the right umlauts. */
export const csvOf = (rows: (string | number)[][]) =>
  new Blob(
    [
      '\ufeff' +
        rows
          .map((row) =>
            row
              .map((cell) => {
                const text =
                  typeof cell === 'number' ? String(Math.round(cell * 100) / 100).replace('.', ',') : plain(cell);
                return /[";\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
              })
              .join(';'),
          )
          .join('\r\n'),
    ],
    { type: 'text/csv' },
  );
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'statistics';

const text = (value: string) => new TextEncoder().encode(value);
/** One picture per page; `width` and `height` in CSS pixels. */
export async function pdfOf(pages: { jpeg: Blob; width: number; height: number; pixels: [number, number] }[]) {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (part: Uint8Array) => {
    parts.push(part);
    size += part.length;
  };
  const object = (id: number, head: string, data?: Uint8Array) => {
    offsets[id] = size;
    push(text(`${id} 0 obj\n${head}\n`));
    if (data) {
      push(text('stream\n'));
      push(data);
      push(text('\nendstream\n'));
    }
    push(text('endobj\n'));
  };
  push(text('%PDF-1.4\n'));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(
    2,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}] >>`,
  );
  for (const [index, page] of pages.entries()) {
    const id = 3 + index * 3;
    const w = page.width * 0.75;
    const h = page.height * 0.75;
    const data = new Uint8Array(await page.jpeg.arrayBuffer());
    const draw = text(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`);
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`,
    );
    object(
      id + 1,
      `<< /Type /XObject /Subtype /Image /Width ${page.pixels[0]} /Height ${page.pixels[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>`,
      data,
    );
    object(id + 2, `<< /Length ${draw.length} >>`, draw);
  }
  const start = size;
  const total = 3 + pages.length * 3;
  push(
    text(
      `xref\n0 ${total}\n0000000000 65535 f \n${Array.from({ length: total - 1 }, (_, index) => `${String(offsets[index + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`,
    ),
  );
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (const byte of data) c = TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/** Pictures are compressed already, so the archive only stores them. */
export async function zipOf(files: { name: string; data: Blob }[]) {
  const body: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  for (const file of files) {
    const data = new Uint8Array(await file.data.arrayBuffer());
    const name = text(file.name);
    const sum = crc(data);
    const common = (view: DataView, from: number) => {
      view.setUint16(from, 20, true);
      view.setUint16(from + 2, 0x0800, true);
      view.setUint16(from + 8, 0x5c21, true);
      view.setUint32(from + 10, sum, true);
      view.setUint32(from + 14, data.length, true);
      view.setUint32(from + 18, data.length, true);
      view.setUint16(from + 22, name.length, true);
    };
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    common(head, 4);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    common(entry, 6);
    entry.setUint32(42, at, true);
    body.push(new Uint8Array(head.buffer), name, data);
    index.push(new Uint8Array(entry.buffer), name);
    at += 30 + name.length + data.length;
  }
  const length = index.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, length, true);
  end.setUint32(16, at, true);
  return new Blob([...body, ...index, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' });
}
