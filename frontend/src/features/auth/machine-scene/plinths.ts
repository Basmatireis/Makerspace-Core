import type { ColorScheme } from '../../../app/colorScheme';
import {
  BODY,
  circle,
  collect,
  cylinder,
  face,
  INK,
  line,
  box,
  emptyMesh,
  type Mesh,
  mix,
  type Palette,
  place,
  prism,
  rgb,
  roundedRect,
  type Vec2,
  type Vec3,
} from './mesh';
import { drillPress } from './machines/drillPress';
import { embroideryMachine } from './machines/embroideryMachine';
import { laserCutter } from './machines/laserCutter';
import { JOB_SECONDS, type Machine } from './machines/machine';
import { bambuPrinter, prusaPrinter } from './machines/printers';
import { scanner } from './machines/scanner';
import { vinylCutter } from './machines/vinylCutter';

/** The installation's brand colours, as `#rrggbb`. */
export type SceneColors = { primary: string; secondary: string; accent: string };

type Theme = {
  shadow: { color: string; opacity: number };
  top: [string, string];
  left: [string, string];
  right: [string, string];
  edge: string;
  tile: string;
  contactShadow: string;
  lightBody: string;
  darkBody: string;
  laserBody: string;
  laserLidEdge: string;
};

const THEMES: Record<ColorScheme, Theme> = {
  dark: {
    shadow: { color: '#050409', opacity: 0.75 },
    top: ['#2a2933', '#41404d'],
    left: ['#787688', '#33313e'],
    right: ['#2a2832', '#242229'],
    edge: '#6b697a',
    tile: '#504e5e',
    contactShadow: '#1c1b25',
    lightBody: '#c9c7d6',
    darkBody: '#686389',
    laserBody: '#a9a8c9',
    laserLidEdge: '#a9a8c9',
  },
  light: {
    shadow: { color: '#171131', opacity: 0.17 },
    top: ['#f4f4f4', '#e9e9ec'],
    left: ['#d8d8dc', '#b4b4ba'],
    right: ['#a5a5ad', '#b9b9c0'],
    edge: '#8d8d8d',
    tile: '#c6c6c6',
    contactShadow: '#cfcfd6',
    lightBody: BODY,
    darkBody: '#4a4568',
    laserBody: '#c9cae0',
    laserLidEdge: INK,
  },
};

export type Plinth = {
  machine: Machine;
  /** Middle of the plinth in the picture, right and down. */
  at: Vec2;
  /** Width in the picture, and height of the plinth. */
  width: number;
  height: number;
  /** Share of the plinth's side that the machine's longer side takes. */
  fill: number;
  /** Moves the machine off the middle. */
  shift?: number;
  /** The moment of its job that a machine shows until it first gets its turn. */
  startSeconds: number;
  /** Front edge of the housing, for a machine whose material reaches further than itself. */
  housingFront?: number;
  colors: Palette;
};

/** The machines on their plinths, in the order in which they start to work. */
export function plinths(scheme: ColorScheme, { primary, secondary, accent }: SceneColors): Plinth[] {
  const { lightBody, darkBody, laserBody, laserLidEdge } = THEMES[scheme];
  const printer: Palette = {
    rail: '#c9c7d8',
    bed: '#5d5878',
    head: accent,
    nozzle: '#d9b13b',
    hood: '~#2b2547',
    window: '#241f4d',
    roller: '#eceaf4',
    handle: '#d3d1de',
    reel: '#a9a6bb',
    frame: INK,
    display: '#8fb7e8',
    changer: darkBody,
  };
  const thread = [accent, primary, secondary];
  const cones = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`cone${i}`, thread[i % thread.length]]));
  return [
    {
      machine: laserCutter,
      at: [0, 20],
      width: 640,
      height: 30,
      fill: 0.74,
      shift: -34,
      startSeconds: 0.55 * JOB_SECONDS,
      colors: {
        body: laserBody,
        lid: darkBody,
        lidEdge: laserLidEdge,
        wood: '#ecd2ac',
        rail: '#c9c7d8',
        head: accent,
        beam: '#ff5a4f',
      },
    },
    {
      machine: bambuPrinter,
      at: [262, -250],
      width: 300,
      height: 30,
      fill: 0.6,
      startSeconds: 0.7 * JOB_SECONDS,
      colors: {
        ...printer,
        body: lightBody,
        print: accent,
        filament0: accent,
        filament1: BODY,
        filament2: secondary,
        filament3: primary,
      },
    },
    {
      machine: embroideryMachine,
      at: [-455, -130],
      width: 300,
      height: 30,
      fill: 0.66,
      startSeconds: 0.8 * JOB_SECONDS,
      colors: {
        ...cones,
        body: lightBody,
        arm: '#a9a6bd',
        hoop: '#5b7be0',
        knob: darkBody,
        screen: darkBody,
        display: BODY,
        thread0: primary,
        thread1: accent,
        thread2: secondary,
        thread3: primary,
      },
    },
    {
      machine: prusaPrinter,
      at: [418, 185],
      width: 280,
      height: 96,
      fill: 0.62,
      startSeconds: 0.6 * JOB_SECONDS,
      colors: { ...printer, body: darkBody, sheet: accent, print: secondary },
    },
    {
      machine: vinylCutter,
      at: [-235, 255],
      width: 300,
      height: 30,
      fill: 0.8,
      startSeconds: 0.6 * JOB_SECONDS,
      housingFront: 50,
      colors: { body: darkBody },
    },
    {
      machine: scanner,
      at: [-120, -300],
      width: 215,
      height: 16,
      fill: 0.8,
      startSeconds: 0.4 * JOB_SECONDS,
      colors: {
        body: lightBody,
        tube: darkBody,
        head: darkBody,
        turntable: '#5d5878',
        duck: secondary,
        beam: accent,
      },
    },
    {
      machine: drillPress,
      at: [-505, 125],
      width: 200,
      height: 16,
      fill: 0.68,
      startSeconds: 0.3 * JOB_SECONDS,
      colors: { body: primary },
    },
  ];
}

