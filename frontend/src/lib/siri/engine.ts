import { parseIntent, type Intent } from './intents';
import { evaluate, formatNumber } from '../calc';
import { tidy } from '../units';
import { askModel, summarize, translate, useAi } from '../ai';
import { findCity, getForecast, homeCity, showTemp, WX_LABEL, zoneFor } from '../weather';
import { isOffline, linkLabel } from '../network';
import { systemNow } from '../clock';
import { uid } from '../persist';
import { formatBytes, isTextMime } from '../format';
import { allApps, appName } from '../appRegistry';
import { measureStorage } from '../db';
import { isInstalled } from '../../stores/apps';
import { useSettings, type Accent } from '../../stores/settings';
import { useSystem } from '../../stores/system';
import { activeAppId, focusedWindow, useWindows, type TileTarget } from '../../stores/windows';
import { useCalendar, useNotes, useReminders, noteTitle } from '../../stores/data';
import { useClockData } from '../../stores/clockData';
import { currentTrackName, useMedia } from '../../stores/media';
import { readText, useFs } from '../../stores/fs';
import { useSiri, type SiriAttachment, type SiriCard, type SiriSource } from '../../stores/siri';
import { PANES } from '../../apps/settingsPanes';
import { WALLPAPERS } from '../../shell/Wallpaper';
import { confirmPower, emptyTrash, lockScreen, missionControl, openApp, openSettings, showDesktopToggle, sleep, stepSpace, takeScreenshot } from '../../shell/actions';

export interface Reply {
  text: string;
  source: SiriSource;
  card?: SiriCard;
  chips?: string[];
  failed?: boolean;
  /** Siri steps aside when the answer is something happening on screen. */
  dismiss?: boolean;
}

