import { animate, rubberBand, Spring, springs } from './spring';
import { useSettings } from '../stores/settings';

/**
 * Elastic scrolling. With a trackpad, a list that has reached its end stretches a little and springs
 * back, the way it does on a Mac. Mouse wheels keep the plain stop, also as on a Mac.
 */
interface Pull {
  el: HTMLElement;
  total: number;
  spring: Spring;
  timer: number;
  running: boolean;
}
const pulls = new WeakMap<HTMLElement, Pull>();
const SKIP = '.xterm,.monaco-editor,iframe,[data-own-keys],[data-no-elastic]';

function scroller(from: HTMLElement | null): HTMLElement | null {
  for (let el = from; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const o = getComputedStyle(el).overflowY;
    if (o === 'auto' || o === 'scroll') return el;
  }
  return null;
}

function paint(p: Pull) {
  const y = p.spring.value;
  if (!y) {
    p.el.style.translate = '';
    p.el.style.clipPath = '';
    return;
  }
  p.el.style.translate = `0 ${-y}px`;
  // the content moves, the window it scrolls in does not
  p.el.style.clipPath = y > 0 ? `inset(${y}px 0 0 0)` : `inset(0 0 ${-y}px 0)`;
}

function run(p: Pull) {
  if (p.running) return;
  p.running = true;
  animate((dt) => {
    p.spring.step(dt);
    paint(p);
    if (p.spring.settled) {
      p.running = false;
      if (!p.spring.target) p.total = 0;
      return false;
    }
    return true;
  });
}

export function installElasticScroll() {
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
    const s = useSettings.getState();
    if (!s.pointer.elasticScroll || s.accessibility.reduceMotion) return;
    // mouse wheels report whole notches of 120, trackpads anything in between
    const notch = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;
    if (notch && Math.abs(notch) % 120 === 0) return;
    const target = e.target as HTMLElement;
    if (!(target instanceof Element) || target.closest(SKIP)) return;
    const el = scroller(target);
    if (!el || el.classList.contains('nc')) return;
    let p = pulls.get(el);
    const top = el.scrollTop <= 0 && e.deltaY < 0;
    const bottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && e.deltaY > 0;
    if (!p?.total && !top && !bottom) return;
    if (!p) pulls.set(el, (p = { el, total: 0, spring: new Spring(0, springs.smooth, 0.2), timer: 0, running: false }));
    const before = p.total;
    p.total += e.deltaY;
    // scrolling back the other way first takes up the slack
    if (before && Math.sign(before) !== Math.sign(p.total)) p.total = 0;
    const y = rubberBand(p.total, el.clientHeight, 0.34);
    p.spring.jump(y);
    paint(p);
    clearTimeout(p.timer);
    const q = p;
    p.timer = window.setTimeout(() => {
      q.spring.to(0, springs.smooth);
      run(q);
    }, 55);
  };
  window.addEventListener('wheel', onWheel, { passive: true });
  return () => window.removeEventListener('wheel', onWheel);
}
