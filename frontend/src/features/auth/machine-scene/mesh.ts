import earcut from 'earcut';

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
type Rgb = readonly [number, number, number];

/** Dark outline colour of every drawn edge. */
export const INK = '#171131';
/** The colour of a machine's body; the palette's `body` and `sheet` replace it. */
export const BODY = '#ffffff';

/**
 * Colours of one machine. `body` replaces BODY on solids, `sheet` on flat faces, `tube` on tubes. Other keys colour
 * the parts that ask for them with `part:<key>`. A value starting with `~` is tinted glass.
 */
export type Palette = Readonly<Record<string, string>>;

/** Vertex data for the renderer. Triangles are position, colour, depth bias; the layout of lines is in `pushLine`. */
export type Mesh = {
  triangles: number[];
  glass: number[];
  edges: number[];
  /** Side edges of round solids, drawn only where they are the outline as seen from the camera. */
  silhouettes: number[];
  tubes: number[];
};

export const emptyMesh = (): Mesh => ({ triangles: [], glass: [], edges: [], silhouettes: [], tubes: [] });

/** Something that can be drawn, with its bounding box as min x, y, z and max x, y, z. */
export type Solid = { bounds: readonly number[]; draw: () => void };

export const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

const colors = new Map<string, Rgb>();
export function rgb(hex: string): Rgb {
  let color = colors.get(hex);
  if (!color) {
    const channel = (at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;
    color = [channel(1), channel(3), channel(5)];
    colors.set(hex, color);
  }
  return color;
}

// The machines are written as plain drawing code. What it draws goes into the current target, so the target, palette
// and placement are module state that `collect` and `place` set for the duration of a synchronous callback.
let target = emptyMesh();
let palette: Palette = {};
let origin: Vec3 = [0, 0, 0];
let scale = 1;
let holes: Vec3[][] = [];
// Counts drawing steps. Later steps get a slightly larger depth bias, so details win over the face they lie on.
let step = 0;

const BIAS_PER_STEP = 0.012;
const lineBias = () => step * BIAS_PER_STEP + 0.25 * scale;

/** Runs the drawing code and returns what it drew. */
export function collect(draw: () => void, colorsOfParts: Palette = {}): Mesh {
  const outer = { target, palette, step };
  const mesh = emptyMesh();
  target = mesh;
  palette = colorsOfParts;
  step = 0;
  try {
    draw();
  } finally {
    ({ target, palette, step } = outer);
  }
  return mesh;
}

const world = (p: Vec3): Vec3 => [origin[0] + p[0] * scale, origin[1] + p[1] * scale, origin[2] + p[2] * scale];

/** Moves and scales everything the callback draws. */
export function place(at: Vec3, factor: number, draw: () => void) {
  const outer = { origin, scale };
  origin = world(at);
  scale *= factor;
  try {
    draw();
  } finally {
    ({ origin, scale } = outer);
  }
}

function resolve(color: string): string {
  return color.startsWith('part:') ? (palette[color.slice(5)] ?? BODY) : color;
}

const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function normalOf(points: readonly Vec3[]): Vec3 | null {
  let [x, y, z] = [0, 0, 0];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const length = Math.hypot(x, y, z);
  return length > 1e-9 ? [x / length, y / length, z / length] : null;
}

/** Light from above: tops are brighter, the sides facing right a little darker than those facing left. */
function light(normal: Vec3): number {
  const side = -0.2 - (0.19 * (normal[0] - normal[1]) * 0.707) / (Math.hypot(normal[0], normal[1]) || 1);
  return normal[2] >= 0 ? mix(side, 0.3, normal[2]) : mix(side, -0.42, -normal[2]);
}

const inkRgb = rgb(INK);
function shade(color: Rgb, amount: number): Rgb {
  const t = Math.min(1, Math.abs(amount));
  const channel = (i: 0 | 1 | 2) => mix(color[i], amount < 0 ? inkRgb[i] : 1, t);
  return [channel(0), channel(1), channel(2)];
}

/** Fills a planar polygon given in world coordinates. */
function fill(points: readonly Vec3[], color: Rgb, cutouts: readonly Vec3[][] = []) {
  const normal = normalOf(points);
  if (!normal) return;
  const bias = step * BIAS_PER_STEP;
  const vertex = (p: Vec3) => target.triangles.push(...p, ...color, bias);
  if (points.length < 5 && cutouts.length === 0) {
    for (let i = 1; i < points.length - 1; i++) [points[0], points[i], points[i + 1]].forEach(vertex);
    return;
  }
  // Triangulate in the coordinate plane the polygon faces most.
  const [nx, ny, nz] = normal.map(Math.abs);
  const [u, v] = nx > ny && nx > nz ? [1, 2] : ny > nz ? [0, 2] : [0, 1];
  const all = [points, ...cutouts].flat();
  const starts: number[] = [];
  let start = points.length;
  for (const cutout of cutouts) {
    starts.push(start);
    start += cutout.length;
  }
  for (const index of earcut(
    all.flatMap((p) => [p[u], p[v]]),
    starts,
  )) {
    vertex(all[index]);
  }
}

function liesIn(cutout: readonly Vec3[], face: readonly Vec3[], normal: Vec3): boolean {
  const onPlane = cutout.every((p) => {
    const d = subtract(p, face[0]);
    return Math.abs(d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2]) < 0.05;
  });
  return (
    onPlane &&
    ([0, 1, 2] as const).every((axis) => {
      const inner = cutout.map((p) => p[axis]);
      const outer = face.map((p) => p[axis]);
      return Math.min(...inner) >= Math.min(...outer) - 0.02 && Math.max(...inner) <= Math.max(...outer) + 0.02;
    })
  );
}

