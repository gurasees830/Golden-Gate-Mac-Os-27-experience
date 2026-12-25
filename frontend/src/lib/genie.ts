import { clamp } from './spring';

/**
 * The genie effect, drawn on the GPU. The window's picture is a texture on a fine mesh; a vertex
 * shader pours it through an S-shaped funnel into the Dock, row by row, exactly like the real one.
 * It costs one draw call a frame, so it stays smooth on integrated graphics.
 */
export interface GenieRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type DockSide = 'bottom' | 'left' | 'right';

const VERT = `#version 300 es
in vec2 uv;
uniform vec2 screen; uniform vec4 win; uniform vec4 tile; uniform float t; uniform float pad; uniform int side;
out vec2 tex;
float ease(float x){ return x*x*(3.0-2.0*x); }
void main(){
  // Work in "dock below" space: a side Dock is the same picture with the axes swapped.
  vec4 a = win, b = tile; vec2 q = uv;
  if(side!=0){ a = win.yxwz; b = tile.yxwz; q = uv.yx; }
  if(side==1){ // left: mirror so the Dock is ahead of the window
    a.y = -a.y - a.w; b.y = -b.y - b.w; q.y = 1.0 - q.y;
  }
  vec2 p = vec2(pad/a.z, pad/a.w);
  vec2 g = mix(-p, 1.0+p, q);                    // window coordinates, including room for the shadow
  float pinch = ease(clamp(t/0.36,0.0,1.0));      // the edges bend towards the tile first...
  float lead  = ease(clamp(t/0.42,0.0,1.0));      // ...the near edge reaches it...
  float tail  = clamp((t-0.16)/0.84,0.0,1.0); tail = tail*tail*(2.2-1.2*tail); // ...and the rest is poured after it
  float y0 = mix(a.y, b.y, tail), y1 = mix(a.y+a.w, b.y+b.w, lead);
  float y = mix(y0, y1, g.y);
  float k = clamp((y-a.y)/max(1.0,(b.y-a.y)),0.0,1.0);
  float s = ease(ease(k)*0.55+k*0.45)*pinch;
  float l = mix(a.x, b.x, s), r = mix(a.x+a.z, b.x+b.z, s);
  vec2 o = vec2(mix(l,r,g.x), y);
  if(side==1) o.y = -o.y;
  if(side!=0) o = o.yx;
  tex = uv;
  gl_Position = vec4(o.x/screen.x*2.0-1.0, 1.0-o.y/screen.y*2.0, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float; in vec2 tex; uniform sampler2D img; uniform float fade; out vec4 c;
void main(){ c = texture(img, tex)*fade; }`;

const COLS = 20;
const ROWS = 72;
const PAD = 46;

interface Gl {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  u: Record<string, WebGLUniformLocation | null>;
  aniso: { TEXTURE_MAX_ANISOTROPY_EXT: number } | null;
}
let ready: Gl | null | undefined;

function setup(): Gl | null {
  if (ready !== undefined && (!ready || !ready.gl.isContextLost())) return ready;
  const canvas = document.createElement('canvas');
  canvas.className = 'genie-layer';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) return (ready = null);
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return (ready = null);
  gl.useProgram(prog);
  const verts: number[] = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) verts.push(c / COLS, r / ROWS);
  const idx: number[] = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const i = r * (COLS + 1) + c;
      idx.push(i, i + 1, i + COLS + 1, i + 1, i + COLS + 2, i + COLS + 1);
    }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'uv');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const u: Gl['u'] = {};
  for (const n of ['screen', 'win', 'tile', 't', 'pad', 'side', 'fade']) u[n] = gl.getUniformLocation(prog, n);
  return (ready = { canvas, gl, u, aniso: gl.getExtension('EXT_texture_filter_anisotropic') });
}

export const genieSupported = () => !!setup();

/** The picture plus the window's drop shadow, so the shadow is poured into the Dock too. */
function withShadow(shot: HTMLCanvasElement, w: number): HTMLCanvasElement {
  const k = shot.width / w;
  const pad = Math.round(PAD * k);
  const c = document.createElement('canvas');
  c.width = shot.width + pad * 2;
  c.height = shot.height + pad * 2;
  const x = c.getContext('2d')!;
  x.shadowColor = 'rgba(0,0,0,.42)';
  x.shadowBlur = 34 * k;
  x.shadowOffsetY = 14 * k;
  x.drawImage(shot, pad, pad);
  return c;
}

export interface GenieOptions {
  parent: HTMLElement;
  shot: HTMLCanvasElement;
  win: GenieRect;
  /** Read every frame: the Dock is still making room for the tile while the window flies in. */
  tile: () => GenieRect;
  side: DockSide;
  screen: { w: number; h: number };
  reverse?: boolean;
  ms?: number;
  /** Called once the first frame is on screen, when the live window can be hidden or shown safely. */
  onStart?: () => void;
}

let runId = 0;

export function playGenie(o: GenieOptions): Promise<void> {
  const g = setup();
  if (!g) {
    o.onStart?.();
    return Promise.resolve();
  }
  const { gl, canvas, u } = g;
  const mine = ++runId;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(o.screen.w * dpr);
  canvas.height = Math.round(o.screen.h * dpr);
  if (canvas.parentElement !== o.parent) o.parent.append(canvas);
  canvas.style.display = 'block';
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, withShadow(o.shot, o.win.w));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (g.aniso) gl.texParameterf(gl.TEXTURE_2D, g.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  gl.uniform2f(u.screen, o.screen.w, o.screen.h);
  gl.uniform4f(u.win, o.win.x, o.win.y, o.win.w, o.win.h);
  gl.uniform1f(u.pad, PAD);
  gl.uniform1i(u.side, o.side === 'bottom' ? 0 : o.side === 'left' ? 1 : 2);
  const ms = o.ms ?? 460;

  const draw = (p: number) => {
    const tile = o.tile();
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(u.tile, tile.x, tile.y, tile.w, tile.h);
    gl.uniform1f(u.t, p);
    gl.uniform1f(u.fade, 1);
    gl.drawElements(gl.TRIANGLES, COLS * ROWS * 6, gl.UNSIGNED_SHORT, 0);
  };
  draw(o.reverse ? 1 : 0);

  return new Promise((resolve) => {
    let elapsed = 0;
    let prev = 0;
    let started = false;
    const frame = (now: number) => {
      if (mine !== runId) {
        // a newer genie took over the canvas
        gl.deleteTexture(tex);
        return resolve();
      }
      if (!started) {
        started = true;
        prev = now;
        o.onStart?.();
      }
      elapsed += Math.min(34, now - prev);
      prev = now;
      const p = clamp(elapsed / ms, 0, 1);
      draw(o.reverse ? 1 - p : p);
      if (p < 1) return void requestAnimationFrame(frame);
      resolve();
      // leave the last frame up for one more frame while the real window or Dock tile appears
      requestAnimationFrame(() => {
        if (mine === runId) canvas.style.display = 'none';
        gl.deleteTexture(tex);
      });
    };
    requestAnimationFrame(frame);
  });
}
