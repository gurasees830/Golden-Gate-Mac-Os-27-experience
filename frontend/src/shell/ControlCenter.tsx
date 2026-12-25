import { useEffect, useState, type ReactNode } from 'react';
import { Bluetooth, Moon, Sun, Volume2, VolumeX, Radio, Play, Pause, SkipForward, SkipBack, Maximize, Contrast, Briefcase, User, BedDouble, Camera, ChevronLeft, Layers, Coffee, Timer, Calculator, SunMedium } from 'lucide-react';
import { useSettings, type FocusMode } from '../stores/settings';
import { useSystem } from '../stores/system';
import { useMedia, currentTrackName } from '../stores/media';
import { useBattery } from '../lib/battery';
import { useDismiss, useLinger } from '../lib/presence';
import { WifiGlyph, BatteryGlyph } from '../icons/Glyphs';
import { SiriGlyph } from '../apps/siri/Conversation';
import { openApp, openSettings, openSiri, takeScreenshot, toggleBrowserFullscreen } from './actions';
import { startTimer } from './widgets/views';
import { useAwake, setAwake } from '../lib/awake';
import { playUi } from '../lib/sound';
import { linkLabel, networkSummary, signalBars, useNetwork } from '../lib/network';

const FOCUS: { id: FocusMode; label: string; icon: ReactNode; color: string }[] = [
  { id: 'dnd', label: 'Do Not Disturb', icon: <Moon size={17} fill="currentColor" />, color: '#5e5ce6' },
  { id: 'work', label: 'Work', icon: <Briefcase size={17} />, color: '#30b0c7' },
  { id: 'personal', label: 'Personal', icon: <User size={17} />, color: '#bf5af2' },
  { id: 'sleep', label: 'Sleep', icon: <BedDouble size={17} />, color: '#34c759' },
];

function Slide({ value, min = 0, max = 1, onChange, onCommit, label, icon }: { value: number; min?: number; max?: number; onChange: (v: number) => void; onCommit?: () => void; label: string; icon: ReactNode }) {
  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(Math.round((min + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (max - min)) * 100) / 100);
  };
  const f = (value - min) / (max - min);
  return (
    <div
      className="cc-slide"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        at(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e)}
      onPointerUp={() => onCommit?.()}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        onChange(Math.min(max, Math.max(min, value + d * (max - min) * 0.0625)));
        onCommit?.();
      }}
    >
      <i style={{ width: `calc(24px + (100% - 24px) * ${f})` }} />
      {icon}
    </div>
  );
}

export function ControlCenter() {
  const open = useSystem((s) => s.controlCenter);
  const shown = useLinger(open, 200);
  return shown ? <Panel open={open} /> : null;
}

