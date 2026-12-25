import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useNotifications } from '../stores/notifications';
import { useSystem } from '../stores/system';
import { useSettings } from '../stores/settings';
import { appName } from '../lib/appRegistry';
import { useDismiss, useLinger } from '../lib/presence';
import { AppIcon } from '../icons/AppIcon';
import { openApp } from './actions';
import { UNIT, type WidgetKind } from '../stores/widgets';
import { WidgetView } from './widgets/views';
import type { AppNotification } from '../types';

function ago(t: number) {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
}

function Card({ n, onOpen, onClose, compact }: { n: AppNotification; onOpen: () => void; onClose: () => void; compact?: boolean }) {
  const previews = useSettings((s) => s.notifications.previews);
  return (
    <div className="nc-card lg lg-panel" onClick={onOpen}>
      <div className="flex-none pt-[1px]">
        <AppIcon id={n.appId} size={38} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <div className="font-semibold text-[13px] truncate flex-1">{n.title}</div>
          <div className="text-[11px] muted flex-none">{ago(n.time)}</div>
        </div>
        {n.body && previews !== 'never' && <div className={`text-[12.5px] leading-snug ${compact ? 'line-clamp-2' : 'line-clamp-4'}`}>{n.body}</div>}
      </div>
      <button
        aria-label="Dismiss"
        className="nc-x glass-strong"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <X size={11} strokeWidth={3} />
      </button>
    </div>
  );
}

/** Drag or two-finger swipe to the right to send something away. */
function useSwipeAway(onAway: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const st = useRef({ x: 0, timer: 0, moved: false });
  const put = (x: number, live: boolean) => {
    const el = ref.current;
    if (!el) return;
    st.current.x = x;
    el.style.transition = live ? 'none' : 'translate var(--spring-snappy-ms) var(--spring-snappy), opacity .2s';
    el.style.translate = x ? `${x > 0 ? x : x / 6}px 0` : '';
    el.style.opacity = x > 0 ? String(1 - Math.min(0.8, x / 420)) : '';
  };
  const end = (v = 0) => {
    if (st.current.x > 110 || v > 0.7) onAway();
    else put(0, false);
  };
  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      let last = { x: x0, t: performance.now(), v: 0 };
      st.current.moved = false;
      const move = (ev: PointerEvent) => {
        const now = performance.now();
        last = { x: ev.clientX, t: now, v: (ev.clientX - last.x) / Math.max(1, now - last.t) };
        if (Math.abs(ev.clientX - x0) > 4) st.current.moved = true;
        if (st.current.moved) put(ev.clientX - x0, true);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (st.current.moved) end(last.v);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (st.current.moved) e.stopPropagation();
      st.current.moved = false;
    },
    onWheel: (e: React.WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      put(st.current.x - e.deltaX, true);
      clearTimeout(st.current.timer);
      st.current.timer = window.setTimeout(() => end(), 90);
    },
  };
}

function Banner({ n, leaving }: { n: AppNotification; leaving: boolean }) {
  const dismiss = useNotifications((s) => s.dismissBanner);
  const swipe = useSwipeAway(() => dismiss(n.id));
  return (
    <div {...swipe} className="banner" data-leaving={leaving}>
      <Card
        n={n}
        compact
        onOpen={() => {
          dismiss(n.id);
          openApp(n.open?.appId ?? n.appId, n.open?.args);
        }}
        onClose={() => dismiss(n.id)}
      />
    </div>
  );
}

export function Banners() {
  const banners = useNotifications((s) => s.banners);
  const items = useNotifications((s) => s.items);
  const ncOpen = useSystem((s) => s.notificationCenter);
  const [leaving, setLeaving] = useState<AppNotification[]>([]);
  const before = useRef<AppNotification[]>([]);
  const now = banners.map((id) => items.find((n) => n.id === id)).filter(Boolean) as AppNotification[];
  // A banner that has just been removed stays for a moment, so it can slide away.
  useLayoutEffect(() => {
    const gone = before.current.filter((n) => !banners.includes(n.id));
    before.current = banners.map((id) => useNotifications.getState().items.find((n) => n.id === id)).filter(Boolean) as AppNotification[];
    if (!gone.length) return;
    setLeaving((l) => [...l.filter((x) => !gone.some((g) => g.id === x.id)), ...gone]);
    setTimeout(() => setLeaving((l) => l.filter((x) => !gone.some((g) => g.id === x.id))), 260);
  }, [banners]);
  if (ncOpen) return null;
  return (
    <div className="absolute right-[10px] top-[38px] z-[9150] w-[350px] flex flex-col gap-2">
      {[...leaving.filter((l) => !banners.includes(l.id)), ...now].map((n) => (
        <Banner key={n.id} n={n} leaving={!banners.includes(n.id)} />
      ))}
    </div>
  );
}

