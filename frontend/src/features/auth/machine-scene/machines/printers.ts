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
  mix,
  prism,
  rect,
  roundedRect,
  solid,
  tube,
  type Solid,
  type Vec2,
  type Vec3,
  withDetail,
  withOpenings,
} from '../mesh';
import {
  cornerLines,
  frontAt,
  innerEdges,
  jobProgress,
  type Machine,
  on,
  outline,
  panel,
  sideAt,
  stroke,
  topAt,
  touchScreen,
} from './machine';

const VASE_LAYERS = 30;
const LAYER_HEIGHT = 3.7;

/** Outline of the printed vase at a layer, by angle. */
function vaseLayer(layer: number): (angle: number) => Vec2 {
  const t = layer / VASE_LAYERS;
  const r = 27 + 12 * Math.sin(t * 5.2 + 0.5);
  const twist = t * 2.1;
  return (angle) => {
    const q = r * (1 + 0.13 * Math.cos(6 * angle));
    return [q * Math.cos(angle + twist), q * Math.sin(angle + twist)];
  };
}

type Chamber = { halfWidth: number; halfDepth: number; scale: number; nozzleZ: number; lit?: boolean };

/** The inside of a printer: the bed sinks, the head follows the layer, the vase grows. */
function printChamber(seconds: number, { halfWidth: w, halfDepth: d, scale, nozzleZ, lit }: Chamber): Solid[] {
  const progress = jobProgress(seconds);
  const done = progress >= 1;
  const layers = Math.min(VASE_LAYERS, Math.floor(progress * VASE_LAYERS));
  const height = layers * LAYER_HEIGHT * scale;
  const bed = nozzleZ - 9 - height - (done ? 6 : 0);
  // The print stands a little to the front left, so the door's edge does not hide it.
  const [printX, printY] = [-26, 26];
  const [pathX, pathY] = vaseLayer(Math.max(0, layers - 1))(seconds * 2.2);
  const headX = done ? w - 30 : pathX * scale + printX;
  const headY = done ? 20 : pathY * scale + printY;
  const parts: Solid[] = [];

  for (const x of [-w + 12, w - 12]) parts.push(cylinder(x, -d + 12, 2.6, 10, nozzleZ + 14, 'part:rail'));
  parts.push(
    box(-w + 16, -d + 22, bed - 7, w - 16, d - 14, bed, 'part:bed', () => {
      const top = topAt(bed);
      for (let i = 1; i < 6; i++) {
        const x = mix(-w + 16, w - 16, i / 6);
        const y = mix(-d + 22, d - 14, i / 6);
        stroke(
          top,
          [
            [x, -d + 22],
            [x, d - 14],
          ],
          0.4,
        );
        stroke(
          top,
          [
            [-w + 16, y],
            [w - 16, y],
          ],
          0.4,
        );
      }
    }),
  );
  if (lit) {
    parts.push(
      solid([-w + 20, d - 14, bed - 14, w - 20, d - 10, bed - 8], () =>
        tube(
          [
            [-w + 22, d - 12, bed - 11],
            [w - 22, d - 12, bed - 11],
          ],
          3,
        ),
      ),
    );
  }
  if (layers > 0) {
    const reach = 46 * scale;
    parts.push(
      solid([printX - reach, printY - reach, bed, printX + reach, printY + reach, bed + height], () => {
        for (let i = 0; i < layers; i++) {
          if (i % 3 !== 0 && i < layers - 1) continue;
          const layer = vaseLayer(i);
          const ring = Array.from({ length: 54 }, (_, j): Vec3 => {
            const [x, y] = layer((j * 2 * Math.PI) / 54);
            return [x * scale + printX, y * scale + printY, bed + (i + 1) * LAYER_HEIGHT * scale];
          });
          face(ring, 'part:print', INK, 0.9);
        }
      }),
    );
  }
  parts.push(
    box(-w + 4, headY - 20, nozzleZ + 12, w - 4, headY - 12, nozzleZ + 20, 'part:rail'),
    box(headX - 14, headY - 12, nozzleZ + 4, headX + 14, headY + 12, nozzleZ + 34, 'part:head', () =>
      panel(frontAt(headY + 12), circle(headX, nozzleZ + 20, 8, 18), 0.7),
    ),
    cone(headX, headY, 1.5, 4, nozzleZ - 5, nozzleZ + 4, 'part:nozzle'),
  );
  return parts;
}

