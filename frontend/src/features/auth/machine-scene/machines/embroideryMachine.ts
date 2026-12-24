import {
  BODY,
  bezier,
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
  roundedRect,
  smooth,
  solid,
  tube,
  type Solid,
  type Vec2,
  type Vec3,
  withDetail,
} from '../mesh';
import { frontAt, JOB_SECONDS, jobProgress, type Machine, on, panel, topAt } from './machine';

/** A satin stitch: the needle jumps between the two sides of a shape. `at` gets the share and the side, 1 or -1. */
const satin = (stitches: number, at: (share: number, side: number) => Vec2): Vec2[] =>
  Array.from({ length: stitches + 1 }, (_, i) => at(i / stitches, i % 2 ? 1 : -1));

const leaf = (angle: number, from: number, to: number, width: number) =>
  satin(44, (share, side) => {
    const r = mix(from, to, share);
    const w = side * width * Math.sin(Math.PI * mix(0.06, 0.97, share)) ** 0.7;
    return [r * Math.cos(angle) - w * Math.sin(angle), r * Math.sin(angle) + w * Math.cos(angle)];
  });
const wreath = (offset: number, from: number, to: number, width: number) =>
  Array.from({ length: 6 }, (_, i) => leaf(((i + offset) * Math.PI) / 3, from, to, width)).flat();

/** The flower, one entry per thread colour: ring, back leaves, front leaves, centre. */
const MOTIF: readonly Vec2[][] = [
  satin(230, (share, side) => {
    const a = share * 2 * Math.PI;
    const r = 35.5 + side * 1.6;
    return [r * Math.cos(a), r * Math.sin(a)];
  }),
  wreath(0.5, 9, 32, 6.5),
  wreath(0, 6, 31, 6.8),
  satin(46, (share, side) => {
    const x = mix(-8.5, 8.5, share);
    return [x, side * Math.sqrt(Math.max(0, 75 - x * x))];
  }),
];
/** Which of the ten needles sews each part of the motif. */
const NEEDLES = [2, 4, 6, 8];
const NEEDLE_COUNT = 10;
const needleX = (needle: number) => -36 + needle * 8;
const eachNeedle = Array.from({ length: NEEDLE_COUNT }, (_, i) => i);

