import type { Mesh, Vec3 } from './mesh';

/** Orthographic camera: the picture's axes in the scene, the direction towards the camera, and pixels per unit. */
export type View = {
  right: Vec3;
  up: Vec3;
  toward: Vec3;
  center: Vec3;
  scale: number;
  pixelRatio: number;
};

const CAMERA = `
uniform vec3 uRight, uUp, uToward, uCenter;
uniform vec2 uSize;
uniform float uScale;
vec4 project(vec3 p, float bias) {
  vec3 d = p - uCenter;
  return vec4(dot(d, uRight) * uScale * 2. / uSize.x, dot(d, uUp) * uScale * 2. / uSize.y,
              -(dot(d, uToward) + bias) / 4000., 1.);
}`;

const FACE_VERTEX = `${CAMERA}
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aBias;
out vec3 vColor;
void main() { gl_Position = project(aPosition, aBias); vColor = aColor; }`;

const FACE_FRAGMENT = `
in vec3 vColor;
out vec4 color;
uniform float uAlpha;
void main() { color = vec4(vColor, uAlpha); }`;

// Shadow meshes carry their opacity in the red channel.
const SHADOW_FRAGMENT = `
in vec3 vColor;
out vec4 color;
uniform vec3 uShadow;
void main() { color = vec4(uShadow, vColor.r); }`;

// Lines are screen-space rectangles, one instance per line. Tubes have round ends and scale freely; edges have soft
// borders, are at least a pixel wide and fade instead of getting thinner.
const LINE_VERTEX = `${CAMERA}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aStart;
layout(location = 2) in vec3 aEnd;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aWidth;
layout(location = 5) in float aBias;
layout(location = 6) in vec3 aNormal1;
layout(location = 7) in vec3 aNormal2;
uniform float uPixel;
uniform bool uTube, uSilhouette;
out vec4 vColor;
out vec2 vAt;
out float vHalfWidth, vLength;
void main() {
  vec4 p = project(aStart, aBias), q = project(aEnd, aBias);
  vec2 halfSize = uSize * .5, d = (q.xy - p.xy) * halfSize;
  float len = length(d);
  d = len > 1e-4 ? d / len : vec2(1, 0);
  float width = uTube ? aWidth * uScale : clamp(aWidth * uScale * 1.1, 0., 2.6 * uPixel);
  float alpha = 1.;
  if (!uTube) {
    if (aWidth > .9) width = max(width, 1.05 * uPixel);
    if (width < uPixel) {
      alpha = clamp(width / uPixel, 0., 1.);
      alpha = alpha * alpha * .5 + alpha * .5;
      width = uPixel;
    }
  }
  if (uSilhouette) {
    float x = dot(aNormal1, uToward), y = dot(aNormal2, uToward);
    if (x * y > 0. || (x == 0. && y == 0.)) { gl_Position = vec4(2, 2, 2, 1); return; }
  }
  float margin = width * .5 + (uTube ? 0. : .5 * uPixel);
  vec2 offset = d * (aCorner.x * 2. - 1.) * (uTube ? margin : min(margin, .5 * uPixel))
              + vec2(-d.y, d.x) * (aCorner.y * 2. - 1.) * margin;
  vec4 end = aCorner.x < .5 ? p : q;
  gl_Position = vec4(end.xy + offset / halfSize, end.z, 1.);
  vColor = vec4(aColor, alpha);
  vHalfWidth = width * .5;
  vLength = len;
  vAt = vec2(aCorner.x < .5 ? -margin : len + margin, (aCorner.y * 2. - 1.) * margin);
}`;

const LINE_FRAGMENT = `
in vec4 vColor;
in vec2 vAt;
in float vHalfWidth, vLength;
out vec4 color;
uniform bool uTube;
uniform float uPixel;
void main() {
  if (uTube) {
    float x = vAt.x < 0. ? vAt.x : max(0., vAt.x - vLength);
    if (x * x + vAt.y * vAt.y > vHalfWidth * vHalfWidth) discard;
    color = vec4(vColor.rgb, 1.);
    return;
  }
  color = vec4(vColor.rgb, vColor.a * clamp((vHalfWidth + .5 * uPixel - abs(vAt.y)) / uPixel, 0., 1.));
  if (color.a < .02) discard;
}`;

const GLASS_ALPHA = 0.17;
const FACE_LAYOUT = [3, 3, 1];
const LINE_LAYOUT = [3, 3, 3, 1, 1, 3, 3];

