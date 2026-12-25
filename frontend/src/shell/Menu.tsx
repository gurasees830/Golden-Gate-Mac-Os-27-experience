import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, Check } from 'lucide-react';
import type { MenuItem } from '../types';
import { useSettings } from '../stores/settings';
import { deskSize } from '../lib/screen';
import { keepFocus } from './keyboardFocus';

export function formatShortcut(sc: string, style: 'mac' | 'pc' = useSettings.getState().keyboard.symbols): string {
  const parts = sc.toLowerCase().split('+');
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const keyLabel: Record<string, string> = {
    space: style === 'mac' ? 'Space' : 'Space', backspace: style === 'mac' ? '⌫' : 'Backspace', delete: style === 'mac' ? '⌦' : 'Del', enter: '↩', escape: 'Esc',
    arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', tab: '⇥', ',': ',', '.': '.', '`': '`',
  };
  const k = keyLabel[key] ?? key.toUpperCase();
  if (style === 'mac') {
    let s = '';
    if (mods.has('ctrl')) s += '⌃';
    if (mods.has('alt')) s += '⌥';
    if (mods.has('shift')) s += '⇧';
    if (mods.has('mod')) s += '⌘';
    return s + k;
  }
  const out: string[] = [];
  if (mods.has('mod') || mods.has('ctrl')) out.push('Ctrl');
  if (mods.has('alt') || (mods.has('mod') && mods.has('ctrl'))) out.push('Alt');
  if (mods.has('shift')) out.push('Shift');
  out.push(k);
  return out.join('+');
}

interface MenuListProps {
  items: MenuItem[];
  onDone: () => void;
  className?: string;
  style?: React.CSSProperties;
  /** Whether the arrow keys belong to this menu. False for a submenu until → is pressed. */
  keys?: boolean;
  /** Item that starts out highlighted. */
  start?: number | null;
  /** ← in a submenu goes back to its parent. */
  onBack?: () => void;
  /** ← and → in the menu bar go to the neighbouring menu. */
  onSide?: (dir: 1 | -1) => void;
}

