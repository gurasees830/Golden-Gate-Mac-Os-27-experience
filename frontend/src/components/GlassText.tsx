import { useEffect, useRef, useState } from 'react';
import { canRefract } from '../lib/liquid';

/**
 * Letters cut from thick glass. The shape is drawn once on a canvas and turned into three things: a
 * mask, a map of how its bevelled edge bends what is behind it, and the light that catches the edge.
 * Used for the Lock Screen clock, where the picture behind really shows through the digits.
 */
interface Look {
  w: number;
  h: number;
  mask: string;
  light: string;
  bend: string;
}

function render(text: string, size: number): Look {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const font = `700 ${size}px "Inter Variable", system-ui, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  probe.letterSpacing = `${-0.035 * size}px`;
  const pad = Math.round(size * 0.12);
  const w = Math.ceil(probe.measureText(text).width + pad * 2);
  const h = Math.ceil(size * 1.02);
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  const make = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return [c, c.getContext('2d', { willReadFrequently: true })!] as const;
  };
  const draw = (ctx: CanvasRenderingContext2D, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur * dpr}px)`;
    ctx.scale(dpr, dpr);
    ctx.font = font;
    ctx.letterSpacing = `${-0.035 * size}px`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    ctx.fillText(text, pad, size * 0.87);
    ctx.restore();
  };
  const [mask, mc] = make();
  draw(mc);
  // a blurred copy is a height field: flat in the middle of a stroke, sloping at its edges
  const [, hc] = make();
  draw(hc, size * 0.034);
  const shape = mc.getImageData(0, 0, W, H).data;
  const height = hc.getImageData(0, 0, W, H).data;
  const [light, lc] = make();
  const [bend, bc] = make();
  const L = lc.createImageData(W, H);
  const B = bc.createImageData(W, H);
  const k = size * 0.034 * dpr * 2.2;
  const at = (x: number, y: number) => height[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + 3] / 255;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      B.data[i] = B.data[i + 1] = B.data[i + 2] = 128;
      B.data[i + 3] = 255;
      const a = shape[i + 3];
      if (!a) continue;
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.5 * k;
      const ny = (at(x, y - 1) - at(x, y + 1)) * 0.5 * k;
      const slope = Math.min(1, Math.hypot(nx, ny));
      B.data[i] = 128 - Math.max(-1, Math.min(1, nx)) * 127;
      B.data[i + 1] = 128 - Math.max(-1, Math.min(1, ny)) * 127;
      // light from the upper left, a weaker echo from the lower right, and a faint body colour
      const lit = (-nx * 0.55 - ny * 0.83) / (slope || 1);
      const edge = slope * slope;
      const v = 0.2 + edge * (lit > 0 ? lit * 1.15 : -lit * 0.62) + edge * 0.1;
      L.data[i] = L.data[i + 1] = L.data[i + 2] = 255;
      L.data[i + 3] = Math.min(1, v) * a;
    }
  lc.putImageData(L, 0, 0);
  bc.putImageData(B, 0, 0);
  return { w, h, mask: mask.toDataURL(), light: light.toDataURL(), bend: bend.toDataURL() };
}

let n = 0;
export function GlassText({ text, size }: { text: string; size: number }) {
  const [look, setLook] = useState<Look | null>(null);
  const id = useRef(`gt-${++n}`);
  useEffect(() => {
    let alive = true;
    // the font has to be there before it can be measured
    void (document.fonts?.load?.(`700 ${size}px "Inter Variable"`) ?? Promise.resolve()).catch(() => undefined).then(() => {
      try {
        if (alive) setLook(render(text, size));
      } catch {
        /* a browser that hides canvas pixels keeps the plain text */
      }
    });
    return () => {
      alive = false;
    };
  }, [text, size]);
  if (!look) return <div className="glass-text"><div className="glass-text-plain">{text}</div></div>;
  const mask = `url(${look.mask}) 0 0 / 100% 100%`;
  const bend = canRefract ? ` url(#${id.current})` : '';
  return (
    <div className="glass-text" role="img" aria-label={text} style={{ width: look.w, height: look.h }}>
      {canRefract && (
        <svg aria-hidden="true" style={{ width: 0, height: 0 }}>
          <filter id={id.current} x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
            <feImage href={look.bend} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="b" />
            <feDisplacementMap in="SourceGraphic" in2="b" scale={(size * 0.42) / Math.sqrt((look.w ** 2 + look.h ** 2) / 2)} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <div style={{ mask, backdropFilter: `blur(2.5px)${bend} saturate(1.5) brightness(1.14)` }} />
      <img alt="" src={look.light} draggable={false} />
    </div>
  );
}
