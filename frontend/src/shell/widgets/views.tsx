import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BatteryCharging, Camera, CheckCircle2, Moon, NotebookPen, Pause, Play, SkipBack, SkipForward, Timer } from 'lucide-react';
import { useCalendar, useNotes, useReminders, noteTitle } from '../../stores/data';
import { currentTrackName, useMedia } from '../../stores/media';
import { useSettings } from '../../stores/settings';
import { useClockData } from '../../stores/clockData';
import { useFs, fileUrl } from '../../stores/fs';
import type { WidgetKind, WidgetSize } from '../../stores/widgets';
import { useClock, timeIn } from '../../lib/clock';
import { useBattery } from '../../lib/battery';
import { measureStorage } from '../../lib/db';
import { formatBytes } from '../../lib/format';
import { getForecast, homeCity, showTemp, wxEmoji, WX_LABEL, type Forecast } from '../../lib/weather';
import { openApp, openFile, takeScreenshot } from '../actions';
import { useSystem } from '../../stores/system';

export interface WidgetProps {
  size: WidgetSize;
  opts?: Record<string, string>;
  /** In the gallery nothing reacts to clicks. */
  preview?: boolean;
}

const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/* ------------------------------------------------------------------ Calendar */
function CalendarW({ size }: WidgetProps) {
  const now = useClock(30000);
  const events = useCalendar((s) => s.events);
  const cals = useCalendar((s) => s.calendars);
  const upcoming = useMemo(() => events.filter((e) => e.end >= now.getTime()).sort((a, b) => a.start - b.start), [events, now]);
  const head = (
    <div>
      <div className="text-[11px] font-bold tracking-wide uppercase" style={{ color: 'var(--w-red)' }}>{now.toLocaleDateString(undefined, { weekday: 'long' })}</div>
      <div className="text-[32px] leading-[1.05] font-normal tabular-nums">{now.getDate()}</div>
    </div>
  );
  const list = (n: number) => (
    <div className="flex flex-col gap-[5px] min-w-0">
      {upcoming.length === 0 && <div className="text-[11.5px]" style={{ color: 'var(--w-fg2)' }}>No upcoming events</div>}
      {upcoming.slice(0, n).map((e) => {
        const color = cals.find((c) => c.id === e.calendar)?.color ?? '#007aff';
        return (
          <div key={e.id} className="flex gap-[6px] text-[11.5px] leading-[1.25] min-w-0">
            <span className="w-[3px] rounded-full flex-none" style={{ background: color }} />
            <span className="min-w-0">
              <span className="block font-semibold truncate">{e.title}</span>
              <span className="block truncate" style={{ color: 'var(--w-fg2)' }}>{e.allDay ? 'All day' : `${sameDay(new Date(e.start), now) ? '' : `${new Date(e.start).toLocaleDateString([], { weekday: 'short' })} `}${hm(e.start)}`}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
  if (size === 's')
    return (
      <div className="h-full flex flex-col justify-between">
        {head}
        {list(1)}
      </div>
    );
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const month = (
    <div className="flex-none w-[142px]">
      <div className="text-[10.5px] font-bold uppercase tracking-wide mb-[3px]" style={{ color: 'var(--w-red)' }}>{now.toLocaleDateString(undefined, { month: 'long' })}</div>
      <div className="grid grid-cols-7 text-center text-[10px] tabular-nums" style={{ rowGap: 1 }}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="font-semibold h-[16px]" style={{ color: 'var(--w-fg2)' }}>{d}</span>)}
        {Array.from({ length: first.getDay() }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const today = i + 1 === now.getDate();
          const busy = events.some((e) => sameDay(new Date(e.start), new Date(now.getFullYear(), now.getMonth(), i + 1)));
          return (
            <span key={i} className="h-[17px] grid place-items-center relative font-medium" style={today ? { color: '#fff' } : undefined}>
              {today && <span className="absolute w-[17px] h-[17px] rounded-full" style={{ background: 'var(--w-red)' }} />}
              <span className="relative">{i + 1}</span>
              {busy && !today && <span className="absolute bottom-[-1px] w-[3px] h-[3px] rounded-full" style={{ background: 'var(--w-fg2)' }} />}
            </span>
          );
        })}
      </div>
    </div>
  );
  return (
    <div className={`h-full flex gap-4 ${size === 'l' ? 'flex-col' : ''}`}>
      {size === 'm' ? (
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          {head}
          {list(2)}
        </div>
      ) : (
        <div className="flex justify-between">{head}{month}</div>
      )}
      {size === 'm' ? month : <div className="hairline-t pt-3">{list(5)}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Weather */
export function useHomeForecast(): Forecast | null | 'off' {
  const [f, setF] = useState<Forecast | null | 'off'>(null);
  const home = useSettings((s) => s.region.homeCity);
  useEffect(() => {
    let alive = true;
    const load = () => void homeCity().then(getForecast).then((x) => alive && setF((old) => x ?? (old && old !== 'off' ? old : 'off')));
    load();
    const t = setInterval(load, 900000);
    window.addEventListener('online', load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('online', load);
    };
  }, [home]);
  return f;
}

function WeatherW({ size }: WidgetProps) {
  const f = useHomeForecast();
  const unit = useSettings((s) => s.region.tempUnit);
  if (!f || f === 'off')
    return (
      <div className="h-full flex flex-col justify-between text-[12px]">
        <span className="text-[22px]">🌤️</span>
        <span style={{ color: 'var(--w-fg2)' }}>{f ? 'Weather needs an internet connection.' : 'Loading…'}</span>
      </div>
    );
  const now = (
    <>
      <div className="text-[13px] font-semibold truncate">{f.place.name}</div>
      <div className="text-[36px] leading-[1.1] font-light tabular-nums">{showTemp(f.temp, unit)}</div>
    </>
  );
  const sky = (
    <div className="text-[11.5px] leading-[1.35] font-medium">
      <div className="text-[15px] leading-none mb-[4px]">{wxEmoji(f.code, f.isDay)}</div>
      <div className="truncate">{WX_LABEL[f.code] ?? ''}</div>
      <div className="tabular-nums">H:{showTemp(f.days[0].max, unit)} L:{showTemp(f.days[0].min, unit)}</div>
    </div>
  );
  if (size === 's')
    return (
      <div className="h-full flex flex-col justify-between">
        <div>{now}</div>
        {sky}
      </div>
    );
  const lo = Math.min(...f.days.map((d) => d.min));
  const hi = Math.max(...f.days.map((d) => d.max));
  return (
    <div className="h-full flex flex-col justify-between">
      <div className="flex justify-between">
        <div className="min-w-0">{now}</div>
        <div className="text-right">{sky}</div>
      </div>
      <div className="flex justify-between text-center text-[11px]">
        {f.hours.slice(0, 6).map((h, i) => (
          <div key={h.time}>
            <div style={{ color: 'var(--w-fg2)' }}>{i ? new Date(h.time).toLocaleTimeString([], { hour: 'numeric' }).replace(' ', '') : 'Now'}</div>
            <div className="text-[15px] my-[3px] leading-none">{wxEmoji(h.code, Number(h.time.slice(11, 13)) > 5 && Number(h.time.slice(11, 13)) < 19)}</div>
            <div className="font-semibold tabular-nums">{showTemp(h.temp, unit)}</div>
          </div>
        ))}
      </div>
      {size === 'l' && (
        <div className="flex flex-col gap-[7px] text-[12px] hairline-t pt-[9px]">
          {f.days.slice(0, 5).map((d, i) => (
            <div key={d.date} className="flex items-center gap-2 tabular-nums">
              <span className="w-[42px] font-semibold">{i ? new Date(`${d.date}T12:00`).toLocaleDateString([], { weekday: 'short' }) : 'Today'}</span>
              <span className="w-[22px] text-center">{wxEmoji(d.code)}</span>
              <span className="w-[30px] text-right" style={{ color: 'var(--w-fg2)' }}>{showTemp(d.min, unit)}</span>
              <span className="flex-1 h-[4px] rounded-full relative" style={{ background: 'rgba(0,0,0,.18)' }}>
                <span className="absolute inset-y-0 rounded-full" style={{ left: `${((d.min - lo) / (hi - lo || 1)) * 100}%`, right: `${((hi - d.max) / (hi - lo || 1)) * 100}%`, background: 'linear-gradient(90deg,#7fd4ff,#ffd66b)' }} />
              </span>
              <span className="w-[30px] text-right">{showTemp(d.max, unit)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Reminders */
function RemindersW({ size, preview }: WidgetProps) {
  const items = useReminders((s) => s.items);
  const [going, setGoing] = useState<string[]>([]);
  const open = items.filter((r) => !r.completed).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || Number(b.flagged) - Number(a.flagged));
  const n = size === 's' ? 2 : size === 'm' ? 4 : 10;
  const tick = (id: string) => {
    if (going.includes(id)) return;
    setGoing((g) => [...g, id]);
    // the tick stays for a moment, then the item leaves
    setTimeout(() => {
      const r = useReminders.getState().items.find((x) => x.id === id);
      if (r) useReminders.getState().upsert({ ...r, completed: true, completedAt: Date.now() });
      setGoing((g) => g.filter((x) => x !== id));
    }, 900);
  };
  const rows = (
    <div className="flex flex-col gap-[6px] min-w-0 flex-1">
      {open.length === 0 && <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--w-fg2)' }}><CheckCircle2 size={15} /> All done</div>}
      {open.slice(0, n).map((r) => (
        <div key={r.id} className="flex items-center gap-[7px] text-[12px] leading-tight min-w-0">
          <button
            aria-label={`Complete ${r.title}`}
            className="w-[15px] h-[15px] rounded-full flex-none p-0 bg-transparent grid place-items-center"
            style={{ border: `1.5px solid ${going.includes(r.id) ? 'var(--w-blue)' : 'var(--w-fg2)'}` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (!preview) tick(r.id);
            }}
          >
            <span className="w-[8px] h-[8px] rounded-full transition-transform duration-200" style={{ background: 'var(--w-blue)', transform: `scale(${going.includes(r.id) ? 1 : 0})` }} />
          </button>
          <span className="truncate" style={going.includes(r.id) ? { color: 'var(--w-fg2)' } : undefined}>{r.title}</span>
        </div>
      ))}
    </div>
  );
  const count = <div className="text-[28px] leading-none font-semibold tabular-nums">{open.length}</div>;
  if (size === 's')
    return (
      <div className="h-full flex flex-col justify-between">
        <div className="flex justify-between items-start">
          {count}
          <span className="text-[12px] font-bold" style={{ color: 'var(--w-blue)' }}>Reminders</span>
        </div>
        <div>{rows}</div>
      </div>
    );
  return (
    <div className={`h-full flex gap-4 ${size === 'l' ? 'flex-col' : ''}`}>
      <div className={size === 'l' ? 'flex justify-between items-end' : 'flex-none w-[84px] flex flex-col justify-between'}>
        <span className="text-[12px] font-bold" style={{ color: 'var(--w-blue)' }}>Reminders</span>
        {count}
      </div>
      {rows}
    </div>
  );
}

/* ------------------------------------------------------------------ Clock */
function Face({ zone, size, now }: { zone?: string; size: number; now: Date }) {
  const t = zone ? timeIn(zone, now.getTime()) : now;
  const h = t.getHours();
  const m = t.getMinutes();
  const night = h < 6 || h >= 19;
  const ink = night ? '#fff' : '#111';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="w-face" data-night={night}>
      <circle cx="50" cy="50" r="49" className="w-dial" />
      {Array.from({ length: 60 }, (_, i) => <line key={i} x1="50" y1="5" x2="50" y2={i % 5 ? 7.5 : 11} stroke={ink} strokeOpacity={i % 5 ? 0.25 : 0.7} strokeWidth={i % 5 ? 0.8 : 1.6} transform={`rotate(${i * 6} 50 50)`} />)}
      {size > 100 && [12, 3, 6, 9].map((n) => <text key={n} x={50 + Math.sin((n / 6) * Math.PI) * 32} y={50 - Math.cos((n / 6) * Math.PI) * 32 + 4.4} textAnchor="middle" fontSize="13" fontWeight="600" fill={ink}>{n}</text>)}
      <line x1="50" y1="54" x2="50" y2="27" stroke={ink} strokeWidth="4.4" strokeLinecap="round" transform={`rotate(${((h % 12) + m / 60) * 30} 50 50)`} />
      <line x1="50" y1="56" x2="50" y2="13" stroke={ink} strokeWidth="3" strokeLinecap="round" transform={`rotate(${m * 6 + t.getSeconds() / 10} 50 50)`} />
      <line x1="50" y1="60" x2="50" y2="10" stroke="var(--w-orange)" strokeWidth="1.3" strokeLinecap="round" transform={`rotate(${t.getSeconds() * 6} 50 50)`} />
      <circle cx="50" cy="50" r="2.6" fill="var(--w-orange)" />
    </svg>
  );
}
const t12 = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone;
function ClockW({ size }: WidgetProps) {
  const now = useClock(1000);
  const cities = useClockData((s) => s.cities);
  if (size === 's') return <div className="h-full grid place-items-center"><Face size={134} now={now} /></div>;
  const zones = [HOME, ...cities].filter((z, i, a) => a.indexOf(z) === i).slice(0, 4);
  return (
    <div className="h-full flex items-center justify-between">
      {zones.map((z) => {
        const off = Math.round((timeIn(z, now.getTime()).getTime() - timeIn(HOME, now.getTime()).getTime()) / 1800000) / 2;
        return (
          <div key={z} className="flex flex-col items-center gap-[5px] text-center">
            <Face zone={z} size={66} now={now} />
            <div className="text-[11px] leading-[1.3]">
              <div className="font-semibold">{z === HOME ? 'Here' : z.split('/').pop()!.replace(/_/g, ' ')}</div>
              <div style={{ color: 'var(--w-fg2)' }}>{z === HOME ? t12(now) : off ? `${off > 0 ? '+' : ''}${off} h` : 'Same time'}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Notes */
function NotesW({ size }: WidgetProps) {
  const notes = useNotes((s) => s.notes);
  const list = notes.filter((n) => !n.deletedAt).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  const top = list[0] ? noteTitle(list[0].html) : null;
  return (
    <div className="h-full flex flex-col">
      <div className="w-note-bar text-[11px] font-bold">Notes</div>
      {!top && <div className="text-[12px] mt-2" style={{ color: 'var(--w-fg2)' }}>No notes yet</div>}
      {size === 'l' ? (
        <div className="flex flex-col gap-[8px] mt-2">
          {list.slice(0, 6).map((n) => {
            const t = noteTitle(n.html);
            return (
              <div key={n.id} className="text-[12px] leading-[1.3] hairline-b pb-[7px]">
                <div className="font-semibold truncate">{t.title}</div>
                <div className="truncate" style={{ color: 'var(--w-fg2)' }}>{t.preview || 'No additional text'}</div>
              </div>
            );
          })}
        </div>
      ) : (
        top && (
          <div className="mt-2 min-h-0 flex-1 overflow-hidden">
            <div className="text-[13px] font-semibold leading-tight truncate">{top.title}</div>
            <div className="text-[11.5px] leading-[1.4] mt-1 line-clamp-4" style={{ color: 'var(--w-fg2)' }}>{top.preview}</div>
          </div>
        )
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Battery */
function BatteryW() {
  const b = useBattery();
  if (!b.supported || b.level == null) return <div className="h-full flex flex-col justify-between text-[12px]"><BatteryCharging size={24} /><span style={{ color: 'var(--w-fg2)' }}>This browser doesn’t share the battery level.</span></div>;
  const p = b.level;
  const c = 2 * Math.PI * 42;
  const mins = b.charging ? b.chargingTime : b.dischargingTime;
  return (
    <div className="h-full flex flex-col items-center justify-between">
      <div className="relative w-[92px] h-[92px]">
        <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
          <circle cx="50" cy="50" r="42" fill="none" stroke="var(--w-track)" strokeWidth="9" />
          <circle cx="50" cy="50" r="42" fill="none" stroke={p <= 0.2 && !b.charging ? 'var(--w-red)' : 'var(--w-green)'} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} style={{ transition: 'stroke-dasharray .8s' }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center text-[21px] font-semibold tabular-nums">{Math.round(p * 100)}%</div>
      </div>
      <div className="text-[11px]" style={{ color: 'var(--w-fg2)' }}>{b.charging ? (p >= 1 ? 'Charged' : 'Charging') : 'On battery'}{mins ? ` · ${mins > 5400 ? `${Math.round(mins / 3600)}h` : `${Math.round(mins / 60)}m`} left` : ''}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ Photos */
function usePictures() {
  const nodes = useFs((s) => s.nodes);
  return useMemo(() => Object.values(nodes).filter((n) => n.kind === 'file' && !n.trashed && n.mime.startsWith('image/')), [nodes]);
}
function PhotosW({ preview }: WidgetProps) {
  const pics = usePictures();
  const now = useClock(60000);
  const pic = pics.length ? pics[Math.floor(now.getTime() / 600000) % pics.length] : null; // a new one every ten minutes
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (pic) void fileUrl(pic.id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [pic]);
  if (!pic) return <div className="p-[15px] h-full flex flex-col justify-between text-[12px]"><span className="text-[22px]">🏞️</span><span style={{ color: 'var(--w-fg2)' }}>Add pictures to see them here.</span></div>;
  return (
    <button className="w-photo" aria-label={`Open ${pic.name}`} style={{ backgroundImage: url ? `url("${url}")` : undefined }} onClick={() => !preview && openFile(pic.id)}>
      <span className="w-photo-cap">{pic.name.replace(/\.[^.]+$/, '')}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ Music */
function MusicW({ size, preview }: WidgetProps) {
  const m = useMedia();
  const track = currentTrackName();
  const btn = (label: string, icon: ReactNode, run: () => void) => (
    <button className="border-0 bg-transparent p-0 grid place-items-center" style={{ color: 'inherit' }} aria-label={label} disabled={!track} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (!preview) run(); }}>{icon}</button>
  );
  return (
    <div className={`h-full flex ${size === 's' ? 'flex-col justify-between' : 'gap-4 items-center'}`}>
      <div className="w-art" data-playing={m.playing} style={{ width: size === 's' ? 52 : 112, height: size === 's' ? 52 : 112 }}><i /><i /><i /><i /></div>
      <div className="min-w-0 flex-1 flex flex-col justify-end gap-[9px]">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold truncate">{track ?? 'Not Playing'}</div>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--w-fg2)' }}>{m.source === 'podcasts' ? 'Podcasts' : 'Music'}</div>
        </div>
        {size !== 's' && (
          <div className="h-[4px] rounded-full overflow-hidden" style={{ background: 'var(--w-track)' }}><div className="h-full rounded-full" style={{ background: 'var(--w-fg)', width: `${m.duration ? (m.position / m.duration) * 100 : 0}%` }} /></div>
        )}
        <div className="flex gap-4 items-center">
          {btn('Previous', <SkipBack size={16} fill="currentColor" />, m.prev)}
          {btn(m.playing ? 'Pause' : 'Play', m.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />, m.toggle)}
          {btn('Next', <SkipForward size={16} fill="currentColor" />, m.next)}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Quick actions */
function ActionsW({ size, preview }: WidgetProps) {
  const dark = useSettings((s) => s.appearance === 'dark');
  const all = [
    { label: 'New Note', color: '#e6a800', icon: <NotebookPen size={18} />, run: () => openApp('notes', { newNote: Date.now() }) },
    { label: '25‑min Focus', color: '#ff9500', icon: <Timer size={18} />, run: () => startTimer(25, 'Focus') },
    { label: dark ? 'Light Mode' : 'Dark Mode', color: '#5e5ce6', icon: <Moon size={18} />, run: () => useSettings.getState().set({ appearance: dark ? 'light' : 'dark' }) },
    { label: 'Screenshot', color: '#30b0c7', icon: <Camera size={18} />, run: () => void takeScreenshot('screen') },
  ];
  return (
    <div className={`h-full grid gap-[8px] ${size === 's' ? 'grid-cols-2' : 'grid-cols-2'}`}>
      {all.map((a) => (
        <button key={a.label} className="w-action" style={{ ['--c' as string]: a.color }} title={a.label} aria-label={a.label} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (!preview) a.run(); }}>
          {a.icon}
          {size !== 's' && <span className="text-[12px] font-semibold truncate">{a.label}</span>}
        </button>
      ))}
    </div>
  );
}
export function startTimer(minutes: number, label: string) {
  const c = useClockData.getState();
  const ms = minutes * 60000;
  c.set({ timers: [...c.timers.filter((t) => !t.done), { id: `t${Date.now()}`, label, duration: ms, endsAt: Date.now() + ms, remaining: ms }] });
  useSystem.getState().showToast(`${label}: ${minutes} minutes, counting down in the menu bar.`);
}

/* ------------------------------------------------------------------ Countdown */
function CountdownW({ opts }: WidgetProps) {
  const now = useClock(60000);
  const year = now.getFullYear() + 1;
  const date = opts?.date ? new Date(`${opts.date}T00:00`) : new Date(year, 0, 1);
  const title = opts?.title || (opts?.date ? 'Countdown' : `New Year ${year}`);
  const days = Math.ceil((date.getTime() - now.getTime()) / 86400000);
  return (
    <div className="h-full flex flex-col justify-between">
      <div className="text-[13px] font-semibold leading-tight line-clamp-2">{title}</div>
      <div>
        <div className="text-[46px] leading-none font-semibold tabular-nums tracking-tight">{Math.abs(days)}</div>
        <div className="text-[12px] font-medium mt-1 opacity-85">{Math.abs(days) === 1 ? 'day' : 'days'} {days < 0 ? 'ago' : 'to go'}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Storage */
function StorageW() {
  const [s, setS] = useState<{ used: number; quota: number; mine: number } | null>(null);
  useEffect(() => {
    const load = async () => {
      const [mine, est] = [await measureStorage(), await navigator.storage?.estimate?.()];
      setS({ mine: Object.values(mine).reduce((a, b) => a + b, 0), used: est?.usage ?? 0, quota: est?.quota ?? 0 });
    };
    void load();
    const t = setInterval(() => void load(), 60000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="h-full flex flex-col justify-between">
      <div className="text-[12px] font-bold" style={{ color: 'var(--w-fg2)' }}>Golden Gate HD</div>
      <div>
        <div className="text-[25px] leading-tight font-semibold tabular-nums">{s ? formatBytes(s.used) : '—'}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--w-fg2)' }}>used by this desktop</div>
        <div className="h-[6px] rounded-full mt-[9px] overflow-hidden" style={{ background: 'var(--w-track)' }}><div className="h-full rounded-full" style={{ background: 'var(--w-blue)', width: `${s?.quota ? Math.max(3, (s.used / s.quota) * 100) : 0}%` }} /></div>
        <div className="text-[10.5px] mt-[5px]" style={{ color: 'var(--w-fg2)' }}>{s?.quota ? `${formatBytes(s.quota)} allowed by your browser` : ''}</div>
      </div>
    </div>
  );
}

export const WIDGETS: Record<WidgetKind, { name: string; app: string; sizes: WidgetSize[]; about: string; bg?: string; open?: string; render: (p: WidgetProps) => ReactNode; bleed?: boolean }> = {
  calendar: { name: 'Calendar', app: 'calendar', sizes: ['s', 'm', 'l'], about: 'Today and what’s next', open: 'calendar', render: (p) => <CalendarW {...p} /> },
  weather: { name: 'Weather', app: 'weather', sizes: ['s', 'm', 'l'], about: 'Live forecast for your time zone’s city', bg: 'sky', open: 'weather', render: (p) => <WeatherW {...p} /> },
  reminders: { name: 'Reminders', app: 'reminders', sizes: ['s', 'm', 'l'], about: 'Tick things off without opening the app', open: 'reminders', render: (p) => <RemindersW {...p} /> },
  clock: { name: 'Clock', app: 'clock', sizes: ['s', 'm'], about: 'The time here, or around the world', bg: 'clock', open: 'clock', render: (p) => <ClockW {...p} /> },
  notes: { name: 'Notes', app: 'notes', sizes: ['s', 'm', 'l'], about: 'Your pinned or latest note', open: 'notes', render: (p) => <NotesW {...p} /> },
  actions: { name: 'Quick Actions', app: 'shortcuts', sizes: ['s', 'm'], about: 'New note, focus timer, Dark Mode, screenshot', render: (p) => <ActionsW {...p} /> },
  countdown: { name: 'Countdown', app: 'calendar', sizes: ['s'], about: 'Days left until a date you choose', bg: 'dusk', render: (p) => <CountdownW {...p} /> },
  music: { name: 'Music', app: 'music', sizes: ['s', 'm'], about: 'What’s playing, with controls', open: 'music', render: (p) => <MusicW {...p} /> },
  photos: { name: 'Photos', app: 'photos', sizes: ['s', 'm', 'l'], about: 'A picture from your files', bleed: true, render: (p) => <PhotosW {...p} /> },
  battery: { name: 'Battery', app: 'settings', sizes: ['s'], about: 'This computer’s battery', render: () => <BatteryW /> },
  storage: { name: 'Storage', app: 'finder', sizes: ['s'], about: 'Space this desktop uses in your browser', render: () => <StorageW /> },
};

/** One widget's face. The same view is used on the desktop, in Notification Center and in the gallery. */
export function WidgetView({ kind, size, opts, preview, dim, onOpen }: { kind: WidgetKind; size: WidgetSize; opts?: Record<string, string>; preview?: boolean; dim?: boolean; onOpen?: () => void }) {
  const def = WIDGETS[kind];
  return (
    <div className={`w-card ${def.bleed ? 'w-bleed' : ''}`} data-bg={def.bg} data-dim={dim} onClick={() => !preview && def.open && (onOpen ? onOpen() : openApp(def.open))}>
      <div className="w-body">{def.render({ size, opts, preview })}</div>
    </div>
  );
}
