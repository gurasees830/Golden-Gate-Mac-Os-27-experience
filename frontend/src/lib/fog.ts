/**
 * The Golden Gate wallpaper in motion. The renderer (tools/golden-gate) also saves the scene without
 * its bridge and the fog on a layer of its own, so the fog can drift behind the towers and over the
 * hills while everything solid stays where it is. The bridge itself always comes from the still
 * picture underneath: this canvas is transparent there.
 */
interface Look {
  exposure: number;
  sat: number;
  contrast: number;
  /** Brightest value stored in the layers. */
  peak: number;
}

/** The same developing settings as tools/golden-gate/render.py. */
const LOOKS: Record<string, Look> = {
  'gg-day': { exposure: 0.315, sat: 1.08, contrast: 1.08, peak: 3 },
  'gg-golden': { exposure: 0.6, sat: 1.1, contrast: 1.1, peak: 3 },
  'gg-night': { exposure: 2.4, sat: 1.04, contrast: 1.05, peak: 1.6 },
};
export const hasLiveFog = (file: string) => file in LOOKS;

const VERTEX = `#version 300 es
in vec2 p; out vec2 v;
void main(){ v = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D solid, mask, tint;
uniform vec4 fit;
uniform float t, peak, exposure, sat, contrast;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.03 + 7.1) * .3 + noise(p * 4.1 + 3.7) * .15; }
/* the layers hold the lower half of the picture; the mask has the fog on top and the bridge below */
float low(vec2 u){ return clamp(u.y * 2. - 1., .003, .997); }
float thick(vec2 u){ return texture(mask, vec2(u.x, low(u) * .5)).r; }
float bridge(vec2 u){ return texture(mask, vec2(u.x, .5 + low(u) * .5)).r; }
vec3 light(vec3 c){ return pow(c, vec3(2.2)) * peak; }
vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec2 u = v * fit.xy + fit.zw;
  if (u.y < .53) { o = vec4(0); return; }
  float near = smoothstep(.56, 1., u.y);
  /* two copies of the fog drift half a cycle apart; each fades out before it jumps back */
  const float P = 30.;
  float a = fract(t / P), b = fract(t / P + .5), w = abs(1. - 2. * a);
  vec2 drift = vec2(-mix(.0008, .0030, near), 0.);
  vec2 q = vec2(u.x * mix(10., 4.5, near), u.y * 24.);
  vec2 roll = (vec2(fbm(q + vec2(t * .055, 0.)), fbm(q + vec2(5.3, t * .045))) - .5) * vec2(.014, .008) * (.45 + near);
  vec2 ua = u - drift * (a - .5) * P + roll, ub = u - drift * (b - .5) * P + roll;
  float fa = thick(ua) * (1. - w), fb = thick(ub) * w, f = fa + fb;
  vec3 c = (light(texture(tint, vec2(ua.x, low(ua))).rgb) * fa + light(texture(tint, vec2(ub.x, low(ub))).rgb) * fb) / max(f, .001);
  /* thin edges keep changing shape, thick fog has slow billows */
  f = clamp(f + (fbm(q * 1.8 + vec2(t * .10, t * .03)) - .5) * 1.5 * f * (1. - f), 0., 1.);
  c *= 1. + (fbm(q * 1.2 + vec2(t * .075, 0.)) - .5) * .12;
  vec3 x = (light(texture(solid, vec2(u.x, low(u))).rgb) * (1. - f) + c * f) * exposure;
  x += max(max(x.r, max(x.g, x.b)) - 1.2, 0.) * .1;
  x = film(x);
  float l = dot(x, vec3(.2126, .7152, .0722));
  x = pow(clamp(l + (x - l) * sat, 0., 1.), vec3(1. / 2.2));
  x = (x - .5) * contrast + .5;
  vec2 e = (u - .5) * vec2(1.15, 1.25);
  x *= 1. - .26 * dot(e, e);
  x += (hash(gl_FragCoord.xy) - .5) / 255.;
  float show = smoothstep(.0, .12, max(f, thick(u))) * (1. - smoothstep(.02, .85, bridge(u))) * smoothstep(.53, .57, u.y);
  o = vec4(clamp(x, 0., 1.) * show, show);
}`;