/** One face of a solid: lit by its direction, without edges, with the current cutouts. */
function solidFace(points: readonly Vec3[], color: string) {
  const corners = points.map(world);
  const normal = normalOf(corners);
  if (!normal) return;
  const resolved = resolve(color);
  if (resolved.startsWith('~')) {
    const tint = rgb(resolved.slice(1));
    for (let i = 1; i < corners.length - 1; i++) {
      for (const p of [corners[0], corners[i], corners[i + 1]]) target.glass.push(...p, ...tint, 0);
    }
    return;
  }
  const base = rgb(resolved === BODY ? (palette.body ?? BODY) : resolved);
  fill(
    corners,
    shade(base, light(normal)),
    holes.filter((hole) => liesIn(hole, corners, normal)),
  );
}

const NO_NORMALS = [0, 0, 0, 0, 0, 0];
/** Start, end, colour, width, depth bias, normals of the two adjoining faces (silhouettes only). */
function pushLine(
  list: number[],
  a: Vec3,
  b: Vec3,
  color: Rgb,
  width: number,
  bias: number,
  normals: readonly number[] = NO_NORMALS,
) {
  list.push(...a, ...b, ...color, width, bias, ...normals);
}

function edge(a: Vec3, b: Vec3, color: string, width: number) {
  const resolved = color.startsWith('part:') ? (palette[color.slice(5)] ?? INK) : color;
  pushLine(target.edges, a, b, rgb(resolved), width * scale, lineBias());
}

function closedEdge(points: readonly Vec3[], color: string, width: number) {
  points.forEach((p, i) => edge(p, points[(i + 1) % points.length], color, width));
}

/** A flat polygon with an outline. `color` null draws the outline only, `stroke` null the face only. */
export function face(points: readonly Vec3[], color: string | null, stroke: string | null = INK, width = 1.2) {
  step++;
  const corners = points.map(world);
  const resolved = color === null ? null : resolve(color);
  if (resolved !== null && points.length > 2) {
    let normal = normalOf(corners);
    if (normal && normal[0] + normal[1] + normal[2] * 3 < 0) normal = [-normal[0], -normal[1], -normal[2]];
    // Print and paper keep their exact colour; body-coloured faces and named parts are lit like the solids.
    const lit = resolved === BODY || color?.startsWith('part:');
    const base = rgb(resolved === BODY ? (palette.sheet ?? BODY) : resolved);
    if (normal) fill(corners, lit ? shade(base, light(normal)) : base);
  }
  if (stroke !== null && stroke !== resolved) closedEdge(corners, stroke, width);
}

export function line(points: readonly Vec3[], color: string = INK, width = 1.2) {
  step++;
  const corners = points.map(world);
  for (let i = 1; i < corners.length; i++) edge(corners[i - 1], corners[i], color, width);
}

/** Round bars and cables: a thick line with an ink outline. */
export function tube(points: readonly Vec3[], width: number) {
  step++;
  const color = rgb(palette.tube ?? BODY);
  const corners = points.map(world);
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]];
    pushLine(target.tubes, a, b, inkRgb, width * scale + Math.max(1.8 * scale, 0.7), 0);
    pushLine(target.tubes, a, b, color, width * scale, 0.4 + scale);
  }
}

type Lift = (p: Vec2, height: number) => Vec3;

/** Outward normal of the side face between two outline points. */
function sideNormal(lift: Lift, from: Vec2, to: Vec2, height: number): Vec3 {
  const base = world(lift(from, height));
  return cross(subtract(world(lift(to, height)), base), subtract(world(lift(from, height + 1)), base));
}

function turnAngle(before: Vec2, at: Vec2, after: Vec2): number {
  const [ax, ay] = [at[0] - before[0], at[1] - before[1]];
  const [bx, by] = [after[0] - at[0], after[1] - at[1]];
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
}

