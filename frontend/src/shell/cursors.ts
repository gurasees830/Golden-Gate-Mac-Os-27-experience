import { useSettings } from '../stores/settings';

/**
 * Mac-style pointers, drawn for this project: a black arrow with a white outline, a rounded glove
 * for links, and slim resize arrows. They replace the host computer's pointers inside the desktop.
 * Shaking the pointer makes it grow for a moment so it is easy to find.
 */
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 32 32">${body}</svg>`;
const shadow = '<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-opacity=".38"/></filter>';
const ARROW = `${shadow}<path filter="url(#s)" d="M6 3.200v20.300l4.750-4.450 3 7.050 3.750-1.600-2.950-6.850h6.450z" fill="#000" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/>`;
const HAND = `${shadow}<path filter="url(#s)" d="M12.300 16.500V6.600a2.250 2.250 0 0 1 4.500 0v6.300a2.150 2.150 0 0 1 3.900.700 2.050 2.050 0 0 1 3.600 1.050 1.950 1.950 0 0 1 3.200 1.500v4.350c0 4.800-2.900 7.800-7.300 7.800-3.600 0-5.700-1.500-7.500-4.500l-4.100-6.500c-.900-1.500.900-3.200 2.300-2.200z" fill="#fff" stroke="#000" stroke-width="1.500" stroke-linejoin="round"/><path d="M16.900 13.500v4M20.800 14.500v3.200M24.400 15.800v2.300" stroke="#000" stroke-width="1.200" stroke-linecap="round" fill="none"/>`;
const TEXT = `<g fill="none" stroke-linecap="round"><path d="M12 5.500c2.200 0 4 .700 4 2.500 0-1.800 1.800-2.500 4-2.500M16 8v16M12 26.500c2.200 0 4-.700 4-2.500 0 1.800 1.800 2.500 4 2.500" stroke="#fff" stroke-width="3.400"/><path d="M12 5.500c2.200 0 4 .700 4 2.500 0-1.800 1.800-2.500 4-2.500M16 8v16M12 26.500c2.200 0 4-.700 4-2.500 0 1.800 1.800 2.500 4 2.500" stroke="#000" stroke-width="1.400"/></g>`;
const RESIZE = (deg: number) => `${shadow}<g filter="url(#s)" transform="rotate(${deg} 16 16)"><path d="M16 4.500l4.800 5.500h-3.300v12h3.300L16 27.500 11.200 22h3.300V10h-3.300z" fill="#000" stroke="#fff" stroke-width="1.400" stroke-linejoin="round"/></g>`;
const CROSS = `<g fill="none"><path d="M16 5v22M5 16h22" stroke="#fff" stroke-width="3.200"/><path d="M16 5v22M5 16h22" stroke="#000" stroke-width="1.300"/><circle cx="16" cy="16" r="3" stroke="#000" stroke-width="1"/></g>`;
const GRAB = (closed: boolean) => `${shadow}<path filter="url(#s)" d="${closed ? 'M10 14.500c0-1.700 2.600-2 3-.300 0-2 3.400-2 3.400 0 .200-1.700 3.300-1.600 3.300.300.300-1.500 3-1.300 3 .600v5.100c0 4.200-2.500 6.300-6.300 6.300-3.300 0-5.200-1.400-6.600-4.200l-1.600-3.300c-.800-1.700 1-2.800 1.800-2z' : 'M9.700 15.500l-.900-5.600c-.300-1.900 2.500-2.400 2.900-.500l.800 3.700V6.900c0-2 3-2 3.100 0l.300 5.600.900-5.900c.300-1.900 3.200-1.500 3 .500l-.500 6.100 1.700-4c.700-1.800 3.400-.900 2.800 1l-1.900 7.300c-.700 5.500-2.600 8.200-6.600 8.200-3 0-4.900-1.400-6.500-4.200L5.600 17.200c-.900-1.700 1.300-3 2.500-1.600z'}" fill="#fff" stroke="#000" stroke-width="1.400" stroke-linejoin="round"/>`;
const NO = `${shadow}<path filter="url(#s)" d="M4 2.500v16l3.700-3.500 2.400 5.500 2.900-1.200-2.300-5.400h5z" fill="#000" stroke="#fff" stroke-width="1.300" stroke-linejoin="round"/><circle cx="21" cy="22" r="6" fill="none" stroke="#fff" stroke-width="4"/><circle cx="21" cy="22" r="6" fill="none" stroke="#000" stroke-width="2"/><path d="M17 18l8 8" stroke="#000" stroke-width="2"/>`;

