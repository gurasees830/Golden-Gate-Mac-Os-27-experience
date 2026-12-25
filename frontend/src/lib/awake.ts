import { create } from 'zustand';

/** Keeps the real screen on with the browser's Screen Wake Lock, for reading or long jobs. */
export const useAwake = create<{ on: boolean }>(() => ({ on: false }));
let lock: { release: () => Promise<void> } | null = null;

async function acquire() {
  const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
  if (!wl) return false;
  try {
    lock = await wl.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function setAwake(on: boolean): Promise<boolean> {
  if (!on) {
    await lock?.release().catch(() => undefined);
    lock = null;
    useAwake.setState({ on: false });
    return true;
  }
  const ok = await acquire();
  useAwake.setState({ on: ok });
  return ok;
}
// the browser lets go of the lock whenever the tab is hidden
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && useAwake.getState().on) void acquire();
  });
