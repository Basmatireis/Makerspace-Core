import { bezier, boundsOf, circle, clamp, METAL, mix, smooth, WHITE, type Pen, type Point, type Point3 } from './pen';
import { JOB_SECONDS, type ModelBuilder } from './model';

// Embroidery machine: the hoop moves under the needle and the head steps to another needle for every colour.

/** Zigzag stitches: `at` gives the point at a share of the way on the left (-1) or right (1) edge. */
const satin = (stitches: number, at: (share: number, side: number) => Point): Point[] =>
  Array.from({ length: stitches + 1 }, (_unused, i) => at(i / stitches, i % 2 ? 1 : -1));

const leaf = (angle: number, inner: number, outer: number, width: number) =>
  satin(44, (share, side) => {
    const r = mix(inner, outer, share);
    const w = side * width * Math.sin(Math.PI * mix(0.06, 0.97, share)) ** 0.7;
    return [r * Math.cos(angle) - w * Math.sin(angle), r * Math.sin(angle) + w * Math.cos(angle)];
  });
const wreath = (offset: number, inner: number, outer: number, width: number) =>
  Array.from({ length: 6 }, (_unused, i) => leaf(((i + offset) * Math.PI) / 3, inner, outer, width)).flat();

/** The flower: parts in stitching order, each with its needle. */
const MOTIF: readonly { needle: number; stitches: Point[] }[] = [
  {
    needle: 4,
    stitches: satin(230, (share, side) => {
      const angle = share * 2 * Math.PI;
      const r = 35.5 + side * 1.6;
      return [r * Math.cos(angle), r * Math.sin(angle)];
    }),
  },
  { needle: 1, stitches: wreath(0.5, 9, 32, 6.5) },
  { needle: 2, stitches: wreath(0, 6, 31, 6.8) },
  {
    needle: 3,
    stitches: satin(46, (share, side) => {
      const x = mix(-8.5, 8.5, share);
      return [x, side * Math.sqrt(Math.max(0, 75 - x * x))];
    }),
  },
];
const INK_NEEDLE = 4;

const threads = (pen: Pen) => {
  const { ink, primary, secondary, accent } = pen.palette;
  return ['#b9b5dc', primary, secondary, accent, ink, '#d2437f'];
};
const needleX = (needle: number) => -35 + needle * 14;