export function MenuList({ items, onDone, className = '', style, keys = true, start = null, onBack, onSide }: MenuListProps) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  const [inSub, setInSub] = useState(false);
  const [hot, setHot] = useState<number | null>(start);
  const [blink, setBlink] = useState<number | null>(null);
  const still = useSettings((s) => s.accessibility.reduceMotion);
  const subRefs = useRef<(HTMLDivElement | null)[]>([]);
  const symbols = useSettings((s) => s.keyboard.symbols);
  const usable = (it: MenuItem) => !it.separator && !it.disabled && (!!it.action || !!it.submenu);

  const choose = (i: number) => {
    const it = items[i];
    if (!usable(it) || it.submenu || blink != null) return;
    const go = () => {
      onDone();
      it.action?.();
    };
    if (still) return go();
    setHot(i);
    setBlink(i); // the chosen item flashes once before the menu closes
    setTimeout(go, 110);
  };

  const live = useRef({ hot, inSub, openSub, choose });
  live.current = { hot, inSub, openSub, choose };
  useEffect(() => {
    if (!keys) return;
    let typed = '';
    let typedAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const c = live.current;
      if (c.inSub || e.ctrlKey || e.metaKey || e.altKey) return;
      const move = (from: number, dir: 1 | -1) => {
        for (let n = 1; n <= items.length; n++) {
          const i = (from + dir * n + items.length * 2) % items.length;
          if (usable(items[i])) return i;
        }
        return null;
      };
      let to: number | null | undefined;
      if (e.key === 'ArrowDown') to = move(c.hot ?? -1, 1);
      else if (e.key === 'ArrowUp') to = move(c.hot ?? items.length, -1);
      else if (e.key === 'Home') to = move(-1, 1);
      else if (e.key === 'End') to = move(items.length, -1);
      else if (e.key === 'ArrowRight' && c.hot != null && items[c.hot].submenu && usable(items[c.hot])) {
        setOpenSub(c.hot);
        setInSub(true);
      } else if (e.key === 'ArrowLeft' && onBack) onBack();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (!onSide) return;
        onSide(e.key === 'ArrowRight' ? 1 : -1);
      } else if (e.key === 'Enter' || (e.key === ' ' && !typed)) {
        if (c.hot == null) return;
        if (items[c.hot].submenu) {
          setOpenSub(c.hot);
          setInSub(true);
        } else c.choose(c.hot);
      } else if (e.key.length === 1) {
        // type a few letters to jump to an item
        typed = e.timeStamp - typedAt < 900 ? typed + e.key.toLowerCase() : e.key.toLowerCase();
        typedAt = e.timeStamp;
        const hit = items.findIndex((it) => usable(it) && it.label?.toLowerCase().startsWith(typed));
        if (hit >= 0) to = hit;
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (to != null) {
        setHot(to);
        setOpenSub(null);
        subRefs.current[to]?.scrollIntoView({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, items]);

  return (
    <div className={`menu-panel anim-pop ${className}`} style={style} role="menu" onMouseDown={keepFocus} onContextMenu={(e) => e.preventDefault()} onPointerLeave={() => openSub == null && setHot(null)}>
      {items.map((it, i) => {
        if (it.separator) return <div key={i} className="menu-sep" />;
        const enabled = usable(it);
        return (
          <div
            key={i}
            ref={(el) => {
              subRefs.current[i] = el;
            }}
            role="menuitem"
            aria-disabled={!enabled}
            data-hot={enabled && hot === i}
            className={`menu-item ${enabled ? 'enabled' : 'disabled'} ${openSub === i ? 'open' : ''} ${blink === i ? 'blink' : ''}`}
            onPointerMove={() => {
              if (hot === i && (openSub === i || !it.submenu)) return;
              setHot(i);
              setInSub(false);
              setOpenSub(enabled && it.submenu ? i : null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              choose(i);
            }}
          >
            {it.checked && (
              <span className="check">
                <Check size={12} strokeWidth={3} />
              </span>
            )}
            {it.icon && <span className="flex-none -ml-1 flex items-center">{it.icon}</span>}
            <span className={it.danger ? 'text-[#ff3b30]' : ''}>{it.label}</span>
            {it.shortcut && <span className="shortcut">{formatShortcut(it.shortcut, symbols)}</span>}
            {it.submenu && <ChevronRight size={13} className="ml-auto -mr-1 opacity-70" />}
            {it.submenu && openSub === i && <SubMenu items={it.submenu} anchor={subRefs.current[i]} onDone={onDone} keys={inSub} onBack={() => setInSub(false)} />}
          </div>
        );
      })}
    </div>
  );
}

function SubMenu({ items, anchor, onDone, keys, onBack }: { items: MenuItem[]; anchor: HTMLDivElement | null; onDone: () => void; keys: boolean; onBack: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    const parentW = anchor.offsetWidth;
    const ds = deskSize();
    const ar = anchor.getBoundingClientRect();
    const scale = ar.width / parentW || 1;
    const ax = ar.left / scale;
    const ay = ar.top / scale;
    let left = parentW + 1;
    if (ax + parentW + w > ds.w - 4) left = -w - 1;
    let top = -5;
    if (ay + h > ds.h - 4) top = ds.h - 4 - ay - h;
    setPos({ left, top });
  }, [anchor]);
  return (
    <div ref={ref} className="absolute z-10" style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', color: 'var(--text)' }} onClick={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
      <MenuList key={keys ? 'keys' : 'mouse'} items={items} onDone={onDone} keys={keys} start={keys ? items.findIndex((i) => !i.separator && !i.disabled) : null} onBack={onBack} />
    </div>
  );
}

/** Positioned floating menu (context menus, dock menus). Keeps itself on screen. */
export function FloatingMenu({ x, y, items, onDone, anchor = 'top-left', width, start }: { x: number; y: number; items: MenuItem[]; onDone: () => void; anchor?: 'top-left' | 'bottom-center' | 'top-right' | 'over'; width?: number; start?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    const ds = deskSize();
    if (anchor === 'over') {
      // a pop-up menu opens with the current choice right on top of its button
      const cur = ref.current.querySelectorAll<HTMLElement>('.menu-item')[start ?? 0];
      const list = ref.current.firstElementChild as HTMLElement;
      const mid = cur ? cur.offsetTop + cur.offsetHeight / 2 : 17;
      const room = ds.h - 40;
      if (list.scrollHeight > room) list.scrollTop = mid - room / 2;
      setPos({ left: Math.max(4, Math.min(x, ds.w - w - 4)), top: Math.max(30, Math.min(ds.h - h - 6, y - (mid - list.scrollTop))) });
      return;
    }
    let left = anchor === 'bottom-center' ? x - w / 2 : anchor === 'top-right' ? x - w : x;
    let top = anchor === 'bottom-center' ? y - h - 8 : y;
    if (left + w > ds.w - 4) left = Math.max(4, anchor === 'bottom-center' ? ds.w - w - 4 : x - w);
    if (left < 4) left = 4;
    if (top + h > ds.h - 4) top = Math.max(30, y - h);
    if (top < 28) top = 28;
    setPos({ left, top });
  }, [x, y, anchor, start]);
  return (
    <div ref={ref} className="fixed z-[9820]" style={{ left: pos?.left ?? x, top: pos?.top ?? y, visibility: pos ? 'visible' : 'hidden' }}>
      <MenuList items={items} onDone={onDone} start={start} style={anchor === 'over' ? { minWidth: width, maxHeight: deskSize().h - 40, overflowY: 'auto' } : undefined} />
    </div>
  );
}
