/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
// PROTOTYPE: pictures of the machines, drawn once with the models of the sign-in page (src/features/auth/machine-scene).
import { useEffect, useState } from 'react';
import { Fire, Light, PaintBrush, ToolKit, Tools } from '@carbon/icons-react';
import { emptyMesh, type Vec3 } from '../src/features/auth/machine-scene/mesh';
import { JOB_SECONDS } from '../src/features/auth/machine-scene/machines/machine';
import { machineMesh, plinths } from '../src/features/auth/machine-scene/plinths';
import { createRenderer, type GpuMesh, type Renderer } from '../src/features/auth/machine-scene/renderer';

export type Art = 'laser' | 'bambu' | 'embroidery' | 'prusa' | 'vinyl' | 'scanner' | 'drill' | 'heat' | 'screen' | 'uv' | 'metal' | 'bench';
const MODELS = ['laser', 'bambu', 'embroidery', 'prusa', 'vinyl', 'scanner', 'drill'];
const ICONS: Partial<Record<Art, typeof Tools>> = { heat: Fire, screen: PaintBrush, uv: Light, metal: ToolKit, bench: Tools };

const T = Math.PI / 4;
const S = Math.PI / 6;
const RIGHT: Vec3 = [Math.cos(T), -Math.sin(T), 0];
const UP: Vec3 = [-Math.sin(T) * Math.sin(S), -Math.cos(T) * Math.sin(S), Math.cos(S)];
const TOWARD: Vec3 = [Math.sin(T) * Math.cos(S), Math.cos(T) * Math.cos(S), Math.sin(S)];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const COLORS = { primary: '#57569f', secondary: '#ffbf3d', accent: '#e76f12' };

let gl: { canvas: HTMLCanvasElement; renderer: Renderer; shadow: GpuMesh; mesh: GpuMesh } | null | undefined;
const cache = new Map<string, string>();

function shot(art: Art, dark: boolean, progress: number, px: number): string | null {
  const index = MODELS.indexOf(art);
  if (index < 0) return null;
  const key = `${art}${dark}${progress}${px}`;
  const known = cache.get(key);
  if (known) return known;
  if (gl === undefined) {
    const canvas = document.createElement('canvas');
    const renderer = createRenderer(canvas);
    gl = renderer && { canvas, renderer, shadow: renderer.upload(emptyMesh()), mesh: renderer.upload(emptyMesh()) };
  }
  if (!gl) return null;
  const mesh = machineMesh(plinths(dark ? 'dark' : 'light', COLORS)[index])(JOB_SECONDS * progress);
  let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < mesh.triangles.length; i += 7) {
    const point = mesh.triangles.slice(i, i + 3) as unknown as Vec3;
    const [x, y] = [dot(point, RIGHT), dot(point, UP)];
    [l, r, b, t] = [Math.min(l, x), Math.max(r, x), Math.min(b, y), Math.max(t, y)];
  }
  const [x, y] = [(l + r) / 2, (b + t) / 2];
  gl.canvas.width = gl.canvas.height = px * 2;
  gl.renderer.upload(mesh, gl.mesh);
  gl.renderer.draw([gl.mesh], {
    right: RIGHT, up: UP, toward: TOWARD, pixelRatio: 2,
    center: [RIGHT[0] * x + UP[0] * y, RIGHT[1] * x + UP[1] * y, RIGHT[2] * x + UP[2] * y],
    scale: (px * 0.94) / Math.max(r - l, t - b),
  }, { mesh: gl.shadow, color: [0, 0, 0] });
  const url = gl.canvas.toDataURL();
  cache.set(key, url);
  return url;
}

const isDark = () => document.documentElement.classList.contains('cds--g100');
function useDark() {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

/** The machine as a picture; running machines show how far their job is. Without a model it is an icon. */
export function Picture({ art, progress = 0.6, size = 48 }: { art: Art; progress?: number; size?: number }) {
  const url = shot(art, useDark(), progress, size);
  const Icon = ICONS[art] ?? Tools;
  return (
    <span className="mc-art" style={{ inlineSize: size, blockSize: size }} aria-hidden="true">
      {url ? <img src={url} alt="" width={size} height={size} /> : <Icon size={size > 60 ? 32 : 24} />}
    </span>
  );
}
