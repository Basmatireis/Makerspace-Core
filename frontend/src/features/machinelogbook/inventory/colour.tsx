/* eslint-disable react-refresh/only-export-components -- the colour field and the maths behind it belong together */

const lightness = (hex: string) => {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** Black or white, whichever reads better on the colour. */
export const inkOn = (hex: string) => (lightness(hex) > 0.179 ? '#161616' : '#ffffff');

// Below this distance between the strongest and the weakest channel a colour reads as black, grey or white.
const COLOURLESS = 0.15;

const isColourless = (hex: string) => {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  return Math.max(...channels) - Math.min(...channels) < COLOURLESS;
};

/**
 * Marks black and white tones, which would vanish on a dark or a light page, so that they get an outline there. Blue or
 * yellow can be as dark or as light, but their hue sets them apart: they keep their own colour everywhere.
 */
export const toneOf = (hex: string) => {
  if (!isColourless(hex)) return '';
  const value = lightness(hex);
  return value < 0.05 ? 'is-dark' : value > 0.7 ? 'is-light' : '';
};

/** Colours as a field, side by side when there are several. What has no colour gets no field. */
export function Swatch({ colors, label }: { colors: string[]; label?: string | null }) {
  if (colors.length === 0) return null;
  return (
    <span className="inv-field" role="img" aria-label={label || 'Colour'}>
      {colors.map((color, index) => (
        <i key={index} className={toneOf(color)} style={{ background: color }} />
      ))}
    </span>
  );
}

export const colorsOf = (articles: readonly { colorHex?: string | null }[]) =>
  articles.flatMap((article) => article.colorHex ?? []);
