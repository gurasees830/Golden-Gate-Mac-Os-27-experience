import { create } from 'zustand';
import type { Bounds, WindowState } from '../types';
import { Spring, animate, clamp, rubberBand, springs, type SpringConfig } from '../lib/spring';
import { exposeLayout, type ExposeSlot } from '../lib/expose';
import { deskSize } from '../lib/screen';
import { MENUBAR_H, STAGE_STRIP_W, useWindows, type Space } from '../stores/windows';
import { useSettings } from '../stores/settings';
import { useSystem } from '../stores/system';

/**
 * The stage moves real windows. Mission Control, App Exposé, Show Desktop, Stage Manager, Space
 * swipes and the zoom/tile/full-screen glides all work the same way: they give each window a target
 * position and size, and springs carry the live window there. Only `translate` and `scale` change,
 * so windows never re-lay-out while they fly, and any move can be redirected half-way.
 */
export const SPACE_GAP = 44;

interface Motion {
  id: string;
  el: HTMLElement;
  x: Spring;
  y: Spring;
  sx: Spring;
  sy: Spring;
  o: Spring;
  tilt: Spring;
  /** The stage wrote inline opacity/transform and must clear them again. */
  ownsOpacity: boolean;
  ownsTransform: boolean;
}

interface Target {
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
  tilt: number;
}
const REST: Target = { x: 0, y: 0, sx: 1, sy: 1, o: 1, tilt: 0 };

export interface StripGroup {
  appId: string;
  winIds: string[];
  rect: { x: number; y: number; w: number; h: number };
}

/** What the overlays (Mission Control, Stage Manager strip) need to know to draw and hit-test. */
export const useStage = create<{ slots: ExposeSlot[]; strip: StripGroup[]; swiping: boolean; settled: boolean }>(() => ({ slots: [], strip: [], swiping: false, settled: true }));

const motions = new Map<string, Motion>();
const spacePos = new Spring(0, springs.space, 0.0006);
let desk: HTMLElement | null = null;
let ghostHost: HTMLElement | null = null;
let ghost: HTMLElement | null = null;
/** While a window grows into full screen, the desktop it came from stays visible behind it. */
let holdSpace: string | null = null;
let swiping = false;
const dragged = new Map<string, Target>();

const calm = () => {
  const s = useSettings.getState();
  return s.accessibility.reduceMotion || s.battery.lowPower;
};

const indexOf = (spaces: Space[], id: string) => spaces.findIndex((x) => x.id === id);

export type StageMode = 'normal' | 'mission' | 'app' | 'desktop' | 'stage';
export function stageMode(): StageMode {
  const sys = useSystem.getState();
  if (sys.mission) return sys.mission === 'all' ? 'mission' : 'app';
  if (sys.showDesktop) return 'desktop';
  return useSettings.getState().desktop.stageManager && deskSize().w >= 900 ? 'stage' : 'normal';
}

export const MISSION_BAR = { closed: 46, open: 158 };

function missionArea() {
  const d = deskSize();
  const s = useSettings.getState();
  const bar = useSystem.getState().missionBar ? MISSION_BAR.open : MISSION_BAR.closed;
  const dockH = s.dock.autohide ? 20 : s.dock.size + 34;
  const side = s.dock.position === 'bottom' ? 0 : dockH;
  return {
    x: 48 + (s.dock.position === 'left' ? side : 0),
    y: bar + 34,
    w: d.w - 96 - side,
    h: d.h - bar - 34 - (s.dock.position === 'bottom' ? dockH + 26 : 48),
  };
}

