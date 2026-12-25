import { useEffect, useRef, useState } from 'react';

/** Keeps something mounted for a moment after it closes, so its closing animation can play. */
export function useLinger(open: boolean, ms = 220): boolean {
  const [linger, setLinger] = useState(open);
  useEffect(() => {
    if (open) {
      setLinger(true);
      return;
    }
    const t = setTimeout(() => setLinger(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return open || linger;
}

/** Closes a panel on Escape, or on a press anywhere outside it. The menu bar looks after its own buttons. */
export function useDismiss(open: boolean, inside: string, close: () => void, escape = true) {
  const run = useRef(close);
  useEffect(() => {
    run.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(`${inside}, .menubar, [role="menu"]`)) run.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      run.current();
    };
    window.addEventListener('pointerdown', press, true);
    if (escape) window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key);
    };
  }, [open, inside, escape]);
}
