/**
 * Physics-based motion. Springs are described the way Apple's frameworks do (a response time and a
 * damping ratio) and integrated with the exact closed-form solution, so the motion is identical at
 * 60, 120 or an uneven frame rate. A spring keeps its velocity when its target changes, which is
 * what lets an animation be interrupted and redirected half-way without a jump.
 */
export interface SpringConfig {
  /** Seconds for one undamped oscillation. Smaller is snappier. */
  response: number;
  /** 1 settles without overshoot, below 1 bounces. */
  damping: number;
}

export const springs = {
  snappy: { response: 0.26, damping: 0.9 },
  window: { response: 0.36, damping: 0.88 },
  smooth: { response: 0.42, damping: 1 },
  mission: { response: 0.44, damping: 0.9 },
  space: { response: 0.5, damping: 1 },
  bouncy: { response: 0.42, damping: 0.68 },
  jelly: { response: 0.3, damping: 0.48 },
} satisfies Record<string, SpringConfig>;

export class Spring {
  value: number;
  target: number;
  velocity = 0;
  config: SpringConfig;
  /** Distance below which the spring counts as settled (use ~0.1 for pixels, ~0.001 for ratios). */
  precision: number;

  constructor(value: number, config: SpringConfig = springs.smooth, precision = 0.1) {
    this.value = value;
    this.target = value;
    this.config = config;
    this.precision = precision;
  }

  to(target: number, config?: SpringConfig) {
    this.target = target;
    if (config) this.config = config;
    return this;
  }

  /** Move immediately, dropping any motion. */
  jump(value: number, target = value) {
    this.value = value;
    this.target = target;
    this.velocity = 0;
    return this;
  }

  get settled() {
    return this.value === this.target && this.velocity === 0;
  }

  /** Advance by `dt` seconds. Returns true while still moving. */
  step(dt: number): boolean {
    if (this.settled) return false;
    const x0 = this.value - this.target;
    const v0 = this.velocity;
    const w = (Math.PI * 2) / this.config.response;
    const z = this.config.damping;
    let x: number;
    let v: number;
    if (z < 1) {
      const wd = w * Math.sqrt(1 - z * z);
      const e = Math.exp(-z * w * dt);
      const c = Math.cos(wd * dt);
      const s = Math.sin(wd * dt);
      const b = (v0 + z * w * x0) / wd;
      x = e * (x0 * c + b * s);
      v = e * (v0 * c - (x0 * wd + z * w * b) * s);
    } else {
      const e = Math.exp(-w * dt);
      const b = v0 + w * x0;
      x = (x0 + b * dt) * e;
      v = (v0 - w * b * dt) * e;
    }
    if (Math.abs(x) < this.precision && Math.abs(v) < this.precision * 12) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    this.value = this.target + x;
    this.velocity = v;
    return true;
  }
}

type Tick = (dt: number, now: number) => boolean | void;

const active = new Set<Tick>();
let raf = 0;
let last = 0;

// On a computer that can't keep up, the bending of light in glass is the first thing to go.
let frames = 0;
let spent = 0;
function watchSpeed(ms: number) {
  if (ms > 250 || ms <= 0) return; // a hidden tab or a pause, not a slow frame
  frames++;
  spent += ms;
  if (frames < 100) return;
  if (spent / frames > 27) document.documentElement.dataset.lite = '1';
  else if (spent / frames < 20) delete document.documentElement.dataset.lite;
  frames = spent = 0;
}

function loop(now: number) {
  watchSpeed(now - last);
  // After a slow frame continue from where the motion was instead of skipping ahead.
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  for (const t of [...active]) if (t(dt, now) === false) active.delete(t);
  raf = active.size ? requestAnimationFrame(loop) : 0;
}

/** Run `tick` every frame until it returns false. Adding a running tick again is a no-op. */
export function animate(tick: Tick): () => void {
  active.add(tick);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
  return () => active.delete(tick);
}

/** Sample a spring into a CSS linear() easing, so plain CSS transitions share the same physics. */
export function springToCss(config: SpringConfig, points = 48): { easing: string; ms: number } {
  const probe = new Spring(0, config, 0.002).to(1);
  let ms = 0;
  while (probe.step(1 / 240) && ms < 2000) ms += 1000 / 240;
  ms = Math.max(80, Math.ceil(ms));
  const s = new Spring(0, config, 0.00001).to(1);
  const out = ['0'];
  const dt = ms / 1000 / points;
  for (let i = 1; i < points; i++) {
    s.step(dt);
    out.push(s.value.toFixed(4).replace(/\.?0+$/, ''));
  }
  out.push('1');
  return { easing: `linear(${out.join(',')})`, ms };
}

/** Publish every spring as --spring-NAME (easing) and --spring-NAME-ms (duration) for stylesheets. */
export function installSpringVariables(root = document.documentElement) {
  const ok = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');
  for (const [name, cfg] of Object.entries(springs)) {
    const css = springToCss(cfg);
    root.style.setProperty(`--spring-${name}`, ok ? css.easing : 'cubic-bezier(0.2, 0.9, 0.25, 1)');
    root.style.setProperty(`--spring-${name}-ms`, `${css.ms}ms`);
  }
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Resistance when dragging past an edge, like a trackpad scroll at the end of its content. */
export const rubberBand = (over: number, dimension: number, c = 0.55) => (1 - 1 / ((Math.abs(over) * c) / dimension + 1)) * dimension * Math.sign(over);