function targets(): { map: Map<string, Target>; slots: ExposeSlot[]; strip: StripGroup[] } {
  const { windows, space, activeApp } = useWindows.getState();
  const mode = stageMode();
  const d = deskSize();
  const map = new Map<string, Target>();
  const here = windows.filter((w) => !w.minimized && !w.hidden && w.space === space);
  let slots: ExposeSlot[] = [];
  let strip: StripGroup[] = [];

  const place = (w: WindowState, r: { x: number; y: number; w: number; h: number }, extra: Partial<Target> = {}) => {
    const b = w.bounds;
    map.set(w.id, { ...REST, x: r.x + r.w / 2 - (b.x + b.w / 2), y: r.y + r.h / 2 - (b.y + b.h / 2), sx: r.w / b.w, sy: r.h / b.h, ...extra });
  };

  if (mode === 'mission' || mode === 'app') {
    const list = mode === 'app' ? here.filter((w) => w.appId === activeApp) : here;
    slots = exposeLayout(
      list.map((w) => ({ id: w.id, ...w.bounds })),
      missionArea(),
    );
    for (const s of slots) place(windows.find((w) => w.id === s.id)!, s);
    if (mode === 'app') for (const w of here) if (w.appId !== activeApp) map.set(w.id, { ...REST, sx: 0.94, sy: 0.94, o: 0 });
  } else if (mode === 'desktop') {
    // every window leaves by the nearest side, with a sliver still showing
    for (const w of here) {
      const b = w.bounds;
      const cx = b.x + b.w / 2 - d.w / 2;
      const cy = b.y + b.h / 2 - d.h / 2;
      const dir = cx === 0 ? (w.z % 2 ? 1 : -1) : Math.sign(cx);
      const x = dir < 0 ? -(b.x + b.w) + 12 : d.w - b.x - 12;
      map.set(w.id, { ...REST, x, y: clamp(cy * 0.35, -120, 120) });
    }
  } else if (mode === 'stage') {
    const full = here.some((w) => w.fullscreen);
    const current = here.some((w) => w.appId === activeApp) ? activeApp : null;
    const groups = new Map<string, WindowState[]>();
    for (const w of [...here].sort((a, b) => b.z - a.z)) if (!full && w.appId !== current) groups.set(w.appId, [...(groups.get(w.appId) ?? []), w]);
    const room = d.h - MENUBAR_H - 120;
    const max = Math.max(2, Math.min(6, Math.floor(room / 118)));
    const shown = [...groups.entries()].slice(0, max);
    const slotH = 104;
    const gap = Math.min(26, (room - shown.length * slotH) / Math.max(1, shown.length));
    const top = MENUBAR_H + 46 + Math.max(0, (room - shown.length * (slotH + gap)) / 2);
    const right = useSettings.getState().dock.position === 'left';
    shown.forEach(([appId, wins], i) => {
      const y = top + i * (slotH + gap);
      const slot = { x: right ? d.w - STAGE_STRIP_W + 12 : 22, y, w: 136, h: slotH };
      strip.push({ appId, winIds: wins.map((w) => w.id), rect: slot });
      wins.forEach((w, k) => {
        const s = Math.min(slot.w / w.bounds.w, slot.h / w.bounds.h);
        const r = { w: w.bounds.w * s, h: w.bounds.h * s };
        const depth = Math.min(k, 2);
        place(w, { x: slot.x + (slot.w - r.w) / 2 + depth * 7, y: slot.y + (slot.h - r.h) / 2 - depth * 6, ...r }, { tilt: right ? -26 : 26, o: k > 2 ? 0 : 1 });
      });
    });
    for (const [, wins] of [...groups.entries()].slice(max)) for (const w of wins) place(w, { x: -160, y: d.h / 2 - 40, w: w.bounds.w * 0.1, h: w.bounds.h * 0.1 }, { o: 0, tilt: 26 });
  }
  for (const [id, t] of dragged) map.set(id, t);
  return { map, slots, strip };
}

/** Recompute where everything belongs and set it moving. */
export function relayout(config?: SpringConfig) {
  const { map, slots, strip } = targets();
  const mode = stageMode();
  const cfg = config ?? (mode === 'normal' ? springs.window : springs.mission);
  const still = calm();
  for (const m of motions.values()) {
    const t = map.get(m.id) ?? REST;
    const c = dragged.has(m.id) ? springs.snappy : cfg;
    for (const k of ['x', 'y', 'sx', 'sy', 'o', 'tilt'] as const) {
      if (still) m[k].jump(t[k]);
      else m[k].to(t[k], c);
    }
  }
  const cur = useStage.getState();
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(cur.slots, slots) || !same(cur.strip, strip)) useStage.setState({ slots, strip });
  kick();
}

function kick() {
  if (useStage.getState().settled) useStage.setState({ settled: false });
  animate(tick);
}

function tick(dt: number) {
  let moving = swiping;
  if (!swiping && spacePos.step(dt)) moving = true;
  for (const m of motions.values()) for (const k of ['x', 'y', 'sx', 'sy', 'o', 'tilt'] as const) if (m[k].step(dt)) moving = true;
  if (!moving) holdSpace = null;
  render(moving);
  if (!moving) {
    useStage.setState({ settled: true });
    return false;
  }
}

const atRest = (m: Motion) => m.x.settled && m.y.settled && m.sx.settled && m.sy.settled && m.x.value === 0 && m.y.value === 0 && m.sx.value === 1 && m.sy.value === 1 && m.tilt.settled && m.tilt.value === 0;

