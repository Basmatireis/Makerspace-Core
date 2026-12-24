import type { SignagePosterDrawing } from '../../../../../api/generated/models';
import { depthSort } from './depthSort';
import { embroidery } from './embroidery';
import { laser } from './laser';
import { mill } from './mill';
import { HOLD_SECONDS, JOB_SECONDS, type ModelBuilder } from './model';
import { clamp, Pen, type DrawingPalette, type Point } from './pen';
import { printer } from './printer';
import { repairStand } from './repairStand';
import { scanner } from './scanner';

export type { DrawingPalette } from './pen';

type Machine = {
  build: ModelBuilder;
  /** Moments (seconds) whose poses together set the size of the outline style, so nothing leaves the picture. */
  poses: number[];
  /** Turn of the default view in radians. */
  yaw?: number;
  /** Filled style: how far below the middle the floor's centre lies, in model units. */
  floor?: number;
  /** Tube models have no filled style. */
  outlineOnly?: boolean;
};

const MACHINES: Record<SignagePosterDrawing, Machine> = {
  printer: { build: printer, poses: [10.4] },
  embroidery: { build: embroidery, poses: [10.4] },
  laser: { build: laser, poses: [7] },
  scanner: { build: scanner, poses: [10.4], floor: 76 },
  mill: { build: mill, poses: [10.4, 16] },
  repair_stand: { build: repairStand, poses: [0], yaw: -0.33, outlineOnly: true },
};

const FLOOR_CENTRE = 94;
const FLOOR_GRID = '#d3d1e1';
const FLOOR_SHADOW = '#d5d2e4';
const OUTLINE_MARGIN = 8;

/** Length of one run of the animation in seconds: the job and the finished piece. */
export const DRAWING_SECONDS = JOB_SECONDS + HOLD_SECONDS;
/** A moment that shows the machine at work, for still previews. */
export const STILL_TIME = JOB_SECONDS * 0.72;

export type DrawingView = {
  /** Size of the drawing in CSS pixels; the canvas has `resolution` pixels for each. */
  width: number;
  height: number;
  resolution: number;
  palette: DrawingPalette;
  /** The line colour of the outline style; null draws the filled style. */
  outline: string | null;
  /** Turn away from the default view in radians. */
  sway: number;
};

function placeOutline(pen: Pen, machine: Machine, view: DrawingView) {
  pen.turn(machine.yaw ?? 0);
  pen.place(1, 0, 0);
  const corners: Point[] = machine.poses
    .flatMap((time) => machine.build(pen, clamp(time / JOB_SECONDS), time).solids)
    .flatMap(({ bounds: [x0, y0, z0, x1, y1, z1] }) =>
      [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => pen.at(x, y, z)))),
    );
  const xs = corners.map((corner) => corner[0]);
  const ys = corners.map((corner) => corner[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (view.width - OUTLINE_MARGIN) / (right - left),
    (view.height - OUTLINE_MARGIN) / (bottom - top),
  );
  pen.place(scale, view.width / 2 - ((left + right) / 2) * scale, view.height / 2 - ((top + bottom) / 2) * scale);
}

function drawFloor(pen: Pen, footprint: { x0: number; y0: number; x1: number; y1: number }) {
  for (let i = -180; i <= 180; i += 36) {
    pen.line([pen.at(i, -180, 0), pen.at(i, 180, 0)], FLOOR_GRID, 0.8);
    pen.line([pen.at(-180, i, 0), pen.at(180, i, 0)], FLOOR_GRID, 0.8);
  }
  const { x0, y0, x1, y1 } = footprint;
  pen.face(
    [pen.at(x0 - 6, y0 - 6, 0), pen.at(x1 + 20, y0 - 6, 0), pen.at(x1 + 20, y1 + 8, 0), pen.at(x0 - 6, y1 + 8, 0)],
    FLOOR_SHADOW,
    null,
  );
}

/** Draws one moment of a machine, `time` seconds into its animation (0 to DRAWING_SECONDS). */
export function drawMachine(canvas: HTMLCanvasElement, kind: SignagePosterDrawing, time: number, view: DrawingView) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = Math.round(view.width * view.resolution);
  const height = Math.round(view.height * view.resolution);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(view.resolution, 0, 0, view.resolution, 0, 0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const machine = MACHINES[kind];
  const outline = view.outline ?? (machine.outlineOnly ? view.palette.ink : null);
  const pen = new Pen(ctx, { palette: view.palette, outline });
  if (outline !== null) placeOutline(pen, machine, view);
  else {
    const scale = Math.min(view.width / 395, (view.height - 50) / 415);
    pen.place(scale, view.width / 2, view.height / 2 + (machine.floor ?? FLOOR_CENTRE) * scale);
  }
  pen.turn((machine.yaw ?? 0) + view.sway);
  const { solids, effects } = machine.build(pen, clamp(time / JOB_SECONDS), time);
  if (outline === null) {
    const standing = solids.filter((solid) => solid.bounds[2] <= 8).map((solid) => solid.bounds);
    drawFloor(pen, {
      x0: Math.min(...standing.map((bounds) => bounds[0])),
      y0: Math.min(...standing.map((bounds) => bounds[1])),
      x1: Math.max(...standing.map((bounds) => bounds[3])),
      y1: Math.max(...standing.map((bounds) => bounds[4])),
    });
  }
  for (const solid of depthSort(pen, solids)) solid.draw(0);
  if (outline === null) effects?.();
}