type Batch = { vertexArray: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
export type GpuMesh = Record<keyof Mesh, Batch>;
type Program = { program: WebGLProgram; uniform: (name: string) => WebGLUniformLocation | null };

export type Renderer = {
  /** Copies a mesh to the graphics card, into the buffers of `into` when given. */
  upload: (mesh: Mesh, into?: GpuMesh) => GpuMesh;
  draw: (meshes: readonly GpuMesh[], view: View, shadow: { mesh: GpuMesh; color: Vec3 }) => void;
};

/** Returns null where WebGL 2 is not available. The canvas stays transparent where nothing is drawn. */
export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
  if (!context) return null;
  const gl = context;

  function compile(vertexSource: string, fragmentSource: string): Program {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = gl.createShader(type);
      // Only a lost context returns null here; the scene then waits for its return.
      if (!shader) continue;
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader program failed to link: ${gl.getProgramInfoLog(program) ?? ''}`);
    }
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
        return locations.get(name) ?? null;
      },
    };
  }

  const faces = compile(FACE_VERTEX, FACE_FRAGMENT);
  const shadows = compile(FACE_VERTEX, SHADOW_FRAGMENT);
  const lines = compile(LINE_VERTEX, LINE_FRAGMENT);

  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

  const strideOf = (layout: readonly number[]) => layout.reduce((sum, size) => sum + size, 0);

  function createBatch(layout: readonly number[], instanced: boolean): Batch {
    const batch: Batch = { vertexArray: gl.createVertexArray(), buffer: gl.createBuffer(), count: 0 };
    gl.bindVertexArray(batch.vertexArray);
    let location = 0;
    if (instanced) {
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location++, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    let offset = 0;
    for (const size of layout) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, strideOf(layout) * 4, offset * 4);
      gl.vertexAttribDivisor(location++, instanced ? 1 : 0);
      offset += size;
    }
    gl.bindVertexArray(null);
    return batch;
  }

  function write(batch: Batch, data: readonly number[], layout: readonly number[]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    batch.count = data.length / strideOf(layout);
  }

  function upload(mesh: Mesh, into?: GpuMesh): GpuMesh {
    const gpu = into ?? {
      triangles: createBatch(FACE_LAYOUT, false),
      glass: createBatch(FACE_LAYOUT, false),
      edges: createBatch(LINE_LAYOUT, true),
      silhouettes: createBatch(LINE_LAYOUT, true),
      tubes: createBatch(LINE_LAYOUT, true),
    };
    write(gpu.triangles, mesh.triangles, FACE_LAYOUT);
    write(gpu.glass, mesh.glass, FACE_LAYOUT);
    write(gpu.edges, mesh.edges, LINE_LAYOUT);
    write(gpu.silhouettes, mesh.silhouettes, LINE_LAYOUT);
    write(gpu.tubes, mesh.tubes, LINE_LAYOUT);
    return gpu;
  }

  function activate({ program, uniform }: Program, view: View) {
    gl.useProgram(program);
    gl.uniform3fv(uniform('uRight'), view.right);
    gl.uniform3fv(uniform('uUp'), view.up);
    gl.uniform3fv(uniform('uToward'), view.toward);
    gl.uniform3fv(uniform('uCenter'), view.center);
    gl.uniform2f(uniform('uSize'), canvas.width, canvas.height);
    gl.uniform1f(uniform('uScale'), view.scale * view.pixelRatio);
  }

  function drawFaces(batch: Batch) {
    if (batch.count === 0) return;
    gl.bindVertexArray(batch.vertexArray);
    gl.drawArrays(gl.TRIANGLES, 0, batch.count);
  }

  function drawLines(batch: Batch) {
    if (batch.count === 0) return;
    gl.bindVertexArray(batch.vertexArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
  }

  function draw(meshes: readonly GpuMesh[], view: View, shadow: { mesh: GpuMesh; color: Vec3 }) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Shadows lie on the page's own background, under everything else.
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    activate(shadows, view);
    gl.uniform3fv(shadows.uniform('uShadow'), shadow.color);
    drawFaces(shadow.mesh.triangles);

    gl.disable(gl.BLEND);
    gl.depthMask(true);
    activate(faces, view);
    gl.uniform1f(faces.uniform('uAlpha'), 1);
    for (const mesh of meshes) drawFaces(mesh.triangles);

    activate(lines, view);
    gl.uniform1f(lines.uniform('uPixel'), view.pixelRatio);
    gl.uniform1i(lines.uniform('uTube'), 1);
    gl.uniform1i(lines.uniform('uSilhouette'), 0);
    for (const mesh of meshes) drawLines(mesh.tubes);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.uniform1i(lines.uniform('uTube'), 0);
    for (const mesh of meshes) drawLines(mesh.edges);
    gl.uniform1i(lines.uniform('uSilhouette'), 1);
    for (const mesh of meshes) drawLines(mesh.silhouettes);

    activate(faces, view);
    gl.uniform1f(faces.uniform('uAlpha'), GLASS_ALPHA);
    for (const mesh of meshes) drawFaces(mesh.glass);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  return { upload, draw };
}
