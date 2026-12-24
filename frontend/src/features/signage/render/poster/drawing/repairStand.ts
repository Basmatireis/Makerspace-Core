import { circle, WHITE, type Pen, type Point, type Point3 } from './pen';
import type { ModelBuilder } from './model';

// A bicycle in a repair stand, its wheels and cranks turning. It is made of tubes, so it only exists in the outline
// style (drawMachine always gives it one).

const REAR: Point = [-78, 46];
const FRONT: Point = [80, 46];
const BOTTOM_BRACKET: Point = [-10, 42];
const SEAT_LUG: Point = [-30, 106];
const HEAD_TOP: Point = [48, 116];
const HEAD_BOTTOM: Point = [53, 98];
/** Turns of the wheels per turn of the cranks. */
const GEAR_RATIO = 2.6;

function drawBicycle(pen: Pen, time: number) {
  const { ink } = pen.palette;
  const wheels = time * 1.3;
  /** A point in the plane of the frame; `y` moves it sideways. */
  const at = ([x, z]: Point, y = 0) => pen.at(x, y, z);
  const ring = ([x, z]: Point, radius: number, y = 0) => [
    ...circle(x, z, radius, 44).map((point) => at(point, y)),
    at([x + radius, z], y),
  ];
  const crank = (side: 1 | -1) => {
    const angle = Math.atan2(-12, 15) - wheels / GEAR_RATIO;
    const pedal: Point = [
      BOTTOM_BRACKET[0] + side * 19.2 * Math.cos(angle),
      BOTTOM_BRACKET[1] + side * 19.2 * Math.sin(angle),
    ];
    pen.tube([[at(BOTTOM_BRACKET, side * 7), at(pedal, side * 7)]], 3.5);
    pen.tube([[at(pedal, side * 8), at(pedal, side * 22)]], 6);
  };
  crank(-1);
  for (const hub of [REAR, FRONT]) {
    for (let i = 0; i < 14; i += 1) {
      const rim = (i * 2 * Math.PI) / 14 - wheels;
      const flange = rim + (i % 2 ? 0.5 : -0.5);
      const spoke = (radius: number, angle: number): Point => [
        hub[0] + radius * Math.cos(angle),
        hub[1] + radius * Math.sin(angle),
      ];
      pen.line([at(spoke(5, flange)), at(spoke(40, rim))], ink, 0.7);
    }
    pen.tube([ring(hub, 43)], 4.5);
    pen.face(ring(hub, 5), WHITE);
  }
  // Chain, frame, chainring, saddle and handlebar
  for (const up of [1, -1])
    pen.line([at([REAR[0], REAR[1] + up * 7], 4), at([BOTTOM_BRACKET[0], BOTTOM_BRACKET[1] + up * 13], 4)], ink, 0.9);
  pen.tube(
    [
      [at(REAR), at(BOTTOM_BRACKET), at(SEAT_LUG), at(REAR)],
      [at(SEAT_LUG), at(HEAD_TOP)],
      [at(BOTTOM_BRACKET), at(HEAD_BOTTOM)],
      [at([46, 124]), at(HEAD_BOTTOM), at([62, 72]), at(FRONT)],
      [at(SEAT_LUG), at([-34, 122])],
    ],
    5,
  );
  pen.face(ring(REAR, 7, 4), WHITE);
  pen.face(ring(BOTTOM_BRACKET, 13, 4), WHITE);
  pen.face(ring(BOTTOM_BRACKET, 8, 4), null, ink, 0.9);
  crank(1);
  pen
    .prism(
      [
        [-56, -9],
        [-46, -10],
        [-30, -5],
        [-12, -2.5],
        [-12, 2.5],
        [-30, 5],
        [-46, 10],
        [-56, 9],
      ],
      122,
      128,
      WHITE,
    )
    .draw(0);
  pen.tube([[at([34, 124], -28), at([50, 126], -22), at([50, 126], 22), at([34, 124], 28)]], 4.5);
  for (const side of [28, -28]) pen.tube([[at([32, 124], side), at([44, 125.5], side * 0.9)]], 7);
}

export const repairStand: ModelBuilder = (pen, _progress, time) => {
  const tube = (from: Point3, to: Point3, width: number) => pen.tube([[pen.at(...from), pen.at(...to)]], width);
  return {
    solids: [
      pen.custom([-122, -34, -56, 124, 34, 132], () => {
        // The stand is behind the bicycle; its clamp closes around the seat tube.
        tube([-30, -24, -46], [-78, -62, -56], 6);
        tube([-30, -24, -46], [36, -58, -56], 6);
        tube([-30, -24, -46], [-30, 40, -56], 6);
        tube([-30, -24, -50], [-30, -24, 60], 9);
        tube([-30, -24, 56], [-30, -24, 114], 6);
        tube([-30, -34, 112], [-31, -6, 112], 7);
        drawBicycle(pen, time);
        tube([-37, 1, 112], [-27, 1, 112], 10);
      }),
    ],
  };
};