const mac = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'mac', ...extra });
const time = (d: Date) => d.toLocaleTimeString(useSettings.getState().region.locale, { hour: 'numeric', minute: '2-digit' });
const dayName = (d: Date) => {
  const now = systemNow();
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff > 1 && diff < 7 ? `on ${d.toLocaleDateString('en-US', { weekday: 'long' })}` : `on ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
};
export const spokenDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(h, 'hour'), part(m, 'minute'), part(x, 'second')].filter(Boolean).join(' ') || '0 seconds';
};

function findApp(name: string) {
  const q = name.toLowerCase().replace(/^(?:the|my)\s+/, '').trim();
  const alias: Record<string, string> = { settings: 'settings', preferences: 'settings', 'system preferences': 'settings', browser: 'safari', files: 'finder', email: 'mail', 'vs code': 'code', vscode: 'code', 'code editor': 'code', camera: 'photobooth', 'app launcher': 'launchpad', youtube: 'web.youtube' };
  const list = allApps().filter((a) => !a.hidden || a.id === 'launchpad' || a.id === 'about');
  return (
    list.find((a) => a.id === alias[q]) ??
    list.find((a) => a.name.toLowerCase() === q) ??
    list.find((a) => a.name.toLowerCase().replace(/\s+/g, '') === q.replace(/\s+/g, '')) ??
    list.find((a) => q.length > 2 && a.name.toLowerCase().startsWith(q)) ??
    list.find((a) => q.length > 3 && a.name.toLowerCase().includes(q))
  );
}

const JOKES = [
  'I tried to write a joke about recursion. To get it, you first have to get the joke about recursion.',
  'My window manager and I have an understanding: it never closes the conversation.',
  'Why did the file go to therapy? Too many unresolved paths.',
  'I asked the Dock for a hand. It could only offer a bounce.',
  'A suspension bridge walks into a bar. The bartender says, “You look tense.”',
];

async function run(i: Intent): Promise<Reply> {
  const S = useSettings.getState();
  const sys = useSystem.getState();
  const ws = useWindows.getState();
  switch (i.do) {
    case 'chat':
      if (i.what === 'hello') {
        const h = systemNow().getHours();
        const n = S.user.fullName.split(' ')[0];
        return mac(`Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${n && n !== 'Guest' ? `, ${n}` : ''}. What can I do for you?`, { chips: ['What’s on my calendar?', 'Set a timer for 5 minutes', 'What can you do?'] });
      }
      if (i.what === 'thanks') return mac('You’re welcome.');
      if (i.what === 'bye') return mac('See you soon.');
      if (i.what === 'who')
        return mac('I’m the assistant inside Golden Gate, a Mac-style desktop that runs in your browser. I’m not Apple’s Siri. I can control this desktop, look things up, and, when your browser has its own AI model, answer open questions on your computer.');
      if (i.what === 'joke') return mac(JOKES[Math.floor(Math.random() * JOKES.length)]);
      return mac(
        'I can open apps and arrange windows, change settings, set timers, alarms and reminders, add calendar events, write notes, find your files, convert units, do maths, translate, check the weather and look things up on Wikipedia.',
        { chips: ['Turn on dark mode', 'Remind me to stretch in 20 minutes', 'Weather in Tokyo', 'Snap window left', 'What is 18% of 2,450?', 'Who was Ada Lovelace?'] },
      );
    case 'open': {
      const a = findApp(i.name);
      if (a) {
        const have = isInstalled(a.id) || a.system;
        openApp(a.id);
        return mac(have ? `Opening ${a.name}.` : `${a.name} isn’t installed yet, so I’ve opened its page in the App Store.`, { dismiss: true });
      }
      const pane = PANES.find((p) => p.label.toLowerCase().replace(/[‑-]/g, '-') === i.name.replace(/[‑-]/g, '-'));
      if (pane) return run({ do: 'settings', name: i.name });
      const file = findFiles(i.name)[0];
      if (file) {
        const { openFile } = await import('../../shell/actions');
        openFile(file);
        return mac(`Opening “${useFs.getState().nodes[file].name}”.`, { dismiss: true });
      }
      return mac(`I couldn’t find an app or file called “${i.name}”.`, { failed: true, chips: [`Find files named ${i.name}`, 'Open the App Store'] });
    }
    case 'settings': {
      const q = i.name.toLowerCase().replace(/[‑-]/g, '');
      const p = PANES.find((x) => x.label.toLowerCase().replace(/[‑-]/g, '') === q) ?? PANES.find((x) => x.label.toLowerCase().replace(/[‑-]/g, '').includes(q) || x.keywords.includes(q));
      openSettings(p?.id);
      return mac(p ? `Here are your ${p.label} settings.` : 'Here’s System Settings.', { dismiss: true });
    }
    case 'quit':
    case 'hide': {
      const a = findApp(i.name) ?? (/(?:this|it|app|everything|all)/.test(i.name) ? { id: activeAppId(), name: appName(activeAppId()) } : null);
      if (!a) return mac(`I couldn’t find an app called “${i.name}”.`, { failed: true });
      if (!ws.running.includes(a.id) && !ws.windows.some((w) => w.appId === a.id)) return mac(`${a.name} isn’t open.`);
      if (i.do === 'hide') ws.hideApp(a.id);
      else await ws.quitApp(a.id);
      return mac(i.do === 'hide' ? `${a.name} is hidden.` : `I’ve quit ${a.name}.`);
    }
    case 'toggle': {
      const flip = (cur: boolean) => i.on ?? !cur;
      const say = (name: string, v: boolean) => mac(`${name} is ${v ? 'on' : 'off'}.`);
      switch (i.what) {
        case 'dark': {
          const v = flip(S.appearance === 'dark');
          S.set({ appearance: v ? 'dark' : 'light' });
          return mac(v ? 'Dark Mode is on.' : 'Switched to Light Mode.', { chips: [v ? 'Turn off dark mode' : 'Turn on dark mode'] });
        }
        case 'wifi': {
          const v = flip(S.network.wifi);
          S.patch('network', { wifi: v });
          return mac(`Wi‑Fi is ${v ? 'on' : 'off'} for apps in Golden Gate. Your computer’s own connection isn’t affected.`);
        }
        case 'bluetooth': {
          const v = flip(S.network.bluetooth);
          S.patch('network', { bluetooth: v });
          return mac(`Bluetooth is ${v ? 'on' : 'off'} in Golden Gate.`);
        }
        case 'nightshift': {
          const v = flip(S.display.nightShift);
          S.patch('display', { nightShift: v });
          return say('Night Shift', v);
        }
        case 'dnd': {
          const v = flip(!!S.focus.active);
          S.patch('focus', { active: v ? 'dnd' : null, until: null });
          return say('Do Not Disturb', v);
        }
        case 'stage': {
          const v = flip(S.desktop.stageManager);
          S.patch('desktop', { stageManager: v });
          return say('Stage Manager', v);
        }
        case 'lowpower': {
          const v = flip(S.battery.lowPower);
          S.patch('battery', { lowPower: v });
          return say('Low Power Mode', v);
        }
        case 'motion': {
          const v = flip(S.accessibility.reduceMotion);
          S.patch('accessibility', { reduceMotion: v });
          return say('Reduce Motion', v);
        }
        case 'magnification': {
          const v = flip(S.dock.magnification);
          S.patch('dock', { magnification: v });
          return say('Dock magnification', v);
        }
        case 'dockhiding': {
          const v = flip(S.dock.autohide);
          S.patch('dock', { autohide: v });
          return say('Dock hiding', v);
        }
      }
      return mac('Done.');
    }
    case 'level': {
      const cur = i.what === 'volume' ? (S.sound.muted ? 0 : S.sound.volume) : S.display.brightness;
      const lo = i.what === 'volume' ? 0 : 0.3;
      const v = Math.max(lo, Math.min(1, i.to ?? cur + (i.by ?? 0)));
      if (i.what === 'volume') S.patch('sound', { volume: v, muted: v === 0 });
      else S.patch('display', { brightness: v });
      return mac(i.what === 'volume' && v === 0 ? 'Sound is muted.' : `${i.what === 'volume' ? 'Volume' : 'Brightness'} is at ${Math.round(v * 100)}%.`);
    }
    case 'accent':
      S.set({ accent: i.color as Accent });
      return mac(`Your accent colour is now ${i.color}.`);
    case 'wallpaper': {
      const q = i.name.trim();
      const w = q ? WALLPAPERS.find((x) => x.name.toLowerCase().replace(/ · /g, ' ').includes(q)) : WALLPAPERS[(WALLPAPERS.findIndex((x) => x.id === S.wallpaper.id) + 1) % WALLPAPERS.length];
      if (!w) {
        openSettings('wallpaper');
        return mac(`I don’t have a wallpaper called “${q}”, so here are the ones you can choose from.`, { dismiss: true });
      }
      S.patch('wallpaper', { id: w.id });
      return mac(`Your wallpaper is now ${w.name}.`, { chips: ['Change wallpaper'] });
    }
    case 'window': {
      const w = focusedWindow();
      const needs = !['mission', 'expose', 'desktop', 'next-space', 'prev-space', 'new-space'].includes(i.what);
      if (needs && !w) return mac('There’s no window in front to move.', { failed: true });
      const gone = { dismiss: true };
      if (i.what === 'mission') setTimeout(() => missionControl('all'), 260);
      else if (i.what === 'expose') setTimeout(() => missionControl('app'), 260);
      else if (i.what === 'desktop') showDesktopToggle();
      else if (i.what === 'next-space') stepSpace(1);
      else if (i.what === 'prev-space') stepSpace(-1);
      else if (i.what === 'new-space') {
        ws.setSpace(ws.addSpace());
        return mac('I’ve added a new desktop.', gone);
      } else if (i.what === 'minimize') ws.minimize(w!.id);
      else if (i.what === 'close') void ws.close(w!.id);
      else if (i.what === 'full') ws.toggleFullscreen(w!.id);
      else ws.tile(w!.id, i.what as TileTarget);
      return mac('Done.', gone);
    }
    case 'timer': {
      const id = uid('t');
      const c = useClockData.getState();
      c.set({ timers: [...c.timers.filter((t) => !t.done), { id, label: i.label, duration: i.ms, endsAt: Date.now() + i.ms, remaining: i.ms }] });
      return mac(`${spokenDuration(i.ms)}, counting down${i.label ? ` for ${i.label}` : ''}.`.replace(/^./, (x) => x.toUpperCase()), { card: { kind: 'timer', id } });
    }
    case 'timer-status': {
      const t = useClockData.getState().timers.filter((x) => x.endsAt).sort((a, b) => a.endsAt! - b.endsAt!)[0];
      return t ? mac(`${spokenDuration(t.endsAt! - Date.now())} left${t.label ? ` on ${t.label}` : ''}.`, { card: { kind: 'timer', id: t.id } }) : mac('No timers are running.', { chips: ['Set a timer for 10 minutes'] });
    }
    case 'timer-cancel': {
      const c = useClockData.getState();
      const n = c.timers.filter((t) => t.endsAt).length;
      c.set({ timers: c.timers.filter((t) => !t.endsAt) });
      return mac(n ? `Cancelled ${n === 1 ? 'your timer' : `${n} timers`}.` : 'No timers are running.');
    }
    case 'alarm': {
      const c = useClockData.getState();
      c.set({ alarms: [...c.alarms, { id: uid('a'), hour: i.hour, minute: i.minute, label: i.label || 'Alarm', days: [], enabled: true }] });
      const d = systemNow();
      d.setHours(i.hour, i.minute, 0, 0);
      return mac(`Your alarm is set for ${time(d)}. Keep Golden Gate open so it can ring.`);
    }
    case 'remind': {
      const id = uid('r');
      useReminders.getState().upsert({ id, listId: 'reminders', title: i.title, notes: '', due: i.due, dueHasTime: i.hasTime, priority: 0, flagged: false, completed: false, createdAt: Date.now() });
      const d = i.due ? new Date(i.due) : null;
      return mac(d ? `OK, I’ll remind you ${dayName(d)}${i.hasTime ? ` at ${time(d)}` : ''}.` : 'I’ve added it to your reminders.', { card: { kind: 'reminder', id, title: i.title, due: i.due, hasTime: i.hasTime } });
    }
    case 'event': {
      const id = uid('e');
      useCalendar.getState().upsert({ id, title: i.title, start: i.start, end: i.end, allDay: i.allDay, calendar: 'home', notes: '', location: '', alert: i.allDay ? null : 15 });
      const d = new Date(i.start);
      return mac(`Added to your calendar ${dayName(d)}${i.allDay ? '' : ` at ${time(d)}`}.`, { card: { kind: 'event', id, title: i.title, start: i.start, end: i.end, allDay: i.allDay } });
    }
    case 'agenda': {
      const now = systemNow();
      const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const from = i.when === 'tomorrow' ? day0 + 86400000 : i.when === 'next' ? now.getTime() : day0;
      const to = i.when === 'week' ? day0 + 7 * 86400000 : i.when === 'next' ? Infinity : from + 86400000;
      const items = useCalendar.getState().events.filter((e) => e.start < to && e.end > from).sort((a, b) => a.start - b.start).slice(0, i.when === 'next' ? 1 : 8);
      const label = { today: 'today', tomorrow: 'tomorrow', week: 'this week', next: 'coming up' }[i.when];
      if (!items.length) return mac(`You have nothing on your calendar ${label}.`, { chips: ['Schedule lunch tomorrow at 1pm'] });
      return mac(i.when === 'next' ? `Next is “${items[0].title}” ${dayName(new Date(items[0].start))}${items[0].allDay ? '' : ` at ${time(new Date(items[0].start))}`}.` : `You have ${items.length} event${items.length === 1 ? '' : 's'} ${label}.`, { card: { kind: 'agenda', items: items.map((e) => ({ id: e.id, title: e.title, start: e.start, allDay: e.allDay })) } });
    }
    case 'reminders-list': {
      const items = useReminders.getState().items.filter((r) => !r.completed);
      return mac(items.length ? `You have ${items.length} reminder${items.length === 1 ? '' : 's'}: ${items.slice(0, 5).map((r) => r.title).join('; ')}${items.length > 5 ? '…' : '.'}` : 'You’re all caught up.');
    }
    case 'note': {
      if (!i.text) {
        openApp('notes');
        return mac('Here’s Notes.', { dismiss: true });
      }
      const id = uid('note');
      const esc = i.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const body = esc[0].toUpperCase() + esc.slice(1);
      useNotes.getState().upsert({ id, folderId: 'notes', html: `<h1>${body.length > 60 ? `${body.slice(0, 57)}…` : body}</h1>${body.length > 60 ? `<div>${body}</div>` : ''}`, createdAt: Date.now(), updatedAt: Date.now(), pinned: false });
      return mac('I’ve made a note of that.', { card: { kind: 'note', id, title: i.text } });
    }
    case 'find': {
      if (i.what === 'notes') {
        const q = i.query.toLowerCase();
        const hits = useNotes.getState().notes.filter((n) => !n.deletedAt && n.html.replace(/<[^>]+>/g, ' ').toLowerCase().includes(q)).slice(0, 6);
        return hits.length ? mac(`I found ${hits.length} note${hits.length === 1 ? '' : 's'} about “${i.query}”.`, { card: { kind: 'notes', items: hits.map((n) => ({ id: n.id, title: noteTitle(n.html).title })) } }) : mac(`No notes mention “${i.query}”.`);
      }
      const ids = findFiles(i.query);
      return ids.length ? mac(`I found ${ids.length} item${ids.length === 1 ? '' : 's'}.`, { card: { kind: 'files', ids: ids.slice(0, 6) } }) : mac(`Nothing on this Mac matches “${i.query}”.`, { chips: [`Search the web for ${i.query}`] });
    }
    case 'math':
      try {
        const v = formatNumber(evaluate(i.expr));
        return mac(`That’s ${v}.`, { card: { kind: 'big', value: v, caption: i.expr.replace(/\*/g, '×').replace(/\//g, '÷') } });
      } catch {
        return mac('I couldn’t work that one out.', { failed: true });
      }
    case 'convert':
      return mac(`${tidy(i.c.value)} ${i.c.from} is ${tidy(i.c.result)} ${i.c.to}.`, { card: { kind: 'big', value: `${tidy(i.c.result)} ${i.c.to}`, caption: `${tidy(i.c.value)} ${i.c.from}` } });
    case 'time': {
      if (!i.place) return mac(`It’s ${time(systemNow())}.`);
      const z = await zoneFor(i.place);
      if (!z) return mac(`I’m not sure which time zone “${i.place}” is in.`, { failed: true });
      const s = new Date().toLocaleTimeString('en-US', { timeZone: z.zone, hour: 'numeric', minute: '2-digit' });
      const d = new Date().toLocaleDateString('en-US', { timeZone: z.zone, weekday: 'long', month: 'long', day: 'numeric' });
      return mac(`It’s ${s} in ${z.name}.`, { card: { kind: 'big', value: s, caption: `${z.name} · ${d}` } });
    }
    case 'date':
      return mac(`It’s ${systemNow().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`);
    case 'until': {
      const now = systemNow();
      const days = Math.round((new Date(i.date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
      return mac(days === 0 ? `That’s today.` : `${days} day${days === 1 ? '' : 's'} until ${i.title}.`, { card: { kind: 'big', value: `${days} day${days === 1 ? '' : 's'}`, caption: new Date(i.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) } });
    }
    case 'weather': {
      const place = i.place ? await findCity(i.place) : await homeCity();
      if (!place) return mac(`I couldn’t find a place called “${i.place}”.`, { failed: true });
      const f = await getForecast(place);
      if (!f) return mac(isOffline() ? 'I can’t check the weather while Golden Gate is offline.' : 'The weather service didn’t answer. Try again in a moment.', { failed: true });
      const u = S.region.tempUnit;
      const d = f.days[Math.min(i.day, f.days.length - 1)];
      const text =
        i.day === 0
          ? `It’s ${showTemp(f.temp, u)} and ${(WX_LABEL[f.code] ?? 'cloudy').toLowerCase()} in ${place.name}, with a high of ${showTemp(d.max, u)}${d.rain >= 40 ? ` and a ${d.rain}% chance of rain` : ''}.`
          : `${place.name} ${dayName(new Date(`${d.date}T12:00`))}: ${(WX_LABEL[d.code] ?? 'cloudy').toLowerCase()}, ${showTemp(d.min, u)} to ${showTemp(d.max, u)}${d.rain >= 20 ? `, ${d.rain}% chance of rain` : ''}.`;
      return { text, source: 'open-meteo', card: { kind: 'weather', place: place.name, temp: f.temp, code: f.code, isDay: f.isDay, days: f.days.slice(0, 6) }, chips: i.place ? undefined : ['Will it rain tomorrow?', 'Weather in London'] };
    }
    case 'media': {
      const m = useMedia.getState();
      if (i.what === 'what') return mac(currentTrackName() ? `This is “${currentTrackName()}”.` : 'Nothing is playing.');
      if (!m.source) {
        openApp('music');
        return mac('Pick something in Music and I can control it from here.', { dismiss: true });
      }
      if (i.what === 'next') m.next();
      else if (i.what === 'prev') m.prev();
      else if ((i.what === 'play') !== m.playing) m.toggle();
      return mac(i.what === 'pause' ? 'Paused.' : 'OK.');
    }
    case 'system':
      switch (i.what) {
        case 'screenshot':
          sys.set({ spotlight: false });
          setTimeout(() => void takeScreenshot('screen'), 420);
          return mac('Taking a screenshot. It’ll be on your Desktop.', { dismiss: true });
        case 'lock':
          setTimeout(lockScreen, 250);
          return mac('Locking your Mac.', { dismiss: true });
        case 'sleep':
          setTimeout(sleep, 250);
          return mac('Good night.', { dismiss: true });
        case 'restart':
        case 'shutdown':
          void confirmPower(i.what);
          return mac('I need you to confirm that.', { dismiss: true });
        case 'trash':
          void emptyTrash();
          return mac('Emptying the Trash.', { dismiss: true });
        case 'about':
          openApp('about');
          return mac(`This is ${S.computerName}, running Golden Gate ${S.osVersion}.`);
        case 'battery': {
          const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
          const b = await nav.getBattery?.().catch(() => null);
          return mac(b ? `Your battery is at ${Math.round(b.level * 100)}%${b.charging ? ' and charging' : ''}.` : 'Your browser doesn’t share battery information.');
        }
        case 'storage': {
          const s = (await measureStorage()) as { usage?: number; quota?: number };
          return mac(s.quota ? `Golden Gate is using ${formatBytes(s.usage ?? 0)} of the ${formatBytes(s.quota)} your browser allows.` : 'Your browser doesn’t report storage.');
        }
        case 'network': {
          const c = (navigator as Navigator & { connection?: { downlink?: number; effectiveType?: string; rtt?: number; type?: string } }).connection;
          return mac(isOffline() ? 'You’re offline.' : `You’re online${c?.downlink ? `, at roughly ${c.downlink} Mb/s` : ''}. That’s your browser’s estimate.`);
        }
      }
      return mac('Done.');
    case 'random':
      if (i.what === 'coin') return mac(Math.random() < 0.5 ? 'Heads.' : 'Tails.');
      return mac(`${i.what === 'dice' ? 'You rolled a ' : ''}${Math.floor(Math.random() * (i.max - i.min + 1)) + i.min}.`);
    case 'translate': {
      const r = await translate(i.text, i.to);
      if (!r) return { text: `I can’t translate into ${cap(i.lang)} here. This browser has no built-in translator for it; the latest Chrome on a computer does.`, source: 'none', failed: true };
      return { text: r.text, source: 'browser-ai', card: { kind: 'big', value: r.text, caption: cap(i.lang) } };
    }
    case 'define':
      return define(i.word);
    case 'lookup':
      return lookup(i.topic);
    case 'web':
      openApp('safari', { url: `golden-gate://search?q=${encodeURIComponent(i.query)}` });
      return mac(`Searching the web for “${i.query}”.`, { dismiss: true });
    case 'summarize':
      return mac('Attach a file or select some text first, then ask me to summarise it.', { failed: true });
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function findFiles(query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const { nodes } = useFs.getState();
  return Object.values(nodes)
    .filter((n) => !n.trashed && n.parentId && !n.appId && words.every((w) => n.name.toLowerCase().includes(w)))
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .map((n) => n.id);
}

async function define(word: string): Promise<Reply> {
  if (isOffline()) return mac('I need to be online to look that up.', { failed: true });
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const j = (await r.json()) as { meanings: { partOfSpeech: string; definitions: { definition: string }[] }[] }[];
      const m = j[0].meanings.slice(0, 2);
      return { text: `${cap(word)} — ${m.map((x) => `${x.partOfSpeech}: ${x.definitions[0].definition}`).join(' ')}`, source: 'dictionary' };
    }
  } catch {
    /* try the encyclopedia */
  }
  return lookup(word);
}

