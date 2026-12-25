import { useLiquid } from '../lib/liquid';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useApps, isInstalled, hasUpdate } from '../stores/apps';
import { useWindows } from '../stores/windows';
import { useSettings } from '../stores/settings';
import { useSystem } from '../stores/system';
import { useNotifications } from '../stores/notifications';
import { useFs, trashItems, DOWNLOADS, TRASH } from '../stores/fs';
import { getApp, appName, allApps } from '../lib/appRegistry';
import { AppIcon } from '../icons/AppIcon';
import { deskSize, dockEls, pt, uiScale } from '../lib/screen';
import { Spring, animate, springs } from '../lib/spring';
import { getThumb, onThumbs } from '../lib/capture';
import { playUi } from '../lib/sound';
import { emptyTrash, openApp, openFile, openSettings } from './actions';
import type { MenuItem, WindowState } from '../types';
import { dndState, dropAt } from '../lib/dnd';
import { rememberTile, useDockTiles } from './dockTiles';
import { DockStack } from './DockStack';
import { poof } from './poof';
import { keepFocus } from './keyboardFocus';

type DockEntry = { kind: 'app'; id: string; pinned: boolean } | { kind: 'sep'; id: string } | { kind: 'min'; id: string; win: WindowState } | { kind: 'downloads'; id: string } | { kind: 'trash'; id: string };

function useDockEntries(): DockEntry[] {
  const dock = useApps((s) => s.dock);
  const installed = useApps((s) => s.installed);
  const removed = useApps((s) => s.removed);
  // only re-render when the set of apps with windows, or minimised windows, changes — not on every move or focus
  const windowApps = useWindows(useShallow((s) => [...new Set(s.windows.map((w) => w.appId))]));
  const minimised = useWindows(useShallow((s) => s.windows.filter((w) => w.minimized)));
  const recent = useWindows((s) => s.recentApps);
  const minToApp = useSettings((s) => s.dock.minimizeToApp);
  const showRecents = useSettings((s) => s.dock.showRecents);
  void installed;
  void removed;
  const pinned = dock.filter((id) => getApp(id) && isInstalled(id));
  const runningIds = useWindows((s) => s.running);
  const running = [...new Set([...runningIds, ...windowApps])].filter((id) => !pinned.includes(id) && !getApp(id)?.hidden);
  const recents = showRecents ? recent.filter((id) => !pinned.includes(id) && !running.includes(id) && getApp(id) && !getApp(id)!.hidden && isInstalled(id)).slice(0, 3) : [];
  const out: DockEntry[] = pinned.map((id) => ({ kind: 'app' as const, id, pinned: true }));
  const extra = [...running, ...recents];
  if (extra.length) {
    out.push({ kind: 'sep', id: 'sep1' });
    extra.forEach((id) => out.push({ kind: 'app', id, pinned: false }));
  }
  out.push({ kind: 'sep', id: 'sep2' });
  if (!minToApp) minimised.forEach((w) => out.push({ kind: 'min', id: `min:${w.id}`, win: w }));
  out.push({ kind: 'downloads', id: 'downloads' });
  out.push({ kind: 'trash', id: 'trash' });
  return out.map(stable);
}

const entryCache = new Map<string, DockEntry>();
function stable(e: DockEntry): DockEntry {
  const prev = entryCache.get(e.id);
  const same = prev && prev.kind === e.kind && (e.kind !== 'app' || (prev as typeof e).pinned === e.pinned) && (e.kind !== 'min' || (prev as typeof e).win === e.win);
  if (same) return prev;
  entryCache.set(e.id, e);
  return e;
}

function countUpdates() {
  return allApps().filter((a) => hasUpdate(a.id)).length;
}