/** The filament changer: four spools in a tub under a clear hood. */
function filamentBox(
  x0: number,
  x1: number,
  back: number,
  front: number,
  z: number,
  height: number,
  seconds: number,
): Solid[] {
  const spools = 4;
  const rim = z + height * 0.4;
  const radius = 39;
  const axisY = (back + front) / 2;
  const axisZ = z + height - 6 - radius;
  const pitch = (x1 - x0 - 14) / spools;
  const spoolX = (i: number) => x0 + 7 + pitch * (i + 0.5);
  const onFront = (points: readonly Vec2[], color: string, width = 0.8) =>
    face(on(frontAt(front), points), color, INK, width);
  const parts: Solid[] = [
    extrude(
      [
        [back + 3, z],
        [front - 5, z],
        [front, z + 6],
        [front, rim],
        [back, rim],
        [back, z + 3],
      ],
      'x',
      x0,
      x1,
      'part:changer',
    ),
    solid([x0, front, z, x1, front + 1, rim], () => {
      onFront(roundedRect(x0 + 5, z + 8, x1 - 5, rim - 4, 3, 3), 'part:window');
      for (let i = 0; i < spools; i++) {
        const x = spoolX(i);
        onFront(roundedRect(x - 7, z + 8, x + 7, z + height * 0.27, 2, 3), 'part:roller', 0.7);
      }
    }),
  ];

  // The spools stand in the tub up to just below their axis, so only the part above the rim is drawn.
  const discAboveRim = (r: number) => {
    const start = r > axisZ - rim ? -Math.asin((axisZ - rim) / r) : -Math.PI / 2;
    return Array.from({ length: 23 }, (_, i): Vec2 => {
      const a = start + ((Math.PI - 2 * start) * i) / 22;
      return [axisY + r * Math.cos(a), axisZ + r * Math.sin(a)];
    });
  };
  for (let i = 0; i < spools; i++) {
    const x = spoolX(i);
    const half = Math.min(14, pitch * 0.43);
    const turn = i === 1 ? seconds * 0.4 : i * 0.5;
    const spokes = (plane: ReturnType<typeof sideAt>) => {
      face(on(plane, circle(axisY, axisZ, 10, 18)), 'part:window', INK, 0.8);
      for (let j = 0; j < 6; j++) {
        const a = turn + (j * Math.PI) / 3;
        const at = (r: number): Vec2 => [axisY + r * Math.cos(a), axisZ + r * Math.sin(a)];
        const [inner, outer] = [at(14), at(25)];
        if (Math.min(inner[1], outer[1]) > rim + 1) stroke(plane, [inner, outer], 0.8);
      }
    };
    parts.push(
      extrude(discAboveRim(radius - 5), 'x', x - half + 3, x + half - 3, `part:filament${i}`, true),
      extrude(discAboveRim(radius), 'x', x - half, x - half + 3, 'part:reel', true),
      extrude(discAboveRim(radius), 'x', x + half - 3, x + half, 'part:reel', true),
      solid([x - half, axisY - radius, rim, x + half, axisY + radius, axisZ + radius], () => {
        spokes(sideAt(x - half));
        spokes(sideAt(x + half));
      }),
    );
  }

  const hood = Array.from({ length: 21 }, (_, i): Vec2 => {
    const a = (i * Math.PI) / 20;
    const across = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.72;
    return [axisY + ((front - back) / 2 - 2) * across, rim + (z + height - rim) * Math.sin(a) ** 0.72];
  });
  const middle = (x0 + x1) / 2;
  parts.push(
    extrude(hood, 'x', x0 + 1.5, x1 - 1.5, 'part:hood', true),
    box(middle - 8, front - 3, rim - 3, middle + 8, front + 1.5, rim + 2.5, 'part:handle'),
  );
  return parts;
}

/** Two short slanted lines that read as a reflection in a pane. */
function reflection(plane: ReturnType<typeof frontAt>, x: number, z: number, height: number) {
  for (const offset of [0, 13]) {
    stroke(
      plane,
      [
        [x + offset, z],
        [x + 26 + offset, z + height],
      ],
      0.6,
    );
  }
}

/** Bambu Lab X1 Carbon with its filament changer on top. */
export const bambuPrinter: Machine = (seconds) => {
  const [w, d, h, r] = [80, 80, 188, 16];
  const front = frontAt(d);
  return [
    prism(roundedRect(-w + 8, -d + 8, w - 8, d - 8, r), 0, 4, BODY, true),
    withOpenings(
      prism(roundedRect(-w, -d, w, d, r), 4, h, BODY, true),
      [on(front, roundedRect(-w + r, 14, w - r, h - 26, 4, 3))],
      [
        innerEdges(-w + 8, -d + 8, w - 8, d - 2, 10, h - 14),
        ...printChamber(seconds, { halfWidth: w - 6, halfDepth: d - 6, scale: 0.56, nozzleZ: h - 66 }),
      ],
      () => {
        cornerLines(w, d, r, 4, h);
        outline(front, roundedRect(-w + r + 4, 18, w - r - 4, h - 30, 3, 3), 0.6);
        reflection(front, -w + 30, h - 76, 30);
        stroke(
          sideAt(w),
          [
            [-d + r, 12],
            [d - r, 12],
          ],
          0.6,
        );
      },
    ),
    solid([w - r - 14, d, h * 0.5, w - r + 4, d + 4, h * 0.5 + 9], () =>
      panel(frontAt(d + 4), roundedRect(w - r - 16, h * 0.5, w - r + 6, h * 0.5 + 9, 4)),
    ),
    touchScreen(-w - 4, -w + 48, d, h - 27, h + 7),
    ...filamentBox(-75, 75, -78, 37, h + 3, 91, seconds),
    box(-66, -70, h, 66, 28, h + 3, 'part:changer'),
  ];
};

