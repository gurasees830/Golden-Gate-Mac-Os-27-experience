import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { usePresence } from 'framer-motion';
import { gsap } from 'gsap';
import type { WindowState } from '../types';
import { getApp } from '../lib/appRegistry';
import { MENUBAR_H, hasCloseGuard, tileFrame, useWindows, type TileTarget } from '../stores/windows';
import { useSettings } from '../stores/settings';
import { useSystem } from '../stores/system';
import { WindowContext, TitleBar, type WindowCtx } from './windowContext';
import { deskSize, dockEls, dockTarget, pt, rectToDesk, takeOpenOrigin } from '../lib/screen';
import { captureElement, setThumb } from '../lib/capture';
import { genieSupported, playGenie, type GenieRect } from '../lib/genie';
import { springs } from '../lib/spring';
import { mods } from '../lib/keys';
import { glide, registerWindow } from './stage';
import { ErrorBoundary } from './ErrorBoundary';
import { useDockTiles } from './dockTiles';
import { useKeyboardFocus } from './keyboardFocus';

/**
 * Fallback genie for browsers that can't hand us a picture of the window: compositor-friendly 3D
 * transforms on the live element. `dx`/`dy` point from the window's top centre to the Dock tile.
 */
function tiltTimeline(el: HTMLElement, dx: number, dy: number, h: number) {
  const bend = (Math.atan2(dx * 0.45, h) * 180) / Math.PI;
  const tl = gsap.timeline({ defaults: { force3D: true } });
  tl.set(el, { transformOrigin: '50% 0%', transformPerspective: 1400 })
    .to(el, { skewX: Math.max(-35, Math.min(35, bend)), rotationX: 34, scaleX: 0.8, x: dx * 0.12, duration: 0.2, ease: 'sine.in' }, 0)
    .to(el, { x: dx, y: dy, skewX: 0, rotationX: 62, scaleX: 0.08, scaleY: 0.04, opacity: 0.25, duration: 0.32, ease: 'power3.in' }, 0.12);
  return tl;
}

/** Where a minimised window's picture sits inside its Dock tile (or the app's icon). */
function tileRect(key: string, fallback: string, aspect: number): GenieRect {
  const el = dockEls.get(key);
  const live = el?.isConnected ? el : dockEls.get(fallback);
  if (!live?.isConnected) {
    const t = dockTarget(key, fallback);
    return { x: t.x - 20, y: t.y - 14, w: 40, h: 28 };
  }
  const r = rectToDesk(live.getBoundingClientRect());
  const box = Math.max(12, Math.min(r.w, r.h)) * 0.86;
  const w = aspect >= 1 ? box : box * aspect;
  const h = aspect >= 1 ? box / aspect : box;
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h };
}

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Snap = Exclude<TileTarget, 'center'>;

export const tilePreviewBus = { set: (_r: { x: number; y: number; w: number; h: number; from?: { x: number; y: number; w: number; h: number } } | null) => {} };

/** Which tile the pointer is asking for while a window is dragged to a screen edge or corner. */
function snapAt(x: number, y: number, d: { w: number; h: number }): Snap | null {
  const corner = 90;
  const l = x <= 3;
  const r = x >= d.w - 4;
  const t = y <= MENUBAR_H + 1;
  if (l || r) {
    if (y < MENUBAR_H + corner) return l ? 'tl' : 'tr';
    if (y > d.h - corner) return l ? 'bl' : 'br';
    return l ? 'left' : 'right';
  }
  return t ? 'fill' : null;
}

