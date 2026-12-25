import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { idb, registerHydration, uid } from '../lib/persist';

/** Widgets people place on the desktop. Sizes are in grid units: small 1×1, medium 2×1, large 2×2. */
export type WidgetKind = 'calendar' | 'weather' | 'reminders' | 'clock' | 'notes' | 'battery' | 'photos' | 'music' | 'actions' | 'countdown' | 'storage';
export type WidgetSize = 's' | 'm' | 'l';
export interface PlacedWidget {
  id: string;
  kind: WidgetKind;
  size: WidgetSize;
  x: number;
  y: number;
  opts?: Record<string, string>;
}

export const UNIT = 158;
export const GAP = 16;
export const widgetBox = (size: WidgetSize) => ({ w: size === 's' ? UNIT : UNIT * 2 + GAP, h: size === 'l' ? UNIT * 2 + GAP : UNIT });

interface WidgetsState {
  items: PlacedWidget[];
  add: (kind: WidgetKind, size: WidgetSize, at: { x: number; y: number }) => string;
  update: (id: string, p: Partial<PlacedWidget>) => void;
  remove: (id: string) => void;
}

const X0 = 20;
const Y0 = 46;

export const useWidgets = create<WidgetsState>()(
  persist(
    (set) => ({
      items: [
        { id: 'w-calendar', kind: 'calendar', size: 's', x: X0, y: Y0 },
        { id: 'w-weather', kind: 'weather', size: 's', x: X0 + UNIT + GAP, y: Y0 },
        { id: 'w-reminders', kind: 'reminders', size: 'm', x: X0, y: Y0 + UNIT + GAP },
      ],
      add: (kind, size, at) => {
        const id = uid('w');
        set((s) => ({ items: [...s.items, { id, kind, size, ...at }] }));
        return id;
      },
      update: (id, p) => set((s) => ({ items: s.items.map((w) => (w.id === id ? { ...w, ...p } : w)) })),
      remove: (id) => set((s) => ({ items: s.items.filter((w) => w.id !== id) })),
    }),
    idb<WidgetsState>('desktop.widgets'),
  ),
);
registerHydration(useWidgets);

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + GAP - 1 && a.x + a.w + GAP - 1 > b.x && a.y < b.y + b.h + GAP - 1 && a.y + a.h + GAP - 1 > b.y;

/**
 * Where a widget dropped at `at` comes to rest: lined up with its neighbours when it is close to
 * them, and moved to the nearest free spot when something is already there.
 */
export function settle(size: WidgetSize, at: { x: number; y: number }, others: Box[], area: { w: number; h: number }): { x: number; y: number } {
  const { w, h } = widgetBox(size);
  const maxX = Math.max(X0, area.w - w - 12);
  const maxY = Math.max(Y0, area.h - h - 96);
  const fit = (p: { x: number; y: number }) => ({ x: Math.round(Math.min(maxX, Math.max(12, p.x))), y: Math.round(Math.min(maxY, Math.max(40, p.y))) });
  const free = (p: { x: number; y: number }) => !others.some((o) => overlaps({ ...p, w, h }, o));
  const snapX = [X0, area.w - w - X0];
  const snapY = [Y0];
  for (const o of others) {
    snapX.push(o.x, o.x + o.w - w, o.x + o.w + GAP, o.x - w - GAP);
    snapY.push(o.y, o.y + o.h - h, o.y + o.h + GAP, o.y - h - GAP);
  }
  /** The closest guide line, if one is within reach. */
  const near = (v: number, lines: number[], reach: number) => {
    const c = lines.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best));
    return Math.abs(c - v) <= reach ? c : v;
  };
  const want = fit(at);
  const snapped = fit({ x: near(want.x, snapX, 34), y: near(want.y, snapY, 34) });
  if (free(snapped)) return snapped;
  // look outwards, trying spots that touch a neighbour first
  let best = snapped;
  let bestD = Infinity;
  const consider = (p: { x: number; y: number }) => {
    const q = fit(p);
    const d = Math.hypot(q.x - want.x, q.y - want.y);
    if (d < bestD && free(q)) {
      best = q;
      bestD = d;
    }
  };
  for (const x of snapX) for (const y of snapY) consider({ x, y });
  if (bestD === Infinity) for (let y = Y0; y <= maxY; y += 22) for (let x = X0; x <= maxX; x += 22) consider({ x, y });
  return best;
}
