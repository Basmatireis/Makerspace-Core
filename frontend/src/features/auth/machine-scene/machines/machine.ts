import {
  BODY,
  box,
  circle,
  clamp01,
  face,
  INK,
  line,
  roundedRect,
  solid,
  type Solid,
  type Vec2,
  type Vec3,
} from '../mesh';

/** Seconds a machine works on one job, and how long it then shows the finished piece. */
export const JOB_SECONDS = 13;
export const REST_SECONDS = 3;

/** The parts of a machine at a moment of its job. Units are about a third of a centimetre, y points to the front. */
export type Machine = (seconds: number) => Solid[];

export const jobProgress = (seconds: number) => clamp01(seconds / JOB_SECONDS);

/** Horizontal direction towards the camera, for details that show only on the visible side of round parts. */
export const VIEW_SIDE = Math.SQRT1_2;

// Drawing on the faces of a box: each returns the point for two coordinates on that face.
type Plane = (a: number, b: number) => Vec3;
export const frontAt =
  (y: number): Plane =>
  (x, z) => [x, y, z];
export const sideAt =
  (x: number): Plane =>
  (y, z) => [x, y, z];
export const topAt =
  (z: number): Plane =>
  (x, y) => [x, y, z];

export const on = (plane: Plane, points: readonly Vec2[]): Vec3[] => points.map(([a, b]) => plane(a, b));

/** A body-coloured panel with an outline. */
export const panel = (plane: Plane, points: readonly Vec2[], width = 1) => face(on(plane, points), BODY, INK, width);
export const outline = (plane: Plane, points: readonly Vec2[], width = 1) => face(on(plane, points), null, INK, width);
export const stroke = (plane: Plane, points: readonly Vec2[], width = 0.8) => line(on(plane, points), INK, width);

/** The inner edges of a housing seen through its openings. */
export const innerEdges = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) =>
  solid([x0, y0 - 1, z0, x1, y0, z1], () => {
    const draw = (...points: Vec3[]) => line(points, INK, 0.6);
    draw([x0, y0, z1], [x0, y0, z0], [x1, y0, z0]);
    draw([x0, y0, z0], [x0, y1, z0]);
    draw([x1, y0, z0], [x1, y0, z1]);
  });

/** Fine lines where a housing's rounded corners begin. */
export function cornerLines(x: number, y: number, r: number, z0: number, z1: number) {
  for (const [px, py] of [
    [x - r, y],
    [x, y - r],
  ]) {
    line(
      [
        [px, py, z0],
        [px, py, z1],
      ],
      INK,
      0.5,
    );
  }
}

/** A small touch screen with a round progress display. */
export const touchScreen = (x0: number, x1: number, y: number, z0: number, z1: number) =>
  box(x0, y, z0, x1, y + 5, z1, 'part:frame', () => {
    const front = frontAt(y + 6);
    face(on(front, roundedRect(x0 + 3, z0 + 3, x1 - 3, z1 - 3, 2, 3)), 'part:display', INK, 0.8);
    const x = (x0 + x1) / 2;
    const z = (z0 + z1) / 2;
    const r = (z1 - z0) * 0.24;
    panel(front, circle(x, z, r, 18), 0.7);
    panel(front, circle(x, z, r * 0.4, 10), 0.6);
    for (const side of [-1, 1]) {
      const at = x + side * r * 1.7;
      stroke(
        front,
        [
          [at, z - r],
          [at, z + r],
        ],
        0.7,
      );
    }
  });
