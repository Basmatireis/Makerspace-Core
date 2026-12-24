import type { DrawingPalette, Point3 } from './pen';

// The rubber duck on the scanner's turntable, as a mesh of small faces.

type DuckColor = Extract<keyof DrawingPalette, 'accent' | 'secondary' | 'ink'>;
export type DuckFace = {
  corners: Point3[];
  color: DuckColor;
  normal: Point3;
  centre: Point3;
  /** Where the face lies around the duck (0 to 1); the scan uncovers the faces in this order. */
  turn: number;
};

export const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function duckFace(corners: Point3[], color: DuckColor): DuckFace {
  const u = minus(corners[1], corners[0]);
  const v = minus(corners[2], corners[0]);
  const cross: Point3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...cross) || 1;
  const average = (k: 0 | 1 | 2) => corners.reduce((sum, corner) => sum + corner[k], 0) / corners.length;
  const centre: Point3 = [average(0), average(1), average(2)];
  return {
    corners,
    color,
    normal: [cross[0] / length, cross[1] / length, cross[2] / length],
    centre,
    turn: (Math.atan2(centre[1], centre[0]) / (2 * Math.PI) + 1) % 1,
  };
}

function ellipsoid(
  middle: Point3,
  radii: Point3,
  columns: number,
  rows: number,
  color: DuckColor,
  shape: (point: Point3) => Point3 = (point) => point,
): DuckFace[] {
  const at = (i: number, j: number) => {
    const a = (i * 2 * Math.PI) / columns;
    const b = -Math.PI / 2 + (j * Math.PI) / rows;
    return shape([
      middle[0] + radii[0] * Math.cos(b) * Math.cos(a),
      middle[1] + radii[1] * Math.cos(b) * Math.sin(a),
      middle[2] + radii[2] * Math.sin(b),
    ]);
  };
  const faces: DuckFace[] = [];
  for (let j = 0; j < rows; j += 1)
    for (let i = 0; i < columns; i += 1) {
      const corners =
        j === 0
          ? [at(0, 0), at(i + 1, 1), at(i, 1)]
          : j === rows - 1
            ? [at(i, j), at(i + 1, j), at(0, rows)]
            : [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      faces.push(duckFace(corners, color));
    }
  return faces;
}

const DUCK: readonly DuckFace[] = [
  // The body with its raised tail
  ...ellipsoid([0, 0, 27], [43, 31, 27], 16, 9, 'accent', ([x, y, z]) => [
    x,
    y,
    z + (x < -8 ? ((-8 - x) / 34) ** 2 * 24 * (z / 54) : 0),
  ]),
  ...ellipsoid([23, 0, 69], [23, 21, 22], 14, 9, 'accent'),
  ...ellipsoid([47, 0, 65], [13, 11, 4.5], 10, 5, 'secondary'),
  ...ellipsoid([39, -13.5, 76], [3.6, 3.2, 4.2], 8, 5, 'ink'),
  ...ellipsoid([39, 13.5, 76], [3.6, 3.2, 4.2], 8, 5, 'ink'),
];

/** The duck's faces turned by `angle` around the vertical axis. */
export function turnedDuck(angle: number): DuckFace[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = ([x, y, z]: Point3): Point3 => [x * cos - y * sin, x * sin + y * cos, z];
  return DUCK.map((face) => ({
    ...face,
    corners: face.corners.map(turn),
    normal: turn(face.normal),
    centre: turn(face.centre),
  }));
}

/** The faces that look towards `direction`, from back to front. */
export const visibleFaces = (faces: readonly DuckFace[], direction: Point3) =>
  faces
    .filter((face) => dot(face.normal, direction) > 0)
    .sort((a, b) => dot(a.centre, direction) - dot(b.centre, direction));
