import { useLayoutEffect, type RefObject } from 'react';

/**
 * Real refraction for Liquid Glass. Chromium can run an SVG displacement filter on what lies behind
 * an element, so light bends at the rim of the glass the way it does in macOS. The bend is described
 * by a small image: red shifts pixels sideways, green up and down, and grey leaves them alone.
 * Safari and Firefox don't support this and keep the plain blurred glass.
 */
export const canRefract: boolean = (() => {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined') return false;
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  const chromium = brands ? brands.some((b) => /Chromium/.test(b.brand)) : /Chrome\//.test(navigator.userAgent);
  return chromium && CSS.supports('backdrop-filter', 'url(#a)');
})();

const SVG = 'http://www.w3.org/2000/svg';
let defs: SVGDefsElement | null = null;
let count = 0;

function host(): SVGDefsElement {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  defs = document.createElementNS(SVG, 'defs');
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

/** Displacement image for a rounded rectangle whose rim acts as a lens `edge` pixels deep. */
function lensMap(w: number, h: number, radius: number, edge: number): string {
  const k = w * h > 160000 ? 0.5 : 1; // half resolution is plenty for large panels
  const W = Math.max(2, Math.round(w * k));
  const H = Math.max(2, Math.round(h * k));
  const r = Math.min(radius * k, W / 2, H / 2);
  const e = Math.max(1, edge * k);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let j = 0; j < H; j++) {
    const py = j + 0.5 - H / 2;
    const qy = Math.abs(py) - (H / 2 - r);
    for (let i = 0; i < W; i++) {
      const px = i + 0.5 - W / 2;
      const qx = Math.abs(px) - (W / 2 - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const len = Math.hypot(ox, oy);
      const depth = r - (Math.min(Math.max(qx, qy), 0) + len); // distance in from the rim
      const at = (j * W + i) * 4;
      let nx = 0;
      let ny = 0;
      if (depth < e && depth >= 0) {
        // a convex rim: strongest right at the edge, easing to nothing
        const t = 1 - depth / e;
        const m = 1 - Math.sqrt(Math.max(0, 1 - t * t));
        if (qx > 0 && qy > 0) {
          nx = (ox / (len || 1)) * Math.sign(px) * m;
          ny = (oy / (len || 1)) * Math.sign(py) * m;
        } else if (qx > qy) nx = Math.sign(px) * m;
        else ny = Math.sign(py) * m;
      }
      d[at] = 128 - nx * 127;
      d[at + 1] = 128 - ny * 127;
      d[at + 2] = 128;
      d[at + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export interface LiquidOptions {
  /** Depth of the lens at the rim, in pixels. */
  edge?: number;
  /** How far light is bent at the very edge, in pixels. */
  bend?: number;
}

/** Give an element real refraction. It keeps itself up to date when the element changes size. */
export function useLiquid(ref: RefObject<HTMLElement | null>, { edge = 18, bend = 26 }: LiquidOptions = {}, active = true) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active || !canRefract) return;
    const id = `lg-${++count}`;
    const f = document.createElementNS(SVG, 'filter');
    for (const [k, v] of Object.entries({ id, x: '0', y: '0', width: '1', height: '1', filterUnits: 'objectBoundingBox', primitiveUnits: 'objectBoundingBox', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
    const img = document.createElementNS(SVG, 'feImage');
    for (const [k, v] of Object.entries({ x: '0', y: '0', width: '1', height: '1', preserveAspectRatio: 'none', result: 'lens' })) img.setAttribute(k, v);
    const disp = document.createElementNS(SVG, 'feDisplacementMap');
    for (const [k, v] of Object.entries({ in: 'SourceGraphic', in2: 'lens', xChannelSelector: 'R', yChannelSelector: 'G' })) disp.setAttribute(k, v);
    f.append(img, disp);
    host().append(f);

    let last = '';
    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 8 || h < 8) return;
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const key = `${w}x${h}x${radius}`;
      if (key === last) return;
      last = key;
      img.setAttribute('href', lensMap(w, h, radius, Math.min(edge, h / 2)));
      // in bounding-box units the scale is relative to the box's average size
      disp.setAttribute('scale', String((bend * 2) / Math.sqrt((w * w + h * h) / 2)));
      el.style.setProperty('--lg-bend', `url(#${id})`);
    };
    update();
    let timer = 0;
    // in between, the image simply stretches with the element, so resizing stays cheap
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(update, 140);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      clearTimeout(timer);
      f.remove();
      el.style.removeProperty('--lg-bend');
    };
  }, [ref, edge, bend, active]);
}
