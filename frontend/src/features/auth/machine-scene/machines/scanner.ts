import {
  BODY,
  bezier,
  box,
  circle,
  clamp01,
  cylinder,
  extrude,
  face,
  INK,
  line,
  mix,
  normalOf,
  roundedRect,
  smooth,
  solid,
  tube,
  type Solid,
  type Vec2,
  type Vec3,
  withDetail,
} from '../mesh';
import { jobProgress, type Machine, on, topAt, VIEW_SIDE } from './machine';

type DuckFace = { points: Vec3[]; normal: Vec3; middle: Vec3 };

/** The rubber duck on the turntable, put together from ellipsoids. */
const DUCK: DuckFace[] = (() => {
  const faces: DuckFace[] = [];
  const ellipsoid = (center: Vec3, radii: Vec3, around: number, rows: number, bend = (p: Vec3): Vec3 => p) => {
    const at = (i: number, j: number): Vec3 => {
      const a = (i * 2 * Math.PI) / around;
      const b = -Math.PI / 2 + (j * Math.PI) / rows;
      return bend([
        center[0] + radii[0] * Math.cos(b) * Math.cos(a),
        center[1] + radii[1] * Math.cos(b) * Math.sin(a),
        center[2] + radii[2] * Math.sin(b),
      ]);
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < around; i++) {
        let points = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        if (j === 0) points = [at(0, 0), at(i + 1, 1), at(i, 1)];
        if (j === rows - 1) points = [at(i, j), at(i + 1, j), at(0, rows)];
        const normal = normalOf(points) ?? [0, 0, 1];
        const mean = (k: 0 | 1 | 2) => points.reduce((sum, p) => sum + p[k], 0) / points.length;
        faces.push({ points, normal, middle: [mean(0), mean(1), mean(2)] });
      }
    }
  };
  // The body's back end is pulled up into the tail.
  ellipsoid([0, 0, 27], [43, 31, 27], 16, 9, ([x, y, z]) => [
    x,
    y,
    z + (x < -8 ? ((-8 - x) / 34) ** 2 * 24 * (z / 54) : 0),
  ]);
  ellipsoid([23, 0, 69], [23, 21, 22], 14, 9);
  ellipsoid([47, 0, 65], [13, 11, 4.5], 10, 5);
  for (const side of [-1, 1]) ellipsoid([39, side * 13.5, 76], [3.6, 3.2, 4.2], 8, 5);
  return faces;
})();

