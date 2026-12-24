import {
  BODY,
  box,
  circle,
  cone,
  cylinder,
  extrude,
  face,
  INK,
  line,
  prism,
  rect,
  roundedRect,
  smooth,
  solid,
  tube,
  type Solid,
  type Vec3,
  withDetail,
} from '../mesh';
import { frontAt, type Machine, on, panel, sideAt, stroke, topAt, VIEW_SIDE } from './machine';

/** Drill press with a workpiece in its vice: the spindle goes down about every three seconds. */
export const drillPress: Machine = (seconds) => {
  const phase = (seconds * 0.32) % 1;
  const depth = smooth(phase / 0.35) - smooth((phase - 0.6) / 0.25);
  const sunk = depth * 20;
  const spin = seconds * 14;
  const headZ = 128;
  const front = frontAt(34);

  const parts: Solid[] = [
    withDetail(prism(roundedRect(-46, -60, 46, 54, 8), 0, 10, BODY, true), () => {
      for (const x of [-22, 22]) panel(topAt(10), roundedRect(x - 3, -4, x + 3, 42, 3, 3), 0.8);
    }),
    cylinder(0, -42, 20, 10, 18),
    cylinder(0, -42, 10, 18, headZ + 4),
    // Table, vice and workpiece.
    box(-16, -58, 54, 16, -26, 68),
    box(-42, -24, 58, 42, 44, 65),
    box(-9, -26, 56, 9, -24, 65),
    box(-30, -14, 65, 30, 34, 70),
    box(-30, -14, 70, -20, 34, 82),
    box(20, -14, 70, 30, 34, 82),
    box(-20, -6, 70, 20, 26, 86, BODY, () => {
      stroke(
        frontAt(26),
        [
          [-20, 77],
          [-4, 78],
          [8, 75],
          [20, 77],
        ],
        0.5,
      );
      if (seconds > 2 || depth > 0.6) panel(topAt(86), circle(0, 10, 3.4, 12), 0.8);
    }),
    extrude(circle(10, 76, 4, 12), 'x', 30, 52, BODY, true),
    solid([52, -6, 62, 54, 26, 92], () =>
      tube(
        [
          [53, 10, 64],
          [53, 10, 88],
        ],
        3,
      ),
    ),
    // Motor, head and belt cover.
    box(-26, -92, headZ + 14, 26, -58, headZ + 52, BODY, () => {
      for (let i = 0; i < 5; i++) {
        const y = -86 + i * 5.5;
        stroke(
          sideAt(26),
          [
            [y, headZ + 20],
            [y, headZ + 46],
          ],
          0.7,
        );
      }
    }),
    withDetail(prism(roundedRect(-30, -58, 30, 34, 9), headZ, headZ + 52, BODY, true), () => {
      panel(front, roundedRect(-20, headZ + 8, 20, headZ + 44, 3, 3), 0.8);
      for (const x of [-9, 9]) panel(front, circle(x, headZ + 18, 4, 12), 0.8);
      panel(front, rect(-12, headZ + 28, 12, headZ + 38), 0.7);
    }),
    withDetail(prism(roundedRect(-34, -90, 34, 38, 16), headZ + 52, headZ + 68, BODY, true), () =>
      panel(topAt(headZ + 68), circle(0, 8, 5, 14), 0.7),
    ),
    // Spindle, chuck and drill.
    cylinder(0, 10, 9, headZ - 14 - sunk, headZ),
    cylinder(0, 10, 6, headZ - 19 - sunk, headZ - 14 - sunk),
    withDetail(cone(0, 10, 6, 9.5, headZ - 31 - sunk, headZ - 19 - sunk), () => {
      for (let i = 0; i < 3; i++) {
        const a = spin + i * 2.09;
        const [cos, sin] = [Math.cos(a), Math.sin(a)];
        if (cos * VIEW_SIDE + sin * VIEW_SIDE <= 0) continue;
        line(
          [
            [9 * cos, 10 + 9 * sin, headZ - 20 - sunk],
            [6 * cos, 10 + 6 * sin, headZ - 30 - sunk],
          ],
          INK,
          0.8,
        );
      }
    }),
  ];

  const drillTop = headZ - 31 - sunk;
  const drillEnd = Math.max(86, drillTop - 26);
  parts.push(
    solid([-2, 8, drillEnd, 2, 12, drillTop], () => {
      tube(
        [
          [0, 10, drillEnd + 1],
          [0, 10, drillTop],
        ],
        4,
      );
      for (let i = 0; i < 4; i++) {
        const z = drillEnd + ((i * 6.5 + seconds * 30) % 26);
        if (z >= drillTop - 3) continue;
        line(
          [
            [-2.4, 10, z],
            [2.4, 10, z + 4],
          ],
          INK,
          0.8,
        );
      }
    }),
  );

  // The feed handle on the right turns with the spindle's way.
  const hubZ = headZ + 20;
  parts.push(
    extrude(circle(4, hubZ, 9, 18), 'x', 30, 42, BODY, true),
    solid([42, -44, hubZ - 46, 48, 52, hubZ + 46], () => {
      for (let i = 0; i < 3; i++) {
        const a = 0.5 + i * 2.094 - depth * 1.9;
        const grip: Vec3 = [44, 4 + 42 * Math.cos(a), hubZ + 42 * Math.sin(a)];
        tube([[44, 4, hubZ], grip], 3.4);
        face(on(sideAt(44.5), circle(grip[1], grip[2], 6, 16)), BODY);
      }
      face(on(sideAt(46), circle(4, hubZ, 6, 14)), BODY);
    }),
  );
  return parts;
};
