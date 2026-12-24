import {
  BODY,
  box,
  circle,
  clamp01,
  cone,
  cylinder,
  extrude,
  face,
  INK,
  line,
  mix,
  rect,
  smooth,
  type Solid,
  solid,
  type Vec2,
  type Vec3,
  withDetail,
} from '../mesh';
import { frontAt, jobProgress, type Machine, panel, stroke } from './machine';
import { closed, ring, toolAt, toolPath } from './paths';

// The stickers on the foil, as x and distance from the foil's front edge.
const star = ring(-52, 31, 10, (i) => (i % 2 ? 8.5 : 19), Math.PI / 2);
const heart = Array.from({ length: 31 }, (_, i): Vec2 => {
  const a = Math.PI - (i * Math.PI) / 15;
  const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
  return [-10 + 17 * Math.sin(a) ** 3, 32 + y * 1.08];
});
const bolt: Vec2[] = [
  [-46, 96],
  [-66, 71],
  [-54, 71],
  [-60, 54],
  [-38, 79],
  [-50, 79],
];
const cog = ring(14, 75, 32, (i) => (i % 4 < 2 ? 19 : 14), Math.PI / 32);
const disc = (x: number, y: number, r: number, n: number) => closed(ring(x, y, n, () => r, -Math.PI / 2));
const CUT = toolPath(
  [closed(star), heart, disc(31, 31, 17, 26), disc(31, 31, 8, 18), closed(cog), disc(14, 75, 6, 16), closed(bolt)],
  0.45,
);

/** The foil's way as y, z and distance: over the cutter's bed, down in a curve and flat along the table. */
const FOIL_WAY = (() => {
  const points: Vec2[] = [
    [-34, 36.8],
    [28, 30.8],
  ];
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    const u = 1 - t;
    const at = (a: number, b: number, c: number, d: number) =>
      u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    points.push([at(28, 48, 56, 80), at(30.8, 28.5, -3, -3)]);
  }
  points.push([400, -3]);
  let distance = 0;
  return points.map(([y, z], i) => {
    if (i > 0) distance += Math.hypot(y - points[i - 1][0], z - points[i - 1][1]);
    return { y, z, distance };
  });
})();
const BED_END = FOIL_WAY[1].distance;
const KNIFE = (BED_END * 54) / 62;

/**
 * Vinyl cutter: the knife only moves sideways while rollers push the foil back and forth; together they draw the
 * shapes.
 */
