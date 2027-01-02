type Place = [number, number, number];

/** Where a colour stands: white to black first, then around the colour wheel, and last what has no colour. The public website sorts material the same way (`placeOf` in its `lib/material.ts`). */
function placeOf(hex: string | null | undefined): Place {
  if (!/^#[0-9a-f]{6}/i.test(hex ?? '')) return [2, 0, 0];
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex!.slice(at, at + 2), 16) / 255);
  const max = Math.max(red, green, blue);
  const range = max - Math.min(red, green, blue);
  if (range < 0.13) return [0, 1 - max, 0];
  const hue =
    max === red
      ? ((green - blue) / range + 6) % 6
      : max === green
        ? (blue - red) / range + 2
        : (red - green) / range + 4;
  // Twelve steps around the wheel, light to dark within each.
  return [1, Math.round(hue * 2) % 12, 1 - max];
}

/** By colour, and by name where the colour is the same or missing, with the numbers in names by size. */
export const byColour =
  <T extends { colorHex?: string | null }>(nameOf: (row: T) => string) =>
  (a: T, b: T) => {
    const [x, y] = [placeOf(a.colorHex), placeOf(b.colorHex)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || nameOf(a).localeCompare(nameOf(b), 'en', { numeric: true });
  };