/** Prusa Core One with the spool on its right side. */
export const prusaPrinter: Machine = (seconds) => {
  const [w, d, h, r] = [84, 88, 224, 8];
  const front = frontAt(d);
  const side = sideAt(w);
  const parts: Solid[] = [];
  for (const x of [-w + 8, w - 22]) {
    for (const y of [-d + 8, d - 22]) parts.push(box(x, y, 0, x + 14, y + 14, 5));
  }

  const drawHousing = () => {
    // Full-height handle and hinges on the front, hood and side panel on the right.
    panel(
      front,
      [
        [w - 24, 40],
        [w - 11, 34],
        [w - 11, h - 16],
        [w - 24, h - 24],
      ],
      1.2,
    );
    for (let z = 50; z < h - 28; z += 9) {
      stroke(
        front,
        [
          [w - 23, z],
          [w - 12, z - 2],
        ],
        0.35,
      );
    }
    for (const z of [52, h - 54]) panel(front, rect(-w + 10, z, -w + 20, z + 22), 0.9);
    stroke(
      side,
      [
        [-d + r, h - 66],
        [d - r, h - 66],
      ],
      1,
    );
    panel(side, rect(-d + 14, h - 58, d - 14, h - 12), 0.7);
    panel(side, roundedRect(-d + 14, 28, d - 22, h - 74, 4, 3));
    for (let y = -d + 22; y < d - 16; y += 22) panel(side, circle(y, h - 62, 1.3, 6), 0.5);
    for (const z of [18, 150]) panel(side, circle(d - 13, z, 1.6, 8), 0.5);
    reflection(front, -w + 32, h - 76, 34);
  };
  parts.push(
    withOpenings(
      prism(roundedRect(-w, -d, w, d, r), 5, h, BODY, true),
      [on(front, roundedRect(-w + 10, 32, w - 10, h - 14, 7))],
      [
        innerEdges(-w + 8, -d + 8, w - 8, d - 2, 24, h - 12),
        ...printChamber(seconds, { halfWidth: w - 4, halfDepth: d - 4, scale: 0.68, nozzleZ: h - 70, lit: true }),
      ],
      drawHousing,
    ),
  );

  const [spoolY, spoolZ] = [-16, 92];
  const disc = (radius: number, n: number) => circle(spoolY, spoolZ, radius, n);
  parts.push(
    extrude(disc(45, 36), 'x', w, w + 3, BODY, true),
    extrude(disc(30, 24), 'x', w + 3, w + 17, BODY, true),
    extrude(disc(45, 36), 'x', w + 17, w + 20, BODY, true, (onEnd) => {
      for (let i = 0; i < 26; i++) {
        const a = -seconds * 0.35 + (i * Math.PI) / 13;
        for (const [at, size, shift] of [
          [39, 2, 0],
          [31, 1.7, 0.12],
        ]) {
          const hole = circle(spoolY + at * Math.cos(a + shift), spoolZ + at * Math.sin(a + shift), size, 7);
          face(hole.map(onEnd), null, INK, 0.5);
        }
      }
      face(disc(14, 20).map(onEnd), BODY);
      face(disc(6, 12).map(onEnd), BODY, INK, 0.8);
    }),
    box(w, spoolY - 5, spoolZ + 48, w + 20, spoolY + 5, spoolZ + 53),
  );

  // Slanted control panel at the bottom of the front.
  const slope = (x: number, v: number): Vec3 => [x, mix(d + 22, d + 7, v), mix(9, 36, v)];
  const knob = (radius: number, height: number, n: number) =>
    Array.from({ length: n }, (_, i): Vec2 => {
      const a = (i * 2 * Math.PI) / n;
      return [20 + radius * Math.cos(a), 0.5 + height * Math.sin(a)];
    });
  parts.push(
    withDetail(
      extrude(
        [
          [d, 4],
          [d + 18, 4],
          [d + 22, 9],
          [d + 7, 36],
          [d, 36],
        ],
        'x',
        -44,
        30,
      ),
      () => {
        panel(slope, roundedRect(-30, 0.12, 10, 0.9, 0.05), 0.9);
        for (let i = 0; i < 3; i++) {
          for (const v of [0.24, 0.58]) panel(slope, rect(-25 + i * 11, v, -17 + i * 11, v + 0.2), 0.6);
        }
        panel(slope, knob(6, 0.2, 18));
        panel(slope, knob(2.6, 0.09, 12), 0.6);
        for (let v = 0.2; v < 0.9; v += 0.14) {
          line([slope(-41, v), slope(-34, v)], INK, 0.6);
        }
      },
    ),
  );
  return parts;
};
