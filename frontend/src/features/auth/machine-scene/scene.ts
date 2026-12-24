import type { ColorScheme } from '../../../app/colorScheme';
import type { Vec3 } from './mesh';
import { machineMesh, plinths, type SceneColors, stillLife } from './plinths';
import { createRenderer, type View } from './renderer';
import { Rota } from './rota';

export type MachineSceneHandle = { setPlaying: (playing: boolean) => void; dispose: () => void };

const TURN = Math.PI / 4;
const TILT = Math.PI / 6;
const RIGHT: Vec3 = [Math.cos(TURN), -Math.sin(TURN), 0];
const UP: Vec3 = [-Math.sin(TURN) * Math.sin(TILT), -Math.cos(TURN) * Math.sin(TILT), Math.cos(TILT)];
const TOWARD: Vec3 = [Math.sin(TURN) * Math.cos(TILT), Math.cos(TURN) * Math.cos(TILT), Math.sin(TILT)];

type Frame = { left: number; top: number; right: number; bottom: number; margin: number };
const WHOLE: Frame = { left: -640, top: -515, right: 575, bottom: 420, margin: 28 };
/** Low canvases (the band above the form on phones) show the middle of the scene, larger. */
const MIDDLE: Frame = { left: -370, top: -330, right: 420, bottom: 250, margin: 8 };
const LOW_CANVAS = 380;

const FRAME_SECONDS = 0.032;

/** Draws the machines into the canvas and keeps them working. Returns null where WebGL 2 is not available. */
export function startMachineScene(
  canvas: HTMLCanvasElement,
  scheme: ColorScheme,
  colors: SceneColors,
): MachineSceneHandle | null {
  const renderer = createRenderer(canvas);
  if (!renderer) return null;

  const all = plinths(scheme, colors);
  const still = stillLife(scheme, colors, all);
  const stillMesh = renderer.upload(still.mesh);
  const shadow = { mesh: renderer.upload(still.shadows), color: still.shadowColor };
  const machines = all.map((plinth) => {
    const mesh = machineMesh(plinth);
    return { seconds: plinth.startSeconds, mesh, gpu: renderer.upload(mesh(plinth.startSeconds)) };
  });
  const rota = new Rota(machines);
  const size = { width: 0, height: 0 };

  function draw() {
    if (!renderer || size.width === 0 || size.height === 0) return;
    const { left, top, right, bottom, margin } = size.height < LOW_CANVAS ? MIDDLE : WHOLE;
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const view: View = {
      right: RIGHT,
      up: UP,
      toward: TOWARD,
      center: [RIGHT[0] * x - UP[0] * y, RIGHT[1] * x - UP[1] * y, RIGHT[2] * x - UP[2] * y],
      scale: Math.min((size.width - margin * 2) / (right - left), (size.height - margin * 2) / (bottom - top)),
      pixelRatio: canvas.width / size.width,
    };
    renderer.draw([stillMesh, ...machines.map((machine) => machine.gpu)], view, shadow);
  }

  const observer = new ResizeObserver(() => {
    const { width, height } = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(size, { width, height });
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    draw();
  });
  observer.observe(canvas);

  let playing = false;
  let request = 0;
  let last = 0;
  let elapsed = 0;

  function tick(now: number) {
    elapsed += Math.min(0.1, (now - last) / 1000);
    last = now;
    if (elapsed >= FRAME_SECONDS) {
      for (const machine of rota.advance(elapsed)) renderer?.upload(machine.mesh(machine.seconds), machine.gpu);
      elapsed = 0;
      draw();
    }
    request = requestAnimationFrame(tick);
  }

  // Browsers pause animation frames of hidden pages by themselves; `last` is capped above for the way back.
  function setPlaying(next: boolean) {
    if (next === playing) return;
    playing = next;
    cancelAnimationFrame(request);
    if (!playing) return;
    last = performance.now();
    request = requestAnimationFrame(tick);
  }

  return {
    setPlaying,
    dispose: () => {
      setPlaying(false);
      observer.disconnect();
    },
  };
}