function render(moving: boolean) {
  const { windows, spaces, space } = useWindows.getState();
  const d = deskSize();
  const page = d.w + SPACE_GAP;
  const pos = spacePos.value;
  const sliding = Math.abs(pos - Math.round(pos)) > 0.0005 || !spacePos.settled || swiping;
  const byId = new Map(windows.map((w) => [w.id, w]));

  for (const m of motions.values()) {
    const w = byId.get(m.id);
    const st = m.el.style;
    // a window that is closing has left the store but is still fading out: leave it where it is
    const idx = w ? indexOf(spaces, w.space) : Math.round(pos);
    const held = w && holdSpace && w.space === holdSpace;
    const off = held ? 0 : (idx - pos) * page;
    const away = !held && Math.abs(off) >= page - 1 && (sliding || w?.space !== space);
    if (away) {
      if (!m.el.dataset.off) m.el.dataset.off = '1';
      continue;
    }
    if (m.el.dataset.off) delete m.el.dataset.off;
    const rest = atRest(m) && Math.abs(off) < 0.5;
    if (rest) {
      if (st.translate) st.translate = '';
      if (st.scale) st.scale = '';
      if (m.el.dataset.moving) delete m.el.dataset.moving;
    } else {
      st.translate = `${(m.x.value + off).toFixed(2)}px ${m.y.value.toFixed(2)}px`;
      st.scale = `${m.sx.value.toFixed(4)} ${m.sy.value.toFixed(4)}`;
      if (!m.el.dataset.moving) m.el.dataset.moving = '1';
    }
    if (m.o.value !== 1 || !m.o.settled) {
      st.opacity = clamp(m.o.value, 0, 1).toFixed(3);
      m.ownsOpacity = true;
    } else if (m.ownsOpacity) {
      st.opacity = '';
      m.ownsOpacity = false;
    }
    if (m.tilt.value !== 0 || !m.tilt.settled) {
      st.transform = `perspective(900px) rotateY(${m.tilt.value.toFixed(2)}deg)`;
      m.ownsTransform = true;
    } else if (m.ownsTransform) {
      st.transform = '';
      m.ownsTransform = false;
    }
  }

  // The desktop (wallpaper, icons, widgets) slides too. Every desktop looks the same, so one copy
  // stands in for the neighbour while a swipe is under way.
  if (desk) {
    const last = spaces.length - 1;
    const lo = clamp(Math.floor(pos + 0.0005), 0, last);
    const hi = Math.min(last, lo + 1);
    const show = (el: HTMLElement | null, i: number, on: boolean) => {
      if (!el) return;
      const visible = on && (spaces[i]?.kind === 'desktop' || ((holdSpace || useSystem.getState().mission) && spaces[i]?.kind === 'fullscreen'));
      el.style.visibility = visible ? '' : 'hidden';
      el.style.translate = visible && sliding ? `${((i - pos) * page).toFixed(2)}px 0` : '';
    };
    const both = sliding && hi !== lo;
    show(desk, lo, true);
    if (both && spaces[hi].kind === 'desktop') {
      if (!ghost && ghostHost) {
        ghost = desk.cloneNode(true) as HTMLElement;
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.pointerEvents = 'none';
        ghostHost.append(ghost);
      }
      show(ghost, hi, true);
    } else if (ghost && (!moving || !both)) {
      ghost.remove();
      ghost = null;
    }
  }
}

// ---------------------------------------------------------------- registration
export function registerWindow(id: string, el: HTMLElement) {
  const m: Motion = {
    id, el, x: new Spring(0, springs.window), y: new Spring(0, springs.window), sx: new Spring(1, springs.window, 0.0006), sy: new Spring(1, springs.window, 0.0006), o: new Spring(1, springs.window, 0.004), tilt: new Spring(0, springs.window, 0.05),
    ownsOpacity: false, ownsTransform: false,
  };
  motions.set(id, m);
  const { windows, space } = useWindows.getState();
  const w = windows.find((x) => x.id === id);
  if (w && w.space !== space) el.dataset.off = '1';
  return () => {
    if (motions.get(id) === m) motions.delete(id);
  };
}
export const windowEl = (id: string) => motions.get(id)?.el;

export function registerDesk(el: HTMLElement | null) {
  desk = el;
}
export function registerGhostHost(el: HTMLElement | null) {
  ghostHost = el;
  ghost = null;
}

