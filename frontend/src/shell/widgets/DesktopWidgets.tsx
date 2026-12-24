import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Search } from 'lucide-react';
import { animate, Spring, springs } from '../../lib/spring';
import { deskSize, pt } from '../../lib/screen';
import { useLinger } from '../../lib/presence';
import { AppIcon } from '../../icons/AppIcon';
import { useSettings } from '../../stores/settings';
import { promptDialog, useSystem } from '../../stores/system';
import { parseEvent } from '../../lib/nlDate';
import { findCity, homeCity } from '../../lib/weather';
import { focusedWindow, useWindows } from '../../stores/windows';
import { settle, useWidgets, widgetBox, type PlacedWidget, type WidgetKind, type WidgetSize } from '../../stores/widgets';
import { WIDGETS, WidgetView } from './views';
import type { MenuItem } from '../../types';

const SIZE_NAME: Record<WidgetSize, string> = { s: 'Small', m: 'Medium', l: 'Large' };

const boxes = (except: string) => useWidgets.getState().items.filter((w) => w.id !== except).map((w) => ({ x: w.x, y: w.y, ...widgetBox(w.size) }));

/** Lift a widget, carry it with the pointer, show where it will land, and let it spring into place. */
function carry(id: string, start: { x: number; y: number }, from: { x: number; y: number }, setGhost: (g: { x: number; y: number; w: number; h: number } | null) => void, inset = 0, onEnd?: () => void) {
  const el = () => document.querySelector<HTMLElement>(`[data-widget="${id}"]`);
  const item = () => useWidgets.getState().items.find((w) => w.id === id);
  const box = widgetBox(item()!.size);
  const x = new Spring(from.x, springs.snappy);
  const y = new Spring(from.y, springs.snappy);
  const lift = new Spring(1, springs.snappy);
  lift.target = 1.045;
  let done = false;
  let drop = { x: from.x - inset, y: from.y };
  animate((dt) => {
    x.step(dt);
    y.step(dt);
    lift.step(dt);
    const n = el();
    if (n) {
      n.style.left = `${x.value}px`;
      n.style.top = `${y.value}px`;
      n.style.scale = String(lift.value);
    }
    if (done && x.settled && y.settled && lift.settled) {
      if (n) n.style.scale = '';
      return false;
    }
    return true;
  });
  el()?.setAttribute('data-lifted', 'true');
  const move = (e: PointerEvent) => {
    const p = pt(e);
    const at = { x: from.x + p.x - start.x, y: from.y + p.y - start.y };
    x.jump(at.x);
    y.jump(at.y);
    const w = item();
    if (!w) return;
    const free = deskSize();
    drop = settle(w.size, { x: at.x - inset, y: at.y }, boxes(id), { w: free.w - inset, h: free.h });
    setGhost({ ...drop, x: drop.x + inset, ...box });
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    done = true;
    x.target = drop.x + inset;
    y.target = drop.y;
    lift.target = 1;
    setGhost(null);
    el()?.removeAttribute('data-lifted');
    useWidgets.getState().update(id, drop);
    onEnd?.();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

export function editCountdown(w: PlacedWidget) {
  const now = new Date();
  const old = w.opts?.date ? `${w.opts.title || 'Countdown'} ${new Date(`${w.opts.date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
  void promptDialog('Edit Countdown', 'Type a name and a day, for example “Exam March 14” or “Trip next friday”.', old).then((text) => {
    if (!text?.trim()) return;
    const e = parseEvent(text, now);
    const day = new Date(e.start);
    if (day.getTime() < now.getTime() - 86400000) day.setFullYear(day.getFullYear() + 1); // "March 14" means the next one
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    useWidgets.getState().update(w.id, { opts: { ...w.opts, title: e.title.trim(), date: iso } });
  });
}

async function editWeather() {
  const old = await homeCity();
  const name = await promptDialog('Edit Weather', 'Which city should the widget and Siri use?', old.name);
  if (!name?.trim()) return;
  const place = await findCity(name);
  if (place) useSettings.getState().patch('region', { homeCity: place });
  else useSystem.getState().showToast(`Couldn’t find “${name.trim()}”. Try the nearest larger city.`);
}

export function DesktopWidgets() {
  const items = useWidgets((s) => s.items);
  const style = useSettings((s) => s.desktop.widgetStyle);
  const show = useSettings((s) => s.desktop.showWidgets);
  const editing = useSystem((s) => s.widgetGallery);
  const revealed = useSystem((s) => s.showDesktop);
  // widgets step back while you work in a window, and light up when the desktop is in front
  const busy = useWindows(() => !!focusedWindow());
  const dim = style === 'dim' || (style === 'auto' && busy && !revealed && !editing);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // a Dock on the left takes the space where widgets usually start
  const dock = useSettings((s) => s.dock);
  const inset = dock.position === 'left' && !dock.autohide ? dock.size + 24 : 0;
  if (!show) return null;

  const onDown = (e: React.PointerEvent, w: PlacedWidget) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    useSystem.getState().set({ activeMenu: null, contextMenu: null, controlCenter: false, notificationCenter: false, spotlight: false });
    const p0 = pt(e);
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      if (Math.hypot(p.x - p0.x, p.y - p0.y) < 5) return;
      stop();
      // the click that ends a drag must not open the app
      window.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
      carry(w.id, p0, { x: w.x + inset, y: w.y }, setGhost, inset);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  const menu = (e: React.MouseEvent, w: PlacedWidget) => {
    e.preventDefault();
    e.stopPropagation();
    const def = WIDGETS[w.kind];
    const p = pt(e);
    const list: MenuItem[] = [
      ...(w.kind === 'countdown' ? [{ label: 'Edit “Countdown”…', action: () => editCountdown(w) }, { separator: true } as MenuItem] : []),
      ...(w.kind === 'weather' ? [{ label: 'Edit “Weather”…', action: () => void editWeather() }, { separator: true } as MenuItem] : []),
      ...def.sizes.map((s) => ({ label: SIZE_NAME[s], checked: s === w.size, action: () => useWidgets.getState().update(w.id, { size: s, ...settle(s, w, boxes(w.id), deskSize()) }) })),
      { separator: true },
      { label: 'Remove Widget', action: () => useWidgets.getState().remove(w.id) },
      { separator: true },
      { label: 'Edit Widgets…', action: () => useSystem.getState().set({ widgetGallery: true }) },
    ];
    useSystem.getState().openContextMenu({ clientX: p.x, clientY: p.y }, list);
  };

  const d = deskSize();
  return (
    <>
      {ghost && <div className="w-ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }} />}
      {items.map((w) => {
        const b = widgetBox(w.size);
        // stay on screen when the window gets smaller
        const left = Math.max(8 + inset, Math.min(w.x + inset, d.w - b.w - 8));
        const top = Math.max(38, Math.min(w.y, d.h - b.h - 60));
        return (
          <div key={w.id} data-widget={w.id} className="w-item" data-editing={editing} style={{ left, top, width: b.w, height: b.h }} onPointerDown={(e) => onDown(e, w)} onContextMenu={(e) => menu(e, w)} role="group" aria-label={`${WIDGETS[w.kind].name} widget`}>
            <WidgetView kind={w.kind} size={w.size} opts={w.opts} dim={dim} preview={editing} onOpen={w.kind === 'countdown' ? () => editCountdown(w) : undefined} />
            {editing && (
              <button className="w-remove" aria-label={`Remove ${WIDGETS[w.kind].name}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => useWidgets.getState().remove(w.id)}>
                <Minus size={13} strokeWidth={3} />
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

/** The sheet that rises from the bottom of the screen with every widget to choose from. */
export function WidgetGallery() {
  const open = useSystem((s) => s.widgetGallery);
  const set = useSystem((s) => s.set);
  const shown = useLinger(open, 420);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<WidgetKind | 'all'>('all');
  const [dragging, setDragging] = useState(false);
  const [, setGhost] = useState<unknown>(null);
  const kinds = useMemo(() => (Object.keys(WIDGETS) as WidgetKind[]).filter((k) => `${WIDGETS[k].name} ${WIDGETS[k].about}`.toLowerCase().includes(q.trim().toLowerCase())), [q]);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      set({ widgetGallery: false });
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, set]);
  if (!shown) return null;

  const place = (kind: WidgetKind, size: WidgetSize) => {
    const items = useWidgets.getState().items.map((w) => ({ x: w.x, y: w.y, ...widgetBox(w.size) }));
    useWidgets.getState().add(kind, size, settle(size, { x: 20, y: 46 }, items, deskSize()));
  };
  const down = (e: React.PointerEvent, kind: WidgetKind, size: WidgetSize) => {
    if (e.button !== 0) return;
    const p0 = pt(e);
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      if (Math.hypot(p.x - p0.x, p.y - p0.y) < 6) return;
      stop();
      window.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
      const b = widgetBox(size);
      const at = { x: p.x - b.w / 2, y: p.y - b.h / 2 };
      const id = useWidgets.getState().add(kind, size, at);
      setDragging(true);
      requestAnimationFrame(() => carry(id, p, at, setGhost, 0, () => setDragging(false)));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  const list = pick === 'all' || q ? kinds : [pick];
  return (
    <div ref={sheet} className="w-gallery lg lg-panel" data-open={open} data-dragging={dragging} role="dialog" aria-label="Widget gallery" onPointerDown={(e) => e.stopPropagation()}>
      <div className="w-[196px] flex-none flex flex-col gap-2 p-3 hairline-r">
        <label className="search-field flex items-center gap-2 px-2">
          <Search size={13} className="opacity-60" />
          <input aria-label="Search widgets" placeholder="Search Widgets" value={q} onChange={(e) => setQ(e.target.value)} className="border-0 bg-transparent w-full text-[12.5px]" style={{ outline: 'none', color: 'inherit' }} />
        </label>
        <div className="scroll flex-1 min-h-0">
          <div className={`sb-item accent ${pick === 'all' && !q ? 'active' : ''}`} style={{ height: 30 }} onClick={() => { setPick('all'); setQ(''); }}><span className="w-[20px] text-center">✦</span>All Widgets</div>
          {(Object.keys(WIDGETS) as WidgetKind[]).map((k) => (
            <div key={k} className={`sb-item accent ${pick === k && !q ? 'active' : ''}`} style={{ height: 30 }} onClick={() => { setPick(k); setQ(''); }}>
              <AppIcon id={WIDGETS[k].app} size={20} /> {WIDGETS[k].name}
            </div>
          ))}
        </div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="scroll-x flex-1 min-h-0 flex items-center gap-7 px-6" onWheel={(e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY; }}>
          {list.map((k) =>
            WIDGETS[k].sizes.map((s) => {
              const b = widgetBox(s);
              const z = s === 'l' ? 0.6 : 0.86;
              return (
                <button key={`${k}${s}`} className="w-choice" aria-label={`Add ${WIDGETS[k].name}, ${SIZE_NAME[s]}`} onPointerDown={(e) => down(e, k, s)} onClick={() => place(k, s)}>
                  <span className="block pointer-events-none text-left" style={{ width: b.w * z, height: b.h * z }}>
                    <span className="block origin-top-left" style={{ width: b.w, height: b.h, transform: `scale(${z})` }}><WidgetView kind={k} size={s} preview /></span>
                  </span>
                  <span className="text-[12px] font-semibold mt-2 block">{WIDGETS[k].name}</span>
                  <span className="text-[11px] muted block">{SIZE_NAME[s]}</span>
                </button>
              );
            }),
          )}
          {!list.length && <div className="muted m-auto">No Results</div>}
        </div>
        <div className="flex items-center gap-3 px-5 py-3 hairline-t">
          <span className="text-[12px] muted flex-1">Drag a widget to place it on the desktop, or click to add it.</span>
          <button className="btn primary" onClick={() => set({ widgetGallery: false })}>Done</button>
        </div>
      </div>
    </div>
  );
}
