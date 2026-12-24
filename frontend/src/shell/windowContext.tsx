import { createContext, useContext, useEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, X } from 'lucide-react';
import type { MenuDef, WindowState } from '../types';
import { setCloseGuard, useWindows } from '../stores/windows';
import { useSystem } from '../stores/system';
import { useSettings } from '../stores/settings';
import { mods, onMods } from '../lib/keys';
import { deskSize, rectToDesk } from '../lib/screen';

export interface WindowCtx {
  win: WindowState;
  focused: boolean;
  startDrag: (e: RPE) => void;
  close: () => void;
  minimize: () => void;
  zoom: () => void;
  fullscreen: () => void;
  resizable: boolean;
}

export const WindowContext = createContext<WindowCtx | null>(null);

export function useWindow(): WindowCtx {
  const ctx = useContext(WindowContext);
  if (!ctx) throw new Error('useWindow must be used inside a window');
  return ctx;
}

/** Register app-specific menu bar menus for this window. */
export function useMenus(menus: MenuDef[], deps: unknown[] = []) {
  const { win } = useWindow();
  const register = useSystem((s) => s.registerMenus);
  const unregister = useSystem((s) => s.unregisterMenus);
  useEffect(() => {
    register(win.id, menus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.id, ...deps]);
  useEffect(() => () => unregister(win.id), [win.id, unregister]);
}

/** Ask before closing (e.g. unsaved changes). Return true to allow the close. */
export function useCloseGuard(guard: (() => Promise<boolean>) | null) {
  const { win } = useWindow();
  const ref = useRef(guard);
  ref.current = guard;
  useEffect(() => {
    setCloseGuard(win.id, ref.current ? () => (ref.current ? ref.current() : Promise.resolve(true)) : null);
    return () => setCloseGuard(win.id, null);
  }, [win.id, !!guard]);
}

export function useWindowTitle(title: string) {
  const { win } = useWindow();
  const setTitle = useWindows((s) => s.setTitle);
  useEffect(() => {
    setTitle(win.id, title);
  }, [title, win.id, setTitle]);
}

/** Little pictures of screen layouts for the green button's menu. */
function LayoutGlyph({ kind }: { kind: string }) {
  const cells: Record<string, [number, number, number, number, number?][]> = {
    left: [[2, 2, 9, 12]], right: [[13, 2, 9, 12]], top: [[2, 2, 20, 5]], bottom: [[2, 9, 20, 5]],
    fill: [[2, 2, 20, 12]], sides: [[2, 2, 9, 12], [13, 2, 9, 12, 0.5]], quarters: [[2, 2, 9, 5], [13, 2, 9, 5, 0.5], [2, 9, 9, 5, 0.5], [13, 9, 9, 5, 0.5]], center: [[6, 4, 12, 8]],
  };
  return (
    <svg width="30" height="20" viewBox="0 0 24 16" aria-hidden="true">
      <rect x=".6" y=".6" width="22.8" height="14.8" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".55" />
      {cells[kind].map(([x, y, w, h, o], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} rx="1.4" fill="currentColor" opacity={o ?? 0.95} />
      ))}
    </svg>
  );
}

/** Resting the pointer on the green button offers tiling, like on a Mac. */
function TileMenu({ at, win, onClose, onEnter }: { at: { x: number; y: number }; win: WindowState; onClose: () => void; onEnter: () => void }) {
  const ws = useWindows.getState();
  const spaces = useWindows((s) => s.spaces);
  const desks = spaces.filter((s) => s.kind === 'desktop');
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const host = document.getElementById('overlay-root');
  if (!host) return null;
  const btn = (kind: string, label: string, fn: () => void) => (
    <button key={kind} className="tile-btn" title={label} aria-label={label} onClick={go(fn)}>
      <LayoutGlyph kind={kind} />
    </button>
  );
  return createPortal(
    <div className="tile-menu lg lg-panel" style={{ left: at.x, top: at.y }} onPointerEnter={onEnter} onPointerLeave={onClose} onPointerDown={(e) => e.stopPropagation()}>
      <div className="tile-title">Move &amp; Resize</div>
      <div className="tile-row">
        {btn('left', 'Left', () => ws.tile(win.id, 'left'))}
        {btn('right', 'Right', () => ws.tile(win.id, 'right'))}
        {btn('top', 'Top', () => ws.tile(win.id, 'top'))}
        {btn('bottom', 'Bottom', () => ws.tile(win.id, 'bottom'))}
      </div>
      <div className="tile-title">Fill &amp; Arrange</div>
      <div className="tile-row">
        {btn('fill', 'Fill', () => ws.tile(win.id, 'fill'))}
        {btn('sides', 'Left & Right', () => ws.arrange(win.id, 'sides'))}
        {btn('quarters', 'Quarters', () => ws.arrange(win.id, 'quarters'))}
        {btn('center', 'Center', () => ws.tile(win.id, 'center'))}
      </div>
      <div className="menu-sep !mx-0" />
      <button className="tile-line" onClick={go(() => ws.toggleFullscreen(win.id))}>{win.fullscreen ? 'Exit Full Screen' : 'Full Screen'}</button>
      {!win.fullscreen && desks.length > 1 && desks.map((s, i) => s.id !== win.space && (
        <button key={s.id} className="tile-line" onClick={go(() => ws.moveToSpace(win.id, s.id))}>Move to Desktop {i + 1}</button>
      ))}
    </div>,
    host,
  );
}

