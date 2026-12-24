import { useSystem } from '../stores/system';
import { rectToDesk } from '../lib/screen';

/**
 * Pop-up buttons are ordinary <select> elements, so they work with the keyboard, screen readers and
 * forms. What would look foreign is the host's own drop-down list, so that part is replaced with a
 * Mac-style menu that opens over the button with the current choice under the pointer.
 */
export function installSelectMenus() {
  const pick = (t: EventTarget | null) => {
    const el = t instanceof Element ? t.closest('select') : null;
    return el && !el.multiple && el.size <= 1 && !el.disabled ? el : null;
  };
  const open = (el: HTMLSelectElement) => {
    const r = rectToDesk(el.getBoundingClientRect());
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 10;
    useSystem.getState().set({
      activeMenu: null,
      contextMenu: {
        x: r.x + pad - 27, // lines the labels up with the button's own text
        y: r.y + r.h / 2,
        anchor: 'over',
        width: r.w + 27 - pad,
        start: el.selectedIndex,
        items: [...el.options].map((o, i) => ({
          label: o.label,
          checked: i === el.selectedIndex,
          disabled: o.disabled,
          action: () => {
            el.focus();
            if (el.selectedIndex === i) return;
            el.selectedIndex = i;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          },
        })),
      },
    });
  };
  const down = (e: MouseEvent) => {
    const el = pick(e.target);
    if (!el || e.button !== 0) return;
    e.preventDefault(); // keeps the host's list closed
    el.focus();
    open(el);
  };
  const key = (e: KeyboardEvent) => {
    const el = pick(e.target);
    if (!el || useSystem.getState().contextMenu) return;
    if (e.key === ' ' || e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      open(el);
    }
  };
  window.addEventListener('mousedown', down, true);
  window.addEventListener('keydown', key, true);
  return () => {
    window.removeEventListener('mousedown', down, true);
    window.removeEventListener('keydown', key, true);
  };
}