/** Wikipedia's own summary of a topic, rewritten by the on-device model when there is one. */
async function lookup(topic: string, question?: string): Promise<Reply> {
  const S = useSettings.getState().siri;
  if (!S.webAnswers || isOffline()) return { text: isOffline() ? 'I need to be online to look that up.' : 'Web answers are turned off in Siri settings.', source: 'none', failed: true };
  try {
    const u = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(topic)}&prop=extracts|pageimages|info&exintro=1&explaintext=1&exsentences=4&piprop=thumbnail&pithumbsize=240&inprop=url`;
    const r = await fetch(u, { signal: AbortSignal.timeout(7000) });
    const j = (await r.json()) as { query?: { pages: Record<string, { title: string; extract?: string; fullurl: string; thumbnail?: { source: string } }> } };
    const page = j.query && Object.values(j.query.pages)[0];
    if (page?.extract) {
      const card: SiriCard = { kind: 'wiki', title: page.title, image: page.thumbnail?.source, url: page.fullurl };
      return { text: page.extract.replace(/\s*\([^()]*\)/, '').trim(), source: 'wikipedia', card, chips: question ? undefined : [`Search the web for ${topic}`] };
    }
  } catch {
    return { text: 'I couldn’t reach Wikipedia just now.', source: 'none', failed: true, chips: [`Search the web for ${topic}`] };
  }
  return { text: `I didn’t find anything about “${topic}”.`, source: 'none', failed: true, chips: [`Search the web for ${topic}`] };
}

const system = () =>
  `You are the assistant inside Golden Gate, a Mac-style desktop simulator in a web browser. Answer in at most four short sentences of plain text, without markdown. If you are not sure of a fact, say so. Today is ${systemNow().toDateString()}. The person's name is ${useSettings.getState().user.fullName}.`;

/** Answer a message in a chat: act on it, look it up, or hand it to the on-device model. */
export async function askSiri(chatId: string, text: string, attachment?: SiriAttachment): Promise<Reply> {
  const siri = useSiri.getState();
  const chat = siri.chats.find((c) => c.id === chatId);
  const history = (chat?.messages ?? []).slice(-8);
  siri.add(chatId, { role: 'user', text, attachment });
  useSiri.setState({ thinking: chatId });
  let live: string | null = null;
  const stream = (full: string) => {
    if (!live) live = useSiri.getState().add(chatId, { role: 'siri', text: full, source: 'browser-ai' });
    else useSiri.getState().edit(chatId, live, { text: full });
  };
  const useModel = useSettings.getState().siri.useModel && useAi.getState().model === 'available';
  let reply: Reply;
  try {
    const context = attachment ?? [...history].reverse().find((m) => m.attachment)?.attachment;
    const intent = parseIntent(text, systemNow()) ?? followUp(text, history);
    if (context && (!intent || intent.do === 'summarize' || intent.do === 'lookup')) reply = await aboutText(text, context, useModel ? stream : null);
    else if (intent) reply = await run(intent);
    else if (useModel) {
      const turns = history.map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), content: m.text }));
      reply = { text: await askModel(system(), turns, text, stream), source: 'browser-ai' };
    } else {
      reply = await lookup(text.replace(/[?]/g, ''), text);
      if (reply.failed) reply = { text: 'I don’t know that one. I can search the web for it, or help with this Mac.', source: 'none', failed: true, chips: [`Search the web for ${text.replace(/\?$/, '')}`, 'What can you do?'] };
    }
  } catch {
    reply = { text: 'Something went wrong while I was working on that. Please try again.', source: 'none', failed: true };
  }
  if (live) useSiri.getState().edit(chatId, live, { text: reply.text, source: reply.source, card: reply.card, chips: reply.chips });
  else useSiri.getState().add(chatId, { role: 'siri', text: reply.text, source: reply.source, card: reply.card, chips: reply.chips, failed: reply.failed });
  useSiri.setState({ thinking: null });
  speak(reply.text);
  return reply;
}

