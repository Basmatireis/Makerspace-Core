import { clamp, GRID_LINE, METAL, mix, smooth, WHITE, type Solid } from './pen';
import { JOB_SECONDS, type ModelBuilder } from './model';

// Portal mill: row by row a wave relief appears in a block.

const COLUMNS = 34;
const ROWS = 26;
const HALF_X = 68;
const HALF_Y = 52;
const CELL_X = (2 * HALF_X) / COLUMNS;
const CELL_Y = (2 * HALF_Y) / ROWS;
const STOCK_Z = 30;
const STOCK_HEIGHT = 46;
const WOOD = '#e9b67f';

const RELIEF = Array.from({ length: ROWS }, (_row, j) =>
  Array.from({ length: COLUMNS }, (_column, i) => {
    const r = Math.hypot(-HALF_X + (i + 0.5) * CELL_X + 8, -HALF_Y + (j + 0.5) * CELL_Y - 4);
    return 9 + (17 + 15 * Math.cos(r / 6.2)) * Math.exp((-r * r) / 3800);
  }),
);

export const mill: ModelBuilder = (pen, progress, time) => {
  const { ink, primary, secondary, accent } = pen.palette;
  const done = progress >= 1;
  const pass = Math.min(ROWS - 1, Math.floor(clamp(progress) * ROWS));
  const row = ROWS - 1 - pass;
  const within = done ? 1 : (clamp(progress) * ROWS) % 1;
  const forward = pass % 2 === 0;
  const across = forward ? within : 1 - within;
  const parked = smooth((time - JOB_SECONDS) / 1.2);
  const column = clamp(Math.floor(across * COLUMNS), 0, COLUMNS - 1);
  const toolX = mix(-HALF_X + across * 2 * HALF_X, -76, parked);
  const toolY = mix(HALF_Y - (pass + 0.5) * CELL_Y, -62, parked);
  const toolZ = done
    ? mix(STOCK_Z + RELIEF[0][forward ? COLUMNS - 1 : 0], STOCK_Z + STOCK_HEIGHT + 8, clamp(parked * 3))
    : STOCK_Z + RELIEF[row][column];
  const portal = toolY - 30;
  const inStock = !done && toolZ < STOCK_Z + STOCK_HEIGHT;

  const height = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= COLUMNS || j >= ROWS) return 0;
    if (done || j > row) return RELIEF[j][i];
    if (j < row) return STOCK_HEIGHT;
    const milled = forward ? i < across * COLUMNS : i >= across * COLUMNS;
    return milled ? RELIEF[j][i] : STOCK_HEIGHT;
  };

  const solids: Solid[] = [];
  for (const x of [-112, 90]) for (const y of [-108, 86]) solids.push(pen.box(x, y, 0, x + 22, y + 22, 10, ink));
  solids.push(
    pen.box(-122, -116, 10, 122, 116, 24, WHITE, (lift) => {
      for (let x = -90; x <= 90; x += 20)
        pen.line([pen.at(x, -116, 24 + lift), pen.at(x, 116, 24 + lift)], GRID_LINE, 1.6);
    }),
  );
  for (const x of [-121, 109]) solids.push(pen.box(x, -116, 24, x + 12, 116, 31, ink));
  solids.push(
    pen.box(-HALF_X - 8, -HALF_Y - 8, 24, HALF_X + 8, HALF_Y + 8, STOCK_Z, WOOD),
    pen.custom([-HALF_X, -HALF_Y, STOCK_Z, HALF_X, HALF_Y, STOCK_Z + STOCK_HEIGHT], (lift) => {
      const z = STOCK_Z + lift;
      if (pen.outline !== null) {
        // Without shades the relief shows as the profiles of its rows, each one covering what is behind it.
        for (let j = 0; j < ROWS; j += 1) {
          const y = -HALF_Y + (j + 1) * CELL_Y;
          const profile = Array.from({ length: COLUMNS + 1 }, (_unused, i) =>
            pen.at(-HALF_X + i * CELL_X, y, z + height(Math.min(i, COLUMNS - 1), j)),
          );
          const slab = [...profile, pen.at(HALF_X, y, z), pen.at(-HALF_X, y, z)];
          pen.face(slab, WHITE, j === ROWS - 1 ? ink : WHITE);
          if (j % 2 === 1) pen.line(profile, ink, 0.8);
          if (inStock && j === row) pen.cylinder(toolX, toolY, 2.6, toolZ, STOCK_Z + STOCK_HEIGHT, METAL).draw(lift);
        }
        const wall = Array.from({ length: ROWS + 1 }, (_unused, j) =>
          pen.at(HALF_X, -HALF_Y + j * CELL_Y, z + height(COLUMNS - 1, Math.max(0, j - 1))),
        );
        pen.face([...wall, pen.at(HALF_X, HALF_Y, z), pen.at(HALF_X, -HALF_Y, z)], WHITE, ink, 0.8);
        return;
      }
      for (let j = 0; j < ROWS; j += 1) {
        for (let i = 0; i < COLUMNS; i += 1) {
          const h = height(i, j);
          const x = -HALF_X + i * CELL_X;
          const y = -HALF_Y + j * CELL_Y;
          const right = height(i + 1, j);
          const front = height(i, j + 1);
          const top =
            h === STOCK_HEIGHT ? pen.tone(primary, 0.3) : pen.tone(primary, mix(-0.12, 0.72, clamp((h - 8) / 34)));
          if (front < h) {
            const tone = pen.tone(primary, -0.1);
            pen.face(
              [
                pen.at(x, y + CELL_Y, z + front),
                pen.at(x + CELL_X, y + CELL_Y, z + front),
                pen.at(x + CELL_X, y + CELL_Y, z + h),
                pen.at(x, y + CELL_Y, z + h),
              ],
              tone,
              tone,
              0.5,
            );
          }
          if (right < h) {
            const tone = pen.tone(primary, -0.4);
            pen.face(
              [
                pen.at(x + CELL_X, y, z + right),
                pen.at(x + CELL_X, y + CELL_Y, z + right),
                pen.at(x + CELL_X, y + CELL_Y, z + h),
                pen.at(x + CELL_X, y, z + h),
              ],
              tone,
              tone,
              0.5,
            );
          }
          pen.face(
            [
              pen.at(x, y, z + h),
              pen.at(x + CELL_X, y, z + h),
              pen.at(x + CELL_X, y + CELL_Y, z + h),
              pen.at(x, y + CELL_Y, z + h),
            ],
            top,
            top,
            0.5,
          );
          if (inStock && j === row && i === column)
            pen.cylinder(toolX, toolY, 2.6, toolZ, STOCK_Z + STOCK_HEIGHT, METAL).draw(lift);
        }
      }
    }),
  );
  // Portal and spindle
  for (const x of [-121, 109])
    solids.push(
      pen.box(x - 1, portal - 24, 31, x + 13, portal + 8, 41, WHITE),
      pen.box(x, portal - 18, 41, x + 12, portal, 156, secondary),
    );
  solids.push(
    pen.box(-109, portal - 18, 112, 109, portal, 152, secondary, (lift) => {
      for (const z of [121, 143]) pen.line([pen.at(-109, portal, z + lift), pen.at(109, portal, z + lift)], ink, 3);
    }),
    pen.box(toolX - 18, portal, toolZ + 40, toolX + 18, portal + 15, toolZ + 104, WHITE),
    pen.cylinder(toolX, toolY, 2.6, inStock ? STOCK_Z + STOCK_HEIGHT : toolZ, toolZ + 38, METAL),
    pen.cylinder(toolX, toolY, 7, toolZ + 38, toolZ + 46, accent),
    pen.cylinder(toolX, toolY, 15, toolZ + 46, toolZ + 102, ink),
    pen.cylinder(toolX, toolY, 10, toolZ + 102, toolZ + 109, accent),
  );

  const effects = () => {
    if (done || progress <= 0) return;
    const { ctx } = pen;
    for (let i = 0; i < 9; i += 1) {
      const flight = time * 2.3 + i / 9;
      const age = flight % 1;
      const angle = i * 2.4 + Math.floor(flight) * 1.7;
      const distance = 8 + age * 30;
      const size = (3.4 - 2 * age) * pen.scale;
      ctx.save();
      ctx.translate(
        ...pen.at(
          toolX + Math.cos(angle) * distance,
          toolY + Math.sin(angle) * distance,
          toolZ + 6 + 60 * age * (1 - age) - age * 8,
        ),
      );
      ctx.rotate(angle + age * 7);
      ctx.fillStyle = i % 3 ? pen.tone(primary, 0.35) : accent;
      ctx.fillRect(-size, -size / 2, 2 * size, size);
      ctx.restore();
    }
  };
  return { solids, effects };
};
