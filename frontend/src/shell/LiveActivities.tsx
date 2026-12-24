import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Pause, Play, SkipBack, SkipForward, Timer as TimerIcon } from 'lucide-react';
import { useClockData } from '../stores/clockData';
import { useMedia, currentTrackName } from '../stores/media';
import { useApps } from '../stores/apps';
import { useSettings } from '../stores/settings';
import { useSystem } from '../stores/system';
import { useClock } from '../lib/clock';
import { appName } from '../lib/appRegistry';
import { AppIcon } from '../icons/AppIcon';
import { openApp } from './actions';

/** Little bars that move while something is playing. */
export function Waves({ on, color = 'currentColor' }: { on: boolean; color?: string }) {
  return (
    <span className="waves" data-on={on} aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <i key={i} style={{ background: color, animationDelay: `${-i * 0.23}s` }} />
      ))}
    </span>
  );
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function Ring({ p, color }: { p: number; color: string }) {
  const c = 2 * Math.PI * 6;
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" className="-rotate-90" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity=".28" strokeWidth="2.4" />
      <circle cx="8" cy="8" r="6" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
    </svg>
  );
}

interface Activity {
  id: string;
  pill: ReactNode;
  panel: ReactNode;
  label: string;
}

/**
 * Live Activities in the menu bar, as in macOS 27.3: timers, what's playing and installs keep you
 * posted at a glance and open into controls when clicked.
 */
export function LiveActivities() {
  const on = useSettings((s) => s.menubar.items.liveActivities);
  const timers = useClockData((s) => s.timers);
  const running = timers.filter((t) => t.endsAt);
  useClock(running.length ? 1000 : 60000);
  const media = useMedia();
  const jobs = useApps((s) => s.jobs);
  const [open, setOpen] = useState<string | null>(null);
  const menu = useSystem((s) => s.activeMenu);
  useEffect(() => {
    if (menu) setOpen(null);
  }, [menu]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !(e.target as HTMLElement).closest('.live') && setOpen(null);
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  if (!on) return null;

  const list: Activity[] = [];
  const next = [...running].sort((a, b) => a.endsAt! - b.endsAt!)[0];
  if (next) {
    const left = next.endsAt! - Date.now();
    list.push({
      id: 'timer',
      label: `Timer, ${fmt(left)} left`,
      pill: (
        <>
          <Ring p={Math.max(0, Math.min(1, left / next.duration))} color="#ff9f0a" />
          <span className="tabular-nums" style={{ color: '#ffb340' }}>{fmt(left)}</span>
        </>
      ),
      panel: (
        <div className="flex flex-col gap-2">
          {running.map((t) => (
            <div key={t.id} className="flex items-center gap-3">
              <span className="w-[38px] h-[38px] rounded-full grid place-items-center flex-none" style={{ background: 'rgba(255,159,10,.22)', color: '#ff9f0a' }}>
                <TimerIcon size={19} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[12px] opacity-65 truncate">{t.label || 'Timer'}</span>
                <span className="block text-[25px] font-light tabular-nums leading-none" style={{ color: '#ffb340' }}>{fmt(t.endsAt! - Date.now())}</span>
              </span>
              <button className="live-btn" onClick={() => useClockData.getState().set({ timers: useClockData.getState().timers.filter((x) => x.id !== t.id) })}>Cancel</button>
            </div>
          ))}
        </div>
      ),
    });
  }
  const track = currentTrackName();
  if (media.source && track) {
    const color = media.source === 'music' ? '#ff5a72' : '#c07bff';
    list.push({
      id: 'media',
      label: `${media.playing ? 'Playing' : 'Paused'}: ${track}`,
      pill: (
        <>
          <AppIcon id={media.source} size={17} />
          <Waves on={media.playing} color={color} />
        </>
      ),
      panel: (
        <div>
          <button className="flex items-center gap-3 w-full border-0 bg-transparent text-inherit text-left p-0" onClick={() => { setOpen(null); openApp(media.source!); }}>
            <AppIcon id={media.source} size={44} />
            <span className="flex-1 min-w-0">
              <span className="block font-semibold truncate">{track}</span>
              <span className="block text-[12px] opacity-65">{media.source === 'music' ? 'Music' : 'Podcasts'}</span>
            </span>
            <Waves on={media.playing} color={color} />
          </button>
          <div className="h-[4px] rounded-full mt-3 overflow-hidden" style={{ background: 'rgba(255,255,255,.2)' }}>
            <div className="h-full rounded-full" style={{ width: `${media.duration ? (media.position / media.duration) * 100 : 0}%`, background: '#fff' }} />
          </div>
          <div className="flex justify-center gap-6 mt-3">
            <button className="live-ico" aria-label="Previous" onClick={media.prev}><SkipBack size={19} fill="currentColor" /></button>
            <button className="live-ico" aria-label={media.playing ? 'Pause' : 'Play'} onClick={media.toggle}>{media.playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}</button>
            <button className="live-ico" aria-label="Next" onClick={media.next}><SkipForward size={19} fill="currentColor" /></button>
          </div>
        </div>
      ),
    });
  }
  const job = Object.values(jobs)[0];
  if (job)
    list.push({
      id: 'install',
      label: `Installing ${appName(job.appId)}`,
      pill: (
        <>
          <Download size={14} />
          <Ring p={job.progress} color="#0a84ff" />
        </>
      ),
      panel: (
        <div className="flex flex-col gap-3">
          {Object.values(jobs).map((j) => (
            <div key={j.appId} className="flex items-center gap-3">
              <AppIcon id={j.appId} size={40} />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{appName(j.appId)}</span>
                <span className="block h-[4px] rounded-full mt-2 overflow-hidden" style={{ background: 'rgba(255,255,255,.2)' }}>
                  <span className="block h-full rounded-full" style={{ width: `${j.progress * 100}%`, background: '#0a84ff' }} />
                </span>
              </span>
            </div>
          ))}
        </div>
      ),
    });

  return (
    <div className="live" onPointerDown={(e) => e.stopPropagation()}>
      <AnimatePresence initial={false}>
        {list.map((a) => (
          <motion.div key={a.id} layout initial={{ width: 0, opacity: 0, scale: 0.6 }} animate={{ width: 'auto', opacity: 1, scale: 1 }} exit={{ width: 0, opacity: 0, scale: 0.6 }} transition={{ type: 'spring', duration: 0.46, bounce: 0.24 }} style={{ position: 'relative' }}>
            <button className="live-pill" aria-label={a.label} aria-expanded={open === a.id} onClick={() => { useSystem.getState().set({ activeMenu: null, controlCenter: false, notificationCenter: false }); setOpen(open === a.id ? null : a.id); }}>
              {a.pill}
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
      <AnimatePresence>
        {open && list.some((a) => a.id === open) && (
          <motion.div key={open} className="live-panel" initial={{ opacity: 0, scale: 0.4, y: -14 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.5, y: -12 }} transition={{ type: 'spring', duration: 0.42, bounce: 0.22 }}>
            {list.find((a) => a.id === open)!.panel}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