/** Desktop 3D scanner: a stripe of light sweeps over the duck, then the turntable moves on by an eighth. */
export const scanner: Machine = (seconds) => {
  const [tableX, tableY, tableZ] = [52, 0, 34];
  const VIEWS = 8;
  const progress = jobProgress(seconds);
  const position = clamp01(progress / 0.96) * VIEWS;
  const view = Math.min(VIEWS - 1, Math.floor(position));
  const share = progress >= 0.96 ? 1 : position - view;
  const turn = ((view + smooth((share - 0.78) / 0.22)) * 2 * Math.PI) / VIEWS - 0.5;
  const sweep = clamp01(share / 0.74);
  const scanning = progress < 0.96 && share < 0.74;
  const stripeY = mix(-40, 40, view % 2 ? 1 - sweep : sweep);

  const parts: Solid[] = [
    cylinder(tableX, tableY, 60, 0, 5, 'part:head'),
    withDetail(cylinder(tableX, tableY, 63, 5, tableZ), () => {
      const visible = circle(tableX, tableY, 63, 60)
        .filter(([x, y]) => (x - tableX) * VIEW_SIDE + (y - tableY) * VIEW_SIDE > 0)
        .sort((a, b) => a[0] - a[1] - (b[0] - b[1]));
      line(on(topAt(11), visible), INK, 0.6);
      const top = topAt(tableZ + 0.8);
      face(on(top, circle(tableX, tableY, 57, 40)), 'part:turntable', INK, 0.8);
      for (let i = 0; i < 40; i++) {
        const a = turn + (i * Math.PI) / 20 + ((i * 7) % 3) * 0.03;
        const r = i % 2 ? 52 : 46;
        const mark = circle(tableX + r * Math.cos(a), tableY + r * Math.sin(a), 1.7, 7);
        face(on(top, mark), null, INK, 0.6);
      }
    }),
    extrude(
      [
        [-11, 4],
        [-12, 13],
        [-104, 22],
        [-124, 22],
        [-124, 8],
        [-96, 4],
      ],
      'y',
      -17,
      17,
    ),
  ];

  // The slanted stand with its slot, and the cable behind it.
  const stand = (y: number, v: number, back = 0): Vec3 => [mix(-100, -136, v) - back, y, mix(22, 120, v)];
  parts.push(
    solid([-150, -17, 22, -100, 17, 120], () => {
      face([stand(17, 0), stand(17, 1), stand(17, 1, 12), stand(17, 0, 14)], BODY);
      face([stand(-17, 0), stand(17, 0), stand(17, 1), stand(-17, 1)], BODY);
      const slot: Vec2[] = [
        [-6, 0.2],
        [6, 0.2],
        [8, 0.26],
        [8, 0.76],
        [6, 0.82],
        [-6, 0.82],
        [-8, 0.76],
        [-8, 0.26],
      ];
      face(
        slot.map(([y, v]) => stand(y, v)),
        BODY,
      );
      line([stand(-6, 0.22), stand(-6, 0.8)], INK, 0.6);
    }),
    solid([-170, 17, 28, -110, 36, 119], () =>
      tube(bezier([-150, 10, 126], [-168, 30, 100], [-150, 34, 60], [-112, 17, 30], 20), 2.5),
    ),
  );

  parts.push(
    box(-148, -22, 120, -112, 22, 126, 'part:head'),
    extrude(roundedRect(-60, 126, 60, 166, 12), 'x', -158, -114, 'part:head', true, (onEnd) => {
      const disc = (y: number, r: number, n: number) => circle(y, 146, r, n).map(onEnd);
      face(roundedRect(-54, 131, 54, 161, 9).map(onEnd), BODY);
      for (const y of [-38, 0, 38]) {
        face(disc(y, 10, 20), BODY);
        face(disc(y, y === 0 ? 6.5 : 5, 16), BODY, INK, 0.8);
        if (y === 0 && scanning) face(disc(y, 3, 12), null, 'part:beam', 2);
      }
    }),
    box(-150, -30, 166, -124, 30, 171, 'part:head'),
  );

  const drawDuck = () => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const turned = (p: Vec3): Vec3 => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos, p[2]];
    const placed = (p: Vec3): Vec3 => [tableX + p[0], tableY + p[1], tableZ + p[2]];
    for (const { points } of DUCK) face(points.map(turned).map(placed), 'part:duck', INK, 0.6);
    if (!scanning) return;

    // The stripe is where the projector's vertical plane of light cuts the faces that point towards it.
    const projector: Vec3 = [-114 - tableX, 0, 146 - tableZ];
    const angle = Math.atan2(stripeY, -projector[0]);
    const offPlane = (p: Vec3) => (p[0] - projector[0]) * -Math.sin(angle) + (p[1] - projector[1]) * Math.cos(angle);
    let lowest: Vec3 | null = null;
    let highest: Vec3 | null = null;
    for (const { points, normal, middle } of DUCK) {
      const n = turned(normal);
      const m = turned(middle);
      const facing = n[0] * (projector[0] - m[0]) + n[1] * (projector[1] - m[1]) + n[2] * (projector[2] - m[2]) > 0;
      if (!facing) continue;
      const corners = points.map(turned);
      const crossings: Vec3[] = [];
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % corners.length];
        const [da, db] = [offPlane(a), offPlane(b)];
        if (da * db >= 0) return;
        const t = da / (da - db);
        crossings.push([mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]);
      });
      if (crossings.length < 2) continue;
      line(crossings.map(placed), 'part:beam', 3);
      for (const p of crossings) {
        if (!lowest || p[2] < lowest[2]) lowest = p;
        if (!highest || p[2] > highest[2]) highest = p;
      }
    }
    if (lowest && highest) {
      for (const p of [lowest, highest]) line([placed(projector), placed(p)], 'part:beam', 0.6);
    }
  };
  parts.push(solid([tableX - 50, tableY - 50, tableZ, tableX + 50, tableY + 50, tableZ + 100], drawDuck));
  return parts;
};