function Panel({ open }: { open: boolean }) {
  const s = useSettings();
  const media = useMedia();
  const battery = useBattery();
  const awake = useAwake((x) => x.on);
  const [expand, setExpand] = useState<null | 'wifi' | 'bt' | 'focus' | 'display'>(null);
  const real = useNetwork();
  const set = useSystem((x) => x.set);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (expand) setExpand(null);
      else set({ controlCenter: false });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, expand, set]);
  useDismiss(open, '.cc', () => set({ controlCenter: false }), false);
  const n = s.network;
  const focus = FOCUS.find((f) => f.id === s.focus.active);
  const track = currentTrackName();
  let i = 0;
  const step = () => ({ ['--i' as string]: i++ });
  const close = (fn: () => void) => () => {
    set({ controlCenter: false });
    fn();
  };

  const round = (label: string, icon: ReactNode, on: boolean, run: () => void, color?: string) => (
    <button className="cc-mod cc-round" data-on={on} aria-label={label} aria-pressed={on} title={label} style={{ ...step(), ['--c' as string]: color }} onClick={run}>{icon}</button>
  );
  const dot = (label: string, icon: ReactNode, on: boolean, run: () => void, color?: string) => (
    <button className="cc-dot" data-on={on} aria-label={label} aria-pressed={on} style={{ ['--c' as string]: color }} onClick={(e) => { e.stopPropagation(); run(); }}>{icon}</button>
  );

  if (expand)
    return (
      <div className="cc" data-open={open} onPointerDown={(e) => e.stopPropagation()}>
        <div key={expand} className="cc-mod cc-panel">
          <button className="flex items-center gap-1 border-0 bg-transparent p-0 mb-3 text-[13px] font-semibold text-white" onClick={() => setExpand(null)}><ChevronLeft size={16} /> Controls</button>
          {expand === 'wifi' && (
            <>
              <div className="flex items-center justify-between text-[15px] font-semibold">Wi‑Fi {dot('Wi-Fi', <WifiGlyph on={n.wifi} size={17} />, n.wifi, () => s.patch('network', { wifi: !n.wifi }))}</div>
              {n.wifi && <div className="cc-list mt-2"><WifiGlyph on={real.online} strength={signalBars(real)} size={15} /> {n.ssid || linkLabel(real)}<span className="ml-auto text-[11.5px] opacity-75">{real.online ? 'Connected' : 'Not Connected'}</span></div>}
              <p className="text-[11.5px] opacity-70 leading-snug mt-2 mb-0">Status comes from your browser. Web pages can’t see nearby networks; this switch only affects apps inside Golden Gate.</p>
            </>
          )}
          {expand === 'bt' && (
            <>
              <div className="flex items-center justify-between text-[15px] font-semibold">Bluetooth {dot('Bluetooth', <Bluetooth size={17} />, n.bluetooth, () => s.patch('network', { bluetooth: !n.bluetooth }))}</div>
              {n.bluetooth && ['Magic Keyboard', 'Wireless Headphones', 'Trackpad'].map((d) => {
                const c = n.btConnected.includes(d);
                return <button key={d} className="cc-list" onClick={() => s.patch('network', { btConnected: c ? n.btConnected.filter((x) => x !== d) : [...n.btConnected, d] })}>{d}<span className="ml-auto text-[11.5px] opacity-75">{c ? 'Connected' : 'Not Connected'}</span></button>;
              })}
              <p className="text-[11.5px] opacity-70 mt-2 mb-0">Demo devices.</p>
            </>
          )}
          {expand === 'focus' && (
            <>
              {FOCUS.map((f) => {
                const on = s.focus.active === f.id;
                return (
                  <button key={f.id} className="cc-list" onClick={() => s.patch('focus', { active: on ? null : f.id, until: null })}>
                    <span className="cc-dot" data-on={on} style={{ ['--c' as string]: f.color }}>{f.icon}</span>
                    <span className="font-semibold">{f.label}</span>
                    {on && <span className="ml-auto text-[11.5px] opacity-75">On</span>}
                  </button>
                );
              })}
              {focus && <button className="cc-list justify-center" onClick={() => s.patch('focus', { until: Date.now() + 3600000 })}>{s.focus.until ? 'Turns off in an hour' : 'For 1 hour'}</button>}
              <p className="text-[11.5px] opacity-70 leading-snug mt-2 mb-0">Silences banners and sounds. Notifications still collect in Notification Center.</p>
            </>
          )}
          {expand === 'display' && (
            <>
              <div className="text-[15px] font-semibold mb-3">Display</div>
              <Slide label="Brightness" icon={<Sun size={14} />} value={s.display.brightness} min={0.3} onChange={(v) => s.patch('display', { brightness: v })} />
              <div className="flex justify-around mt-4 text-[11.5px] text-center">
                {([['Dark Mode', <Contrast key="a" size={18} />, s.appearance === 'dark', () => s.set({ appearance: s.appearance === 'dark' ? 'light' : 'dark' }), '#8e8e93'], ['Night Shift', <SunMedium key="b" size={18} />, s.display.nightShift, () => s.patch('display', { nightShift: !s.display.nightShift }), '#ff9500'], ['Full Screen', <Maximize key="c" size={17} />, !!document.fullscreenElement, toggleBrowserFullscreen, '#0a84ff']] as const).map(([l, ic, on, run, c]) => (
                  <div key={l} className="flex flex-col items-center gap-[6px]">{dot(l, ic, on, run, c)}{l}</div>
                ))}
              </div>
              <button className="cc-list justify-center mt-3" onClick={close(() => openSettings('displays'))}>Display Settings…</button>
            </>
          )}
        </div>
      </div>
    );

  return (
    <div className="cc" data-open={open} role="dialog" aria-label="Control Center" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cc-mod col-span-2 row-span-2 p-[13px] flex flex-col justify-between" style={step()}>
        {([
          ['wifi', 'Wi‑Fi', networkSummary(real, n.wifi, n.ssid), <WifiGlyph key="w" on={n.wifi} size={17} />, n.wifi, () => s.patch('network', { wifi: !n.wifi })],
          ['bt', 'Bluetooth', n.bluetooth ? 'On' : 'Off', <Bluetooth key="b" size={17} />, n.bluetooth, () => s.patch('network', { bluetooth: !n.bluetooth })],
          [null, 'AirDrop', n.airdrop === 'off' ? 'Off' : n.airdrop === 'contacts' ? 'Contacts Only' : 'Everyone', <Radio key="a" size={17} />, n.airdrop !== 'off', () => s.patch('network', { airdrop: n.airdrop === 'off' ? 'contacts' : n.airdrop === 'contacts' ? 'everyone' : 'off' })],
        ] as const).map(([k, label, sub, icon, on, toggle]) => (
          <div key={label} className="flex items-center gap-[10px]" onClick={() => k && setExpand(k)}>
            {dot(label, icon, on, toggle)}
            <div className="min-w-0 leading-[1.2]"><div className="text-[12.5px] font-semibold">{label}</div><div className="text-[11px] opacity-75 truncate">{sub}</div></div>
          </div>
        ))}
      </div>
      <div className="cc-mod col-span-2 row-span-2 p-[13px] flex flex-col justify-between" style={step()}>
        <div className="flex items-center gap-[10px] min-w-0" onClick={close(() => openApp(media.source === 'podcasts' ? 'podcasts' : 'music'))}>
          <div className="w-art" data-playing={media.playing} style={{ width: 44, height: 44 }}><i /><i /><i /><i /></div>
          <div className="min-w-0 leading-[1.25]"><div className="text-[12.5px] font-semibold truncate">{track ?? 'Not Playing'}</div><div className="text-[11px] opacity-75">{media.source === 'podcasts' ? 'Podcasts' : 'Music'}</div></div>
        </div>
        <div className="h-[4px] rounded-full overflow-hidden bg-white/25"><div className="h-full rounded-full bg-white" style={{ width: `${media.duration ? (media.position / media.duration) * 100 : 0}%` }} /></div>
        <div className="flex justify-center gap-5" style={{ opacity: track ? 1 : 0.45 }}>
          <button className="border-0 bg-transparent p-0 text-white" aria-label="Previous" disabled={!track} onClick={media.prev}><SkipBack size={19} fill="currentColor" /></button>
          <button className="border-0 bg-transparent p-0 text-white" aria-label={media.playing ? 'Pause' : 'Play'} disabled={!track} onClick={media.toggle}>{media.playing ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}</button>
          <button className="border-0 bg-transparent p-0 text-white" aria-label="Next" disabled={!track} onClick={media.next}><SkipForward size={19} fill="currentColor" /></button>
        </div>
      </div>
      <div className="cc-mod cc-pill col-span-2" style={{ ...step(), borderRadius: 36 }} onClick={() => setExpand('focus')}>
        {dot('Focus', focus?.icon ?? <Moon size={17} />, !!focus, () => s.patch('focus', { active: focus ? null : 'dnd', until: null }), focus?.color ?? '#5e5ce6')}
        <div className="leading-[1.2]"><div className="text-[12.5px] font-semibold">{focus?.label ?? 'Focus'}</div>{focus && <div className="text-[11px] opacity-75">On</div>}</div>
      </div>
      {round('Stage Manager', <Layers size={24} />, s.desktop.stageManager, () => s.patch('desktop', { stageManager: !s.desktop.stageManager }), '#0a84ff')}
      {round('Full Screen', <Maximize size={22} />, !!document.fullscreenElement, toggleBrowserFullscreen, '#0a84ff')}
      <div className="cc-mod col-span-4 px-4 py-[11px] flex flex-col justify-between" style={{ ...step(), borderRadius: 30 }}>
        <div className="text-[12px] font-semibold flex justify-between" onClick={() => setExpand('display')}>Display <span className="opacity-60">›</span></div>
        <Slide label="Brightness" icon={<Sun size={14} />} value={s.display.brightness} min={0.3} onChange={(v) => s.patch('display', { brightness: v })} />
      </div>
      <div className="cc-mod col-span-4 px-4 py-[11px] flex flex-col justify-between" style={{ ...step(), borderRadius: 30 }}>
        <div className="text-[12px] font-semibold">Sound</div>
        <Slide label="Volume" icon={s.sound.muted || !s.sound.volume ? <VolumeX size={14} /> : <Volume2 size={14} />} value={s.sound.muted ? 0 : s.sound.volume} onChange={(v) => s.patch('sound', { volume: v, muted: v === 0 })} onCommit={() => s.sound.volumeFeedback && playUi('volume')} />
      </div>
      {round('Dark Mode', <Contrast size={23} />, s.appearance === 'dark', () => s.set({ appearance: s.appearance === 'dark' ? 'light' : 'dark' }), '#1c1c1e')}
      {round('Night Shift', <SunMedium size={24} />, s.display.nightShift, () => s.patch('display', { nightShift: !s.display.nightShift }), '#ff9500')}
      {round('Keep Awake', <Coffee size={22} />, awake, () => void setAwake(!awake), '#a2643a')}
      {round('Screenshot', <Camera size={22} />, false, close(() => setTimeout(() => void takeScreenshot('screen'), 260)))}
      {round('Ask Siri', <SiriGlyph size={30} />, false, close(() => openSiri()))}
      {round('Timer, 5 minutes', <Timer size={23} />, false, close(() => startTimer(5, 'Timer')))}
      {round('Calculator', <Calculator size={22} />, false, close(() => openApp('calculator')))}
      <button className="cc-mod cc-round" aria-label="Battery" title="Battery settings" style={step()} onClick={close(() => openSettings('battery'))}>
        {battery.supported && battery.level != null ? <span className="flex flex-col items-center gap-[3px]"><BatteryGlyph level={battery.level} charging={battery.charging} /><span className="text-[11px] font-semibold tabular-nums">{Math.round(battery.level * 100)}%</span></span> : <span className="text-[10px] opacity-75 leading-tight px-1">Battery unknown</span>}
      </button>
      <button className="col-span-4 border-0 bg-transparent text-[12px] font-semibold text-white h-[26px]" style={{ ...step(), textShadow: '0 1px 3px rgba(0,0,0,.6)' }} onClick={close(() => openSettings('controlcenter'))}>Edit Controls</button>
    </div>
  );
}
