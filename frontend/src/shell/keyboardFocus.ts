import { useEffect, useRef, type RefObject } from 'react';
import { useSystem } from '../stores/system';

/** For menus, the menu bar and the Dock: using them leaves the insertion point and selection where they are. */
export const keepFocus = (e: React.MouseEvent) => {
  if (!(e.target as Element).closest('input, select, textarea')) e.preventDefault();
};

/**
 * Gives the keyboard to the window in front, as a Mac does: typing goes where it went the last time
 * that window was used, or, in a window that has just opened, to the field marked `data-first`.
 */
export function useKeyboardFocus(frame: RefObject<HTMLElement | null>, active: boolean) {
  const last = useRef<{ el: HTMLElement; range: Range | null } | null>(null);
  const covered = useSystem((s) => s.spotlight || s.launchpad || !!s.mission || s.power !== 'desktop');

  useEffect(() => {
    const el = frame.current!;
    const enter = (e: FocusEvent) => {
      last.current = { el: e.target as HTMLElement, range: null };
    };
    const leave = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      const s = document.getSelection();
      // browsers forget the insertion point of a note; text fields keep their own
      if (last.current?.el === t && t.isContentEditable && s?.rangeCount && t.contains(s.anchorNode)) last.current.range = s.getRangeAt(0).cloneRange();
    };
    el.addEventListener('focusin', enter);
    el.addEventListener('focusout', leave);
    return () => {
      el.removeEventListener('focusin', enter);
      el.removeEventListener('focusout', leave);
    };
  }, [frame]);

  useEffect(() => {
    if (!active || covered) return;
    let tries = 0;
    let timer = 0;
    const later = () => {
      if (++tries < 14) timer = window.setTimeout(give, 110);
    };
    const give = () => {
      const el = frame.current;
      const now = document.activeElement as HTMLElement | null;
      if (!el || el.contains(now)) return;
      // Spotlight on its way out, or a panel above the windows, still has the keyboard
      if (now && now !== document.body && !now.closest('.window, .dock, .menubar, .desk-layer')) return later();
      const was = last.current;
      if (was?.el.isConnected && was.el.matches('input, textarea, [contenteditable="true"]')) {
        was.el.focus({ preventScroll: true });
        if (was.range) {
          const s = document.getSelection();
          s?.removeAllRanges();
          s?.addRange(was.range);
        }
        return;
      }
      const first = el.querySelector<HTMLElement>('[data-first]');
      if (first) return first.focus({ preventScroll: true });
      if (now?.closest('.window')) now.blur(); // a field in another window must not go on receiving keys
      later(); // the app may still be loading
    };
    timer = window.setTimeout(give, 60);
    return () => clearTimeout(timer);
  }, [active, covered, frame]);
}
