// PROTOTYPE: a page of the report as a picture, drawn by the browser itself. The app would render the PDF on the server.
const COPIED = ['display', 'position', 'box-sizing', 'width', 'height', 'min-width', 'min-height', 'margin', 'padding', 'border', 'border-radius', 'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric', 'line-height', 'letter-spacing', 'text-align', 'text-overflow', 'white-space', 'overflow', 'flex', 'flex-direction', 'flex-wrap', 'align-items', 'align-content', 'align-self', 'justify-content', 'justify-items', 'justify-self', 'gap', 'grid-template-columns', 'grid-template-rows', 'grid-column', 'grid-row', 'inset', 'opacity', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'text-anchor', 'border-collapse', 'vertical-align', 'list-style', 'object-fit'];
function copy(from: Element, to: Element) {
  const style = getComputedStyle(from);
  if (to instanceof HTMLElement || to instanceof SVGElement) to.setAttribute('style', COPIED.map((name) => `${name}:${style.getPropertyValue(name)}`).join(';'));
  [...from.children].forEach((child, index) => copy(child, to.children[index]));
}
let fonts: string | undefined;
/** Only the weights the report uses; the build has them inside the stylesheet. */
function fontFaces() {
  if (fonts !== undefined) return fonts;
  const found: string[] = [];
  for (const sheet of document.styleSheets) {
    try { for (const rule of sheet.cssRules) if (rule instanceof CSSFontFaceRule && /^"?IBM Plex Sans"?$/.test(rule.style.getPropertyValue('font-family')) && /^(300|400|600)$/.test(rule.style.getPropertyValue('font-weight')) && rule.style.getPropertyValue('font-style') !== 'italic' && rule.cssText.includes('data:') && !/U\+0*(400|370|1F00|460|301|102)\b/i.test(rule.style.getPropertyValue('unicode-range'))) found.push(rule.cssText); } catch { /* a stylesheet of the viewer */ }
  }
  fonts = found.join('\n');
  return fonts;
}
export async function pictureOf(page: HTMLElement, width: number, height: number, pixels: number, type: 'image/png' | 'image/jpeg') {
  const clone = page.cloneNode(true) as HTMLElement; copy(page, clone); clone.style.transform = 'none'; clone.style.margin = '0'; clone.style.border = '0';
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml'); clone.querySelectorAll('[inert]').forEach((item) => item.removeAttribute('inert'));
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${fontFaces().replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`;
  const image = new Image(); image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`; await image.decode();
  const canvas = document.createElement('canvas'); canvas.width = pixels; canvas.height = Math.round((pixels * height) / width);
  const context = canvas.getContext('2d')!; context.fillStyle = getComputedStyle(page).backgroundColor; context.fillRect(0, 0, canvas.width, canvas.height);
  // Safari loads the fonts of the drawing only after the first time.
  context.drawImage(image, 0, 0, canvas.width, canvas.height); await new Promise((done) => setTimeout(done, 80)); context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92)); if (!blob) throw new Error('No picture');
  return { blob, pixels: [canvas.width, canvas.height] as [number, number] };
}