const url = (body: string, size: number, x: number, y: number, fallback: string) => {
  const s = Math.min(128, Math.round(size));
  const k = s / 32;
  return `url("data:image/svg+xml,${encodeURIComponent(svg(s, s, body))}") ${Math.round(x * k)} ${Math.round(y * k)}, ${fallback}`;
};

function publish(size: number, arrowSize = size) {
  const r = document.documentElement.style;
  r.setProperty('--cur-default', url(ARROW, arrowSize, 6, 3, 'default'));
  r.setProperty('--cur-pointer', url(HAND, size, 14, 5, 'pointer'));
  r.setProperty('--cur-text', url(TEXT, size, 16, 16, 'text'));
  r.setProperty('--cur-ns', url(RESIZE(0), size, 16, 16, 'ns-resize'));
  r.setProperty('--cur-ew', url(RESIZE(90), size, 16, 16, 'ew-resize'));
  r.setProperty('--cur-nwse', url(RESIZE(-45), size, 16, 16, 'nwse-resize'));
  r.setProperty('--cur-nesw', url(RESIZE(45), size, 16, 16, 'nesw-resize'));
  r.setProperty('--cur-cross', url(CROSS, size, 16, 16, 'crosshair'));
  r.setProperty('--cur-grab', url(GRAB(false), size, 16, 14, 'grab'));
  r.setProperty('--cur-grabbing', url(GRAB(true), size, 16, 16, 'grabbing'));
  r.setProperty('--cur-no', url(NO, size, 4, 3, 'not-allowed'));
}

const NAMES = ['default', 'pointer', 'text', 'ns', 'ew', 'nwse', 'nesw', 'cross', 'grab', 'grabbing', 'no'];

export function installCursors(): () => void {
  const root = document.documentElement;
  const apply = () => {
    const p = useSettings.getState().pointer;
    root.dataset.cursors = p.cursors ? 'mac' : 'system';
    if (p.cursors) publish(28 * p.cursorSize);
    else NAMES.forEach((n) => root.style.removeProperty(`--cur-${n}`));
  };
  apply();
  const off = useSettings.subscribe((s, p) => {
    if (s.pointer !== p.pointer) apply();
  });

  // shake to locate
  let last = { x: 0, y: 0, t: 0, dx: 0 };
  let turns: number[] = [];
  let big = false;
  let grow = 0;
  const animate = (to: number, done?: () => void) => {
    clearInterval(grow);
    const base = 28 * useSettings.getState().pointer.cursorSize;
    let k = big ? 3.6 : 1;
    grow = window.setInterval(() => {
      k += (to - k) * 0.42;
      if (Math.abs(k - to) < 0.08) {
        clearInterval(grow);
        k = to;
      }
      publish(base, base * k);
      if (k === to) done?.();
    }, 28);
  };
  let rest = 0;
  const onMove = (e: PointerEvent) => {
    const p = useSettings.getState().pointer;
    if (!p.shakeToLocate || !p.cursors || e.pointerType !== 'mouse' || e.buttons) return;
    const now = performance.now();
    const dx = e.clientX - last.x;
    if (now - last.t < 90 && Math.abs(dx) > 9 && last.dx && Math.sign(dx) !== Math.sign(last.dx)) turns.push(now);
    turns = turns.filter((t) => now - t < 460);
    if (!big && turns.length >= 5) {
      animate(3.6);
      big = true;
    }
    if (big) {
      clearTimeout(rest);
      rest = window.setTimeout(() => {
        animate(1, () => (big = false));
        turns = [];
      }, 260);
    }
    last = { x: e.clientX, y: e.clientY, t: now, dx: Math.abs(dx) > 2 ? dx : last.dx };
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  return () => {
    off();
    clearInterval(grow);
    clearTimeout(rest);
    window.removeEventListener('pointermove', onMove);
  };
}
