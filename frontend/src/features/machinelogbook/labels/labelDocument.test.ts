import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewLabels, printLabels } from './labelDocument';

const label = {
  displayId: 'S-PLA-BASIC-BLACK-01',
  title: 'PLA Basic · Black · Bambu Lab',
  url: 'https://makerspace.example/workshop/inventory/spools/1',
};

describe('spool label document', () => {
  beforeEach(() => {
    // jsdom cannot measure text; the layout then estimates widths.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts a QR code on 18 and 24 mm tape and only text on narrower tape', () => {
    const [wide] = previewLabels(document, [label], 24);
    expect(wide.querySelector('svg[aria-label="QR code for S-PLA-BASIC-BLACK-01"]')).not.toBeNull();
    expect(wide.textContent).toMatch(/^S-PLA-BASIC-BLACK-01PLA Basic/);
    // The preview is twice the printed size.
    expect(wide.style.height).toBe('48mm');

    const [narrow] = previewLabels(document, [label], 12);
    expect(narrow.querySelector('svg')).toBeNull();
    expect(narrow.textContent).toMatch(/^S-PLA-BASIC-BLACK-01PLA Basic/);

    const [tiny] = previewLabels(document, [label], 6);
    expect(tiny.textContent).toBe('S-PLA-BASIC-BLACK-01');
  });

  it('prints one page per label at the tape size and removes the frame after printing', async () => {
    // jsdom has no print dialog and reports that on the console.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const done = printLabels([label, { ...label, displayId: 'S-PLA-BASIC-BLACK-02' }], 18);
    const frame = document.querySelector('iframe[title="Spool labels"]') as HTMLIFrameElement;
    expect(frame).not.toBeNull();
    const view = frame.contentWindow as Window;
    const printed = frame.contentDocument;
    expect(printed?.querySelectorAll('.spool-label')).toHaveLength(2);
    expect(printed?.querySelector('style')?.textContent).toMatch(/@page \{ size: \d+mm 18mm; margin: 0; \}/);
    view.dispatchEvent(new Event('afterprint'));
    await done;
    await waitForFrameRemoval();
    expect(document.querySelector('iframe[title="Spool labels"]')).toBeNull();
  });
});

const waitForFrameRemoval = () => new Promise((resolve) => setTimeout(resolve, 0));