export const vinylCutter: Machine = (seconds) => {
  const progress = jobProgress(seconds);
  const distance = clamp01(progress / 0.94) * CUT.length;
  const { move, share, position } = toolAt(CUT, distance);
  const finished = smooth((progress - 0.94) / 0.06);
  const knifeX = mix(position[0], 40, finished);
  const lifted = progress >= 0.94 || !move.working ? 3 : 0;
  // How far the foil's front edge has come. This keeps the point being cut exactly under the knife.
  const edgeAt = KNIFE + mix(position[1], 132, finished);

  const onFoil = (x: number, way: number, lift = 0): Vec3 => {
    const next = Math.max(
      1,
      FOIL_WAY.findIndex((p) => p.distance >= way),
    );
    const [a, b] = [FOIL_WAY[next - 1], FOIL_WAY[next]];
    const t = (way - a.distance) / (b.distance - a.distance);
    return [x, mix(a.y, b.y, t), mix(a.z, b.z, t) + lift];
  };

  /** Draws the foil between two distances with the lines cut so far. */
  const drawFoil = (from: number, to: number) => {
    if (to <= from) return;
    const [left, right] = [-82, 56];
    const ways = [from, ...FOIL_WAY.map((p) => p.distance).filter((way) => way > from && way < to), to];
    for (let i = 1; i < ways.length; i++) {
      const [a, b] = [ways[i - 1], ways[i]];
      face([onFoil(left, a), onFoil(right, a), onFoil(right, b), onFoil(left, b)], BODY, null);
    }
    line(ways.map((way) => onFoil(left, way)));
    line(ways.map((way) => onFoil(right, way)));
    if (to === edgeAt) line([onFoil(left, to), onFoil(right, to)]);

    let run: Vec3[] = [];
    const flush = () => {
      if (run.length > 1) line(run, INK, 1.1);
      run = [];
    };
    for (const cut of CUT.moves) {
      if (!cut.working || cut.start >= distance) {
        flush();
        continue;
      }
      // Short pieces, so that the lines follow the curve of the foil.
      const cutShare = cut === move ? share : 1;
      const pieces = Math.max(1, Math.ceil((cut.end - cut.start) / 5));
      const at = (piece: number): Vec2 => {
        const t = (cutShare * piece) / pieces;
        return [mix(cut.a[0], cut.b[0], t), edgeAt - mix(cut.a[1], cut.b[1], t)];
      };
      for (let i = 0; i < pieces; i++) {
        const [a, b] = [at(i), at(i + 1)];
        if (Math.max(a[1], b[1]) <= from || Math.min(a[1], b[1]) >= to) {
          flush();
          continue;
        }
        const clip = (p: Vec2): Vec2 => {
          const limit = Math.max(from, Math.min(to, p[1]));
          return limit === p[1] ? p : [mix(a[0], b[0], (limit - a[1]) / (b[1] - a[1])), limit];
        };
        const [start, end] = [clip(a), clip(b)];
        if (start !== a) flush();
        if (run.length === 0) run.push(onFoil(...start, 0.8));
        run.push(onFoil(...end, 0.8));
        if (end !== b) flush();
      }
    }
    flush();
  };

  const [x0, x1] = [-106, 78];
  const cap: Vec2[] = [
    [-40, 0],
    [36, 0],
    [46, 14],
    [42, 26],
    [2, 76],
    [-28, 80],
    [-40, 70],
  ];
  const parts: Solid[] = [];
  for (const x of [-124, 96]) for (const y of [-34, 22]) parts.push(box(x, y, -6, x + 20, y + 12, 0));

  const slope = (x: number, v: number): Vec3 => [x, mix(42, 2, v), mix(26, 76, v)];
  parts.push(
    extrude(cap, 'x', -128, x0),
    withDetail(extrude(cap, 'x', x1, 128), () => {
      panel(slope, rect(x1 + 6, 0.04, 122, 0.96), 0.8);
      panel(slope, rect(x1 + 11, 0.72, 117, 0.9));
      stroke(slope, [
        [x1 + 15, 0.81],
        [x1 + 31, 0.81],
      ]);
      for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 3; column++) {
          const key = Array.from({ length: 14 }, (_, i): Vec2 => {
            const a = (i * Math.PI) / 7;
            return [x1 + 15 + column * 10 + 3.6 * Math.cos(a), 0.18 + row * 0.19 + 0.062 * Math.sin(a)];
          });
          panel(slope, key, 0.9);
        }
      }
    }),
  );

  const bed = (x: number, v: number): Vec3 => [x, mix(28, -34, v), mix(30, 36, v)];
  parts.push(
    withDetail(
      extrude(
        [
          [-34, 6],
          [34, 6],
          [40, 20],
          [28, 30],
          [-34, 36],
        ],
        'x',
        x0,
        x1,
      ),
      () => {
        for (const v of [0.14, 0.3, 0.72, 0.86]) line([bed(x0, v), bed(x1, v)], INK, 0.6);
        for (let x = x0 + 6; x < x1; x += 6) {
          line([bed(x, 0.02), bed(x, (x - x0 - 6) % 30 ? 0.07 : 0.12)], INK, 0.5);
        }
        drawFoil(0, Math.min(BED_END, edgeAt));
      },
    ),
    box(x0, -22, 50, x1, -14, 58, BODY, () =>
      stroke(
        frontAt(-14),
        [
          [x0, 54],
          [x1, 54],
        ],
        0.6,
      ),
    ),
    extrude(
      [
        [-34, 64],
        [-6, 64],
        [-2, 74],
        [-28, 79],
        [-34, 76],
      ],
      'x',
      x0,
      x1,
    ),
  );
  for (const x of [-78, -10, 52]) {
    parts.push(box(x - 6, -14, 40, x + 6, -2, 54), extrude(circle(-6, 38, 4, 12), 'x', x - 5, x + 5, BODY, true));
  }
  parts.push(
    box(knifeX - 13, -1, 40, knifeX + 13, 16, 66, BODY, () =>
      panel(frontAt(16), rect(knifeX - 8, 46, knifeX + 8, 60), 0.7),
    ),
    cylinder(knifeX, 20, 4, 38 + lifted, 58 + lifted),
    cone(knifeX, 20, 0.8, 3, 32 + lifted, 38 + lifted),
    solid([-84, 46.5, -6, 58, 150, 31], () => drawFoil(BED_END, edgeAt)),
  );
  return parts;
};
