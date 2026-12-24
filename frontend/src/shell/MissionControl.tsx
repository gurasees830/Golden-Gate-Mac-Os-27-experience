import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minimize2, Plus, X } from 'lucide-react';
import { useSystem } from '../stores/system';
import { useWindows, type Space } from '../stores/windows';
import { appName } from '../lib/appRegistry';
import { AppIcon } from '../icons/AppIcon';
import { deskSize, pt } from '../lib/screen';
import { captureElement, getThumb, onThumbs, setThumb } from '../lib/capture';
import { useResolvedWallpaper } from './Wallpaper';
import { MISSION_BAR, dragWindowTo, releaseWindow, useStage, windowEl } from './stage';
import type { WindowState } from '../types';

const THUMB_H = 92;

/** A window's picture inside a Space preview. */
function MiniWindow({ win, k }: { win: WindowState; k: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const thumb = getThumb(win.id);
  useEffect(() => {
    if (!thumb || !ref.current) return;
    // the Dock may be showing the same picture, so draw a copy
    const c = document.createElement('canvas');
    c.width = thumb.width;
    c.height = thumb.height;
    c.getContext('2d')!.drawImage(thumb, 0, 0);
    c.className = 'w-full h-full block';
    ref.current.replaceChildren(c);
  }, [thumb]);
  const b = win.bounds;
  return (
    <div className="mini-window" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, zIndex: win.z }}>
      {thumb ? <div ref={ref} className="w-full h-full" /> : <div className="mini-plain"><AppIcon id={win.appId} size={18} /></div>}
    </div>
  );
}