/** Ten-needle embroidery machine: the hoop moves under the needle, the head shifts to change the colour. */
export const embroideryMachine: Machine = (seconds) => {
  const progress = jobProgress(seconds);
  const position = clamp01(progress / 0.97) * MOTIF.length;
  const current = Math.min(MOTIF.length - 1, Math.floor(position));
  const share = position - current;
  const sewn = clamp01((share - 0.09) / 0.89);
  const finished = smooth((seconds - JOB_SECONDS) / 1.2);
  const stitches = MOTIF[current];
  const at = sewn * (stitches.length - 1);
  const stitch = Math.min(stitches.length - 2, Math.floor(at));
  const [a, b] = [stitches[stitch], stitches[stitch + 1]];
  const previous: Vec2 = current > 0 ? MOTIF[current - 1][MOTIF[current - 1].length - 1] : [0, 0];
  const changed = smooth(share / 0.09);
  const needleAt: Vec2 = [
    mix(previous[0], mix(a[0], b[0], at - stitch), changed),
    mix(previous[1], mix(a[1], b[1], at - stitch), changed),
  ];
  const hoopX = mix(-needleAt[0] * 0.9, 0, finished);
  const hoopY = mix(58 - needleAt[1] * 0.9, 96, finished);
  const headX = -mix(current > 0 ? needleX(NEEDLES[current - 1]) : 0, needleX(NEEDLES[current]), changed) * 0.7;
  const sewing = sewn > 0 && sewn < 1 && progress < 1;
  const needleDrive = Math.sin(seconds * 19);

  const drawMotif = (plane: (x: number, y: number) => Vec3, scale: number, width: number) => {
    MOTIF.forEach((part, i) => {
      const count = i < current ? part.length : i === current ? stitch + 1 : 0;
      if (count < 2) return;
      const points = part.slice(0, count).map(([x, y]) => plane(x * scale, y * scale));
      for (const side of [0, 1]) {
        line(
          points.filter((_, k) => k % 2 === side),
          `part:thread${i}`,
          width,
        );
      }
    });
  };

  // Two feet, joined at the back, and the lower arm.
  const parts: Solid[] = [box(-84, -96, 0, 84, -44, 34)];
  for (const side of [-1, 1]) {
    const from = side < 0 ? -88 : 52;
    parts.push(
      extrude(
        [
          [-44, 0],
          [96, 0],
          [100, 6],
          [92, 16],
          [20, 34],
          [-44, 34],
        ],
        'x',
        from,
        from + 36,
        'part:arm',
      ),
      box(side < 0 ? -78 : 62, -30, 34, side < 0 ? -62 : 78, 18, 38),
    );
  }
  parts.push(
    box(-36, -92, 34, 36, -40, 170),
    extrude(
      [
        [-40, 40],
        [80, 40],
        [86, 46],
        [80, 56],
        [-40, 60],
      ],
      'x',
      -11,
      11,
      'part:arm',
    ),
  );

  // The hoop and the arms that move it.
  parts.push(
    box(-100, -36, 62, 100, -24, 70, 'part:arm'),
    box(hoopX - 60, -24, 63, hoopX - 52, hoopY + 6, 68, 'part:arm'),
    box(hoopX + 52, -24, 63, hoopX + 60, hoopY + 6, 68, 'part:arm'),
    solid([hoopX - 52, hoopY - 46, 62, hoopX + 52, hoopY + 46, 71], () => {
      for (const side of [-1, 1]) {
        const clamp: Vec2[] = [
          [side * 53, -7],
          [side * 40, -7],
          [side * 40, 7],
          [side * 53, 7],
        ];
        face(
          clamp.map(([x, y]) => [hoopX + x, hoopY + y, 68]),
          BODY,
        );
      }
      cylinder(hoopX, hoopY, 46, 62, 71, 'part:hoop').draw();
      face(on(topAt(71), circle(hoopX, hoopY, 41, 40)), BODY, INK, 1);
      drawMotif((x, y) => [hoopX + x, hoopY + y, 71], 0.9, 0.75);
    }),
  );

  const front = frontAt(74);
  parts.push(
    withDetail(
      extrude(
        [
          [-38, 96],
          [66, 96],
          [74, 104],
          [74, 180],
          [-38, 180],
        ],
        'x',
        headX - 48,
        headX + 48,
      ),
      () => {
        panel(front, rect(headX - 44, 106, headX + 44, 118));
        for (const needle of eachNeedle) {
          const x = headX + needleX(needle);
          panel(front, roundedRect(x - 2.2, 122, x + 2.2, 176, 2, 2), 0.8);
          const z = sewing && needle === NEEDLES[current] ? mix(130, 164, 0.5 + 0.5 * needleDrive) : 158;
          panel(front, rect(x - 3, z, x + 3, z + 5), 0.8);
        }
      },
    ),
  );
  for (const needle of eachNeedle) {
    const x = headX + needleX(needle);
    const z = sewing && needle === NEEDLES[current] ? Math.abs(needleDrive) * 13 : 18;
    const top = Math.min(96, 80 + z);
    parts.push(
      cylinder(x, 62, 2, 80 + z, 96, 'part:arm'),
      solid([x - 1, 61, 71, x + 1, 63, top], () =>
        line(
          [
            [x, 62, 72 + z],
            [x, 62, top],
          ],
          INK,
          1.1,
        ),
      ),
    );
  }

  // Thread tension: a slanted plate with ten knobs.
  parts.push(
    extrude(
      [
        [-38, 180],
        [78, 180],
        [78, 186],
        [10, 206],
        [-38, 206],
      ],
      'x',
      headX - 54,
      headX + 54,
    ),
  );
  const knobs = eachNeedle.map((i): Vec3 => {
    const y = i % 2 ? 56 : 28;
    return [headX - 45 + i * 10, y, mix(186, 206, (78 - y) / 68)];
  });
  for (const [x, y, z] of knobs) {
    parts.push(
      solid([x - 7, y - 7, 206.1, x + 7, y + 7, z + 14], () => {
        cylinder(x, y, 6.5, z - 1, z + 7, 'part:knob').draw();
        cylinder(x, y, 3.6, z + 7, z + 13, 'part:knob').draw();
      }),
    );
  }

  // Cones of thread on two shelves, and the thread tree above them.
  const cones: Vec2[] = [];
  for (const side of [-1, 1]) {
    parts.push(box(side < 0 ? -112 : 40, -96, 184, side < 0 ? -40 : 112, -42, 189));
    for (let i = 0; i < 5; i++) cones.push([side * (54 + (i % 3) * 22 + (i > 2 ? 11 : 0)), i > 2 ? -56 : -82]);
  }
  parts.push(box(-40, -92, 170, 40, -42, 189));
  cones.forEach(([x, y], i) => {
    parts.push(cone(x, y, 9.5, 5, 189, 214, `part:cone${i}`), cylinder(x, y, 2.4, 214, 219));
  });
  const treeZ = 274;
  for (const side of [-1, 1]) {
    parts.push(
      solid([side * 20 - 3, -72, 189, side * 20 + 3, -66, treeZ - 3], () =>
        tube(
          [
            [side * 20, -69, 189],
            [side * 20, -69, treeZ - 2],
          ],
          5,
        ),
      ),
    );
  }
  const eyeletX = (i: number) => -52 + i * 11.5;
  parts.push(
    solid([-104, -84, treeZ - 3, 104, 8, treeZ + 3], () => {
      const frame: Vec2[] = [
        [-62, 4],
        [-100, -80],
        [100, -80],
        [62, 4],
        [-62, 4],
      ];
      tube(on(topAt(treeZ), frame), 5);
      tube(
        [
          [-88, -52, treeZ],
          [88, -52, treeZ],
        ],
        5,
      );
      for (const i of eachNeedle) {
        face(on(topAt(treeZ + 3), circle(eyeletX(i), 4, 2, 8)), BODY, INK, 0.7);
      }
    }),
  );
  cones.forEach(([x, y], i) => {
    const target = i < 5 ? 4 - i : i;
    const eyelet = eyeletX(target);
    const [knobX, knobY, knobZ] = knobs[target];
    parts.push(
      solid([Math.min(x, eyelet, knobX), y, 189, Math.max(x, eyelet, knobX), knobY, treeZ], () => {
        line(
          [
            [x, y, 219],
            [x * 0.86, y + 4, treeZ],
          ],
          INK,
          0.55,
        );
        const thread = bezier(
          [eyelet, 4, treeZ],
          [eyelet, 22, 250],
          [knobX, knobY - 14, 232],
          [knobX, knobY, knobZ + 13],
          10,
        );
        line(thread, INK, 0.55);
      }),
    );
  });

  // The screen on its arm shows the motif.
  const screenX = 116;
  const screen = frontAt(-34);
  parts.push(
    box(36, -66, 140, 116, -56, 150),
    box(screenX - 34, -56, 132, screenX - 10, -42, 158, 'part:screen'),
    box(screenX - 46, -42, 96, screenX + 26, -34, 204, 'part:screen', () => {
      face(on(screen, rect(screenX - 41, 114, screenX + 21, 199)), 'part:display', INK, 1);
      for (let i = 0; i < 3; i++) {
        panel(screen, roundedRect(screenX - 26 + i * 12, 102, screenX - 18 + i * 12, 109, 1.5, 2), 0.8);
      }
      panel(screen, circle(screenX - 10, 164, 29, 30), 0.7);
      drawMotif((x, z) => screen(screenX - 10 + x, 164 - z), 0.68, 0.5);
      for (let i = 0; i < 4; i++) {
        const x = screenX - 37 + i * 14.5;
        panel(screen, rect(x, 119, x + 11, 127), i === current ? 1.6 : 0.6);
      }
    }),
  );
  return parts;
};
