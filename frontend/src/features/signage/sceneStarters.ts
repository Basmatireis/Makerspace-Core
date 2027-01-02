import type { SignageAspectRatio, SignageBlock } from '../../api/generated/models';
import type { PosterBrand } from './poster';
import { sceneGridSize } from './render/aspect';
import { defaultBlockStyle, defaultWidget, WIDGET_LABELS } from './widgets';

/** A starter template: zones as fractions `[x, y, w, h]` of the usable area, drawn for a landscape screen. */
export type Starter = {
  id: string;
  label: string;
  zones: readonly (readonly [number, number, number, number])[];
  /** Fills the whole screen with this widget instead of laying out empty blocks. */
  widget?: 'poster' | 'workshop';
  /** Shape the starter is made for; choosing it sets the new screen to it. */
  aspectRatio?: SignageAspectRatio;
};

export const STARTERS: readonly Starter[] = [
  { id: 'blank', label: 'Blank', zones: [] },
  {
    id: 'hmf',
    label: 'Header, two panels, footer',
    zones: [
      [0, 0, 1, 0.12],
      [0, 0.15, 0.58, 0.68],
      [0.6, 0.15, 0.4, 0.68],
      [0, 0.86, 1, 0.14],
    ],
  },
  {
    id: 'side',
    label: 'Main with sidebar',
    zones: [
      [0, 0, 0.7, 1],
      [0.72, 0, 0.28, 0.48],
      [0.72, 0.52, 0.28, 0.48],
    ],
  },
  {
    id: 'full',
    label: 'Full screen + ticker',
    zones: [
      [0, 0, 1, 0.84],
      [0, 0.87, 1, 0.13],
    ],
  },
  {
    id: 'quad',
    label: 'Four tiles',
    zones: [
      [0, 0, 0.49, 0.49],
      [0.51, 0, 0.49, 0.49],
      [0, 0.51, 0.49, 0.49],
      [0.51, 0.51, 0.49, 0.49],
    ],
  },
  {
    id: 'column',
    label: 'Stacked rows',
    zones: [
      [0, 0, 1, 0.14],
      [0, 0.17, 1, 0.38],
      [0, 0.58, 1, 0.42],
    ],
  },
  {
    id: 'poster',
    label: 'Poster (portrait)',
    zones: [[0, 0, 1, 1]],
    widget: 'poster',
    aspectRatio: { width: 9, height: 16 },
  },
  {
    id: 'workshop',
    label: 'Workshop screen (two monitors)',
    zones: [[0, 0, 1, 1]],
    widget: 'workshop',
    aspectRatio: { width: 32, height: 9 },
  },
];

/** Distance of a new screen's blocks from the edge, in grid units. */
export const STARTER_MARGIN = 48;

/** The starter's zones for a shape: portrait screens get the landscape arrangement transposed. */
export function starterZones(starter: Starter, ratio: SignageAspectRatio) {
  return ratio.height > ratio.width ? starter.zones.map(([x, y, w, h]) => [y, x, h, w] as const) : starter.zones;
}

const randomId = () => `b${Math.random().toString(36).slice(2, 10)}`;

/** Blocks laid out like the starter on the screen's grid: empty ones inside a margin of 48 units, or its widget. */
export function starterBlocks(starter: Starter, ratio: SignageAspectRatio, brand?: PosterBrand): SignageBlock[] {
  const grid = sceneGridSize(ratio);
  const type = starter.widget ?? 'empty';
  const margin = starter.widget ? 0 : STARTER_MARGIN;
  const usableWidth = grid.width - 2 * margin;
  const usableHeight = grid.height - 2 * margin;
  return starterZones(starter, ratio).map(([x, y, w, h], index) => ({
    id: randomId(),
    name: starter.widget ? WIDGET_LABELS[type] : `Block ${index + 1}`,
    x: Math.round(margin + x * usableWidth),
    y: Math.round(margin + y * usableHeight),
    w: Math.round(w * usableWidth),
    h: Math.round(h * usableHeight),
    hidden: false,
    locked: false,
    widget: defaultWidget(type, brand),
    style: defaultBlockStyle(type),
  }));
}
