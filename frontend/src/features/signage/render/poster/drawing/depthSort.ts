import type { Bounds, Pen, Point, Solid } from './pen';

// Painter's algorithm for boxes: a solid is drawn after everything it can cover. Boxes that do not overlap on the canvas
// need no order; the others are compared along the model axes.

const TOLERANCE = 0.01;

type Interval = readonly [min: number, max: number];

/** Extent of the box on each separating axis of the current view. */
function shadow(pen: Pen, [x0, y0, z0, x1, y1, z1]: Bounds): Interval[] {
  const corners: Point[] = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) corners.push(pen.at(x, y, z));
  return pen.separatingAxes.map(([u, v]) => {
    const values = corners.map(([x, y]) => (x * u + y * v) / pen.scale);
    return [Math.min(...values), Math.max(...values)];
  });
}

const apart = (a: readonly Interval[], b: readonly Interval[]) =>
  a.some(([min, max], i) => max <= b[i][0] + TOLERANCE || b[i][1] <= min + TOLERANCE);

/** True when `a` lies in front of `b` along some axis and not behind it along another; null when neither is. */
function inFront(a: Bounds, b: Bounds): boolean | null {
  let front = false;
  let behind = false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] >= b[i + 3] - TOLERANCE) front = true;
    if (b[i] >= a[i + 3] - TOLERANCE) behind = true;
  }
  if (front && behind) return null;
  // Boxes that intersect keep the order of the model.
  return front;
}

/** The solids from back to front for the pen's current view. */
export function depthSort(pen: Pen, solids: readonly Solid[]): Solid[] {
  const shadows = solids.map((solid) => shadow(pen, solid.bounds));
  const drawnBefore: number[][] = solids.map(() => []);
  for (let i = 0; i < solids.length; i += 1)
    for (let j = i + 1; j < solids.length; j += 1) {
      if (apart(shadows[i], shadows[j])) continue;
      const front = inFront(solids[i].bounds, solids[j].bounds);
      if (front === null) continue;
      if (front) drawnBefore[i].push(j);
      else drawnBefore[j].push(i);
    }
  const sorted: Solid[] = [];
  const visited = new Set<number>();
  const visit = (index: number) => {
    if (visited.has(index)) return;
    visited.add(index);
    drawnBefore[index].forEach(visit);
    sorted.push(solids[index]);
  };
  solids.forEach((_unused, index) => visit(index));
  return sorted;
}