/** The bar of Spaces across the top: names only at first, previews once the pointer gets there. */
function SpacesBar({ dropOn }: { dropOn: string | null }) {
  const open = useSystem((s) => s.missionBar);
  const spaces = useWindows((s) => s.spaces);
  const space = useWindows((s) => s.space);
  const windows = useWindows((s) => s.windows);
  const wall = useResolvedWallpaper();
  const d = deskSize();
  const k = THUMB_H / d.h;
  const w = d.w * k;
  const desks = spaces.filter((s) => s.kind === 'desktop');
  const set = useSystem((s) => s.set);
  const nameOf = (s: Space) => (s.kind === 'desktop' ? (desks.length > 1 || spaces.length > 1 ? `Desktop ${desks.indexOf(s) + 1}` : 'Desktop') : appName(windows.find((x) => x.id === s.winId)?.appId ?? ''));
  return (
    <motion.div
      className="mission-bar lg lg-flat"
      data-open={open}
      initial={{ y: -MISSION_BAR.open }}
      animate={{ y: 0, height: open ? MISSION_BAR.open : MISSION_BAR.closed }}
      exit={{ y: -MISSION_BAR.open }}
      transition={{ type: 'spring', duration: 0.42, bounce: 0.08 }}
      onPointerEnter={() => set({ missionBar: true })}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mission-spaces">
        <AnimatePresence initial={false}>
          {spaces.map((s) => (
            <motion.div
              key={s.id}
              layout
              data-space-id={s.kind === 'desktop' ? s.id : undefined}
              className="mission-space"
              data-current={s.id === space}
              data-drop={dropOn === s.id}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ type: 'spring', duration: 0.42, bounce: 0.16 }}
            >
              <button
                className="mission-thumb"
                aria-label={`Go to ${nameOf(s)}`}
                style={{ width: open ? w : 0, height: open ? THUMB_H : 0, opacity: open ? 1 : 0 }}
                onClick={() => {
                  useWindows.getState().setSpace(s.id);
                  set({ mission: null });
                }}
              >
                <span className="absolute inset-0 bg-cover bg-center" style={{ background: s.kind === 'fullscreen' ? '#000' : wall.url ? `url("${wall.url.replace('.jpg', '-thumb.jpg')}") center/cover` : wall.color ?? '#223' }} />
                {windows
                  .filter((x) => x.space === s.id && !x.minimized && !x.hidden)
                  .map((x) => (
                    <MiniWindow key={x.id} win={x} k={k} />
                  ))}
              </button>
              <button className="mission-name" onClick={() => { useWindows.getState().setSpace(s.id); set({ mission: null }); }}>
                {nameOf(s)}
              </button>
              {open && (s.kind === 'fullscreen' || desks.length > 1) && (
                <button className="mission-close" aria-label={s.kind === 'fullscreen' ? `Exit full screen for ${nameOf(s)}` : `Remove ${nameOf(s)}`} onClick={() => useWindows.getState().removeSpace(s.id)}>
                  {s.kind === 'fullscreen' ? <Minimize2 size={10} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <button className="mission-add" data-space-add data-drop={dropOn === 'new'} aria-label="Add a desktop" onClick={() => { set({ missionBar: true }); useWindows.getState().addSpace(); }}>
        <Plus size={18} strokeWidth={2.2} />
      </button>
    </motion.div>
  );
}

/**
 * Mission Control and App Exposé. The windows themselves are flown into place by the stage; this
 * layer sits over them for highlighting, picking, and dragging a window to another desktop.
 */
export function MissionControl() {
  const mission = useSystem((s) => s.mission);
  const set = useSystem((s) => s.set);
  const slots = useStage((s) => s.slots);
  const windows = useWindows((s) => s.windows);
  const activeApp = useWindows((s) => s.activeApp);
  const [hover, setHover] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [, bump] = useState(0);
  useEffect(() => onThumbs(() => bump((n) => n + 1)), []);

  const close = useCallback(() => set({ mission: null, missionBar: false }), [set]);
  const pick = useCallback(
    (id: string) => {
      useWindows.getState().focus(id);
      close();
    },
    [close],
  );

  useEffect(() => {
    if (!mission) {
      setHover(null);
      set({ missionBar: false });
      return;
    }
    set({ activeMenu: null, contextMenu: null, controlCenter: false, notificationCenter: false, spotlight: false, launchpad: false, showDesktop: false });
    // Pictures for the Space previews, taken once the windows have landed so they don't slow the opening.
    let alive = true;
    const timer = setTimeout(async () => {
      for (const w of useWindows.getState().windows) {
        if (!alive || w.minimized) continue;
        const el = windowEl(w.id);
        if (el) {
          const shot = await captureElement(el, w.bounds.w, w.bounds.h, 0.5);
          if (shot && alive) setThumb(w.id, shot);
        }
        await new Promise((r) => setTimeout(r, 16));
      }
    }, 460);
    const key = (e: KeyboardEvent) => {
      const ids = useStage.getState().slots.map((s) => s.id);
      if (e.key === 'Escape') close();
      else if (e.key === 'Enter' && hoverRef.current) pick(hoverRef.current);
      else if (e.key.startsWith('Arrow') && !e.ctrlKey && ids.length) {
        const all = useStage.getState().slots;
        const cur = all.find((s) => s.id === hoverRef.current);
        if (!cur) return setHover(ids[0]);
        const c = { x: cur.x + cur.w / 2, y: cur.y + cur.h / 2 };
        const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]!;
        const next = all
          .filter((s) => s.id !== cur.id)
          .map((s) => ({ s, dx: s.x + s.w / 2 - c.x, dy: s.y + s.h / 2 - c.y }))
          .filter((o) => o.dx * dir[0] + o.dy * dir[1] > 8)
          .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0];
        if (next) setHover(next.s.id);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('keydown', key, true);
    };
  }, [mission, close, pick, set]);
  const hoverRef = useRef(hover);
  hoverRef.current = hover;

  const startDrag = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p0 = pt(e);
    const slot = slots.find((s) => s.id === id)!;
    let on = false;
    let over: string | null = null;
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      if (!on && Math.hypot(p.x - p0.x, p.y - p0.y) < 6) return;
      if (!on) {
        on = true;
        document.documentElement.dataset.missionDrag = '1'; // the window floats over the Spaces bar
        setDragId(id);
        set({ missionBar: true });
        useWindows.setState((s) => ({ topZ: s.topZ + 1, windows: s.windows.map((w) => (w.id === id ? { ...w, z: s.topZ + 1 } : w)) }));
      }
      // shrink towards preview size as it nears the Spaces bar
      const t = Math.max(0, Math.min(1, (p0.y - p.y) / Math.max(60, p0.y - MISSION_BAR.open)));
      const w = useWindows.getState().windows.find((x) => x.id === id)!;
      const mini = (THUMB_H / deskSize().h) * 1.15;
      dragWindowTo(id, p, slot.scale + (Math.min(mini, 200 / w.bounds.w) - slot.scale) * t * t);
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map((el) => (el as HTMLElement).closest?.('[data-space-id],[data-space-add]') as HTMLElement | null).find(Boolean);
      const next = hit ? hit.dataset.spaceId ?? 'new' : null;
      if (next !== over) setDropOn((over = next));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      delete document.documentElement.dataset.missionDrag;
      setDragId(null);
      setDropOn(null);
      if (!on) return pick(id);
      const ws = useWindows.getState();
      if (over && over !== ws.space) ws.moveToSpace(id, over === 'new' ? ws.addSpace() : over);
      releaseWindow(id);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const minis = useMemo(() => (mission === 'app' ? windows.filter((w) => w.minimized && w.appId === activeApp) : []), [mission, windows, activeApp]);

  return (
    <>
      <AnimatePresence>{mission === 'all' && <SpacesBar key="bar" dropOn={dropOn} />}</AnimatePresence>
      {mission && (
        <div className="mission-layer" role="dialog" aria-label={mission === 'all' ? 'Mission Control' : 'App Exposé'} onPointerDown={close}>
          {slots.map((s) => {
            const w = windows.find((x) => x.id === s.id);
            if (!w) return null;
            return (
              <button
                key={s.id}
                className="mission-slot"
                data-hot={hover === s.id && !dragId}
                aria-label={`${w.title} — ${appName(w.appId)}`}
                style={{ left: s.x, top: s.y, width: s.w, height: s.h, cursor: 'inherit' }}
                onPointerEnter={() => !dragId && setHover(s.id)}
                onPointerLeave={() => setHover((h) => (h === s.id ? null : h))}
                onPointerDown={(e) => startDrag(e, s.id)}
              >
                <span className="mission-label">
                  <AppIcon id={w.appId} size={20} />
                  <span className="truncate">{w.title}</span>
                </span>
              </button>
            );
          })}
          {!slots.length && <div className="mission-empty">{mission === 'all' ? 'No Open Windows' : 'No Available Windows'}</div>}
          {minis.length > 0 && (
            <div className="mission-minis" onPointerDown={(e) => e.stopPropagation()}>
              {minis.map((w) => (
                <button key={w.id} onClick={() => { close(); useWindows.getState().restore(w.id); }}>
                  <AppIcon id={w.appId} size={34} />
                  <span className="truncate max-w-[120px]">{w.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** Stage Manager: buttons over the tilted stacks on the side of the screen. */
export function StageStrip() {
  const strip = useStage((s) => s.strip);
  const mission = useSystem((s) => s.mission);
  const show = useSystem((s) => s.showDesktop);
  if (mission || show || !strip.length) return null;
  return (
    <div className="stage-strip" aria-label="Recent apps">
      {strip.map((g) => (
        <button
          key={g.appId}
          className="stage-group"
          aria-label={`Switch to ${appName(g.appId)}`}
          style={{ left: g.rect.x - 6, top: g.rect.y - 8, width: g.rect.w + 26, height: g.rect.h + 16 }}
          onClick={() => useWindows.getState().focus(g.winIds[0])}
        >
          <span className="stage-icon">
            <AppIcon id={g.appId} size={34} />
          </span>
          <span className="stage-name">{appName(g.appId)}</span>
        </button>
      ))}
    </div>
  );
}