const NC_WIDGETS: WidgetKind[] = ['calendar', 'weather', 'reminders', 'clock'];

function Stack({ appId, list, expanded, setExpanded, index }: { appId: string; list: AppNotification[]; expanded: boolean; setExpanded: (id: string | null) => void; index: number }) {
  const dismiss = useNotifications((s) => s.dismiss);
  const clearApp = useNotifications((s) => s.clearApp);
  const open = expanded || list.length === 1;
  const swipe = useSwipeAway(() => clearApp(appId));
  return (
    <div className="nc-in flex flex-col gap-[7px]" style={{ ['--i' as string]: index }}>
      {list.length > 1 && open && (
        <div className="flex items-center justify-between px-1 text-white" style={{ textShadow: '0 1px 3px rgba(0,0,0,.5)' }}>
          <span className="text-[13px] font-semibold">{appName(appId)}</span>
          <span className="flex gap-1">
            <button className="btn pill glass-strong" style={{ height: 22, fontSize: 11.5 }} onClick={() => setExpanded(null)}>Show Less</button>
            <button className="btn pill glass-strong" style={{ height: 22, width: 22, padding: 0 }} aria-label="Clear" onClick={() => clearApp(appId)}><X size={11} /></button>
          </span>
        </div>
      )}
      {open ? (
        list.map((n, i) => (
          <div key={n.id} style={{ animation: i ? `nc-stack var(--spring-window-ms) var(--spring-window) ${i * 24}ms backwards` : undefined }}>
            <Card
              n={n}
              onOpen={() => {
                useSystem.getState().set({ notificationCenter: false });
                openApp(n.open?.appId ?? n.appId, n.open?.args);
              }}
              onClose={() => dismiss(n.id)}
            />
          </div>
        ))
      ) : (
        <div {...swipe}>
          <Card n={list[0]} onOpen={() => setExpanded(appId)} onClose={() => dismiss(list[0].id)} />
          <div className="nc-under lg-flat" />
          {list.length > 2 && <div className="nc-under lg-flat" style={{ marginInline: 28, opacity: 0.5 }} />}
        </div>
      )}
    </div>
  );
}

export function NotificationCenter() {
  const open = useSystem((s) => s.notificationCenter);
  const shown = useLinger(open, 260);
  const items = useNotifications((s) => s.items);
  const clearAll = useNotifications((s) => s.clearAll);
  const [expanded, setExpanded] = useState<string | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, AppNotification[]>();
    for (const n of items) m.set(n.appId, [...(m.get(n.appId) ?? []), n]);
    return [...m.entries()];
  }, [items]);
  const close = () => useSystem.getState().set({ notificationCenter: false });
  useDismiss(open, '.nc', close);
  if (!shown) return null;
  let i = 0;
  return (
    <div className="nc" data-open={open} role="dialog" aria-label="Notification Center" onPointerDown={(e) => e.stopPropagation()}>
      {groups.length > 0 && (
        <div className="nc-in flex items-center justify-between px-1" style={{ ['--i' as string]: i++ }}>
          <div className="text-[14px] font-semibold text-white" style={{ textShadow: '0 1px 3px rgba(0,0,0,.5)' }}>Notifications</div>
          <button className="btn pill glass-strong" style={{ height: 23, fontSize: 11.5 }} onClick={clearAll}>Clear All</button>
        </div>
      )}
      {groups.map(([appId, list]) => <Stack key={appId} appId={appId} list={list} index={i++} expanded={expanded === appId} setExpanded={setExpanded} />)}
      {NC_WIDGETS.map((k) => (
        <div key={k} className="nc-in flex-none" style={{ height: UNIT, ['--i' as string]: i++ }}>
          <WidgetView kind={k} size="m" onOpen={() => { close(); openApp(k); }} />
        </div>
      ))}
      <button className="nc-in btn pill glass-strong self-center flex-none" style={{ ['--i' as string]: i++ }} onClick={() => useSystem.getState().set({ notificationCenter: false, widgetGallery: true })}>Edit Widgets…</button>
    </div>
  );
}