/** Carry a window from its old frame to its new one after its bounds changed in a single step. */
export function glide(id: string, from: Bounds, to: Bounds, config: SpringConfig = springs.window) {
  const m = motions.get(id);
  if (!m || calm()) return;
  // start from wherever the window is on screen right now, so an interrupted glide stays continuous
  const fw = from.w * m.sx.value;
  const fh = from.h * m.sy.value;
  const cx = from.x + from.w / 2 + m.x.value;
  const cy = from.y + from.h / 2 + m.y.value;
  m.x.jump(cx - (to.x + to.w / 2), 0);
  m.y.jump(cy - (to.y + to.h / 2), 0);
  m.sx.jump(fw / to.w, 1);
  m.sy.jump(fh / to.h, 1);
  for (const k of ['x', 'y', 'sx', 'sy'] as const) m[k].config = config;
  render(true);
  relayout(config);
}

/** Mission Control: hold a window under the pointer while it is dragged. */
export function dragWindowTo(id: string, center: { x: number; y: number }, scale: number) {
  const w = useWindows.getState().windows.find((x) => x.id === id);
  if (!w) return;
  const b = w.bounds;
  dragged.set(id, { ...REST, x: center.x - (b.x + b.w / 2), y: center.y - (b.y + b.h / 2), sx: scale, sy: scale });
  relayout();
}
export function releaseWindow(id: string) {
  dragged.delete(id);
  relayout();
}

// ---------------------------------------------------------------- Space swipes
export function swipeSpaces(dx: number) {
  if (useSystem.getState().mission || calm()) return;
  const { spaces } = useWindows.getState();
  const page = deskSize().w + SPACE_GAP;
  swiping = true;
  if (!useStage.getState().swiping) useStage.setState({ swiping: true });
  let next = spacePos.value + dx / page;
  const last = spaces.length - 1;
  if (next < 0) next = rubberBand(next, 0.35);
  else if (next > last) next = last + rubberBand(next - last, 0.35);
  spacePos.jump(next);
  kick();
}
export function endSwipe(velocity: number) {
  if (!swiping) return;
  swiping = false;
  useStage.setState({ swiping: false });
  const { spaces, space, setSpace } = useWindows.getState();
  const page = deskSize().w + SPACE_GAP;
  const from = indexOf(spaces, space);
  spacePos.velocity = velocity / page;
  // a flick counts as much as distance
  const aim = spacePos.value + spacePos.velocity * 0.22;
  const to = clamp(Math.round(aim), Math.max(0, from - 1), Math.min(spaces.length - 1, from + 1));
  spacePos.to(to);
  if (to !== from) setSpace(spaces[to].id);
  kick();
}

// ---------------------------------------------------------------- wiring
export function installStage(): () => void {
  spacePos.jump(indexOf(useWindows.getState().spaces, useWindows.getState().space));
  const offWin = useWindows.subscribe((s, p) => {
    if (s.windows === p.windows && s.space === p.space && s.spaces === p.spaces && s.activeApp === p.activeApp) return;
    if (s.spaces !== p.spaces) {
      // keep looking at the same Space when others are added or removed before it
      const a = indexOf(p.spaces, p.space);
      const b = indexOf(s.spaces, p.space);
      if (b >= 0 && b !== a) spacePos.jump(spacePos.value + (b - a), spacePos.target + (b - a));
    }
    if (s.space !== p.space || s.spaces !== p.spaces) {
      const to = indexOf(s.spaces, s.space);
      if (s.spaceMove === 'zoom' && s.space !== p.space) {
        const entering = s.spaces.find((x) => x.id === s.space)?.kind === 'fullscreen';
        holdSpace = entering ? p.space : null;
        spacePos.jump(to);
      } else if (calm()) spacePos.jump(to);
      else if (!swiping) spacePos.to(to, springs.space);
    }
    // plain moves and resizes (a drag in progress) don't need the stage
    const structural =
      s.space !== p.space || s.spaces !== p.spaces || s.activeApp !== p.activeApp || s.windows.length !== p.windows.length || stageMode() !== 'normal' ||
      s.windows.some((w, i) => p.windows[i]?.id !== w.id || p.windows[i].minimized !== w.minimized || p.windows[i].hidden !== w.hidden || p.windows[i].space !== w.space);
    if (structural) relayout();
  });
  const offSys = useSystem.subscribe((s, p) => {
    if (s.mission !== p.mission || s.showDesktop !== p.showDesktop || s.missionBar !== p.missionBar) relayout(s.mission || p.mission ? springs.mission : springs.smooth);
  });
  const offSet = useSettings.subscribe((s, p) => {
    if (s.desktop.stageManager !== p.desktop.stageManager || s.dock !== p.dock) relayout(springs.mission);
  });
  const onResize = () => relayout();
  window.addEventListener('resize', onResize);
  relayout();
  return () => {
    offWin();
    offSys();
    offSet();
    window.removeEventListener('resize', onResize);
  };
}
