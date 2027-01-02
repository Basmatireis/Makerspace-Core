import type { SignagePosterColors } from '../../../../api/generated/models';
import type { DrawingPalette } from './drawing';

// The poster's shades. Only three colours are configured; the dark and light neutrals are tinted with the hue of the
// primary colour, so another makerspace's colours give an equally matching set.

/** The primary colour the neutral shades below were mixed for. */
const REFERENCE_PRIMARY = '#534ea6';

const LIGHT = {
  ground: '#f7f7fb',
  text: '#171131',
  band: '#171131',
  field: '#ffffff',
  weekend: '#eeedf5',
  line: '#cfcddd',
  muted: '#77738f',
  highlight: REFERENCE_PRIMARY,
  break: REFERENCE_PRIMARY,
  breakMuted: '#c4c0ec',
} as const;
const DARK: Record<keyof typeof LIGHT, string> = {
  ground: '#0f0b22',
  text: '#f4f2fb',
  band: '#241d4d',
  field: '#1a1437',
  weekend: '#130e2b',
  line: '#372f63',
  muted: '#77738f',
  highlight: '#b8b2ff',
  break: '#443f94',
  breakMuted: '#c4c0ec',
};
const INK = LIGHT.text;
/** Text on a colour is white until the colour is lighter than this (relative luminance). */
const LIGHT_COLOR = 0.45;

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

type Hsl = readonly [hue: number, saturation: number, lightness: number];

function hslOf(hex: string): Hsl {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const range = max - min;
  if (range === 0) return [0, 0, lightness];
  const saturation = range / (1 - Math.abs(2 * lightness - 1));
  const sector = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [sector * 60, saturation, lightness];
}

function hexOf([hue, saturation, lightness]: Hsl): string {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** Moves a shade from the reference hue to the hue of `primary`; a grey primary makes the shade grey. */
function tinted(shade: string, primary: string): string {
  const [hue, saturation, lightness] = hslOf(shade);
  const reference = hslOf(REFERENCE_PRIMARY);
  const target = hslOf(primary);
  return hexOf([
    (hue + target[0] - reference[0] + 360) % 360,
    Math.min(1, saturation * Math.min(1.2, target[1] / reference[1])),
    lightness,
  ]);
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** White or `ink`, whichever reads better on the colour; for small text, where `onSecondary` would be too faint. */
export const textOnColor = (color: string, ink: string) =>
  contrast(luminance(color), luminance(ink)) >= contrast(luminance(color), 1) ? ink : '#ffffff';

export type PosterPalette = Record<keyof typeof LIGHT, string> & {
  ink: string;
  primary: string;
  secondary: string;
  accent: string;
  onPrimary: string;
  onSecondary: string;
  onAccent: string;
};

export function posterPalette(colors: SignagePosterColors, dark: boolean): PosterPalette {
  const shades = dark ? DARK : LIGHT;
  const ink = tinted(INK, colors.primary);
  const textOn = (color: string) => (luminance(color) > LIGHT_COLOR ? ink : '#ffffff');
  const palette = Object.fromEntries(
    Object.entries(shades).map(([key, shade]) => [
      key,
      shade === REFERENCE_PRIMARY ? colors.primary : tinted(shade, colors.primary),
    ]),
  ) as Record<keyof typeof LIGHT, string>;
  return {
    ...palette,
    ...colors,
    ink,
    onPrimary: textOn(colors.primary),
    onSecondary: textOn(colors.secondary),
    onAccent: textOn(colors.accent),
  };
}

export const drawingPalette = ({ ink, primary, secondary, accent }: PosterPalette): DrawingPalette => ({
  ink,
  primary,
  secondary,
  accent,
});

/** The palette as the custom properties poster.css reads (`--po-ground`, `--po-on-accent`, …). */
export const paletteCss = (palette: PosterPalette): Record<string, string> =>
  Object.fromEntries(
    Object.entries(palette).map(([key, value]) => [
      `--po-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
      value,
    ]),
  );
