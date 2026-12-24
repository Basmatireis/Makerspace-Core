// Draws small 3D models on a 2D canvas: an oblique view from above, flat shaded faces and dark edges. Models are lists
// of solids in model units (x to the right front, y to the left front, z up); depthSort.ts puts them in drawing order.
//
// A pen has two styles. "Filled" shades every face in the palette's colours. "Outline" draws only the visible edges in
// one colour: a face then erases what lies behind it, so the canvas stays transparent.

export type Point = readonly [x: number, y: number];
export type Point3 = readonly [x: number, y: number, z: number];
/** An axis-parallel box: x0, y0, z0, x1, y1, z1. */
export type Bounds = readonly [number, number, number, number, number, number];
/** A part of a model. `lift` raises it while it is drawn. */
export type Solid = { bounds: Bounds; draw: (lift: number) => void };

export type DrawingPalette = { ink: string; primary: string; secondary: string; accent: string };
export type PenStyle = { palette: DrawingPalette; outline: string | null };

export const WHITE = '#ffffff';
export const METAL = '#d9d7e6';
export const GRID_LINE = '#a9a6c4';

/** Angle of view above the horizon. */
const TILT = 0.62;
const BASE_YAW = Math.PI / 4;
const TILT_SIN = Math.sin(TILT);
const TILT_COS = Math.cos(TILT);
const EDGE = 1.2;
const OUTLINE_WEIGHT = 1.35;

export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
export const smooth = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const circle = (x: number, y: number, radius: number, steps = 28): Point[] =>
  Array.from({ length: steps }, (_unused, i) => {
    const angle = (i * 2 * Math.PI) / steps;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });

export function bezier(a: Point3, b: Point3, c: Point3, d: Point3, steps = 36): Point3[] {
  return Array.from({ length: steps + 1 }, (_unused, i) => {
    const t = i / steps;
    const u = 1 - t;
    const at = (k: 0 | 1 | 2) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1), at(2)];
  });
}