export const embroidery: ModelBuilder = (pen, progress, time) => {
  const { ink, primary, secondary, accent } = pen.palette;
  const colors = threads(pen);
  const parts = clamp(progress / 0.97) * MOTIF.length;
  const part = Math.min(MOTIF.length - 1, Math.floor(parts));
  const share = parts - part;
  // The first part of every colour is the change to its needle.
  const change = smooth(share / 0.09);
  const seam = clamp((share - 0.09) / 0.89);
  const { needle, stitches } = MOTIF[part];
  const position = seam * (stitches.length - 1);
  const stitch = Math.min(stitches.length - 2, Math.floor(position));
  const target: Point = [
    mix(stitches[stitch][0], stitches[stitch + 1][0], position - stitch),
    mix(stitches[stitch][1], stitches[stitch + 1][1], position - stitch),
  ];
  const previous = part > 0 ? MOTIF[part - 1].stitches[MOTIF[part - 1].stitches.length - 1] : ([0, 0] as const);
  const finished = smooth((time - JOB_SECONDS) / 1.2);
  const hoopX = mix(-mix(previous[0], target[0], change), 0, finished);
  const hoopY = mix(62 - mix(previous[1], target[1], change), 112, finished);
  const head = -mix(part > 0 ? needleX(MOTIF[part - 1].needle) : 0, needleX(needle), change);
  const sewing = seam > 0 && seam < 1 && progress < 1;
  const needleHeight = sewing ? Math.abs(Math.sin(time * 19)) * 13 : 20;

  const solids = [];
  for (const x of [-66, 46]) for (const y of [-104, 66]) solids.push(pen.box(x, y, 0, x + 20, y + 20, 8, ink));
  solids.push(
    pen.box(-70, -108, 8, 70, -40, 30, WHITE),
    pen.box(-70, -40, 8, -42, 90, 24, WHITE),
    pen.box(42, -40, 8, 70, 90, 24, WHITE),
    pen.box(-46, -104, 30, 46, -40, 196, WHITE, (lift) => {
      for (let i = 0; i < 5; i += 1)
        pen.line([pen.at(46, -88, 60 + i * 9 + lift), pen.at(46, -56, 60 + i * 9 + lift)], ink, 1.8);
    }),
    pen.box(-12, -40, 34, 12, 76, 58, METAL),
    pen.box(-46, -40, 140, 46, 46, 196, WHITE, (lift) => {
      const side = (y0: number, z0: number, y1: number, z1: number) => [
        pen.at(46, y0, z0 + lift),
        pen.at(46, y1, z0 + lift),
        pen.at(46, y1, z1 + lift),
        pen.at(46, y0, z1 + lift),
      ];
      pen.face(side(-22, 156, 26, 184), ink);
      pen.face(side(-17, 161, -17 + 38 * clamp(progress), 166), accent, null);
      MOTIF.forEach((item, i) =>
        pen.face(
          side(-17 + i * 10, 171, -10 + i * 10, 179),
          item.needle === INK_NEEDLE ? WHITE : colors[item.needle],
          null,
        ),
      );
    }),
    pen.box(-46, -40, 60, 46, -32, 76, ink),
    pen.box(hoopX - 9, -32, 64, hoopX + 9, hoopY - 50.5, 70, METAL),
    pen.custom([hoopX - 50, hoopY - 50, 63, hoopX + 50, hoopY + 50, 73], (lift) => {
      const z = 73 + lift;
      pen.cylinder(hoopX, hoopY, 50, 63, 73, secondary).draw(lift);
      pen.face(
        circle(hoopX, hoopY, 45, 40).map((point) => pen.at(...point, z)),
        '#fdfcff',
        ink,
        1,
      );
      MOTIF.forEach((item, i) => {
        const count = i < part ? item.stitches.length : i === part ? stitch + 1 : 0;
        if (count < 2) return;
        const sewn = item.stitches.slice(0, count).map(([x, y]) => pen.at(hoopX + x, hoopY + y, z));
        if (pen.outline !== null) {
          for (const edge of [0, 1])
            pen.line(
              sewn.filter((_point, index) => index % 2 === edge),
              ink,
              0.8,
            );
          return;
        }
        const color = colors[item.needle];
        const inkThread = item.needle === INK_NEEDLE;
        pen.line(sewn, pen.tone(color, inkThread ? 0.05 : -0.22), 1.75);
        pen.line(sewn, pen.tone(color, inkThread ? 0.25 : 0.06), 0.95);
      });
    }),
    pen.box(head - 48, 46, 126, head + 48, 74, 196, primary, (lift) => {
      const front = (x0: number, z0: number, x1: number, z1: number) => [
        pen.at(x0, 74, z0 + lift),
        pen.at(x1, 74, z0 + lift),
        pen.at(x1, 74, z1 + lift),
        pen.at(x0, 74, z1 + lift),
      ];
      colors.forEach((color, i) => {
        const x = head + needleX(i);
        const lever = mix(142, 174, i === needle && sewing ? 0.5 + 0.5 * Math.sin(time * 19) : 0.8);
        pen.face(front(x - 4, 136, x + 4, 182), ink, null);
        pen.line([pen.at(x, 74, 137 + lift), pen.at(x, 74, 181 + lift)], i === INK_NEEDLE ? WHITE : color, 2.2);
        pen.face(front(x - 3, lever, x + 3, lever + 6), WHITE, ink, 0.8);
      });
    }),
  );
  colors.forEach((_color, i) => {
    const x = head + needleX(i);
    const z = i === needle ? mix(20, needleHeight, change) : 20;
    solids.push(pen.cylinder(x, 62, 3.2, 84 + z, 126, METAL), pen.cylinder(x, 62, 1.1, 73.5 + z, 84 + z, ink));
  });
  // Thread cones, the tree above them and a thread from every cone to its needle
  solids.push(pen.box(-56, -104, 196, 56, -4, 202, primary));
  const cones = colors.map((_color, i): Point => [-40 + i * 16, i % 2 ? -44 : -80]);
  cones.forEach(([x, y], i) =>
    solids.push(
      pen.cylinder(x, y, 14, 202, 205, WHITE),
      pen.cone(x, y, 12, 6, 205, 234, colors[i]),
      pen.cylinder(x, y, 3, 234, 239, WHITE),
    ),
  );
  for (const x of [-56, 50]) solids.push(pen.box(x, -10, 202, x + 6, -4, 264, ink));
  solids.push(pen.box(-56, -10, 264, 56, -4, 269, ink));
  colors.forEach((color, i) => {
    const [x, y] = cones[i];
    const end = head + needleX(i);
    const sections: Point3[][] = [
      [
        [x, y, 239],
        [x, -10, 269],
      ],
      [
        [x, -10, 269],
        [x, -4, 269],
      ],
      bezier([x, -4, 269], [mix(x, end, 0.33), 18, 240], [mix(x, end, 0.67), 42, 214], [end, 62, 196], 12),
    ];
    for (const section of sections)
      solids.push(
        pen.custom(boundsOf(section, 0.5), (lift) =>
          pen.wire(
            section.map(([px, py, pz]) => pen.at(px, py, pz + lift)),
            color,
            1.2,
          ),
        ),
      );
  });
  return { solids };
};