/** A straight solid over an outline. `round` outlines get side edges only at real corners and at the silhouette. */
function column(
  outline: readonly Vec2[],
  lift: Lift,
  from: number,
  to: number,
  color: string,
  round: boolean,
  detail?: (onEnd: (p: Vec2) => Vec3) => void,
) {
  step++;
  const start = outline.map((p) => lift(p, from));
  const end = outline.map((p) => lift(p, to));
  const n = outline.length;
  solidFace([...start].reverse(), color);
  solidFace(end, color);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    solidFace([start[i], start[j], end[j], end[i]], color);
  }
  closedEdge(start.map(world), INK, 1.2);
  closedEdge(end.map(world), INK, 1.2);
  for (let i = 0; i < n; i++) {
    const [before, at, after] = [outline[(i + n - 1) % n], outline[i], outline[(i + 1) % n]];
    const [a, b] = [world(start[i]), world(end[i])];
    if (!round || turnAngle(before, at, after) > 0.6) edge(a, b, INK, 1.2);
    else {
      const normals = [...sideNormal(lift, at, before, from), ...sideNormal(lift, after, at, from)];
      pushLine(target.silhouettes, a, b, inkRgb, 1.2 * scale, lineBias(), normals);
    }
  }
  step++;
  detail?.((p) => lift(p, to));
}

export const circle = (x: number, y: number, r: number, n = 28): Vec2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });

export function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number, n = 5): Vec2[] {
  const corners = [
    [x1 - r, y1 - r],
    [x0 + r, y1 - r],
    [x0 + r, y0 + r],
    [x1 - r, y0 + r],
  ];
  return corners.flatMap(([x, y], corner) =>
    Array.from({ length: n + 1 }, (_, i): Vec2 => {
      const a = ((corner + i / n) * Math.PI) / 2;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    }),
  );
}

export const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export function counterClockwise(outline: readonly Vec2[]): Vec2[] {
  const area = outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0);
  return area < 0 ? [...outline].reverse() : [...outline];
}

export const solid = (bounds: readonly number[], draw: () => void): Solid => ({ bounds, draw });

export const withDetail = (base: Solid, detail: () => void): Solid =>
  solid(base.bounds, () => {
    base.draw();
    detail();
  });

const upright: Lift = (p, z) => [p[0], p[1], z];

export const box = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: string = BODY,
  detail?: () => void,
): Solid =>
  solid([x0, y0, z0, x1, y1, z1], () => {
    column(rect(x0, y0, x1, y1), upright, z0, z1, color, false);
    step++;
    detail?.();
  });

const range = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];

/** An outline seen from above, standing between two heights. */
export function prism(outline: readonly Vec2[], z0: number, z1: number, color: string = BODY, round = false): Solid {
  const [x0, x1] = range(outline.map((p) => p[0]));
  const [y0, y1] = range(outline.map((p) => p[1]));
  const points = counterClockwise(outline);
  return solid([x0, y0, z0, x1, y1, z1], () => column(points, upright, z0, z1, color, round));
}

export const cylinder = (x: number, y: number, r: number, z0: number, z1: number, color: string = BODY) =>
  prism(circle(x, y, r), z0, z1, color, true);

/** A side profile (y or x, and z) pulled along the x or y axis. */
export function extrude(
  profile: readonly Vec2[],
  axis: 'x' | 'y',
  from: number,
  to: number,
  color: string = BODY,
  round = false,
  detail?: (onEnd: (p: Vec2) => Vec3) => void,
): Solid {
  const [a0, a1] = range(profile.map((p) => p[0]));
  const [z0, z1] = range(profile.map((p) => p[1]));
  const points = counterClockwise(profile);
  return axis === 'x'
    ? solid([from, a0, z0, to, a1, z1], () => column(points, (p, k) => [k, p[0], p[1]], from, to, color, round, detail))
    : solid([a0, from, z0, a1, to, z1], () =>
        column(points.reverse(), (p, k) => [p[0], k, p[1]], from, to, color, round, detail),
      );
}

export function cone(x: number, y: number, r0: number, r1: number, z0: number, z1: number, color: string = BODY) {
  return solid([x - r0, y - r0, z0, x + r0, y + r0, z1], () => {
    step++;
    const n = 16;
    const bottom = circle(x, y, r0, n).map(([px, py]): Vec3 => [px, py, z0]);
    const top = circle(x, y, r1, n).map(([px, py]): Vec3 => [px, py, z1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      solidFace([bottom[i], bottom[j], top[j], top[i]], color);
    }
    solidFace(top, color);
    closedEdge(bottom.map(world), INK, 1.2);
    closedEdge(top.map(world), INK, 1.2);
  });
}

/** Cuts openings into a solid and draws what is inside it. */
export const withOpenings = (
  shell: Solid,
  openings: readonly Vec3[][],
  inside: readonly Solid[],
  detail?: () => void,
): Solid =>
  solid(shell.bounds, () => {
    const outer = holes;
    holes = openings.map((opening) => opening.map(world));
    try {
      shell.draw();
    } finally {
      holes = outer;
    }
    for (const part of inside) part.draw();
    for (const opening of openings) face(opening, null, INK, 1.1);
    detail?.();
  });

export function bezier(a: Vec3, b: Vec3, c: Vec3, d: Vec3, n = 36): Vec3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const at = (k: 0 | 1 | 2) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1), at(2)];
  });
}