export function TrafficLights({ className = '' }: { className?: string }) {
  const { win, close, minimize, zoom, fullscreen, resizable } = useWindow();
  const [alt, setAlt] = useState(mods.alt);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef(0);
  useEffect(() => onMods(() => setAlt(mods.alt)), []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      setMenu(null);
    }, 220);
  };
  // A quick press springs back; the light also follows a drag a little, like a drop of glass.
  const press = (e: RPE<HTMLButtonElement>) => {
    const el = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      const d = Math.hypot(dx, dy) || 1;
      const pull = 5 * (1 - 1 / (d / 26 + 1));
      const a = Math.atan2(dy, dx);
      const k = Math.min(0.3, d / 160);
      el.style.transform = `translate(${(dx / d) * pull}px, ${(dy / d) * pull}px) rotate(${a}rad) scale(${1.22 + k}, ${1.22 - k * 0.6}) rotate(${-a}rad)`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.style.transform = '';
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className={`traffic ${className}`} data-no-drag onDoubleClick={(e) => e.stopPropagation()}>
      <button className="tl-close" aria-label="Close" onPointerDown={press} onClick={close}>
        <X size={9} strokeWidth={3} />
        {win.dirty && <span className="dirty-dot" />}
      </button>
      <button className="tl-min" aria-label="Minimize" onPointerDown={press} onClick={minimize} disabled={win.fullscreen}>
        <Minus size={9} strokeWidth={3.2} />
      </button>
      <button
        className="tl-max"
        aria-label={win.fullscreen ? 'Exit Full Screen' : alt ? 'Zoom' : 'Enter Full Screen'}
        disabled={!resizable}
        onPointerDown={press}
        onPointerMove={(e) => {
          // needs an actual move, so a window that ends up under a resting pointer doesn't open it
          if (!resizable || menu || timer.current || e.buttons || Math.abs(e.movementX) + Math.abs(e.movementY) === 0) return;
          const r = rectToDesk(e.currentTarget.getBoundingClientRect());
          timer.current = window.setTimeout(() => setMenu({ x: Math.min(r.x - 14, deskSize().w - 220), y: r.y + r.h + 9 }), 520);
        }}
        onPointerLeave={leave}
        onClick={(e) => {
          clearTimeout(timer.current);
          timer.current = 0;
          setMenu(null);
          // as on a Mac: click for full screen, ⌥-click to zoom
          if (e.altKey && !win.fullscreen) zoom();
          else fullscreen();
        }}
      >
        {alt && !win.fullscreen ? (
          <Plus size={9} strokeWidth={3.2} />
        ) : (
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" fill="currentColor">
            {win.fullscreen ? <path d="M.6 4.3h3.1v3.1zM7.4 3.7H4.3V.6z" /> : <path d="M1 2.6v4.4h4.4zM7 5.4V1H2.6z" />}
          </svg>
        )}
      </button>
      {menu && <TileMenu at={menu} win={win} onClose={() => { clearTimeout(timer.current); timer.current = 0; setMenu(null); }} onEnter={() => clearTimeout(timer.current)} />}
    </div>
  );
}

/** Draggable unified title/toolbar area. Children are toolbar contents. */
export function TitleBar({
  title,
  children,
  className = '',
  height = 52,
  showTitle = true,
  lightsSpacer,
  style,
  lights = true,
}: {
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  height?: number;
  showTitle?: boolean;
  lightsSpacer?: number;
  style?: React.CSSProperties;
  lights?: boolean;
}) {
  const { startDrag, win, zoom, minimize } = useWindow();
  const dbl = useSettings((s) => s.dock.titlebarDoubleClick);
  return (
    <div
      className={`titlebar ${className}`}
      style={{ height, ...style }}
      onPointerDown={startDrag}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button,input,textarea,select,[data-no-drag]')) return;
        if (dbl === 'zoom') zoom();
        else if (dbl === 'minimize') minimize();
      }}
    >
      {lights && <TrafficLights />}
      {lightsSpacer ? <div style={{ width: lightsSpacer }} /> : null}
      {showTitle && (
        <div className="titlebar-title pointer-events-none absolute left-1/2 -translate-x-1/2 max-w-[50%]">{title ?? win.title}</div>
      )}
      {children}
    </div>
  );
}

/** A plain drag region for custom layouts. */
export function DragRegion({ className = '', children, style }: { className?: string; children?: ReactNode; style?: React.CSSProperties }) {
  const { startDrag, zoom } = useWindow();
  return (
    <div
      className={className}
      style={style}
      onPointerDown={startDrag}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button,input,textarea,select,[data-no-drag]')) return;
        zoom();
      }}
    >
      {children}
    </div>
  );
}