function contextFor(entry: DockEntry, running: boolean): MenuItem[] {
  const apps = useApps.getState();
  const ws = useWindows.getState();
  if (entry.kind === 'trash')
    return [
      { label: 'Open', action: () => openApp('finder', { folderId: TRASH }, { forceNew: true }) },
      { separator: true },
      { label: 'Empty Trash', disabled: !trashItems(useFs.getState().nodes).length, action: () => void emptyTrash() },
    ];
  if (entry.kind === 'downloads') {
    const items = Object.values(useFs.getState().nodes)
      .filter((n) => n.parentId === DOWNLOADS && !n.trashed)
      .sort((a, b) => b.modifiedAt - a.modifiedAt)
      .slice(0, 8);
    return [
      ...(items.length ? items.map((n) => ({ label: n.name, action: () => openFile(n.id) })) : [{ label: 'No downloads', disabled: true }]),
      { separator: true },
      { label: 'Open in Finder', action: () => openApp('finder', { folderId: DOWNLOADS }, { forceNew: true }) },
    ];
  }
  if (entry.kind === 'min') return [{ label: 'Restore', action: () => ws.restore(entry.win.id) }, { label: 'Close', action: () => void ws.close(entry.win.id) }];
  if (entry.kind !== 'app') return [];
  const id = entry.id;
  const def = getApp(id)!;
  const wins = ws.windows.filter((w) => w.appId === id);
  const inDock = apps.dock.includes(id);
  const login = useSettings.getState().loginItems.includes(id);
  return [
    ...wins.map((w) => ({ label: w.title || def.name, checked: !w.minimized, action: () => ws.restore(w.id) })),
    ...(wins.length ? [{ separator: true } as MenuItem] : []),
    ...(!def.window.singleton ? [{ label: 'New Window', action: () => openApp(id, undefined, { forceNew: true }) } as MenuItem] : []),
    {
      label: 'Options',
      submenu: [
        { label: 'Keep in Dock', checked: inDock, disabled: id === 'finder', action: () => (inDock ? apps.removeFromDock(id) : apps.addToDock(id)) },
        {
          label: 'Open at Login',
          checked: login,
          action: () => {
            const s = useSettings.getState();
            s.set({ loginItems: login ? s.loginItems.filter((x) => x !== id) : [...s.loginItems, id] });
          },
        },
        { separator: true },
        { label: 'Show in Finder', action: () => openApp('finder', { folderId: 'applications', select: id }, { forceNew: true }) },
        { label: 'Notification Settings…', action: () => openSettings('notifications') },
      ],
    },
    { separator: true },
    ...(running && id !== 'finder'
      ? [
          { label: 'Hide', action: () => ws.hideApp(id) } as MenuItem,
          { label: 'Quit', action: () => void ws.quitApp(id) } as MenuItem,
          { label: 'Force Quit', danger: true, action: () => void ws.quitApp(id, true) } as MenuItem,
        ]
      : [{ label: 'Open', action: () => openApp(id) } as MenuItem]),
    ...(!running && inDock && id !== 'finder' ? [{ label: 'Remove from Dock', action: () => apps.removeFromDock(id) } as MenuItem] : []),
  ];
}


/** The live picture of a minimised window, with its app's icon in the corner. */
function MinTile({ win }: { win: WindowState }) {
  const ref = useRef<HTMLDivElement>(null);
  const landed = useDockTiles((s) => s.landed[win.id] !== false);
  const [, bump] = useState(0);
  useEffect(() => onThumbs(() => bump((n) => n + 1)), []);
  const thumb = getThumb(win.id);
  useLayoutEffect(() => {
    if (!thumb || !ref.current) return;
    thumb.className = 'dock-thumb';
    ref.current.replaceChildren(thumb);
  }, [thumb]);
  return (
    <div className="dock-min" style={{ opacity: landed ? 1 : 0 }}>
      {thumb ? (
        <div ref={ref} className="dock-thumb-box" style={{ aspectRatio: `${thumb.width} / ${thumb.height}`, [thumb.width >= thumb.height ? 'width' : 'height']: '86%' }} />
      ) : (
        <div className="dock-thumb-box dock-thumb-plain" style={{ width: '86%', aspectRatio: `${win.bounds.w} / ${win.bounds.h}` }}>
          <i />
        </div>
      )}
      <span className="dock-min-badge">
        <AppIcon id={win.appId} size={100} />
      </span>
    </div>
  );
}

interface Slot {
  key: string;
  sep: boolean;
  /** 0…1: how much of its space the item takes, so slots open and close instead of popping. */
  open: Spring;
  /** Leftover distance after the order changed, springing to zero. */
  shift: Spring;
  size: number;
  at: number;
  leaving: boolean;
}

const GAP = 5;
const PAD = 7;
const SEP = 11;
const REMOVE_DISTANCE = 84;

