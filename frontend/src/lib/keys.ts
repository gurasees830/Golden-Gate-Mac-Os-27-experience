/** Live modifier state, for gestures that change while a key is held (⇧ slows animations, ⌥ changes the green button). */
export const mods = { shift: false, alt: false, meta: false, ctrl: false };

const listeners = new Set<() => void>();
export function onMods(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

if (typeof window !== 'undefined') {
  const sync = (e: KeyboardEvent | MouseEvent) => {
    if (mods.shift === e.shiftKey && mods.alt === e.altKey && mods.meta === e.metaKey && mods.ctrl === e.ctrlKey) return;
    Object.assign(mods, { shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, ctrl: e.ctrlKey });
    listeners.forEach((l) => l());
  };
  window.addEventListener('keydown', sync, true);
  window.addEventListener('keyup', sync, true);
  window.addEventListener('pointerdown', sync, true);
  window.addEventListener('blur', () => {
    Object.assign(mods, { shift: false, alt: false, meta: false, ctrl: false });
    listeners.forEach((l) => l());
  });
}
