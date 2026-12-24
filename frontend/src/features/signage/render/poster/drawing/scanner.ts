import { circle, clamp, METAL, mix, smooth, WHITE, type Pen, type Point, type Point3 } from './pen';
import { dot, turnedDuck, visibleFaces, type DuckFace } from './duck';
import { JOB_SECONDS, type ModelBuilder } from './model';

// 3D scanner: a light plane sweeps over a rubber duck on a turntable while its model appears on the screen.

const TURNS = 8;
/** Share of a turn's time that is scanned; then the table turns on. */
const SWEEP = 0.74;
const TABLE: Point3 = [22, 52, 34];
/** The projector, relative to the middle of the turntable. */
const PROJECTOR: Point3 = [-86 - TABLE[0], 0, 101 - TABLE[2]];
const SCREEN_GRID = '#2c2549';

/** A piece of the light line on the duck. */
type Lit = { from: Point3; to: Point3; visible: boolean; distance: number };

/** The slope at which the projector sees a point; it decides what stands in the light of what. */
const slope = (point: Point3) =>
  (point[2] - PROJECTOR[2]) / Math.hypot(point[0] - PROJECTOR[0], point[1] - PROJECTOR[1]);
const between = (a: Point3, b: Point3, t: number): Point3 => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

/** Where the vertical light plane towards `sweep` cuts the faces it reaches. */
function lightLine(faces: readonly DuckFace[], sweep: number, viewer: Point3): Lit[] {
  const angle = Math.atan2(sweep, -PROJECTOR[0]);
  const side = (point: Point3) =>
    (point[0] - PROJECTOR[0]) * -Math.sin(angle) + (point[1] - PROJECTOR[1]) * Math.cos(angle);
  const lit: Lit[] = [];
  for (const { corners, normal, centre } of faces) {
    const towards: Point3 = [PROJECTOR[0] - centre[0], PROJECTOR[1] - centre[1], PROJECTOR[2] - centre[2]];
    if (dot(normal, towards) <= 0) continue;
    const cuts: Point3[] = [];
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % corners.length];
      const a = side(corner);
      const b = side(next);
      if (a * b < 0) cuts.push(between(corner, next, a / (a - b)));
    });
    if (cuts.length > 1)
      lit.push({
        from: cuts[0],
        to: cuts[1],
        visible: dot(normal, viewer) > 0,
        distance: Math.hypot(towards[0], towards[1]),
      });
  }
  // What lies in the shadow of the head or the beak gets no light.
  return lit.filter((item) => {
    const at = slope(between(item.from, item.to, 0.5));
    return !lit.some((other) => {
      if (other === item || other.distance >= item.distance - 2) return false;
      const a = slope(other.from);
      const b = slope(other.to);
      return at > Math.min(a, b) && at < Math.max(a, b);
    });
  });
}

function drawDuck(pen: Pen, faces: readonly DuckFace[], project: (point: Point3) => Point) {
  for (const face of faces) {
    const color = pen.palette[face.color];
    const [nx, ny, nz] = face.normal;
    const across = pen.across(nx, ny);
    const shade = face.color === 'ink' ? 0.05 : 0.12 + 0.24 * nz - 0.3 * Math.max(0, across) - 0.1 * Math.max(0, -nz);
    pen.face(face.corners.map(project), pen.tone(color, shade), pen.tone(color, -0.28), 0.5);
  }
}

