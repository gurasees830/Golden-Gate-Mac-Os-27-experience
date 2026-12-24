import { create } from 'zustand';
import type { GenieRect } from '../lib/genie';
import { dockEls, rectToDesk } from '../lib/screen';

/**
 * Minimised windows on their way to the Dock. A tile takes up space as soon as its window is
 * minimised, but shows the picture only once the window has landed in it.
 */
interface TilesState {
  landed: Record<string, boolean>;
  takeOff: (winId: string) => void;
  land: (winId: string) => void;
  /** The tile's frame the last time it was on screen, for restoring after the tile has gone. */
  lastRect: (winId: string) => GenieRect | undefined;
}

const rects = new Map<string, GenieRect>();

export function rememberTile(winId: string) {
  const el = dockEls.get(`min:${winId}`);
  if (el?.isConnected) rects.set(winId, rectToDesk(el.getBoundingClientRect()));
}

export const useDockTiles = create<TilesState>((set) => ({
  landed: {},
  takeOff: (id) => set((s) => ({ landed: { ...s.landed, [id]: false } })),
  land: (id) => set((s) => (s.landed[id] ? s : { landed: { ...s.landed, [id]: true } })),
  lastRect: (id) => rects.get(id),
}));
