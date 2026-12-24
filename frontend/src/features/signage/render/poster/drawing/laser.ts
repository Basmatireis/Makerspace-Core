import { circle, clamp, METAL, mix, smooth, WHITE, type Pen, type Point, type Solid } from './pen';
import { JOB_SECONDS, type ModelBuilder } from './model';

// Laser cutter: a gear and two triangles are cut from a sheet and rise out of it when the job is done.

const SHEET = '#e9b67f';
const SHEET_TOP = 52;
const GEAR_X = -46;
const HOLE = circle(GEAR_X, 0, 13);

const counterClockwise = (outline: Point[]) => {
  const area = outline.reduce((sum, [x, y], i) => {
    const next = outline[(i + 1) % outline.length];
    return sum + x * next[1] - next[0] * y;
  }, 0);
  return area > 0 ? outline : [...outline].reverse();
};

const GEAR = Array.from({ length: 12 }).flatMap((_unused, tooth) =>
  (
    [
      [-0.3, 33],
      [-0.17, 42],
      [0.17, 42],
      [0.3, 33],
    ] as const
  ).map(([offset, radius]): Point => {
    const angle = ((tooth + offset) * 2 * Math.PI) / 12;
    return [GEAR_X + radius * Math.cos(angle), radius * Math.sin(angle)];
  }),
);
const PIECES: Point[][] = [
  GEAR,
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
].map((outline) => counterClockwise(outline as Point[]));

/** One straight move of the head; `start` and `end` are positions along the whole path. */
type Move = { from: Point; to: Point; start: number; end: number; cutting: boolean };
const MOVES: Move[] = [];
{
  let position = 0;
  let last: Point | null = null;
  for (const outline of [HOLE, ...PIECES])
    [...outline, outline[0]].forEach((point, i) => {
      if (last) {
        const distance = Math.hypot(point[0] - last[0], point[1] - last[1]);
        // Moves between the pieces are faster than cuts.
        const cost = i > 0 ? distance : distance * 0.35;
        MOVES.push({ from: last, to: point, start: position, end: position + cost, cutting: i > 0 });
        position += cost;
      }
      last = point;
    });
}
const PATH_LENGTH = MOVES[MOVES.length - 1].end;

/** The gear with a real hole: outside, inner wall, then the top with the opening. */
function gearWithHole(pen: Pen, z0: number, z1: number): Solid {
  const gear = pen.prism(PIECES[0], z0, z1, SHEET);
  return pen.custom(gear.bounds, (lift) => {
    const opening = HOLE.map((point) => pen.at(...point, z1 + lift));
    const { width, height } = pen.ctx.canvas;
    const everywhere: Point[] = [
      [-width, -height],
      [2 * width, -height],
      [2 * width, 2 * height],
      [-width, 2 * height],
    ];
    pen.clipped([everywhere, opening], () => gear.draw(lift));
    pen.clipped([opening], () => {
      HOLE.forEach((from, i) => {
        const to = HOLE[(i + 1) % HOLE.length];
        if (pen.depth((from[0] + to[0]) / 2 - GEAR_X, (from[1] + to[1]) / 2) >= 0) return;
        const tone = pen.tone(SHEET, -0.3);
        pen.face(
          [pen.at(...from, z0 + lift), pen.at(...to, z0 + lift), pen.at(...to, z1 + lift), pen.at(...from, z1 + lift)],
          tone,
          tone,
          0.6,
        );
      });
      pen.line(
        HOLE.filter(([x, y]) => pen.depth(x - GEAR_X, y) <= 0)
          .sort((m, n) => pen.across(...m) - pen.across(...n))
          .map((point) => pen.at(...point, z0 + lift)),
      );
    });
    pen.face(opening, null);
  });
}

