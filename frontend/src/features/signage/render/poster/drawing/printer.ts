import { bezier, boundsOf, circle, clamp, GRID_LINE, METAL, mix, smooth, WHITE, type Point } from './pen';
import { JOB_SECONDS, type ModelBuilder } from './model';

// 3D printer: the bed sinks while the head follows the outline of a twisted vase that grows layer by layer.

const LAYERS = 30;
const LAYER_HEIGHT = 3.7;
const NOZZLE_Z = 158;
const OUTLINE_STEPS = 54;

/** The outline of one layer of the vase, by angle. */
const vaseLayer = (layer: number) => {
  const t = layer / LAYERS;
  const radius = 27 + 12 * Math.sin(t * 5.2 + 0.5);
  return (angle: number): Point => {
    const r = radius * (1 + 0.13 * Math.cos(6 * angle));
    return [r * Math.cos(angle + t * 2.1), r * Math.sin(angle + t * 2.1)];
  };
};

export const printer: ModelBuilder = (pen, progress, time) => {
  const { ink, primary, secondary, accent } = pen.palette;
  const layer = progress * LAYERS;
  const layers = Math.min(LAYERS, Math.floor(layer));
  const finished = progress >= 1;
  const height = layers * LAYER_HEIGHT;
  const bed = NOZZLE_Z - height - (finished ? smooth((time - JOB_SECONDS) / 1.2) * 8 : 0);
  const onOutline = vaseLayer(Math.min(layers, LAYERS - 1))((layer % 1) * 2 * Math.PI);
  const parked = finished ? smooth(time - JOB_SECONDS) : 0;
  const headX = mix(onOutline[0], -60, parked);
  const headY = mix(onOutline[1], -30, parked);
  const rail = headY - 17;
  const outer = 95;
  const inner = 86;

  const solids = [
    pen.box(-outer, -outer, 0, outer, outer, 18, primary, (lift) => {
      const front = (x: number, z: number) => pen.at(x, outer, z + lift);
      const end = 33 + 36 * clamp(progress);
      pen.face([front(30, 5), front(72, 5), front(72, 14), front(30, 14)], ink);
      pen.face([front(33, 7), front(end, 7), front(end, 12), front(33, 12)], accent, null);
    }),
  ];
  // Frame
  for (const x of [-outer, inner])
    for (const y of [-outer, inner]) solids.push(pen.box(x, y, 18, x + 9, y + 9, 216, primary));
  for (const y of [-outer, inner]) solids.push(pen.box(-outer, y, 216, outer, y + 9, 226, primary));
  for (const x of [-outer, inner])
    solids.push(pen.box(x, -inner, 216, x + 9, inner, 226, primary), pen.box(x, -inner, 180, x + 9, inner, 187, METAL));
  // Spindles and bed
  for (const x of [-46, 46])
    solids.push(
      pen.cylinder(x, -76, 3.5, 18, bed - 15, METAL),
      pen.cylinder(x, -76, 7, bed - 15, bed - 3, ink),
      pen.cylinder(x, -76, 3.5, bed - 3, 216, METAL),
    );
  solids.push(
    pen.box(-60, -69, bed - 13, 60, -60, bed - 6, ink),
    pen.box(-60, -60, bed - 6, 60, 60, bed, METAL, (lift) => {
      for (let i = -40; i <= 40; i += 20) {
        pen.line([pen.at(i, -60, bed + lift), pen.at(i, 60, bed + lift)], GRID_LINE, 0.7);
        pen.line([pen.at(-60, i, bed + lift), pen.at(60, i, bed + lift)], GRID_LINE, 0.7);
      }
    }),
  );
  if (layers > 0)
    solids.push(
      pen.custom([-46, -46, bed, 46, 46, bed + height], (lift) => {
        for (let i = 0; i < layers; i += 1) {
          const at = vaseLayer(i);
          const outline = Array.from({ length: OUTLINE_STEPS }, (_unused, j) => at((j * 2 * Math.PI) / OUTLINE_STEPS));
          const z = bed + lift + i * LAYER_HEIGHT;
          const top = z + LAYER_HEIGHT;
          if (pen.outline !== null) {
            // Every fourth layer is enough for the shape.
            if (i % 4 === 0 || i === layers - 1)
              pen.face(
                outline.map((point) => pen.at(...point, z)),
                WHITE,
                ink,
                0.9,
              );
            continue;
          }
          const share = i / LAYERS;
          const upper = share > 0.5;
          const color = upper ? accent : secondary;
          const flat = pen.tone(color, upper ? 0.1 : 0.02);
          pen.face(
            outline.map((point) => pen.at(...point, z)),
            flat,
            flat,
            0.5,
          );
          pen.face(
            outline.map((point) => pen.at(...point, top)),
            flat,
            flat,
            0.5,
          );
          outline.forEach((from, j) => {
            const to = outline[(j + 1) % OUTLINE_STEPS];
            const nx = to[1] - from[1];
            const ny = from[0] - to[0];
            const length = Math.hypot(nx, ny);
            if (pen.depth(nx, ny) / length < -0.05) return;
            const side = pen.across(nx, ny) / length;
            const shade = (upper ? 0.06 : 0.12) - 0.2 * side - (i % 2 ? 0.07 : 0) - (upper ? 0 : (0.5 - share) * 0.25);
            const tone = pen.tone(color, shade);
            pen.face([pen.at(...from, z), pen.at(...to, z), pen.at(...to, top), pen.at(...from, top)], tone, tone, 0.5);
          });
          if (i === layers - 1) {
            pen.face(
              outline.map((point) => pen.at(...point, top)),
              pen.tone(accent, 0.3),
            );
            pen.face(
              outline.map(([x, y]) => pen.at(x * 0.86, y * 0.86, top)),
              pen.tone(secondary, -0.15),
              ink,
              0.8,
            );
          }
        }
      }),
    );
  // Gantry and head
  solids.push(
    pen.box(-inner, rail - 9, 177, -inner + 12, rail + 9, 191, ink),
    pen.box(inner - 12, rail - 9, 177, inner, rail + 9, 191, ink),
    pen.box(-inner + 12, rail - 4, 180, inner - 12, rail + 4, 187, WHITE),
    pen.box(headX - 14, rail + 4, 170, headX + 14, rail + 30, 200, ink, (lift) => {
      const front = (x: number, z: number) => pen.at(x, rail + 30, z + lift);
      pen.face([front(headX - 8, 177), front(headX + 8, 177), front(headX + 8, 193), front(headX - 8, 193)], accent);
    }),
    pen.cylinder(headX, headY, 4, NOZZLE_Z + 1, 170, secondary),
  );
  // The spool stands on the back of the frame; the filament runs down its front and into the head from above.
  const spoolY = -91;
  const spoolZ = 262;
  const filament = bezier(
    [-50, spoolY + 4, spoolZ + 22],
    [-50, spoolY + 62, spoolZ + 34],
    [headX, headY, spoolZ + 16],
    [headX, headY, 200],
  );
  const free = filament.filter((point) => point[1] >= spoolY + 31);
  const onSpool = filament.slice(0, filament.length - free.length + 1);
  const core = pen.wheel(spoolY, spoolZ, 22, -56, -44, secondary);
  for (const x of [-66, -39]) solids.push(pen.box(x, -95, 226, x + 5, -87, spoolZ + 5, ink));
  solids.push(
    pen.wheel(spoolY, spoolZ, 30, -60, -56, WHITE),
    pen.custom(core.bounds, (lift) => {
      core.draw(lift);
      pen.wire(
        onSpool.map(([x, y, z]) => pen.at(x, y, z + lift)),
        secondary,
        1.8,
      );
    }),
    pen.wheel(spoolY, spoolZ, 30, -44, -40, WHITE, (project) => pen.face(circle(spoolY, spoolZ, 8).map(project), ink)),
    pen.custom(boundsOf(free), (lift) =>
      pen.wire(
        free.map(([x, y, z]) => pen.at(x, y, z + lift)),
        secondary,
        1.8,
      ),
    ),
  );
  return { solids };
};