// The camera looks down at 30 degrees, so a square on the floor is twice as wide as high in the picture.
const toFloor = ([right, down]: Vec2): Vec2 => [(right + 2 * down) * Math.SQRT1_2, (2 * down - right) * Math.SQRT1_2];

/** Where a machine stands: its scale, its size on the floor and the shift that centres it. */
function placement({ machine, at, width, height, fill, shift = 0, startSeconds }: Plinth) {
  const bounds = machine(startSeconds).map((part) => part.bounds);
  const low = [0, 1, 2].map((axis) => Math.min(...bounds.map((b) => b[axis])));
  const high = [0, 1].map((axis) => Math.max(...bounds.map((b) => b[axis + 3])));
  const size: Vec2 = [high[0] - low[0], high[1] - low[1]];
  const [x, y] = toFloor(at);
  return {
    scale: (width * Math.SQRT1_2 * fill) / Math.max(...size),
    size,
    middle: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]] as Vec3,
    position: [x + shift, y + shift, height] as Vec3,
  };
}

/** Returns the function that draws the plinth's machine at a moment of its job. */
export function machineMesh(plinth: Plinth): (seconds: number) => Mesh {
  const { scale, middle, position } = placement(plinth);
  return (seconds) =>
    collect(
      () =>
        place(position, scale, () =>
          place([-middle[0], -middle[1], -middle[2]], 1, () => {
            for (const part of plinth.machine(seconds)) part.draw();
          }),
        ),
      plinth.colors,
    );
}