export const laser: ModelBuilder = (pen, progress, time) => {
  const { ink, primary, secondary, accent } = pen.palette;
  const cut = clamp(progress / 0.9);
  const position = cut * PATH_LENGTH;
  const move = MOVES.find((item) => position <= item.end) ?? MOVES[MOVES.length - 1];
  const along = clamp((position - move.start) / (move.end - move.start || 1));
  // The head parks at the back right, where it covers none of the pieces that rise afterwards.
  const parked = smooth((progress - 0.9) / 0.1);
  const headX = mix(mix(move.from[0], move.to[0], along), 93, parked);
  const headY = mix(mix(move.from[1], move.to[1], along), -54, parked);
  const bridge = headY - 15;
  const beam = move.cutting && cut < 1;
  const rise = smooth((time - JOB_SECONDS) / 1.3) * 38;

  const solids: Solid[] = [
    // Open lid with its window
    pen.custom([-130, -150, 62, 130, -91, 205], (lift) => {
      const lid = (x: number, up: number, back = 0) => pen.at(x, -92 - 46 * up - back, 62 + 138 * up + lift);
      const band = (x0: number, x1: number, lean: number) => [
        lid(x0, 0.13),
        lid(x1, 0.13),
        lid(x1 + lean, 0.87),
        lid(x0 + lean, 0.87),
      ];
      pen.face([lid(130, 0), lid(130, 1), lid(130, 1, 8), lid(130, 0, 8)], pen.tone(accent, -0.36));
      pen.face([lid(-130, 0), lid(130, 0), lid(130, 1), lid(-130, 1)], pen.tone(accent, -0.08));
      pen.face(band(-112, 112, 0), pen.tone(primary, 0.45));
      pen.face(band(-80, -40, 60), pen.tone(primary, 0.62), null);
      pen.face(band(-28, -14, 60), pen.tone(primary, 0.62), null);
      pen.face(band(-112, 112, 0), null);
    }),
    pen.box(-130, -90, 8, 130, 90, 46, accent, (lift) => {
      const front = (x: number, z: number) => pen.at(x, 90, z + lift);
      const end = 78 + 32 * clamp(progress);
      pen.face([front(74, 18), front(114, 18), front(114, 36), front(74, 36)], ink);
      pen.face([front(78, 22), front(end, 22), front(end, 32), front(78, 32)], secondary, null);
      for (let i = 0; i < 7; i += 1) pen.line([front(-112 + i * 9, 18), front(-112 + i * 9, 36)], ink, 1.6);
    }),
  ];
  for (const x of [-122, 104]) for (const y of [-82, 64]) solids.push(pen.box(x, y, 0, x + 18, y + 18, 8, ink));
  solids.push(
    pen.box(-130, -90, 46, 130, -79, 62, accent),
    pen.box(-130, -79, 46, -117, 79, 62, accent),
    pen.box(117, -79, 46, 130, 79, 62, accent),
    pen.box(-130, 79, 46, 130, 90, 62, accent),
    pen.box(-108, -62, 46, 108, 56, SHEET_TOP, SHEET, (lift) => {
      const z = SHEET_TOP + lift;
      if (rise > 0) {
        for (const piece of PIECES)
          pen.face(
            piece.map((point) => pen.at(...point, z)),
            ink,
          );
        pen.face(
          HOLE.map((point) => pen.at(...point, z)),
          pen.tone(SHEET, 0.3),
        );
      }
      for (const item of MOVES) {
        if (!item.cutting || item.start >= position) continue;
        const hot = position - item.end < 14 && cut < 1;
        const to: Point = item.end <= position ? item.to : [headX, headY];
        pen.line([pen.at(...item.from, z), pen.at(...to, z)], hot ? secondary : ink, hot ? 2.6 : 1.7);
      }
    }),
  );
  if (rise > 0) {
    const z = SHEET_TOP + rise;
    solids.push(gearWithHole(pen, z, z + 7), ...PIECES.slice(1).map((piece) => pen.prism(piece, z, z + 7, SHEET)));
  }
  // Rails on the side walls carry two slides and the bridge with the head.
  for (const right of [false, true]) {
    const x = right ? 108 : -117;
    solids.push(
      pen.box(x, -79, 54, x + 9, 79, 60, METAL),
      pen.box(right ? x - 3 : x, bridge - 10, 60, right ? x + 9 : x + 12, bridge + 10, 72, ink),
    );
  }
  solids.push(
    pen.box(-105, bridge - 5, 62, 105, bridge + 5, 71, WHITE),
    pen.box(headX - 12, bridge + 5, 60, headX + 12, bridge + 26, 84, ink, (lift) => {
      const front = (x: number, z: number) => pen.at(x, bridge + 26, z + lift);
      pen.face([front(headX - 6, 66), front(headX + 6, 66), front(headX + 6, 78), front(headX - 6, 78)], secondary);
    }),
    pen.cylinder(headX, headY, 3.5, 56, 60, METAL),
  );

  const effects = () => {
    if (!beam) return;
    const { ctx, scale } = pen;
    const nozzle = pen.at(headX, headY, 56);
    const spot = pen.at(headX, headY, SHEET_TOP);
    const glow = (9 + 2.5 * Math.sin(time * 37)) * Math.max(0.7, scale);
    const disc = (radius: number, color: string, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(...spot, radius, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    pen.line([nozzle, spot], secondary, 2.4);
    disc(glow, accent, 0.45);
    disc(glow * 0.34, WHITE, 1);
    const flicker = Math.floor(time * 14);
    for (let i = 0; i < 5; i += 1) {
      const angle = i * 1.9 + flicker * 2.4;
      const reach = glow * 1.3 * (1.1 + (0.5 * ((i * 7 + flicker * 3) % 5)) / 5);
      const spark = (r: number): Point => [spot[0] + Math.cos(angle) * r, spot[1] + Math.sin(angle) * r];
      pen.line([spark(glow * 0.7), spark(reach)], secondary, 1.6);
    }
  };
  return { solids, effects };
};
