import {
  BODY,
  box,
  circle,
  clamp01,
  cone,
  counterClockwise,
  face,
  INK,
  line,
  mix,
  prism,
  roundedRect,
  smooth,
  solid,
  type Solid,
  type Vec2,
  type Vec3,
  withOpenings,
} from '../mesh';
import {
  cornerLines,
  frontAt,
  innerEdges,
  JOB_SECONDS,
  jobProgress,
  type Machine,
  on,
  panel,
  stroke,
  topAt,
  VIEW_SIDE,
} from './machine';
import { closed, toolAt, toolPath } from './paths';

const TEETH = 12;
const gear = Array.from({ length: TEETH }, (_, i) =>
  [
    [-0.3, 33],
    [-0.17, 42],
    [0.17, 42],
    [0.3, 33],
  ].map(([offset, r]): Vec2 => {
    const a = ((i + offset) * 2 * Math.PI) / TEETH;
    return [-46 + r * Math.cos(a), r * Math.sin(a)];
  }),
).flat();
const triangles: Vec2[][] = [
  [
    [14, 34],
    [50, 34],
    [32, -40],
  ],
  [
    [56, 34],
    [92, 34],
    [74, -40],
  ],
];
const CUT = toolPath(
  [circle(-46, 0, 13), gear, ...triangles].map((shape) => closed(counterClockwise(shape))),
  0.35,
);

/** Desktop laser cutter with a clear lid: it cuts a gear and two triangles from a wooden sheet, then opens. */
export const laserCutter: Machine = (seconds) => {
  const [w, d, h, r] = [126, 80, 66, 22];
  // The window ends at `split`; the control panel is to its right.
  const split = 62;
  const sheet = 22;
  const progress = jobProgress(seconds);
  const cutting = clamp01(progress / 0.9);
  const distance = cutting * CUT.length;
  const { move, position } = toolAt(CUT, distance);
  const parked = smooth((progress - 0.9) / 0.1);
  const [scale, offsetX, offsetY] = [0.78, -32, 4];
  const headX = mix(offsetX + position[0] * scale, -97, parked);
  const headY = mix(position[1] * scale + offsetY, -46, parked);
  const opened = smooth((seconds - JOB_SECONDS) / 0.8);
  const lidAngle = opened * 0.8;
  const top = topAt(h);

  const inside: Solid[] = [
    innerEdges(-w + 10, -d + 10, split - 6, d - 8, sheet - 2, h),
    box(-w + 18, -46, sheet - 2, split - 14, 52, sheet, 'part:wood', () => {
      const at = ([x, y]: Vec2): Vec3 => [offsetX + x * scale, y * scale + offsetY, sheet];
      for (const cut of CUT.moves) {
        if (cut.working && cut.start < distance) {
          line([at(cut.a), cut.end <= distance ? at(cut.b) : [headX, headY, sheet]], INK, 1.1);
        }
      }
    }),
  ];
  for (const x of [-w + 11, split - 11]) inside.push(box(x, -d + 12, 40, x + 5, d - 10, 46, 'part:rail'));
  inside.push(
    box(-w + 16, headY - 14, 40, split - 11, headY - 6, 48, 'part:rail'),
    box(headX - 11, headY - 6, 38, headX + 11, headY + 12, 58, 'part:head', () =>
      panel(frontAt(headY + 12), circle(headX, 48, 5, 14), 0.7),
    ),
    cone(headX, headY, 1.4, 4, 30, 38, 'part:head'),
  );
  if (cutting < 1 && move.working) {
    inside.push(
      solid([headX - 3, headY - 3, sheet, headX + 3, headY + 3, 30], () =>
        line(
          [
            [headX, headY, 30],
            [headX, headY, sheet],
          ],
          'part:beam',
          1.8,
        ),
      ),
    );
  }

  const opening = roundedRect(-w + 10, -d + 10, split - 6, d - 9, 6);
  const drawTop = () => {
    cornerLines(w, d, r, 5, h);
    // The seam of the lid's frame, only on the sides that can be seen.
    const rim = roundedRect(-w, -d, w, d, r);
    rim.forEach((a, i) => {
      const b = rim[(i + 1) % rim.length];
      if ((b[1] - a[1]) * VIEW_SIDE + (a[0] - b[0]) * VIEW_SIDE > 1e-6) {
        line(
          [
            [...a, h - 5],
            [...b, h - 5],
          ],
          INK,
          0.7,
        );
      }
    });
    panel(top, roundedRect(76, -30, 116, 30, 4, 3));
    panel(top, circle(96, 0, 11, 20), 0.7);
    for (const [x, y] of [
      [96, -20],
      [96, 20],
      [82, 0],
      [110, 0],
    ]) {
      panel(top, circle(x, y, 3.4, 10), 0.6);
    }
    panel(top, circle(96, 46, 7, 18));
    panel(top, circle(96, 46, 3.5, 12), 0.6);
    stroke(
      top,
      [
        [split + 4, -d],
        [split + 4, d],
      ],
      0.9,
    );
    for (let i = 0; i < 4; i++) {
      stroke(top, [
        [80 + i * 9, -52],
        [80 + i * 9, -66],
      ]);
    }
  };
  const parts: Solid[] = [
    prism(roundedRect(-w + 10, -d + 10, w - 10, d - 10, r), 0, 5, BODY, true),
    withOpenings(prism(roundedRect(-w, -d, w, d, r), 5, h - 7, BODY, true), [on(topAt(h - 7), opening)], []),
    withOpenings(
      prism(roundedRect(-w, -d, w, d, r), h - 7, h, 'part:lid', true),
      [on(top, opening), on(topAt(h - 7), opening)],
      inside,
      drawTop,
    ),
  ];

  // The clear lid: x along the hinge, v away from it.
  const lid = (x: number, v: number): Vec3 => [x, -d + 4 + v * Math.cos(lidAngle), h + v * Math.sin(lidAngle)];
  const depth = 2 * d - 6;
  parts.push(
    solid([-w, -d, h, split + 3, d, h + 2], () => {
      const edge: Vec2[] = [
        [split, 0],
        [split, depth - 3],
        [split - 3, depth],
        [-w + 20, depth],
        [-w + 9, depth - 5],
        [-w + 3, depth - 16],
        [-w + 3, 16],
        [-w + 20, 0],
      ];
      face(on(lid, edge), null, 'part:lidEdge', 1.2);
      if (opened === 0 || opened > 0.98) {
        for (const offset of [0, 16]) {
          stroke(
            lid,
            [
              [-92 + offset, depth * 0.62],
              [-52 + offset, depth * 0.9],
            ],
            0.6,
          );
        }
      }
    }),
  );
  for (const x of [-84, 16]) parts.push(box(x, -d - 3, h, x + 20, -d + 5, h + 4));
  return parts;
};
