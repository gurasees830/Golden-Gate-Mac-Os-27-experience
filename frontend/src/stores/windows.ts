import { create } from 'zustand';
import type { AppId, Bounds, WindowState } from '../types';
import { getApp } from '../lib/appRegistry';
import { useSettings } from './settings';
import { uid } from '../lib/persist';

export const MENUBAR_H = 30;

export type TileTarget = 'left' | 'right' | 'fill' | 'top' | 'bottom' | 'center' | 'tl' | 'tr' | 'bl' | 'br';
export const TILE_GAP = 6;

/** Frame for a half, quarter or full tile. */
export function tileFrame(mode: Exclude<TileTarget, 'center'>, a = workArea()): Bounds {
  const g = TILE_GAP;
  const halfW = a.w / 2 - g * 1.5;
  const halfH = a.h / 2 - g * 1.5;
  const left = mode === 'left' || mode === 'tl' || mode === 'bl';
  const right = mode === 'right' || mode === 'tr' || mode === 'br';
  const top = mode === 'top' || mode === 'tl' || mode === 'tr';
  const bottom = mode === 'bottom' || mode === 'bl' || mode === 'br';
  return {
    x: right ? a.x + a.w / 2 + g / 2 : a.x + g,
    y: bottom ? a.y + a.h / 2 + g / 2 : a.y + g,
    w: left || right ? halfW : a.w - g * 2,
    h: top || bottom ? halfH : a.h - g * 2,
  };
}

/** Width Stage Manager keeps free for its strip of recent apps. */
export const STAGE_STRIP_W = 176;

/** One desktop, or one full-screen app: the things you swipe between. */
export interface Space {
  id: string;
  kind: 'desktop' | 'fullscreen';
  winId?: string;
}

/** Usable desktop area (excludes menu bar, a visible Dock and Stage Manager's strip). */
export function workArea(): Bounds {
  const a = fullArea();
  const s = useSettings.getState();
  if (!s.desktop.stageManager || a.w < 900) return a;
  return s.dock.position === 'left' ? { ...a, w: a.w - STAGE_STRIP_W } : { ...a, x: a.x + STAGE_STRIP_W, w: a.w - STAGE_STRIP_W };
}

function fullArea(): Bounds {
  const s = useSettings.getState();
  const scale = s.display.scale || 1;
  const vw = window.innerWidth / scale;
  const vh = window.innerHeight / scale;
  const dockSpace = s.dock.autohide ? 6 : s.dock.size + 22;
  const top = MENUBAR_H;
  if (s.dock.position === 'bottom') return { x: 0, y: top, w: vw, h: vh - top - dockSpace };
  if (s.dock.position === 'left') return { x: dockSpace, y: top, w: vw - dockSpace, h: vh - top };
  return { x: 0, y: top, w: vw - dockSpace, h: vh - top };
}

type CloseGuard = () => Promise<boolean>;
const closeGuards = new Map<string, CloseGuard>();
export const hasCloseGuard = (winId: string) => closeGuards.has(winId);
export function setCloseGuard(winId: string, guard: CloseGuard | null) {
  if (guard) closeGuards.set(winId, guard);
  else closeGuards.delete(winId);
}

interface WindowsState {
  windows: WindowState[];
  topZ: number;
  recentApps: AppId[];
  /** Apps that are running, even with no windows open (macOS keeps them alive until ⌘Q). */
  running: AppId[];
  /** The frontmost app — owns the menu bar, even when it has no windows. */
  activeApp: AppId | null;
  spaces: Space[];
  /** The Space on screen. */
  space: string;
  /** How the last Space change should look: a sideways swipe, or a window growing into (out of) full screen. */
  spaceMove: 'slide' | 'zoom';
  setSpace: (id: string) => void;
  stepSpace: (delta: number) => boolean;
  addSpace: () => string;
  removeSpace: (id: string) => void;
  moveToSpace: (winId: string, spaceId: string) => void;
  activate: (appId: AppId) => void;
  open: (appId: AppId, args?: Record<string, unknown>, opts?: { forceNew?: boolean; bounds?: Partial<Bounds> }) => string | null;
  close: (id: string, force?: boolean) => Promise<boolean>;
  focus: (id: string) => void;
  minimize: (id: string) => void;
  restore: (id: string) => void;
  toggleMaximize: (id: string) => void;
  toggleFullscreen: (id: string) => void;
  tile: (id: string, mode: TileTarget) => void;
  /** Lay this window out together with the ones behind it. */
  arrange: (id: string, how: 'sides' | 'quarters') => void;
  setBounds: (id: string, b: Bounds) => void;
  setTitle: (id: string, title: string) => void;
  setDirty: (id: string, dirty: boolean) => void;
  setArgs: (id: string, args: Record<string, unknown>) => void;
  quitApp: (appId: AppId, force?: boolean) => Promise<void>;
  hideApp: (appId: AppId) => void;
  showApp: (appId: AppId) => void;
  hideOthers: (appId: AppId) => void;
  showAll: () => void;
  closeAll: (force?: boolean) => Promise<boolean>;
  minimizeAll: () => void;
}