export function Dock({ hidden: forceHidden }: { hidden?: boolean }) {
  const entries = useDockEntries();
  const ds = useSettings((s) => s.dock);
  const still = useSettings((s) => s.accessibility.reduceMotion);
  const running = useWindows((s) => s.running);
  const windowApps = useWindows(useShallow((s) => [...new Set(s.windows.map((w) => w.appId))]));
  const badges = useNotifications((s) => s.badges);
  const perApp = useSettings((s) => s.notifications.perApp);
  const trashFull = useFs((s) => trashItems(s.nodes).length > 0);
  const bounceAt = useSystem((s) => s.dockBounce);
  const contextOpen = useSystem((s) => !!s.contextMenu);
  const fileDrag = useSystem((s) => s.dragOverDock);
  const mission = useSystem((s) => s.mission);
  useApps((s) => s.versions);

  const vertical = ds.position !== 'bottom';
  const [, resized] = useState(0);
  useEffect(() => {
    const on = () => resized((n) => n + 1);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  // the Dock never runs off the screen: its icons shrink to fit, below the menu bar when it stands at the side
  const desk = deskSize();
  const room = (vertical ? desk.h - 76 : desk.w - 24) - PAD * 2;
  const seps = entries.filter((e) => e.kind === 'sep').length;
  const fits = (room - seps * SEP - GAP * (entries.length - 1)) / Math.max(1, entries.length - seps);
  const base = Math.max(18, Math.min(ds.size, Math.floor(fits)));
  const max = ds.magnification ? Math.max(base, ds.magnifySize) : base;
  const [revealed, setRevealed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [stack, setStack] = useState(false);
  const [drag, setDrag] = useState<{ id: string; order: string[]; out: boolean } | null>(null);
  const [leaving, setLeaving] = useState<DockEntry[]>([]);

  // Items on their way out stay on screen until their slot has closed.
  const previous = useRef<DockEntry[]>(entries);
  const list = useMemo(() => {
    let live = entries;
    if (drag) {
      const byId = new Map(entries.map((e) => [e.id, e]));
      const pinned = drag.order.map((id) => byId.get(id)).filter(Boolean) as DockEntry[];
      live = [...pinned, ...entries.filter((e) => !(e.kind === 'app' && drag.order.includes(e.id)))];
    }
    const out = [...live];
    for (const l of leaving) {
      if (live.some((e) => e.id === l.id)) continue;
      const was = previous.current.findIndex((e) => e.id === l.id);
      out.splice(Math.min(out.length, Math.max(0, was)), 0, l);
    }
    return out;
  }, [entries, leaving, drag]);

  const slots = useRef(new Map<string, Slot>());
  const els = useRef(new Map<string, HTMLElement>());
  const order = useRef<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  useLiquid(glass, { edge: 14, bend: 20 });
  const tip = useRef<HTMLDivElement>(null);
  const tipText = useRef(''); // the last label stays while the tip fades away
  const [pressed, setPressed] = useState<string | null>(null); // no label over an icon that is jumping
  const mag = useRef(new Spring(0, springs.snappy, 0.003));
  const mouse = useRef(-1e6);
  const mounted = useRef(false);
  const cfg = useRef({ base, max, vertical, position: ds.position, hover });
  cfg.current = { base, max, vertical, position: ds.position, hover };

  /** One pass of the Dock's geometry: sizes from the pointer, then positions, then transforms. */
  const layout = useCallback(() => {
    const { base: B, max: M, vertical: v, position, hover: hot } = cfg.current;
    const d = deskSize();
    const length = v ? d.h : d.w;
    const m = mag.current.value;
    const mx = mouse.current;
    const items = order.current.map((k) => slots.current.get(k)!).filter(Boolean);
    // resting positions
    let total = 0;
    const rest = items.map((s) => {
      const w = (s.sep ? SEP : B) * s.open.value;
      const start = total;
      total += w + GAP * s.open.value;
      return { start, w };
    });
    total -= GAP;
    const left0 = (length - total) / 2;
    // magnified sizes: a smooth bump centred on the pointer
    const reach = B * 2.9;
    let grown = 0;
    items.forEach((s, i) => {
      const c = left0 + rest[i].start + rest[i].w / 2;
      const dist = Math.abs(mx - c);
      const f = s.sep || dist >= reach ? 0 : Math.cos((dist / reach) * (Math.PI / 2)) ** 2;
      s.size = s.sep ? SEP : B + (M - B) * f * m;
      s.at = grown;
      grown += (s.size + GAP) * s.open.value;
    });
    grown -= GAP;
    // keep the point under the pointer where it is, so the Dock swells around the cursor
    let left = (length - grown) / 2;
    if (m > 0.001 && items.length) {
      const rel = Math.max(0, Math.min(total, mx - left0));
      let i = rest.findIndex((r) => rel <= r.start + r.w + GAP);
      if (i < 0) i = items.length - 1;
      const span = Math.max(1, rest[i].w + GAP * items[i].open.value);
      const frac = Math.min(1, Math.max(0, (rel - rest[i].start) / span));
      const mapped = items[i].at + frac * (items[i].size + GAP) * items[i].open.value;
      left = left0 + rel - mapped;
    }
    items.forEach((s) => {
      const el = els.current.get(s.key);
      if (!el) return;
      const at = left + s.at + s.shift.value;
      el.style.transform = v ? `translate3d(0,${at.toFixed(2)}px,0)` : `translate3d(${at.toFixed(2)}px,0,0)`;
      const icon = el.firstElementChild as HTMLElement;
      const k = (s.sep ? 1 : s.size / M) * (0.4 + 0.6 * s.open.value);
      icon.style.transform = `scale(${k.toFixed(4)})`;
      el.style.opacity = s.open.value < 1 ? String(Math.max(0, s.open.value * 1.6 - 0.6)) : '';
      const dot = el.children[1] as HTMLElement | undefined;
      if (dot) dot.style.transform = v ? `translateY(${(s.size / 2 - 2).toFixed(1)}px)` : `translateX(${(s.size / 2 - 2).toFixed(1)}px)`;
      if (tip.current && s.key === hot) {
        const mid = at + s.size / 2;
        const off = PAD + 6 + s.size + 12;
        tip.current.style.transform = v ? `translate(${position === 'left' ? off : -off}px, ${mid}px) translateY(-50%)` : `translate(${mid}px, ${-off}px) translateX(-50%)`;
      }
    });
    if (glass.current) {
      const g = glass.current.style;
      const at = `${(left - PAD).toFixed(2)}px`;
      const len = `${(grown + PAD * 2).toFixed(2)}px`;
      if (v) Object.assign(g, { top: at, height: len, left: '', width: `${B + PAD * 2}px` });
      else Object.assign(g, { left: at, width: len, top: '', height: `${B + PAD * 2}px` });
    }
  }, []);

  const tick = useCallback(
    (dt: number) => {
      let moving = mag.current.step(dt);
      let closed = false;
      for (const s of slots.current.values()) {
        if (s.open.step(dt)) moving = true;
        else if (s.leaving && s.open.value === 0) closed = true;
        if (s.shift.step(dt)) moving = true;
      }
      layout();
      if (closed) {
        for (const [k, s] of slots.current) if (s.leaving && s.open.value === 0) slots.current.delete(k);
        setLeaving((l) => l.filter((e) => slots.current.has(e.id)));
      }
      return moving;
    },
    [layout],
  );
  const wake = useCallback(() => void animate(tick), [tick]);

  // Match the slots to what React just rendered: open new ones, close removed ones, glide the rest.
  useLayoutEffect(() => {
    const live = new Set(entries.map((e) => e.id));
    const gone = previous.current.filter((e) => !live.has(e.id) && slots.current.has(e.id) && !leaving.some((l) => l.id === e.id));
    const restAt = (keys: string[]) => {
      const at = new Map<string, number>();
      let x = 0;
      for (const k of keys) {
        at.set(k, x);
        const s = slots.current.get(k);
        x += ((s?.sep ? SEP : base) + GAP) * (s ? s.open.target : 1);
      }
      return { at, total: x };
    };
    const before = restAt(order.current);
    for (const e of list) {
      let s = slots.current.get(e.id);
      if (!s) {
        s = { key: e.id, sep: e.kind === 'sep', open: new Spring(mounted.current && !still ? 0 : 1, springs.window, 0.004), shift: new Spring(0, springs.window), size: base, at: 0, leaving: false };
        slots.current.set(e.id, s);
      }
      if (live.has(e.id)) {
        s.leaving = false;
        s.open.to(drag?.out && drag.id === e.id ? 0 : 1);
        if (still) s.open.jump(s.open.target);
      }
    }
    for (const e of gone) {
      if (e.kind === 'min') rememberTile(e.win.id);
      const s = slots.current.get(e.id)!;
      s.leaving = true;
      s.open.to(0);
      if (still) s.open.jump(0);
    }
    if (gone.length) setLeaving((l) => [...l, ...gone]);
    order.current = list.map((e) => e.id);
    const after = restAt(order.current);
    if (mounted.current && !still)
      for (const k of order.current) {
        const a = before.at.get(k);
        const b = after.at.get(k);
        const s = slots.current.get(k)!;
        // only a change of order moves an item by itself; growing and shrinking is handled by the slots
        if (a != null && b != null && drag && Math.abs(a - b) > 1) s.shift.jump(s.shift.value + (a - before.total / 2) - (b - after.total / 2), 0);
      }
    previous.current = entries;
    mounted.current = true;
    layout();
    wake();
  }, [list, entries, leaving, drag, base, still, layout, wake]);
  useLayoutEffect(() => {
    layout();
    wake();
  }, [base, max, ds.position, hover, layout, wake]);
  useEffect(() => {
    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [layout]);

  // launch bounce
  const seen = useRef<Record<string, number>>({});
  useEffect(() => {
    for (const [id, t] of Object.entries(bounceAt)) {
      if (seen.current[id] === t) continue;
      seen.current[id] = t;
      if (still || Date.now() - t > 1000) continue;
      const el = els.current.get(id)?.querySelector<HTMLElement>('.dock-jump');
      if (!el) continue;
      const h = 62; // percent of the icon
      const axis = ds.position === 'left' ? [1, 0] : ds.position === 'right' ? [-1, 0] : [0, -1];
      const to = (k: number) => `translate(${axis[0] * k}%, ${axis[1] * k}%)`;
      el.animate(
        [
          { transform: to(0), easing: 'cubic-bezier(.2,.65,.45,1)' },
          { transform: to(h), easing: 'cubic-bezier(.55,0,.8,.35)', offset: 0.25 },
          { transform: to(0), easing: 'cubic-bezier(.2,.65,.45,1)', offset: 0.5 },
          { transform: to(h * 0.62), easing: 'cubic-bezier(.55,0,.8,.35)', offset: 0.7 },
          { transform: to(0), easing: 'cubic-bezier(.2,.65,.45,1)', offset: 0.88 },
          { transform: to(h * 0.1), easing: 'cubic-bezier(.55,0,.8,.35)', offset: 0.94 },
          { transform: to(0) },
        ],
        { duration: 1250 },
      );
    }
  }, [bounceAt, still, ds.position]);

  // auto-hide: reveal when the pointer touches the screen edge
  useEffect(() => {
    if (!ds.autohide) return;
    const onMove = (e: PointerEvent) => {
      const p = pt(e);
      const d = deskSize();
      if (ds.position === 'bottom' ? p.y >= d.h - 4 : ds.position === 'left' ? p.x <= 3 : p.x >= d.w - 4) setRevealed(true);
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [ds.autohide, ds.position]);

  // Drag an icon to reorder it; pull it off the Dock to remove it.
  const floating = useRef<HTMLDivElement>(null);
  const startDrag = (e: React.PointerEvent, id: string) => {
    const start = pt(e);
    let on = false;
    let state: { id: string; order: string[]; out: boolean } | null = null;
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      if (!on && Math.hypot(p.x - start.x, p.y - start.y) < 6) return;
      const d = deskSize();
      const away = vertical ? (ds.position === 'left' ? p.x : d.w - p.x) - base - 20 : d.h - p.y - base - 20;
      const pinned = useApps.getState().dock.filter((x) => getApp(x) && isInstalled(x));
      const others = pinned.filter((x) => x !== id);
      // the Finder always comes first
      let index = others.length;
      const at = vertical ? p.y : p.x;
      const total = others.reduce((n) => n + base + GAP, 0);
      const tail = order.current.filter((k) => !pinned.includes(k)).reduce((n, k) => n + (slots.current.get(k)?.sep ? SEP : base) + GAP, 0);
      const left = ((vertical ? d.h : d.w) - (total + base + GAP + tail)) / 2;
      for (let i = 0; i < others.length; i++)
        if (at < left + (i + 0.5) * (base + GAP) + base / 2) {
          index = i;
          break;
        }
      const next = [...others];
      next.splice(id === 'finder' ? 0 : Math.max(1, index), 0, id);
      const out = away > REMOVE_DISTANCE && id !== 'finder';
      if (!on || !state || out !== state.out || next.join() !== state.order.join()) {
        state = { id, order: next, out };
        setDrag(state);
      }
      on = true;
      mag.current.to(0);
      setHover(null);
      if (floating.current) floating.current.style.transform = `translate(${p.x - base / 2}px, ${p.y - base / 2}px)`;
      else
        requestAnimationFrame(() => {
          if (floating.current) floating.current.style.transform = `translate(${p.x - base / 2}px, ${p.y - base / 2}px)`;
        });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!on || !state) return;
      const apps = useApps.getState();
      const p = pt(ev);
      if (state.out) {
        if (apps.dock.includes(id)) {
          apps.removeFromDock(id);
          poof(p.x, p.y);
          playUi('poof');
        }
      } else useApps.setState({ dock: state.order });
      setDrag(null);
      // swallow the click that follows a drag
      const stop = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, true), 60);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  /** Dragging the divider resizes the Dock, like on a Mac. */
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const p0 = pt(e);
    const s0 = base;
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      const by = vertical ? (ds.position === 'left' ? p.x - p0.x : p0.x - p.x) : p0.y - p.y;
      useSettings.getState().patch('dock', { size: Math.round(Math.max(32, Math.min(96, s0 + by))) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const click = (entry: DockEntry) => {
    if (entry.kind === 'downloads') return setStack((s) => !s);
    setStack(false);
    if (entry.kind === 'app') openApp(entry.id);
    else if (entry.kind === 'trash') openApp('finder', { folderId: TRASH }, { forceNew: true });
    else if (entry.kind === 'min') {
      rememberTile(entry.win.id);
      useWindows.getState().restore(entry.win.id);
    }
  };
  const context = (e: React.MouseEvent, entry: DockEntry, isRunning: boolean) => {
    e.preventDefault();
    if (entry.kind === 'sep') return useSystem.getState().openContextMenu({ clientX: pt(e).x, clientY: pt(e).y - 170 }, dockMenu());
    const r = els.current.get(entry.id)!.firstElementChild!.getBoundingClientRect();
    const s = uiScale();
    setStack(false);
    useSystem.getState().set({
      contextMenu: vertical
        ? { x: ds.position === 'left' ? r.right / s + 10 : r.left / s - 10, y: (r.top + r.height / 2) / s - 12, items: contextFor(entry, isRunning), anchor: ds.position === 'left' ? 'top-left' : 'top-right' }
        : { x: (r.left + r.width / 2) / s, y: r.top / s - 8, items: contextFor(entry, isRunning), anchor: 'bottom-center' },
      activeMenu: null,
    });
  };

  const label = (entry: DockEntry | undefined) => (!entry ? '' : entry.kind === 'app' ? appName(entry.id) : entry.kind === 'trash' ? 'Trash' : entry.kind === 'downloads' ? 'Downloads' : entry.kind === 'min' ? entry.win.title : '');

  const hidden = forceHidden || (ds.autohide && !revealed && !contextOpen && !drag && !fileDrag && !stack && !mission);
  const away = hidden ? base + 40 : 0;
  const hot = list.find((e) => e.id === hover);
  const showTip = !!hot && hot.kind !== 'sep' && hot.id !== pressed && !drag && !contextOpen && !stack;

  return (
    <>
      <div
        ref={root}
        onMouseDown={keepFocus}
        className={`dock dock-${ds.position}`}
        style={{ transform: ds.position === 'bottom' ? `translateY(${away}px)` : ds.position === 'left' ? `translateX(${-away}px)` : `translateX(${away}px)`, ['--dock-m' as string]: `${max}px`, ['--dock-b' as string]: `${base}px` }}
        onPointerMove={(e) => {
          if (drag) return;
          const p = pt(e);
          mouse.current = vertical ? p.y : p.x;
          mag.current.to(ds.magnification && !stack ? 1 : 0);
          wake();
        }}
        onPointerLeave={() => {
          mag.current.to(0);
          wake();
          setHover(null);
          setPressed(null);
          if (ds.autohide) setTimeout(() => setRevealed(false), 250);
        }}
        onDragOver={(e) => e.preventDefault()}
      >
        <div ref={glass} className="dock-glass lg lg-bar" style={{ borderRadius: Math.round(base * 0.36 + PAD) }} onContextMenu={(e) => { e.preventDefault(); useSystem.getState().openContextMenu({ clientX: pt(e).x, clientY: pt(e).y - 170 }, dockMenu()); }} />
        {list.map((entry) => {
          if (entry.kind === 'sep')
            return (
              <div key={entry.id} ref={(el) => void (el ? els.current.set(entry.id, el) : els.current.delete(entry.id))} className="dock-slot dock-sep" onPointerDown={startResize} onContextMenu={(e) => context(e, entry, false)}>
                <i />
              </div>
            );
          const isRunning = entry.kind === 'app' && (entry.id === 'finder' || running.includes(entry.id) || windowApps.includes(entry.id));
          const count = entry.kind !== 'app' ? 0 : entry.id === 'appstore' ? countUpdates() : perApp[entry.id]?.badge !== false ? badges[entry.id] ?? 0 : 0;
          const drop = entry.kind === 'trash' ? { 'data-drop-trash': '1' } : entry.kind === 'app' ? { 'data-drop-app': entry.id } : entry.kind === 'downloads' ? { 'data-drop-folder': DOWNLOADS } : {};
          return (
            <div key={entry.id} ref={(el) => void (el ? els.current.set(entry.id, el) : els.current.delete(entry.id))} className="dock-slot" style={{ visibility: drag?.id === entry.id ? 'hidden' : undefined }}>
              <div
                {...drop}
                ref={(el) => {
                  if (el) dockEls.set(entry.id, el);
                  else dockEls.delete(entry.id);
                }}
                className="dock-icon"
                role="button"
                aria-label={label(entry)}
                onPointerEnter={() => {
                  setHover(entry.id);
                  setPressed((p) => (p === entry.id ? p : null));
                }}
                onPointerDown={(e) => {
                  if (e.button === 0 && entry.kind === 'app') startDrag(e, entry.id);
                }}
                onWheel={(e) => {
                  // scrolling up on a running app shows all of its windows
                  if (entry.kind === 'app' && isRunning && e.deltaY < -20 && !useSystem.getState().mission && useWindows.getState().windows.some((w) => w.appId === entry.id && !w.minimized)) {
                    openApp(entry.id);
                    useSystem.getState().set({ mission: 'app' });
                  }
                }}
                onClick={() => {
                  setPressed(entry.id);
                  click(entry);
                }}
                onContextMenu={(e) => context(e, entry, isRunning)}
              >
                <div className="dock-jump">
                  {entry.kind === 'app' && <AppIcon id={entry.id} size={100} />}
                  {entry.kind === 'trash' && <AppIcon id={trashFull ? 'trash-full' : 'trash'} size={100} />}
                  {entry.kind === 'downloads' && <AppIcon id="downloads" size={100} />}
                  {entry.kind === 'min' && <MinTile win={entry.win} />}
                </div>
                {count > 0 && <span className="dock-badge">{count > 99 ? '99+' : count}</span>}
              </div>
              <span className="dock-dot" data-on={ds.showIndicators && isRunning} />
            </div>
          );
        })}
        <div ref={tip} className="dock-tip" data-on={showTip} aria-hidden="true">
          <span className="lg lg-tip">{(tipText.current = label(hot) || tipText.current)}</span>
        </div>
      </div>
      {stack && <DockStack onClose={() => setStack(false)} />}
      {drag && (
        <div ref={floating} className="dock-floating" style={{ width: base, height: base }}>
          <AppIcon id={drag.id} size={base} />
          {drag.out && useApps.getState().dock.includes(drag.id) && <span className="lg lg-tip">Remove</span>}
        </div>
      )}
    </>
  );
}

/** Right-click on the Dock itself. */
function dockMenu(): MenuItem[] {
  const s = useSettings.getState();
  const d = s.dock;
  return [
    { label: d.autohide ? 'Turn Hiding Off' : 'Turn Hiding On', action: () => s.patch('dock', { autohide: !d.autohide }) },
    { label: d.magnification ? 'Turn Magnification Off' : 'Turn Magnification On', action: () => s.patch('dock', { magnification: !d.magnification }) },
    { separator: true },
    { label: 'Position on Screen', submenu: (['left', 'bottom', 'right'] as const).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), checked: d.position === p, action: () => s.patch('dock', { position: p }) })) },
    { label: 'Minimize Using', submenu: (['genie', 'scale'] as const).map((p) => ({ label: p === 'genie' ? 'Genie Effect' : 'Scale Effect', checked: d.minimizeEffect === p, action: () => s.patch('dock', { minimizeEffect: p }) })) },
    { separator: true },
    { label: 'Dock Settings…', action: () => openSettings('desktop') },
  ];
}

export { dndState, dropAt };