export const scanner: ModelBuilder = (pen, progress, time) => {
  const { ink, primary, secondary, accent } = pen.palette;
  const [tableX, tableY, tableZ] = TABLE;
  const scanning = progress < 0.96;
  const turns = clamp(progress / 0.96) * TURNS;
  const turn = Math.min(TURNS - 1, Math.floor(turns));
  const share = scanning ? turns - turn : 1;
  const angle = ((turn + smooth((share - 0.78) / 0.22)) * 2 * Math.PI) / TURNS - 0.5;
  const light = scanning && share < SWEEP;
  const swept = clamp(share / SWEEP);
  const sweep = mix(-36, 36, turn % 2 ? 1 - swept : swept);
  const finished = smooth(time - JOB_SECONDS * 0.96);

  const solids = [
    pen.box(-132, 34, 0, -72, 70, 10, ink),
    pen.box(-72, 44, 0, -26, 60, 8, METAL),
    pen.cylinder(tableX, tableY, 50, 0, 18, ink),
    pen.cylinder(tableX, tableY, 54, 18, 28, METAL),
    pen.cylinder(tableX, tableY, 54, 28, tableZ, WHITE),
    pen.custom([-86, tableY - 54, tableZ, tableX + 54, tableY + 54, tableZ + 100], (lift) => {
      const world = ([x, y, z]: Point3) => pen.at(tableX + x, tableY + y, tableZ + z + lift);
      for (let i = 0; i < 24; i += 1) {
        const mark = angle + (i * Math.PI) / 12;
        const inner = i % 6 ? 49 : 44;
        pen.line(
          [
            world([inner * Math.cos(mark), inner * Math.sin(mark), 0]),
            world([52 * Math.cos(mark), 52 * Math.sin(mark), 0]),
          ],
          ink,
          1,
        );
      }
      const faces = turnedDuck(angle);
      const visible = visibleFaces(faces, pen.viewDirection);
      if (!light) {
        drawDuck(pen, visible, world);
        return;
      }
      const lit = lightLine(faces, sweep, pen.viewDirection);
      const beam = (item: Lit) => {
        pen.ctx.globalAlpha = 0.3;
        pen.face([world(PROJECTOR), world(item.from), world(item.to)], accent, null);
        pen.ctx.globalAlpha = 1;
      };
      // The outline style has no transparent faces; there the light is only the line on the duck.
      const beams = pen.outline === null ? lit : [];
      beams.filter((item) => !item.visible).forEach(beam);
      drawDuck(pen, visible, world);
      const front = lit.filter((item) => item.visible);
      if (pen.outline === null) front.forEach(beam);
      for (const [color, width] of [
        [secondary, 3.6],
        ['#fff3c4', 1.5],
      ] as const)
        for (const item of front) pen.line([world(item.from), world(item.to)], color, width);
    }),
    pen.box(-108, 47, 10, -98, 57, 82, METAL),
    pen.box(-120, 0, 82, -86, 104, 120, primary, (lift) => {
      const side = (y: number, z: number) => pen.at(-86, y, z + lift);
      const lens = (y: number, radius: number, color: string) =>
        pen.face(
          circle(y, 101, radius, 22).map((point) => side(...point)),
          color,
        );
      pen.face([side(6, 88), side(98, 88), side(98, 114), side(6, 114)], ink);
      for (const y of [22, 82]) {
        lens(y, 9, METAL);
        lens(y, 5, ink);
      }
      lens(52, 10, light ? WHITE : accent);
      lens(52, 5, light ? accent : pen.tone(accent, -0.3));
    }),
    pen.box(-72, -118, 0, 28, -70, 8, ink),
    pen.box(-30, -100, 8, -14, -92, 46, METAL),
    pen.box(-112, -98, 46, 68, -86, 168, WHITE, (lift) => {
      const screen = (x: number, z: number) => pen.at(x, -86, z + lift);
      const bar = (end: number) => [screen(-97, 58), screen(end, 58), screen(end, 62), screen(-97, 62)];
      pen.face([screen(-105, 53), screen(61, 53), screen(61, 161), screen(-105, 161)], ink);
      for (let x = -90; x <= 50; x += 20) pen.line([screen(x, 54), screen(x, 160)], SCREEN_GRID, 0.8);
      for (let z = 70; z <= 150; z += 20) pen.line([screen(-104, z), screen(60, z)], SCREEN_GRID, 0.8);
      const project = ([x, y, z]: Point3) => screen(-24 + x * 0.98, 68 + (z * 0.93 - y * 0.37) * 0.86);
      for (const face of visibleFaces(turnedDuck(0.5 + time * 0.5), [0, 0.93, 0.37])) {
        if ((face.turn * TURNS + 0.5) % TURNS > turns && progress < 1) continue;
        const points = face.corners.map(project);
        if (finished > 0) {
          const [nx, , nz] = face.normal;
          const color = face.color === 'ink' ? WHITE : pen.palette[face.color];
          const tone = pen.tone(color, 0.1 + 0.2 * nz - 0.3 * Math.max(0, nx));
          pen.ctx.globalAlpha = finished;
          pen.face(points, tone, tone, 0.5);
          pen.ctx.globalAlpha = 1;
        }
        pen.face(points, finished > 0 ? null : '#241d45', pen.tone(finished > 0.5 ? ink : '#8f8ad0', 0.1), 0.7);
      }
      pen.face(bar(53), SCREEN_GRID, null);
      pen.face(bar(-97 + (150 * turns) / TURNS), accent, null);
    }),
  ];
  return { solids };
};