let cascade = 0;

type Core = Pick<WindowsState, 'windows' | 'spaces' | 'space'>;

/** The desktop a new window belongs on: this one, or the nearest desktop when a full-screen app is showing. */
function deskFor(s: Pick<WindowsState, 'spaces' | 'space'>): string {
  const i = Math.max(0, s.spaces.findIndex((x) => x.id === s.space));
  if (s.spaces[i]?.kind === 'desktop') return s.spaces[i].id;
  return (s.spaces.slice(0, i).reverse().find((x) => x.kind === 'desktop') ?? s.spaces.find((x) => x.kind === 'desktop'))!.id;
}

/** State after a window stops being full screen: its Space disappears and it returns to its desktop. */
function withoutFullscreen(s: Core, w: WindowState): { spaces: Space[]; space: string; home: string } {
  const spaces = s.spaces.filter((x) => x.winId !== w.id);
  const home = spaces.some((x) => x.id === w.homeSpace) ? w.homeSpace! : deskFor({ spaces, space: s.space });
  return { spaces, home, space: s.space === w.space ? home : s.space };
}

export const useWindows = create<WindowsState>()((set, get) => ({
  windows: [],
  topZ: 10,
  recentApps: [],
  running: [],
  activeApp: null,
  spaces: [{ id: 'desktop-1', kind: 'desktop' }],
  space: 'desktop-1',
  spaceMove: 'slide',
  activate: (appId) => set({ activeApp: appId }),

  setSpace: (id) =>
    set((s) => {
      if (s.space === id || !s.spaces.some((x) => x.id === id)) return s;
      return { space: id, spaceMove: 'slide', activeApp: topApp(s.windows, id) ?? 'finder' };
    }),
  stepSpace: (delta) => {
    const s = get();
    const next = s.spaces[s.spaces.findIndex((x) => x.id === s.space) + delta];
    if (!next) return false;
    s.setSpace(next.id);
    return true;
  },
  addSpace: () => {
    const id = uid('desktop');
    set((s) => ({ spaces: [...s.spaces, { id, kind: 'desktop' }] }));
    return id;
  },
  removeSpace: (id) => {
    const sp = get().spaces.find((x) => x.id === id);
    if (sp?.kind === 'fullscreen') return get().toggleFullscreen(sp.winId!);
    set((s) => {
      if (!sp || s.spaces.filter((x) => x.kind === 'desktop').length < 2) return s;
      const i = s.spaces.indexOf(sp);
      const spaces = s.spaces.filter((x) => x !== sp);
      // its windows move to the desktop next to it
      const to = (s.spaces.slice(0, i).reverse().find((x) => x.kind === 'desktop') ?? spaces.find((x) => x.kind === 'desktop'))!.id;
      return {
        spaces,
        space: s.space === id ? to : s.space,
        spaceMove: 'slide' as const,
        windows: s.windows.map((w) => (w.space === id ? { ...w, space: to } : w.homeSpace === id ? { ...w, homeSpace: to } : w)),
      };
    });
  },
  moveToSpace: (winId, spaceId) =>
    set((s) => {
      const w = s.windows.find((x) => x.id === winId);
      if (!w || w.fullscreen || w.space === spaceId || s.spaces.find((x) => x.id === spaceId)?.kind !== 'desktop') return s;
      const z = s.topZ + 1;
      const windows = s.windows.map((x) => (x.id === winId ? { ...x, space: spaceId, z } : x));
      return { windows, topZ: z, activeApp: s.activeApp === w.appId ? topApp(windows, s.space) ?? 'finder' : s.activeApp };
    }),

  open: (appId, args, opts) => {
    const def = getApp(appId);
    if (!def) return null;
    const state = get();
    if (def.window.singleton && !opts?.forceNew) {
      const existing = state.windows.find((w) => w.appId === appId);
      if (existing) {
        if (args) get().setArgs(existing.id, { ...(existing.args || {}), ...args, _nonce: Date.now() });
        get().restore(existing.id);
        return existing.id;
      }
    }
    const area = workArea();
    const w = Math.min(def.window.width, area.w - 40);
    const h = Math.min(def.window.height, area.h - 20);
    const sameApp = state.windows.filter((x) => x.appId === appId).length;
    const offset = ((cascade++ % 8) * 26) * (sameApp > 0 || state.windows.length > 0 ? 1 : 0);
    let x = area.x + Math.max(10, (area.w - w) / 2) + offset - (state.windows.length ? 80 : 0);
    let y = area.y + Math.max(8, (area.h - h) / 2.6) + offset - (state.windows.length ? 30 : 0);
    x = Math.max(area.x + 4, Math.min(x, area.x + area.w - w - 4));
    y = Math.max(area.y + 4, Math.min(y, area.y + area.h - h - 4));
    const id = uid('win');
    const z = state.topZ + 1;
    const space = deskFor(state);
    const win: WindowState = {
      id,
      appId,
      title: def.name,
      bounds: { x, y, w, h, ...(opts?.bounds || {}) },
      z,
      minimized: false,
      maximized: false,
      fullscreen: false,
      space,
      args,
      createdAt: Date.now(),
    };
    set({
      space,
      spaceMove: 'slide',
      windows: [...state.windows, win],
      topZ: z,
      running: state.running.includes(appId) ? state.running : [...state.running, appId],
      activeApp: appId,
      recentApps: [appId, ...state.recentApps.filter((a) => a !== appId)].slice(0, 10),
    });
    return id;
  },

  close: async (id, force) => {
    const guard = closeGuards.get(id);
    if (guard && !force) {
      const ok = await guard();
      if (!ok) return false;
    }
    closeGuards.delete(id);
    set((s) => {
      const gone = s.windows.find((w) => w.id === id);
      const windows = s.windows.filter((w) => w.id !== id);
      if (!gone) return { windows };
      const left = gone.fullscreen ? withoutFullscreen(s, gone) : null;
      const place = left ? { spaces: left.spaces, space: left.space, spaceMove: 'slide' as const } : {};
      const here = left?.space ?? s.space;
      const lastOne = !windows.some((w) => w.appId === gone.appId);
      // Like macOS, closing an app's last window leaves the app running — except
      // for single-window utilities, which quit when their window closes.
      if (lastOne && QUIT_ON_LAST_CLOSE.has(gone.appId)) {
        return { ...place, windows, running: s.running.filter((a) => a !== gone.appId), activeApp: s.activeApp === gone.appId ? topApp(windows, here) : s.activeApp };
      }
      return { ...place, windows };
    });
    return true;
  },

  focus: (id) =>
    set((s) => {
      const w = s.windows.find((x) => x.id === id);
      if (!w) return s;
      const maxZ = Math.max(...s.windows.map((x) => x.z));
      if (w.z === maxZ && !w.minimized && !w.hidden && w.space === s.space) return s.activeApp === w.appId ? s : { activeApp: w.appId };
      const z = s.topZ + 1;
      // activating an app un-hides all of its windows and goes to the Space it is on, as on macOS
      return { space: w.space, spaceMove: 'slide', topZ: z, activeApp: w.appId, windows: s.windows.map((x) => (x.id === id ? { ...x, z, minimized: false, hidden: false } : x.appId === w.appId && x.hidden ? { ...x, hidden: false } : x)) };
    }),

  minimize: (id) =>
    set((s) => {
      const w = s.windows.find((x) => x.id === id);
      if (!w || w.fullscreen || w.minimized) return s;
      return { windows: s.windows.map((x) => (x.id === id ? { ...x, minimized: true } : x)) };
    }),

  restore: (id) =>
    set((s) => {
      const z = s.topZ + 1;
      const win = s.windows.find((w) => w.id === id);
      if (!win) return s;
      const app = win.appId;
      // a minimised window comes back on the desktop you are looking at
      const space = win.minimized ? deskFor(s) : win.space;
      return { topZ: z, space, spaceMove: 'slide', activeApp: app, windows: s.windows.map((w) => (w.id === id ? { ...w, minimized: false, hidden: false, z, space } : w.appId === app && w.hidden ? { ...w, hidden: false } : w)) };
    }),

  toggleMaximize: (id) => {
    if (get().windows.find((w) => w.id === id)?.fullscreen) return get().toggleFullscreen(id);
    set((s) => ({
      windows: s.windows.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized) return { ...w, maximized: false, bounds: w.prevBounds || w.bounds, prevBounds: undefined };
        const a = workArea();
        return { ...w, maximized: true, prevBounds: w.bounds, bounds: { x: a.x, y: a.y, w: a.w, h: a.h } };
      }),
    }));
  },

  // A full-screen window gets a Space of its own, right after the desktop it came from.
  toggleFullscreen: (id) =>
    set((s) => {
      const w = s.windows.find((x) => x.id === id);
      if (!w || getApp(w.appId)?.window.resizable === false) return s;
      const z = s.topZ + 1;
      if (w.fullscreen) {
        const { spaces, home, space } = withoutFullscreen(s, w);
        return {
          spaces,
          space,
          spaceMove: 'zoom' as const,
          topZ: z,
          windows: s.windows.map((x) => (x.id === id ? { ...x, z, fullscreen: false, maximized: false, space: home, homeSpace: undefined, bounds: x.prevBounds || x.bounds, prevBounds: undefined } : x)),
        };
      }
      const scale = useSettings.getState().display.scale || 1;
      const sp: Space = { id: uid('full'), kind: 'fullscreen', winId: id };
      const at = s.spaces.findIndex((x) => x.id === w.space) + 1;
      return {
        spaces: [...s.spaces.slice(0, at), sp, ...s.spaces.slice(at)],
        space: sp.id,
        spaceMove: 'zoom' as const,
        activeApp: w.appId,
        topZ: z,
        windows: s.windows.map((x) =>
          x.id === id ? { ...x, z, fullscreen: true, homeSpace: w.space, space: sp.id, prevBounds: x.maximized ? x.prevBounds : x.bounds, maximized: false, bounds: { x: 0, y: 0, w: window.innerWidth / scale, h: window.innerHeight / scale } } : x,
        ),
      };
    }),

  tile: (id, mode) => {
    if (get().windows.find((w) => w.id === id)?.fullscreen) get().toggleFullscreen(id);
    set((s) => ({
      windows: s.windows.map((w) => {
        if (w.id !== id) return w;
        const a = workArea();
        const def = getApp(w.appId);
        const prev = w.maximized || w.fullscreen ? w.prevBounds : w.bounds;
        let b: Bounds;
        if (mode === 'center') {
          const cw = Math.min(def?.window.width ?? w.bounds.w, a.w - 40);
          const ch = Math.min(def?.window.height ?? w.bounds.h, a.h - 40);
          b = { x: a.x + (a.w - cw) / 2, y: a.y + (a.h - ch) / 2, w: cw, h: ch };
        } else b = tileFrame(mode, a);
        if (def) {
          b.w = Math.max(b.w, def.window.minWidth);
          b.h = Math.max(b.h, def.window.minHeight);
        }
        return { ...w, bounds: b, maximized: false, fullscreen: false, prevBounds: prev, minimized: false };
      }),
    }));
  },

  arrange: (id, how) => {
    const s = get();
    const me = s.windows.find((w) => w.id === id);
    if (!me) return;
    const others = s.windows.filter((w) => w.id !== id && w.space === me.space && !w.minimized && !w.hidden && getApp(w.appId)?.window.resizable !== false).sort((a, b) => b.z - a.z);
    const spots: TileTarget[] = how === 'sides' ? ['left', 'right'] : ['tl', 'tr', 'bl', 'br'];
    [me, ...others].slice(0, spots.length).forEach((w, i) => get().tile(w.id, spots[i]));
  },

  setBounds: (id, b) => set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, bounds: b, maximized: false } : w)) })),
  setTitle: (id, title) => set((s) => ({ windows: s.windows.map((w) => (w.id === id && w.title !== title ? { ...w, title } : w)) })),
  setDirty: (id, dirty) => set((s) => ({ windows: s.windows.map((w) => (w.id === id && w.dirty !== dirty ? { ...w, dirty } : w)) })),
  setArgs: (id, args) => set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, args } : w)) })),

  quitApp: async (appId, force) => {
    const wins = get().windows.filter((w) => w.appId === appId);
    for (const w of wins) {
      const ok = await get().close(w.id, force);
      if (!ok) return;
    }
    if (appId === 'finder') return; // Finder is always running
    set((s) => ({ running: s.running.filter((a) => a !== appId), activeApp: s.activeApp === appId ? topApp(s.windows, s.space) : s.activeApp }));
  },
  hideApp: (appId) =>
    set((s) => {
      const windows = s.windows.map((w) => (w.appId === appId ? { ...w, hidden: true } : w));
      return { windows, activeApp: s.activeApp === appId ? topApp(windows, s.space) : s.activeApp };
    }),
  showApp: (appId) => set((s) => ({ windows: s.windows.map((w) => (w.appId === appId && w.hidden ? { ...w, hidden: false } : w)) })),
  hideOthers: (appId) => set((s) => ({ windows: s.windows.map((w) => (w.appId !== appId ? { ...w, hidden: true } : w)) })),
  showAll: () => set((s) => ({ windows: s.windows.map((w) => (w.hidden ? { ...w, hidden: false } : w)) })),
  closeAll: async (force) => {
    for (const w of [...get().windows]) {
      const ok = await get().close(w.id, force);
      if (!ok) return false;
    }
    set((s) => ({ running: [], activeApp: null, spaces: [{ id: 'desktop-1', kind: 'desktop' as const }], space: 'desktop-1', spaceMove: 'slide' as const, windows: s.windows }));
    return true;
  },
  minimizeAll: () => set((s) => ({ windows: s.windows.map((w) => ({ ...w, minimized: true })) })),
}));

