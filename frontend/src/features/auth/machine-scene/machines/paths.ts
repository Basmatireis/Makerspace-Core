import { clamp01, mix, type Vec2 } from '../mesh';

/** One stretch of a tool's way: from a to b, working or just moving, and its share of the whole way. */
export type Move = { a: Vec2; b: Vec2; working: boolean; start: number; end: number };
export type ToolPath = { moves: readonly Move[]; length: number };

/** Chains shapes to one tool path. Moves between shapes take `travelCost` of the time cutting would take. */
export function toolPath(shapes: readonly (readonly Vec2[])[], travelCost: number): ToolPath {
  const moves: Move[] = [];
  let length = 0;
  let last: Vec2 | null = null;
  for (const shape of shapes) {
    shape.forEach((b, i) => {
      if (last) {
        const working = i > 0;
        const distance = Math.hypot(b[0] - last[0], b[1] - last[1]) * (working ? 1 : travelCost);
        if (distance > 0.01) {
          moves.push({ a: last, b, working, start: length, end: length + distance });
          length += distance;
        }
      }
      last = b;
    });
  }
  return { moves, length };
}

/** The move at a distance along the path, how far it has got, and the tool's position. */
export function toolAt(path: ToolPath, distance: number): { move: Move; share: number; position: Vec2 } {
  const move = path.moves.find((candidate) => distance <= candidate.end) ?? path.moves[path.moves.length - 1];
  const share = clamp01((distance - move.start) / (move.end - move.start));
  return { move, share, position: [mix(move.a[0], move.b[0], share), mix(move.a[1], move.b[1], share)] };
}

export const closed = (points: readonly Vec2[]): Vec2[] => [...points, points[0]];

/** Points on circles: `radius` may depend on the step, which makes stars and gears. */
export const ring = (x: number, y: number, steps: number, radius: (step: number) => number, startAngle = 0): Vec2[] =>
  Array.from({ length: steps }, (_, i) => {
    const a = startAngle + (i * 2 * Math.PI) / steps;
    return [x + radius(i) * Math.cos(a), y + radius(i) * Math.sin(a)];
  });
