import { useEffect, useState } from 'react';

// The poster's display type fills its line: a text gets the largest size at which the longest text that can stand in
// its place (other language, other state) still fits, so nothing jumps when the words change.

const FAMILY = "'Sofia Sans Extra Condensed'";
/** Spacing of `.po-k` in em, which canvas text measuring does not know. */
const LETTER_SPACING = -0.012;
const WORD_SPACING = 0.06;
const PROBE_PIXELS = 200;

let context: CanvasRenderingContext2D | null | undefined;

/** Width of a text in display type at a font size of 1. */
function widthOf(text: string): number {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return 0;
  context.font = `900 ${PROBE_PIXELS}px ${FAMILY}, sans-serif`;
  const upper = text.toUpperCase();
  const spaces = upper.split(' ').length - 1;
  return context.measureText(upper).width / PROBE_PIXELS + [...upper].length * LETTER_SPACING + spaces * WORD_SPACING;
}

/** The largest whole font size up to `max` at which every text fits the width. */
export function fitSize(texts: readonly string[], width: number, max: number): number {
  const longest = Math.max(0, ...texts.map(widthOf));
  return longest > 0 ? Math.min(max, Math.floor(width / longest)) : max;
}

/** Whether the display font is there (or cannot be loaded). Text measured earlier would have the fallback's width. */
export function useDisplayFont(): boolean {
  const [ready, setReady] = useState(() => !hasFontLoading());
  useEffect(() => {
    if (!hasFontLoading()) return;
    let active = true;
    const done = () => active && setReady(true);
    document.fonts.load(`900 100px ${FAMILY}`).then(done, done);
    return () => {
      active = false;
    };
  }, []);
  return ready;
}

const hasFontLoading = () => 'fonts' in document && typeof document.fonts.load === 'function';
