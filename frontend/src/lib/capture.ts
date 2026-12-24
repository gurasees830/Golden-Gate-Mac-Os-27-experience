import { uiScale } from './screen';

/**
 * A picture of a live element, taken with the browser's own HTML-in-Canvas support (Chrome and Edge
 * 157+). It takes a few milliseconds and shows exactly what is on screen: text, colours, scroll
 * positions. Everything that uses it (the genie effect, Dock thumbnails, Space previews) has a
 * plain fallback for browsers without it.
 */
type DrawableCanvas = HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };
type DrawableContext = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number): void };

export const canCapture: boolean = (() => {
  try {
    // The older flag-only version has the draw call but not the `content` attribute, and would draw nothing.
    return 'drawElementImage' in CanvasRenderingContext2D.prototype && 'requestPaint' in HTMLCanvasElement.prototype && 'content' in HTMLCanvasElement.prototype;
  } catch {
    return false;
  }
})();

/** Copy the state cloneNode leaves behind, and take out anything that would load or play again. */
function syncClone(src: HTMLElement, copy: HTMLElement) {
  const a = [src, ...src.querySelectorAll<HTMLElement>('*')];
  const b = [copy, ...copy.querySelectorAll<HTMLElement>('*')];
  const scrolls: [HTMLElement, number, number][] = [];
  const replaced: [HTMLElement, HTMLElement][] = [];
  for (let i = 0; i < a.length; i++) {
    const from = a[i];
    const to = b[i];
    if (!to) break;
    if (from.scrollTop || from.scrollLeft) scrolls.push([to, from.scrollLeft, from.scrollTop]);
    if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) {
      if (from.type !== 'file') to.value = from.type === 'password' ? '•'.repeat(from.value.length) : from.value;
      to.checked = from.checked;
      to.removeAttribute('autofocus');
    } else if (from instanceof HTMLTextAreaElement && to instanceof HTMLTextAreaElement) to.value = from.value;
    else if (from instanceof HTMLSelectElement && to instanceof HTMLSelectElement) to.value = from.value;
    else if (from instanceof HTMLCanvasElement && to instanceof HTMLCanvasElement) {
      try {
        to.getContext('2d')?.drawImage(from, 0, 0);
      } catch {
        /* a canvas we may not read stays blank */
      }
    } else if (from instanceof HTMLVideoElement) {
      const still = document.createElement('canvas');
      still.width = from.videoWidth || 16;
      still.height = from.videoHeight || 9;
      still.className = from.className;
      still.style.cssText = from.style.cssText;
      try {
        still.getContext('2d')?.drawImage(from, 0, 0);
      } catch {
        /* cross-origin frame */
      }
      replaced.push([to, still]);
    } else if (from instanceof HTMLIFrameElement || from instanceof HTMLAudioElement || from instanceof HTMLObjectElement) {
      // never let a copy load a page or play a sound a second time
      const blank = document.createElement('div');
      blank.className = from.className;
      blank.style.cssText = `${from.style.cssText};background:var(--bg-2)`;
      if (from instanceof HTMLIFrameElement) {
        blank.style.width = `${from.offsetWidth}px`;
        blank.style.height = `${from.offsetHeight}px`;
      }
      replaced.push([to, blank]);
    }
  }
  for (const [el, by] of replaced) el.replaceWith(by);
  return scrolls;
}

/** Returns a canvas holding the picture at screen resolution, or null when it can't be taken. */
export async function captureElement(src: HTMLElement, w: number, h: number, maxDpr = 2): Promise<HTMLCanvasElement | null> {
  if (!canCapture || w < 2 || h < 2) return null;
  const dpr = Math.min(maxDpr, (window.devicePixelRatio || 1) * uiScale());
  const host = document.createElement('canvas') as DrawableCanvas;
  host.setAttribute('content', 'drawable');
  host.width = Math.max(1, Math.round(w * dpr));
  host.height = Math.max(1, Math.round(h * dpr));
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;opacity:0;pointer-events:none;z-index:-1`;
  try {
    const copy = src.cloneNode(true) as HTMLElement;
    const scrolls = syncClone(src, copy);
    copy.setAttribute('drawable', '');
    copy.setAttribute('data-shot', '');
    copy.removeAttribute('data-window-id');
    copy.removeAttribute('data-off');
    copy.inert = true;
    Object.assign(copy.style, { position: 'relative', left: '0', top: '0', right: 'auto', bottom: 'auto', width: `${w}px`, height: `${h}px`, margin: '0', transform: 'none', translate: 'none', scale: 'none', opacity: '1', visibility: 'visible', boxShadow: 'none', zIndex: 'auto' });
    host.append(copy);
    document.body.append(host);
    for (const [el, x, y] of scrolls) {
      el.scrollLeft = x;
      el.scrollTop = y;
    }
    const ctx = host.getContext('2d') as DrawableContext | null;
    if (!ctx) return null;
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 160);
      host.onpaint = () => {
        clearTimeout(timer);
        try {
          ctx.drawElementImage(copy, 0, 0);
          resolve(true);
        } catch {
          resolve(false);
        }
      };
      host.requestPaint();
    });
    if (!ok) return null;
    host.onpaint = null;
    const out = document.createElement('canvas');
    out.width = host.width;
    out.height = host.height;
    out.getContext('2d')!.drawImage(host, 0, 0);
    return out;
  } catch {
    return null;
  } finally {
    host.remove();
  }
}

/** Small pictures of minimised windows and Spaces, keyed by window id. */
const thumbs = new Map<string, HTMLCanvasElement>();
const listeners = new Set<() => void>();

export function setThumb(id: string, shot: HTMLCanvasElement | null) {
  if (!shot) {
    if (thumbs.delete(id)) listeners.forEach((l) => l());
    return;
  }
  const max = 420;
  const k = Math.min(1, max / Math.max(shot.width, shot.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(shot.width * k));
  c.height = Math.max(1, Math.round(shot.height * k));
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(shot, 0, 0, c.width, c.height);
  thumbs.set(id, c);
  listeners.forEach((l) => l());
}
export const getThumb = (id: string) => thumbs.get(id);
export function onThumbs(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