/** Apps that quit when their only window closes (as their macOS counterparts do). */
const QUIT_ON_LAST_CLOSE = new Set<AppId>(['settings', 'calculator', 'about', 'systemreport', 'getinfo', 'photobooth', 'screenshot', 'archive', 'launchpad']);

function topApp(windows: WindowState[], space: string): AppId | null {
  let best: WindowState | null = null;
  for (const w of windows) if (!w.minimized && !w.hidden && w.space === space && (!best || w.z > best.z)) best = w;
  return best ? best.appId : null;
}

/** Frontmost window of the active app (null when the active app has no visible windows). */
function pickFocused(s: { windows: WindowState[]; activeApp: AppId | null; space: string }): WindowState | null {
  let best: WindowState | null = null;
  const app = s.activeApp;
  for (const w of s.windows) if (!w.minimized && !w.hidden && w.space === s.space && (!app || w.appId === app) && (!best || w.z > best.z)) best = w;
  return best;
}

export function focusedWindow(): WindowState | undefined {
  return pickFocused(useWindows.getState()) ?? undefined;
}

export function activeAppId(): AppId {
  const s = useWindows.getState();
  return s.activeApp ?? topApp(s.windows, s.space) ?? 'finder';
}

export function runningAppIds(): AppId[] {
  const s = useWindows.getState();
  const ids = [...new Set([...s.running, ...s.windows.map((w) => w.appId)])];
  return ids.includes('finder') ? ids : ['finder', ...ids];
}

export function useFocusedWindowId(): string | null {
  return useWindows((s) => pickFocused(s)?.id ?? null);
}

export function useFocusedAppId(): AppId {
  return useWindows((s) => s.activeApp ?? topApp(s.windows, s.space) ?? 'finder');
}