/** The box around some points; `margin` extends it towards the origin only, so thin wires still have a volume. */
export function boundsOf(points: readonly Point3[], margin = 1): Bounds {
  const values = (k: 0 | 1 | 2) => points.map((point) => point[k]);
  return [
    Math.min(...values(0)) - margin,
    Math.min(...values(1)) - margin,
    Math.min(...values(2)) - margin,
    Math.max(...values(0)),
    Math.max(...values(1)),
    Math.max(...values(2)),
  ];
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export class Pen {
  readonly palette: DrawingPalette;
  readonly outline: string | null;
  /** Pixels per model unit. */
  scale = 1;
  private originX = 0;
  private originY = 0;
  private yawSin = Math.sin(BASE_YAW);
  private yawCos = Math.cos(BASE_YAW);
  private readonly tones = new Map<string, string>();
  private readonly dark: number[];

  constructor(
    readonly ctx: CanvasRenderingContext2D,
    style: PenStyle,
  ) {
    this.palette = style.palette;
    this.outline = style.outline;
    this.dark = channels(style.palette.ink);
  }

  /** Turns the model around its vertical axis (radians from the default view). */
  turn(yaw: number) {
    this.yawSin = Math.sin(BASE_YAW + yaw);
    this.yawCos = Math.cos(BASE_YAW + yaw);
  }

  place(scale: number, x: number, y: number) {
    this.scale = scale;
    this.originX = x;
    this.originY = y;
  }

  /** Where a model point lies on the canvas. */
  at(x: number, y: number, z: number): Point {
    return [
      this.originX + (x * this.yawCos - y * this.yawSin) * this.scale,
      this.originY + ((x * this.yawSin + y * this.yawCos) * TILT_SIN - z * TILT_COS) * this.scale,
    ];
  }

  /** How close a floor position is to the viewer. */
  depth(x: number, y: number) {
    return x * this.yawSin + y * this.yawCos;
  }

  /** How far to the right a floor position appears. */
  across(x: number, y: number) {
    return x * this.yawCos - y * this.yawSin;
  }

  /** The direction from the model towards the viewer. */
  get viewDirection(): Point3 {
    return [this.yawSin * TILT_COS, this.yawCos * TILT_COS, TILT_SIN];
  }

  /** On-canvas normals of the three box axes; two solids whose outlines separate along one of them do not overlap. */
  get separatingAxes(): Point[] {
    return [
      [this.yawSin * TILT_SIN, -this.yawCos],
      [this.yawCos * TILT_SIN, this.yawSin],
      [1, 0],
    ];
  }

  /** A shade of a colour: `amount` below 0 darkens towards the ink, above 0 lightens towards white. */
  tone(hex: string, amount: number): string {
    const rounded = Math.round(amount * 50) / 50;
    const key = hex + rounded;
    let tone = this.tones.get(key);
    if (!tone) {
      const target = rounded < 0 ? this.dark : [255, 255, 255];
      const mixed = channels(hex).map((value, i) => Math.round(mix(value, target[i], Math.abs(rounded))));
      tone = `rgb(${mixed.join(',')})`;
      this.tones.set(key, tone);
    }
    return tone;
  }

  private path(points: readonly Point[], close: boolean) {
    this.ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? this.ctx.moveTo(x, y) : this.ctx.lineTo(x, y)));
    if (close) this.ctx.closePath();
  }

  private erase(paint: () => void) {
    this.ctx.globalCompositeOperation = 'destination-out';
    this.ctx.fillStyle = '#000';
    this.ctx.strokeStyle = '#000';
    paint();
    this.ctx.globalCompositeOperation = 'source-over';
  }

  /** Limits what `paint` draws to a canvas polygon; several polygons cut holes (even-odd). */
  clipped(polygons: readonly (readonly Point[])[], paint: () => void) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    for (const polygon of polygons) {
      polygon.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
    }
    ctx.clip('evenodd');
    paint();
    ctx.restore();
  }

  /** A flat polygon in canvas coordinates. A stroke equal to the fill only hides the seams between neighbours. */
  face(points: readonly Point[], fill: string | null, stroke: string | null = this.palette.ink, width = EDGE) {
    const { ctx } = this;
    this.path(points, true);
    if (this.outline !== null) {
      if (fill)
        this.erase(() => {
          ctx.fill();
          if (stroke === fill) {
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        });
      if (stroke && stroke !== fill) {
        ctx.strokeStyle = this.outline;
        ctx.lineWidth = OUTLINE_WEIGHT * width * Math.max(0.8, this.scale);
        ctx.stroke();
      }
      return;
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width * Math.max(0.7, this.scale);
      ctx.stroke();
    }
  }

  line(points: readonly Point[], stroke: string = this.palette.ink, width = EDGE) {
    const { ctx } = this;
    this.path(points, false);
    ctx.strokeStyle = this.outline ?? stroke;
    ctx.lineWidth =
      this.outline !== null
        ? OUTLINE_WEIGHT * Math.min(width, EDGE) * Math.max(0.8, this.scale)
        : width * Math.max(0.7, this.scale);
    ctx.stroke();
  }

  /** A round bar along the paths, drawn as two parallel edges with an empty inside. */
  tube(paths: readonly (readonly Point[])[], width: number) {
    const { ctx } = this;
    const stroke = (lineWidth: number) => {
      ctx.lineWidth = lineWidth;
      for (const points of paths) {
        this.path(points, false);
        ctx.stroke();
      }
    };
    ctx.strokeStyle = this.outline ?? this.palette.ink;
    stroke(width * this.scale + 2.3 * OUTLINE_WEIGHT * Math.max(0.8, this.scale));
    this.erase(() => stroke(width * this.scale));
  }

  /** A coloured thread or filament with a dark edge. */
  wire(points: readonly Point[], color: string, width: number) {
    if (this.outline !== null) {
      if (width > 1.5) this.tube([points], 3);
      else this.line(points, color, 0.8);
      return;
    }
    this.line(points, this.palette.ink, width + 1.6);
    this.line(points, color, width);
  }

  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    color: string,
    details?: (lift: number) => void,
  ): Solid {
    return {
      bounds: [x0, y0, z0, x1, y1, z1],
      draw: (lift) => {
        const a = z0 + lift;
        const b = z1 + lift;
        this.face(
          [this.at(x0, y1, a), this.at(x1, y1, a), this.at(x1, y1, b), this.at(x0, y1, b)],
          this.tone(color, -0.1),
        );
        this.face(
          [this.at(x1, y0, a), this.at(x1, y1, a), this.at(x1, y1, b), this.at(x1, y0, b)],
          this.tone(color, -0.36),
        );
        this.face(
          [this.at(x0, y0, b), this.at(x1, y0, b), this.at(x1, y1, b), this.at(x0, y1, b)],
          this.tone(color, 0.3),
        );
        details?.(lift);
      },
    };
  }

  /** A counter-clockwise floor outline pulled up from z0 to z1; `round` leaves out the edges between its sides. */
  prism(outline: readonly Point[], z0: number, z1: number, color: string, round = false): Solid {
    const xs = outline.map((point) => point[0]);
    const ys = outline.map((point) => point[1]);
    const half = outline.length >> 1;
    return {
      bounds: [Math.min(...xs), Math.min(...ys), z0, Math.max(...xs), Math.max(...ys), z1],
      draw: (lift) => {
        const a = z0 + lift;
        const b = z1 + lift;
        const sides: { depth: number; from: Point; to: Point; shade: number }[] = [];
        outline.forEach((from, i) => {
          const to = outline[(i + 1) % outline.length];
          const nx = to[1] - from[1];
          const ny = from[0] - to[0];
          const length = Math.hypot(nx, ny) || 1;
          if (this.depth(nx, ny) / length > 1e-3)
            sides.push({
              depth: this.depth((from[0] + to[0]) / 2, (from[1] + to[1]) / 2),
              from,
              to,
              shade: this.across(nx, ny) / length,
            });
        });
        sides.sort((m, n) => m.depth - n.depth);
        for (const { from, to, shade } of sides) {
          const tone = this.tone(color, -0.22 - 0.2 * shade);
          this.face(
            [this.at(...from, a), this.at(...to, a), this.at(...to, b), this.at(...from, b)],
            tone,
            round ? tone : this.palette.ink,
            round ? 0.6 : EDGE,
          );
        }
        if (round) {
          if (this.outline !== null)
            for (const { from, to } of sides) this.line([this.at(...from, a), this.at(...to, a)]);
          const sorted = [...outline].sort((m, n) => this.across(...m) - this.across(...n));
          for (const point of [sorted[0], sorted[sorted.length - 1]])
            this.line([this.at(...point, a), this.at(...point, b)]);
          if (this.outline === null) {
            const cx = (xs[0] + xs[half]) / 2;
            const cy = (ys[0] + ys[half]) / 2;
            this.line(sorted.filter((p) => this.depth(p[0] - cx, p[1] - cy) >= -1e-6).map((p) => this.at(...p, a)));
          }
        }
        this.face(
          outline.map((point) => this.at(...point, b)),
          this.tone(color, 0.3),
        );
      },
    };
  }

  cylinder(x: number, y: number, radius: number, z0: number, z1: number, color: string): Solid {
    return this.prism(circle(x, y, radius), z0, z1, color, true);
  }

  /** A round disc standing on its edge, with its axis along x: centre (y, z), from x = a to x = b. */
  wheel(
    y: number,
    z: number,
    radius: number,
    a: number,
    b: number,
    color: string,
    details?: (project: (point: Point) => Point) => void,
  ): Solid {
    const rim = circle(y, z, radius);
    const project = (point: Point, x: number, lift: number) => this.at(x, point[0], point[1] + lift);
    return {
      bounds: [a, y - radius, z - radius, b, y + radius, z + radius],
      draw: (lift) => {
        const forward = this.yawCos * TILT_COS;
        const sides: { depth: number; from: Point; to: Point; shade: number }[] = [];
        rim.forEach((from, i) => {
          const to = rim[(i + 1) % rim.length];
          const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
          const outward = (to[1] - from[1]) / length;
          const up = (from[0] - to[0]) / length;
          if (outward * forward + up * TILT_SIN > 1e-3)
            sides.push({
              depth: (from[0] + to[0]) * forward + (from[1] + to[1]) * TILT_SIN,
              from,
              to,
              shade: up > 0 ? mix(-0.1, 0.3, up) : -0.42,
            });
        });
        sides.sort((m, n) => m.depth - n.depth);
        for (const { from, to, shade } of sides) {
          const tone = this.tone(color, shade);
          this.face(
            [project(from, a, lift), project(to, a, lift), project(to, b, lift), project(from, b, lift)],
            tone,
            tone,
            0.6,
          );
        }
        if (this.outline !== null)
          for (const { from, to } of sides) this.line([project(from, a, lift), project(to, a, lift)]);
        const origin = this.at(0, 0, 0);
        const along = this.at(1, 0, 0);
        const dx = along[0] - origin[0];
        const dy = along[1] - origin[1];
        const offset = (point: Point) => {
          const at = project(point, 0, 0);
          return (at[0] - origin[0]) * dy - (at[1] - origin[1]) * dx;
        };
        const sorted = [...rim].sort((m, n) => offset(m) - offset(n));
        for (const point of [sorted[0], sorted[sorted.length - 1]])
          this.line([project(point, a, lift), project(point, b, lift)]);
        if (this.outline === null)
          this.line(
            sorted
              .filter((point) => (point[0] - y) * forward + (point[1] - z) * TILT_SIN >= -1e-6)
              .map((point) => project(point, a, lift)),
          );
        this.face(
          rim.map((point) => project(point, b, lift)),
          this.tone(color, -0.36),
        );
        details?.((point) => project(point, b, lift));
      },
    };
  }

  cone(x: number, y: number, r0: number, r1: number, z0: number, z1: number, color: string): Solid {
    const steps = 20;
    const bottom = circle(x, y, r0, steps);
    const top = circle(x, y, r1, steps);
    return {
      bounds: [x - r0, y - r0, z0, x + r0, y + r0, z1],
      draw: (lift) => {
        bottom.forEach((point, i) => {
          const next = (i + 1) % steps;
          const angle = ((i + 0.5) * 2 * Math.PI) / steps;
          if (this.depth(Math.cos(angle), Math.sin(angle)) < -0.12) return;
          const tone = this.tone(color, -0.18 - 0.2 * this.across(Math.cos(angle), Math.sin(angle)));
          this.face(
            [
              this.at(...point, z0 + lift),
              this.at(...bottom[next], z0 + lift),
              this.at(...top[next], z1 + lift),
              this.at(...top[i], z1 + lift),
            ],
            tone,
            tone,
            0.6,
          );
        });
        const sideways = (points: readonly Point[]) =>
          [...points].sort((m, n) => this.across(...m) - this.across(...n));
        const low = sideways(bottom);
        const high = sideways(top);
        for (const i of [0, steps - 1]) this.line([this.at(...low[i], z0 + lift), this.at(...high[i], z1 + lift)]);
        this.line(low.filter((p) => this.depth(p[0] - x, p[1] - y) >= -0.5).map((p) => this.at(...p, z0 + lift)));
        this.face(
          top.map((point) => this.at(...point, z1 + lift)),
          this.tone(color, 0.3),
        );
      },
    };
  }

  /** A box that only takes part in the depth sorting and draws itself. */
  custom(bounds: Bounds, draw: (lift: number) => void): Solid {
    return { bounds, draw };
  }
}