export interface FogPainter {
  playing: boolean;
  /** How fast the wind blows: 1 on the desktop, more on the lock screen. */
  wind: number;
  dispose: () => void;
}
interface Painter extends FogPainter {
  draw: (t: number) => void;
  resize: () => void;
}

/* One clock for every copy of the wallpaper, so the lock screen and the desktop behind it match. */
const painters = new Set<Painter>();
let time = 40;
let speed = 0;
let last = 0;
let raf = 0;
/* A computer that can't keep up first draws the fog more coarsely, then lets it rest. */
let detail = 1;
let struggling = 0;
let frame = 0;
function watchSpeed(now: number) {
  const gap = now - frame;
  frame = now;
  if (speed < 0.3 || gap > 500) return;
  struggling = Math.max(0, struggling + (gap > 55 ? gap : -2 * gap));
  if (struggling < 3000) return;
  struggling = 0;
  detail = detail === 1 ? 0.5 : 0;
  if (detail) for (const p of painters) p.resize();
}
function tick(now: number) {
  raf = requestAnimationFrame(tick);
  watchSpeed(now);
  const dt = (now - last) / 1000;
  if (dt < 0.031) return; // thirty frames a second are plenty for fog
  last = now;
  let target = 0;
  if (!document.hidden && detail) for (const p of painters) if (p.playing) target = Math.max(target, p.wind);
  // the wind picks up quickly and dies down slowly
  speed += (target - speed) * (1 - Math.exp(-Math.min(dt, 0.1) / (target > speed ? 0.9 : 1.6)));
  time += Math.min(dt, 0.1) * speed;
  for (const p of painters) p.draw(time);
  if (!target && speed < 0.01) {
    speed = 0;
    cancelAnimationFrame(raf);
    raf = 0;
  }
}
export function wakeFog() {
  if (raf || !painters.size || !detail) return;
  last = performance.now() - 40;
  raf = requestAnimationFrame(tick);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => !document.hidden && wakeFog());

async function picture(url: string): Promise<ImageBitmap> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** Sets up a canvas that covers the wallpaper. Resolves to null when the browser can't do it. */
export async function paintFog(canvas: HTMLCanvasElement, file: string): Promise<FogPainter | null> {
  const look = LOOKS[file];
  // Without a graphics card the browser would draw this on the processor and slow everything else
  // down, so the picture stays still there. (The browser tests, which have no card, ask for it.)
  const always = localStorage.getItem('gg.fog') === 'always';
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !always });
  if (!look || !gl) return null;
  const card = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (!always && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(card)) return null;
  let layers: ImageBitmap[];
  try {
    layers = await Promise.all(['solid', 'mask', 'tint'].map((k) => picture(`./wallpapers/live/${file}-${k}.webp`)));
  } catch {
    return null; // offline before they were ever loaded: the still picture stays
  }
  const program = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.bindAttribLocation(program, 0, 'p');
  gl.linkProgram(program);
  // compiling can take a while on Windows: let it happen in the background
  const parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  while (parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await new Promise((ok) => setTimeout(ok, 40));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  layers.forEach((image, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(at(['solid', 'mask', 'tint'][i]), i);
    image.close();
  });
  gl.uniform1f(at('peak'), look.peak);
  gl.uniform1f(at('exposure'), look.exposure);
  gl.uniform1f(at('sat'), look.sat);
  gl.uniform1f(at('contrast'), look.contrast);
  const fit = at('fit');
  const clock = at('t');

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const k = Math.min(1, 1600 / w) * (detail || 0.5);
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    gl.viewport(0, 0, canvas.width, canvas.height);
    // the same crop as `background-size: cover` on a 16:10 picture
    const pw = Math.max(w, h * 1.6);
    const ph = pw / 1.6;
    gl.uniform4f(fit, w / pw, h / ph, (pw - w) / 2 / pw, (ph - h) / 2 / ph);
    painter.draw(time);
  };
  const painter: Painter = {
    playing: false,
    wind: 1,
    resize,
    draw(t) {
      if (gl.isContextLost()) return;
      gl.uniform1f(clock, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      painters.delete(painter);
      watch.disconnect();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
  const watch = new ResizeObserver(resize);
  watch.observe(canvas);
  resize();
  painters.add(painter);
  return painter;
}