/** "and tomorrow?", "what about London?" keep talking about the weather or the time. */
function followUp(text: string, history: { role: string; text: string }[]): Intent | null {
  const m = text.toLowerCase().replace(/[?.!]/g, '').match(/^(?:and|what about|how about)\s+(?:in |for )?(.+)$/);
  if (!m) return null;
  const last = [...history].reverse().find((h) => h.role === 'user');
  const prev = last && parseIntent(last.text, systemNow());
  if (!prev) return null;
  if (prev.do === 'weather') return /^(?:tomorrow|today|(?:mon|tues|wednes|thurs|fri|satur|sun)day)/.test(m[1]) ? parseIntent(`weather ${prev.place ? `in ${prev.place} ` : ''}${m[1]}`, systemNow()) : { do: 'weather', place: m[1], day: prev.day };
  if (prev.do === 'time') return { do: 'time', place: m[1] };
  return null;
}

async function aboutText(question: string, a: SiriAttachment, stream: ((t: string) => void) | null): Promise<Reply> {
  let body = a.text;
  if (a.fileId) {
    const n = useFs.getState().nodes[a.fileId];
    if (n && isTextMime(n.mime)) body = await readText(a.fileId);
  }
  if (!body.trim()) return mac(`I can’t read text from “${a.name}”.`, { failed: true });
  const words = body.trim().split(/\s+/).length;
  if (/how (?:long|many words)|word count/i.test(question)) return mac(`${a.name} has ${words.toLocaleString()} words and ${body.length.toLocaleString()} characters. It takes about ${Math.max(1, Math.round(words / 230))} min to read.`);
  if (/^(?:summari[sz]e|tl;?dr|give me (?:a|the) summary|what(?:'s|’s| is) (?:this|it)(?: about)?)/i.test(question)) {
    const s = await summarize(body);
    return { text: s.text, source: s.by === 'browser' ? 'browser-ai' : 'summary' };
  }
  if (stream) return { text: await askModel(system(), [], `Text from "${a.name}":\n"""${body.slice(0, 9000)}"""\n\nUsing only that text, answer: ${question}`, stream), source: 'browser-ai' };
  // without a model, point at the passages that mention what was asked
  const keys = question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)?.filter((w) => !/^(?:what|when|where|which|does|this|that|about|with|from|have|there|tell|file|text)$/.test(w)) ?? [];
  const hits = body.split(/(?<=[.!?])\s+|\n+/).filter((l) => keys.some((k) => l.toLowerCase().includes(k))).slice(0, 3);
  if (hits.length) return { text: hits.join(' '), source: 'summary' };
  const s = await summarize(body);
  return { text: s.text, source: s.by === 'browser' ? 'browser-ai' : 'summary' };
}

export function speak(text: string) {
  const s = useSettings.getState().siri;
  if (!s.speak || typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.slice(0, 600));
  const voices = speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.voiceURI === s.voice) ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
  u.rate = s.pace;
  // more expressive voices swing further from a flat pitch
  u.pitch = 1 + (s.expressivity - 0.5) * 0.5;
  u.volume = useSettings.getState().sound.muted ? 0 : useSettings.getState().sound.volume;
  speechSynthesis.speak(u);
}

export { linkLabel };
