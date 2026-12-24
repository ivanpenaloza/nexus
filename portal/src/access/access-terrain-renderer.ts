import type { TerrainHandle } from './types';

// The plane the landscape is drawn on, in world units and grid cells.
const WIDTH = 34;
const DEPTH = 24;
const COLUMNS = 84;
const ROWS = 60;
const FIELD_OF_VIEW = (42 * Math.PI) / 180;
const MAX_PIXEL_RATIO = 1.5;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const VERTEX_SHADER = `
attribute vec2 a;
uniform float uTime, uCalm;
uniform mat4 uModel, uView, uProjection;
varying float vHeight, vDistance;
void main() {
  vec3 p = vec3(a, 0.);
  float h = sin(p.x * .55 + uTime * .5) * cos(p.y * .6 - uTime * .35)
    + .5 * sin(p.x * 1.3 - p.y * 1.1 + uTime * .7);
  h *= .85 * (1. - .8 * uCalm);
  p.z += h;
  vHeight = h;
  vec4 m = uView * uModel * vec4(p, 1.);
  vDistance = -m.z;
  gl_Position = uProjection * m;
}`;

const FRAGMENT_SHADER = `
precision mediump float;
varying float vHeight, vDistance;
void main() {
  vec3 c = mix(vec3(0., .42, .5), vec3(.627, .839, .886), smoothstep(-.5, .8, vHeight));
  c = mix(c, vec3(1., .106, .267), smoothstep(.7, 1.05, vHeight));
  gl_FragColor = vec4(c, .7 * (1. - smoothstep(7., 22., vDistance)));
}`;

/**
 * Draws a moving wireframe landscape, a nod to a model's loss surface, on the canvas.
 * `getCalm` is 0 while the landing page shows and 1 once the form is open: the hills
 * flatten and the camera rises. Returns nothing when WebGL is not available, in which
 * case the plain background is what people see.
 */
export function startAccessTerrain(
  canvas: HTMLCanvasElement,
  getCalm: () => number
): TerrainHandle | undefined {
  const gl = createContext(canvas);
  if (!gl) return undefined;
  const program = createProgram(gl);
  if (!program) return undefined;

  const { vertices, lines } = buildGrid();
  const vertexBuffer = gl.createBuffer();
  const lineBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, lineBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, lines, gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  // Colour is weighted by its own opacity, and opacity adds up as it is: what a canvas
  // with premultiplied alpha expects. Blending opacity like colour squared it, and the
  // lines came out far fainter than designed.
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const uTime = uniform('uTime');
  const uCalm = uniform('uCalm');
  const uView = uniform('uView');
  const uProjection = uniform('uProjection');
  // Tilt the plane away from the viewer and drop it below eye level.
  gl.uniformMatrix4fv(uniform('uModel'), false, tiltedAndLowered(-1.25, -2.1));

  const reducedMotion = window.matchMedia(REDUCED_MOTION);
  let frame = 0;
  let stopped = false;
  let last = 0;
  let time = 0;
  let calm = getCalm();

  const draw = (now: number) => {
    frame = 0;
    if (stopped) return;
    const elapsed = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const target = getCalm();
    if (reducedMotion.matches) {
      calm = target;
    } else {
      calm += (target - calm) * Math.min(1, elapsed * 3.4);
      if (Math.abs(target - calm) < 0.001) calm = target;
      time += elapsed;
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uTime, time);
    gl.uniform1f(uCalm, calm);
    gl.uniformMatrix4fv(
      uView,
      false,
      lookAt([Math.sin(time * 0.1) * 0.6, 0.1 + 3.6 * calm, 8], [0, 2.3 - 4.3 * calm, 0])
    );
    gl.drawElements(gl.LINES, lines.length, gl.UNSIGNED_SHORT, 0);
    if (!reducedMotion.matches) frame = requestAnimationFrame(draw);
  };

  const redraw = () => {
    if (frame || stopped) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.max(2, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(2, Math.round(canvas.clientHeight * ratio));
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniformMatrix4fv(uProjection, false, perspective(FIELD_OF_VIEW, width / height, 0.1, 200));
    redraw();
  };

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  reducedMotion.addEventListener('change', redraw);
  resize();

  return {
    redraw,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      reducedMotion.removeEventListener('change', redraw);
      // Free what was created, but keep the context: a canvas has only one, and the
      // same canvas is started again when React mounts the component a second time
      // (as it does in development). Discarding the context left the page with a
      // blank canvas over the background.
      gl.deleteBuffer(vertexBuffer);
      gl.deleteBuffer(lineBuffer);
      gl.deleteProgram(program);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
}

function createContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  try {
    return canvas.getContext('webgl', { alpha: true, antialias: true });
  } catch {
    return null;
  }
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram | undefined {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return undefined;
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
  gl.useProgram(program);
  return program;
}

/** Grid points, and the edges of the two triangles in every cell. */
function buildGrid(): { vertices: Float32Array; lines: Uint16Array } {
  const perRow = COLUMNS + 1;
  const vertices = new Float32Array(perRow * (ROWS + 1) * 2);
  for (let row = 0; row <= ROWS; row++) {
    for (let column = 0; column <= COLUMNS; column++) {
      const index = (row * perRow + column) * 2;
      vertices[index] = (column / COLUMNS - 0.5) * WIDTH;
      vertices[index + 1] = (0.5 - row / ROWS) * DEPTH;
    }
  }
  const lines: number[] = [];
  for (let row = 0; row <= ROWS; row++) {
    for (let column = 0; column <= COLUMNS; column++) {
      const here = row * perRow + column;
      if (column < COLUMNS) lines.push(here, here + 1);
      if (row < ROWS) lines.push(here, here + perRow);
      if (column < COLUMNS && row < ROWS) lines.push(here + perRow, here + 1);
    }
  }
  return { vertices, lines: new Uint16Array(lines) };
}

// 4x4 matrices in the column-major order WebGL expects.

function perspective(fieldOfView: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(fieldOfView / 2);
  const range = 1 / (near - far);
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * range,
    -1,
    0,
    0,
    2 * far * near * range,
    0,
  ];
}

function lookAt(eye: number[], target: number[]): number[] {
  const z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize(cross([0, 1, 0], z));
  const y = cross(z, x);
  return [
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ];
}

function tiltedAndLowered(angle: number, height: number): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, height, 0, 1];
}

function cross(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: number[], b: number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(v: number[]): number[] {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}