function WindowImpl({ win, focused }: { win: WindowState; focused: boolean }) {
  const def = getApp(win.appId)!;
  const ref = useRef<HTMLDivElement>(null);
  const [isPresent, safeToRemove] = usePresence();
  const reduceMotion = useSettings((s) => s.accessibility.reduceMotion || s.battery.lowPower);
  const tiling = useSettings((s) => s.desktop.tiling);
  const { focus, close, minimize, toggleMaximize, toggleFullscreen, setBounds, tile } = useWindows.getState();
  const [tucked, setTucked] = useState(win.minimized); // fully inside the Dock
  const firstRender = useRef(true);

  useLayoutEffect(() => registerWindow(win.id, ref.current!), [win.id]);
  useKeyboardFocus(ref, focused && !win.minimized && !win.hidden);

  // The glass blur is switched off while a window moves: blurring a moving layer repaints it every frame.
  const animRef = useRef(false);
  const flying = (on: boolean) => {
    animRef.current = on;
    ref.current?.classList.toggle('animating', on);
  };
  const tween = useRef<gsap.core.Tween | gsap.core.Timeline | null>(null);

  // open: grow into place, from the icon that was double-clicked when there is one
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion || win.minimized) return;
    const from = takeOpenOrigin();
    const b = win.bounds;
    const start = from ? { opacity: 0, x: from.x - (b.x + b.w / 2), y: from.y - (b.y + b.h / 2), scale: 0.12 } : { opacity: 0, scale: 0.9, y: 10 };
    gsap.set(el, { ...start, transformOrigin: '50% 50%' });
    flying(true);
    // Two frames to paint the new window while it is still invisible, so that one-off cost lands
    // before the motion starts instead of stalling it half-way.
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        const slow = mods.shift ? 6 : 1;
        const tl = gsap.timeline({
          onComplete: () => {
            gsap.set(el, { clearProps: 'transform,opacity,transformOrigin' });
            flying(false);
          },
        });
        tl.to(el, { x: 0, y: 0, scale: 1, duration: (from ? 0.42 : 0.34) * slow, ease: 'expo.out', force3D: true }, 0).to(el, { opacity: 1, duration: 0.16 * slow, ease: 'power1.out' }, 0);
        tween.current = tl;
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      tween.current?.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // close: shrink and fade, then let AnimatePresence remove the window.
  // The red button starts this in the click itself, before React re-renders, so the window reacts
  // on the very next frame; keyboard and menu closes start it before the next paint.
  const exit = useRef<{ started: boolean; done: boolean; remove?: () => void }>({ started: false, done: false });
  const startExit = (then?: () => void) => {
    const el = ref.current;
    if (!el || exit.current.started) return;
    exit.current.started = true;
    tween.current?.kill();
    el.classList.add('animating'); // direct: the element's props are frozen once it leaves the tree
    el.style.pointerEvents = 'none';
    gsap.to(el, {
      opacity: 0,
      scale: 0.93,
      duration: mods.shift ? 1 : 0.17,
      ease: 'power2.out',
      force3D: true,
      onComplete: () => {
        exit.current.done = true;
        exit.current.remove?.();
        then?.();
      },
    });
  };
  useLayoutEffect(() => {
    if (isPresent) return;
    exit.current.remove = safeToRemove;
    setThumb(win.id, null);
    // AnimatePresence ignores a removal signalled in the same commit as the exit, so wait a frame
    if (reduceMotion || exit.current.done || win.minimized) {
      requestAnimationFrame(() => safeToRemove?.());
      return;
    }
    startExit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);

  // Minimise into the Dock and back. The Dock adds the tile the moment the window is minimised and
  // makes room for it while the window is still pouring in, as macOS does.
  const flight = useRef(0);
  useLayoutEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      if (win.minimized) useDockTiles.getState().land(win.id);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const mine = ++flight.current;
    const alive = () => mine === flight.current && el.isConnected;
    const { minimizeEffect, minimizeToApp, position } = useSettings.getState().dock;
    const b = win.bounds;
    const key = minimizeToApp ? win.appId : `min:${win.id}`;
    const target = () => tileRect(key, win.appId, b.w / b.h);
    const tiles = useDockTiles.getState();
    const ms = 470 * (mods.shift ? 6 : 1);
    const parent = el.parentElement!;
    tween.current?.kill();

    if (win.minimized) {
      const finish = () => {
        el.style.visibility = 'hidden';
        el.style.pointerEvents = '';
        gsap.set(el, { clearProps: 'transform,opacity,transformOrigin' });
        flying(false);
        setTucked(true);
        tiles.land(win.id);
      };
      if (reduceMotion) return finish();
      el.style.pointerEvents = 'none';
      tiles.takeOff(win.id);
      void (async () => {
        const shot = await captureElement(el, b.w, b.h);
        if (shot) setThumb(win.id, shot);
        if (!alive()) return;
        if (minimizeEffect === 'genie' && shot && genieSupported()) {
          await playGenie({ parent, shot, win: b, tile: target, side: position, screen: deskSize(), ms, onStart: () => (el.style.visibility = 'hidden') });
          if (alive()) finish();
          return;
        }
        flying(true);
        const t = target();
        const dx = t.x + t.w / 2 - (b.x + b.w / 2);
        const tl =
          minimizeEffect === 'genie'
            ? tiltTimeline(el, dx, t.y + t.h / 2 - b.y, b.h)
            : gsap.timeline({ defaults: { force3D: true } }).to(el, { x: dx, y: t.y + t.h / 2 - (b.y + b.h / 2), scale: Math.max(0.03, t.w / b.w), duration: 0.32, ease: 'power2.in' }).to(el, { opacity: 0, duration: 0.08 }, '-=0.08');
        tl.eventCallback('onComplete', () => alive() && finish());
        tween.current = tl;
      })();
      return;
    }

    const show = () => {
      el.style.visibility = 'visible';
      gsap.set(el, { clearProps: 'transform,opacity,transformOrigin' });
      flying(false);
      setTucked(false);
    };
    if (reduceMotion) return show();
    // the tile is leaving the Dock already: aim at where it was
    const from = tiles.lastRect(win.id) ?? target();
    void (async () => {
      const shot = minimizeEffect === 'genie' && genieSupported() ? await captureElement(el, b.w, b.h) : null;
      if (!alive()) return;
      if (shot) {
        const aspect = b.w / b.h;
        const box = Math.min(from.w, from.h) * 0.86;
        const w = aspect >= 1 ? box : box * aspect;
        const h = aspect >= 1 ? box / aspect : box;
        const t = { x: from.x + from.w / 2 - w / 2, y: from.y + from.h / 2 - h / 2, w, h };
        await playGenie({ parent, shot, win: b, tile: () => t, side: position, screen: deskSize(), ms: ms * 0.92, reverse: true });
        if (alive()) show();
        return;
      }
      el.style.visibility = 'visible';
      flying(true);
      const dx = from.x + from.w / 2 - (b.x + b.w / 2);
      const tl = minimizeEffect === 'genie' ? tiltTimeline(el, dx, from.y + from.h / 2 - b.y, b.h) : gsap.timeline().to(el, { x: dx, y: from.y + from.h / 2 - (b.y + b.h / 2), scale: Math.max(0.03, from.w / b.w), opacity: 0.4, duration: 0.32, ease: 'power2.in', force3D: true });
      tl.progress(1).timeScale(1.12).reverse();
      tl.eventCallback('onReverseComplete', () => alive() && show());
      tween.current = tl;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.minimized]);

  // Zoom, tiling and full-screen changes glide to the new frame (drags and resizes don't).
  const interacting = useRef(false);
  const lastBounds = useRef({ bounds: win.bounds, fullscreen: win.fullscreen });
  useLayoutEffect(() => {
    const was = lastBounds.current;
    lastBounds.current = { bounds: win.bounds, fullscreen: win.fullscreen };
    if (was.bounds === win.bounds || interacting.current || win.minimized) return;
    glide(win.id, was.bounds, win.bounds, was.fullscreen !== win.fullscreen ? { response: 0.52, damping: 0.94 } : springs.window);
  }, [win.bounds, win.fullscreen, win.id, win.minimized]);
  const endInteraction = () => setTimeout(() => (interacting.current = false), 60);

  const startDrag = useCallback(
    (e: RPE) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('button,input,textarea,select,a,[data-no-drag],[contenteditable="true"]')) return;
      if (win.fullscreen) return;
      const p = pt(e);
      let { x, y, w, h } = win.bounds;
      const d = { sx: p.x, sy: p.y, bx: x, by: y, w, h, moved: false, snap: null as Snap | null };
      interacting.current = true;
      const el = ref.current!;
      document.documentElement.dataset.dragging = 'window'; // frames under the pointer must not swallow the drag
      const onMove = (ev: PointerEvent) => {
        const q = pt(ev);
        let nx = d.bx + (q.x - d.sx);
        let ny = d.by + (q.y - d.sy);
        if (!d.moved && Math.hypot(q.x - d.sx, q.y - d.sy) < 3) return;
        if (!d.moved) {
          d.moved = true;
          // dragging a zoomed or tiled window restores its previous size under the cursor
          const cur = useWindows.getState().windows.find((x0) => x0.id === win.id);
          if (cur?.prevBounds && (cur.maximized || Math.abs(cur.bounds.w - cur.prevBounds.w) > 2 || Math.abs(cur.bounds.h - cur.prevBounds.h) > 2)) {
            const pw = cur.prevBounds.w;
            const ratio = (d.sx - d.bx) / d.w;
            const from = { x: d.bx, y: d.by, w: d.w, h: d.h };
            d.bx = q.x - pw * ratio;
            d.w = pw;
            d.h = cur.prevBounds.h;
            el.style.width = `${pw}px`;
            el.style.height = `${d.h}px`;
            d.sx = q.x;
            nx = d.bx;
            glide(win.id, from, { x: nx, y: ny, w: d.w, h: d.h }, springs.snappy);
          }
        }
        const ds = deskSize();
        nx = Math.max(-d.w + 90, Math.min(ds.w - 90, nx));
        ny = Math.max(MENUBAR_H, Math.min(ds.h - 50, ny));
        el.style.left = `${nx}px`;
        el.style.top = `${ny}px`;
        x = nx;
        y = ny;
        w = d.w;
        h = d.h;
        if (tiling && def.window.resizable !== false) {
          const snap = snapAt(q.x, q.y, ds);
          if (snap !== d.snap) {
            d.snap = snap;
            tilePreviewBus.set(snap ? { ...tileFrame(snap), from: { x, y, w, h } } : null);
          }
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        delete document.documentElement.dataset.dragging;
        tilePreviewBus.set(null);
        if (!d.moved) {
          interacting.current = false;
          return;
        }
        const frame = { x, y, w, h };
        const cur = useWindows.getState().windows.find((x0) => x0.id === win.id);
        const keepPrev = !cur?.maximized && cur?.prevBounds && Math.abs(cur.prevBounds.w - w) >= 2 ? cur.prevBounds : undefined;
        useWindows.setState((s) => ({ windows: s.windows.map((ww) => (ww.id === win.id ? { ...ww, bounds: frame, maximized: false, prevBounds: keepPrev } : ww)) }));
        if (d.snap) {
          const snap = d.snap;
          // commit the dropped frame first so the tile glides from under the pointer
          requestAnimationFrame(() => {
            interacting.current = false;
            tile(win.id, snap);
          });
        } else endInteraction();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [win.bounds, win.fullscreen, win.id, tiling, tile, def],
  );

  const startResize = (edge: Edge) => (e: RPE) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    focus(win.id);
    interacting.current = true;
    document.documentElement.dataset.dragging = 'resize';
    const p0 = pt(e);
    const b0 = { ...win.bounds };
    const minW = def.window.minWidth;
    const minH = def.window.minHeight;
    const el = ref.current!;
    let nb = { ...b0 };
    const onMove = (ev: PointerEvent) => {
      const p = pt(ev);
      const dx = p.x - p0.x;
      const dy = p.y - p0.y;
      nb = { ...b0 };
      const both = ev.altKey ? 2 : 1; // ⌥ resizes from the centre
      if (edge.includes('e')) nb.w = Math.max(minW, b0.w + dx * both);
      if (edge.includes('s')) nb.h = Math.max(minH, b0.h + dy * both);
      if (edge.includes('w')) {
        nb.w = Math.max(minW, b0.w - dx * both);
        nb.x = b0.x + (b0.w - nb.w);
      }
      if (edge.includes('n')) {
        const ndy = Math.max(-(b0.y - MENUBAR_H), dy);
        nb.h = Math.max(minH, b0.h - ndy * both);
        nb.y = b0.y + (b0.h - nb.h);
      }
      if (both === 2) {
        nb.x = b0.x + (b0.w - nb.w) / 2;
        nb.y = Math.max(MENUBAR_H, b0.y + (b0.h - nb.h) / 2);
      }
      el.style.left = `${nb.x}px`;
      el.style.top = `${nb.y}px`;
      el.style.width = `${nb.w}px`;
      el.style.height = `${nb.h}px`;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      delete document.documentElement.dataset.dragging;
      setBounds(win.id, nb);
      endInteraction();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const ctx: WindowCtx = useMemo(
    () => ({
      win,
      focused,
      startDrag,
      close: () => {
        // Fade first, then update the store: the Dock, menu bar and the window behind re-render
        // once the window is already invisible instead of in the middle of the animation.
        if (!reduceMotion && !win.fullscreen && !hasCloseGuard(win.id)) startExit(() => void close(win.id));
        else void close(win.id);
      },
      minimize: () => minimize(win.id),
      zoom: () => (win.fullscreen ? toggleFullscreen(win.id) : toggleMaximize(win.id)),
      fullscreen: () => toggleFullscreen(win.id),
      resizable: def.window.resizable !== false,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [win, focused, startDrag, close, minimize, toggleMaximize, toggleFullscreen, reduceMotion],
  );

  const Comp = def.component;
  const content = useMemo(() => <Comp win={win} />, [Comp, win]);
  const resizable = def.window.resizable !== false && !win.fullscreen;
  const b = win.bounds;
  const edges: [Edge, React.CSSProperties][] = [
    ['n', { top: -3, left: 12, right: 12, height: 6, cursor: 'var(--cur-ns, ns-resize)' }],
    ['s', { bottom: -3, left: 12, right: 12, height: 7, cursor: 'var(--cur-ns, ns-resize)' }],
    ['e', { right: -3, top: 12, bottom: 12, width: 7, cursor: 'var(--cur-ew, ew-resize)' }],
    ['w', { left: -3, top: 12, bottom: 12, width: 7, cursor: 'var(--cur-ew, ew-resize)' }],
    ['ne', { right: -4, top: -4, width: 16, height: 16, cursor: 'var(--cur-nesw, nesw-resize)' }],
    ['nw', { left: -4, top: -4, width: 16, height: 16, cursor: 'var(--cur-nwse, nwse-resize)' }],
    ['se', { right: -4, bottom: -4, width: 16, height: 16, cursor: 'var(--cur-nwse, nwse-resize)' }],
    ['sw', { left: -4, bottom: -4, width: 16, height: 16, cursor: 'var(--cur-nesw, nesw-resize)' }],
  ];
  // a window on its way to the Dock keeps its active look, and so does its picture there
  const active = focused || win.minimized;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={win.title}
      data-window-id={win.id}
      className={`window ${active ? 'focused' : ''} ${win.fullscreen ? 'fullscreen' : ''} ${win.hidden ? 'win-hidden' : ''} ${animRef.current ? 'animating' : ''}`}
      style={{
        left: b.x,
        top: b.y,
        width: b.w,
        height: b.h,
        zIndex: win.fullscreen ? 5000 + win.z : win.z,
        visibility: tucked ? 'hidden' : 'visible',
        pointerEvents: win.minimized ? 'none' : 'auto',
        background: def.window.background,
      }}
      onPointerDownCapture={() => {
        if (!focused) focus(win.id);
        useSystem.getState().set({ activeMenu: null, contextMenu: null });
      }}
    >
      <WindowContext.Provider value={ctx}>
        <ErrorBoundary appName={def.name} onClose={() => void close(win.id, true)}>
          <Suspense fallback={<div className="flex-1 grid place-items-center"><div className="spinner" /></div>}>
            {def.window.chrome === 'standard' ? (
              <>
                <TitleBar className="chrome hairline-b" height={38} />
                <div className="flex-1 min-h-0 flex flex-col">{content}</div>
              </>
            ) : (
              content
            )}
          </Suspense>
        </ErrorBoundary>
      </WindowContext.Provider>
      <div className="window-rim" aria-hidden="true" />
      {resizable && !win.minimized && edges.map(([edge, st]) => <div key={edge} className="resize-handle" style={st} onPointerDown={startResize(edge)} />)}
    </div>
  );
}

export const Window = memo(WindowImpl);