/** Everything that stands still: plinths, tiles on the floor, material and spools, and the soft floor shadows. */
export function stillLife(scheme: ColorScheme, colors: SceneColors, all: readonly Plinth[]) {
  const theme = THEMES[scheme];
  const { primary, secondary, accent } = colors;
  const solids = emptyMesh();
  const shadows = emptyMesh();
  type Corner = readonly [Vec3, Vec3];
  const triangle = (mesh: Mesh, ...corners: Corner[]) => {
    for (const [position, color] of corners) mesh.triangles.push(...position, ...color, 0);
  };
  const blend = ([a, b]: readonly [string, string], t: number): Vec3 => {
    const [from, to] = [rgb(a), rgb(b)];
    return [mix(from[0], to[0], t), mix(from[1], to[1], t), mix(from[2], to[2], t)];
  };
  const square = (x: number, y: number, side: number, r: number) =>
    roundedRect(x - side / 2, y - side / 2, x + side / 2, y + side / 2, r, 8);

  const drawPlinth = (x: number, y: number, side: number, height: number) => {
    const radius = side * 0.07;
    const rim = square(x, y, side, radius);
    const [sx, sy] = [x + side * 0.1, y - side * 0.04];
    const inner = square(sx, sy, side * 0.97, radius);
    const outer = square(sx, sy, side * 1.24, side * 0.2);
    const dark: Vec3 = [theme.shadow.opacity, 0, 0];
    const clear: Vec3 = [0, 0, 0];
    const across = ([px, py]: Vec2) => (px - x - (py - y)) / (2 * side) + 0.5;
    const down = ([px, py]: Vec2) => (px - x + (py - y)) / (2 * side) + 0.5;
    const wall = (p: Vec2) => {
      const t = across(p);
      return t < 0.5 ? blend(theme.left, t * 2) : blend(theme.right, t * 2 - 1);
    };
    const top = (p: Vec2) => blend(theme.top, down(p));
    rim.forEach((a, i) => {
      const j = (i + 1) % rim.length;
      const b = rim[j];
      const floor = (p: Vec2, color: Vec3): Corner => [[...p, -1], color];
      triangle(shadows, floor(inner[i], dark), floor(outer[i], clear), floor(outer[j], clear));
      triangle(shadows, floor(inner[i], dark), floor(outer[j], clear), floor(inner[j], dark));
      triangle(shadows, floor([sx, sy], dark), floor(inner[i], dark), floor(inner[j], dark));

      const low = (p: Vec2): Corner => [[...p, 0], wall(p)];
      const high = (p: Vec2): Corner => [[...p, height], wall(p)];
      triangle(solids, low(a), low(b), high(b));
      triangle(solids, low(a), high(b), high(a));
      const onTop = (p: Vec2): Corner => [[...p, height], top(p)];
      triangle(solids, onTop([x, y]), onTop(a), onTop(b));
    });
    line(
      [...rim, rim[0]].map((p) => [...p, height]),
      theme.edge,
      1.1,
    );
  };

  const drawContactShadow = (plinth: Plinth) => {
    const { scale, size, middle, position } = placement(plinth);
    const [halfX, halfY] = [(size[0] * scale) / 2, (size[1] * scale) / 2];
    const front = plinth.housingFront === undefined ? halfY : (plinth.housingFront - middle[1]) * scale;
    const spread = plinth.width * Math.SQRT1_2 * 0.05;
    const points: Vec2[] = [
      [-halfX, -halfY],
      [halfX, -halfY],
      [halfX + spread, -halfY - spread],
      [halfX + spread, front - spread],
      [halfX, front],
      [-halfX, front],
    ];
    face(
      points.map(([x, y]) => [position[0] + x, position[1] + y, plinth.height + 0.3]),
      theme.contactShadow,
      null,
    );
  };

  /** Sheets of wood, cut gears and a cutting mat in front of the laser cutter. */
  const drawMaterial = (plinth: Plinth) => {
    const [x, y] = toFloor(plinth.at);
    const h = plinth.height;
    const sheet = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string) =>
      box(x + x0, y + y0, h + z0, x + x1, y + y1, h + z1, color).draw();
    sheet(-190, 142, 0, -70, 202, 4, '#ecd2ac');
    sheet(-184, 146, 4, -76, 198, 8, '#dcb98a');
    sheet(-178, 150, 8, -82, 194, 12, '#ecd2ac');
    const gear = (gx: number, gy: number, r: number, color: string) => {
      const teeth = 12;
      const rim = Array.from({ length: teeth }, (_, i) =>
        [
          [0, 1],
          [0.25, 1],
          [0.32, 0.8],
          [0.68, 0.8],
          [0.75, 1],
        ].map(([offset, share]): Vec2 => {
          const a = ((i + offset) * 2 * Math.PI) / teeth;
          return [x + gx + r * share * Math.cos(a), y + gy + r * share * Math.sin(a)];
        }),
      ).flat();
      prism(rim, h, h + 7, color).draw();
      face(
        circle(x + gx, y + gy, r * 0.32, 18).map((p) => [...p, h + 7.2]),
        theme.top[0],
        INK,
        1,
      );
    };
    gear(8, 170, 30, primary);
    gear(66, 178, 21, secondary);
    gear(122, 168, 26, accent);
    sheet(158, 120, 0, 200, 200, 3, '#3f8f6b');
    for (let i = 1; i < 4; i++) {
      line(
        [
          [x + 160, y + 120 + i * 20, h + 3.2],
          [x + 198, y + 120 + i * 20, h + 3.2],
        ],
        BODY,
        0.7,
      );
    }
  };

  const drawSpools = (at: Vec2, color: string, count: number) => {
    const [x, y] = toFloor(at);
    for (let i = 0; i < count; i++) {
      const z = i * 22;
      cylinder(x, y, 24, z, z + 3, theme.lightBody).draw();
      cylinder(x, y, 20, z + 3, z + 17, color).draw();
      cylinder(x, y, 24, z + 17, z + 20, theme.lightBody).draw();
      face(
        circle(x, y, 8, 18).map((p) => [...p, z + 20.2]),
        INK,
        null,
      );
    }
  };

  const drawn = collect(() => {
    const tiles: Vec2[] = [
      [-385, -5],
      [75, -335],
      [452, -95],
      [-470, 262],
      [96, 262],
      [-290, -235],
    ];
    for (const at of tiles) {
      const rim = square(...toFloor(at), 110, 10);
      line(
        [...rim, rim[0]].map((p) => [...p, 0]),
        theme.tile,
        1,
      );
    }
    for (const plinth of all) {
      drawPlinth(...toFloor(plinth.at), plinth.width * Math.SQRT1_2, plinth.height);
      drawContactShadow(plinth);
    }
    drawMaterial(all[0]);
    drawSpools([56, 345], accent, 1);
    drawSpools([142, 337], primary, 2);
    drawSpools([98, 382], secondary, 1);
  });
  return {
    mesh: { ...drawn, triangles: [...solids.triangles, ...drawn.triangles] },
    shadows,
    shadowColor: rgb(theme.shadow.color),
  };
}
