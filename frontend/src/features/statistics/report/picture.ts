// A page of the report or a chart as a picture, drawn by the browser itself.
const COPIED = [
  'display',
  'position',
  'box-sizing',
  'width',
  'height',
  'min-width',
  'min-height',
  'margin',
  'padding',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-radius',
  'appearance',
  'box-shadow',
  'transform',
  'visibility',
  'z-index',
  'background-color',
  'background-image',
  'table-layout',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant-numeric',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-overflow',
  'white-space',
  'overflow',
  'flex',
  'flex-direction',
  'flex-wrap',
  'align-items',
  'align-content',
  'align-self',
  'justify-content',
  'justify-items',
  'justify-self',
  'gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-column',
  'grid-row',
  'inset',
  'opacity',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linejoin',
  'stroke-linecap',
  'text-anchor',
  'border-collapse',
  'vertical-align',
  'list-style',
  'object-fit',
];
function copy(from: Element, to: Element) {
  const style = getComputedStyle(from);
  if (to instanceof HTMLElement || to instanceof SVGElement)
    to.setAttribute('style', COPIED.map((name) => `${name}:${style.getPropertyValue(name)}`).join(';'));
  [...from.children].forEach((child, index) => copy(child, to.children[index]));
}
/** A drawing cannot load files, so what it needs is put into it. */
async function dataUrl(url: string) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`Not loaded: ${url}`);
  const blob = await answer.blob();
  return new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(new Error(`Not read: ${url}`));
    reader.readAsDataURL(blob);
  });
}
/** Only the weights the pictures use, in Latin letters. */
function wanted(rule: CSSRule): rule is CSSFontFaceRule {
  if (!(rule instanceof CSSFontFaceRule)) return false;
  const { style } = rule;
  return (
    /^"?IBM Plex Sans"?$/.test(style.getPropertyValue('font-family')) &&
    /^(400|600|normal)$/.test(style.getPropertyValue('font-weight')) &&
    style.getPropertyValue('font-style') !== 'italic' &&
    !/U\+0*(400|370|1F00|460|301|102)\b/i.test(style.getPropertyValue('unicode-range'))
  );
}
async function loadFonts() {
  const faces = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].filter(wanted).map((rule) => ({ rule, base: sheet.href ?? document.baseURI }));
    } catch {
      return []; // a stylesheet of a browser extension
    }
  });
  const made = await Promise.all(
    faces.map(async ({ rule, base }) => {
      const source = /url\("?([^")]+\.woff2[^")]*|data:[^")]+)"?\)/.exec(rule.style.getPropertyValue('src'))?.[1];
      if (!source) return '';
      const url = source.startsWith('data:') ? source : await dataUrl(new URL(source, base).href);
      const range = rule.style.getPropertyValue('unicode-range');
      return `@font-face{font-family:'IBM Plex Sans';font-weight:${rule.style.getPropertyValue('font-weight')};src:url(${url}) format('woff2');${range ? `unicode-range:${range}` : ''}}`;
    }),
  );
  return made.join('\n');
}
let fonts: Promise<string> | undefined;
/** Without the font the picture still comes out, in the one of the computer. */
const fontFaces = () =>
  (fonts ??= loadFonts().catch(() => {
    fonts = undefined;
    return '';
  }));
export async function pictureOf(
  page: HTMLElement,
  width: number,
  height: number,
  pixels: number,
  type: 'image/png' | 'image/jpeg',
) {
  const clone = page.cloneNode(true) as HTMLElement;
  copy(page, clone);
  clone.style.transform = 'none';
  clone.style.margin = '0';
  clone.style.border = '0';
  return render(clone, width, height, pixels, type, getComputedStyle(page).backgroundColor);
}
/** A chart of the app as it is on the screen, without its buttons, and with everything that is scrolled out of sight. */
export async function shotOf(node: HTMLElement, note: string) {
  const clone = node.cloneNode(true) as HTMLElement;
  copy(node, clone);
  let width = node.offsetWidth;
  const body = node.querySelector<HTMLElement>('.st-picture__body');
  const bodyClone = clone.querySelector<HTMLElement>('.st-picture__body');
  if (body && bodyClone) {
    const wider = Math.max(0, body.scrollWidth - body.clientWidth);
    width += wider;
    bodyClone.style.cssText += `;flex:none;overflow:visible;width:${body.clientWidth + wider}px;height:${body.scrollHeight}px`;
  }
  clone.querySelectorAll('.st-row, .cds--btn, .st-link, .st-tip, .st-png, .st-hint').forEach((item) => item.remove());
  const header = clone.querySelector<HTMLElement>('header');
  if (header) {
    header.style.cssText += ';width:auto;height:auto;flex-wrap:wrap;grid-template-columns:none;grid-template-rows:none';
    header.querySelectorAll<HTMLElement>('h2, p').forEach((item) => {
      item.style.width = 'auto';
      item.style.height = 'auto';
    });
    const line = document.createElement('p');
    line.textContent = note;
    line.style.cssText = `margin:0;font:400 12px/16px 'IBM Plex Sans',sans-serif;letter-spacing:0.32px;color:${getComputedStyle(node.querySelector('header')!).color};opacity:0.75`;
    header.append(line);
  }
  clone.style.cssText += `;width:${width}px;height:auto;min-height:0;overflow:hidden;grid-template-rows:none`;
  // Without its buttons it has another height: the browser measures that out of sight.
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;inset-inline-start:-10000px;inset-block-start:0;pointer-events:none';
  stage.inert = true;
  stage.append(clone);
  document.body.append(stage);
  const height = Math.ceil(clone.getBoundingClientRect().height);
  stage.remove();
  return render(clone, width, height, Math.max(2400, width * 2), 'image/png', getComputedStyle(node).backgroundColor);
}
async function render(clone: HTMLElement, width: number, height: number, pixels: number, type: string, ground: string) {
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  clone.querySelectorAll('[inert]').forEach((item) => item.removeAttribute('inert'));
  await Promise.all(
    [...clone.querySelectorAll('img')].map(async (image) => {
      if (!image.src.startsWith('data:')) image.src = await dataUrl(image.src).catch(() => '');
    }),
  );
  const faces = await fontFaces();
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${faces.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = Math.round((pixels * height) / width);
  const context = canvas.getContext('2d')!;
  context.fillStyle = ground;
  context.fillRect(0, 0, canvas.width, canvas.height);
  // Safari loads the fonts of the drawing only after the first time.
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  await new Promise((done) => setTimeout(done, 80));
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92));
  if (!blob) throw new Error('No picture');
  return { blob, pixels: [canvas.width, canvas.height] as [number, number] };
}
