import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppWindow, Calculator, ClipboardList, Copy, FileText, Files, Globe, Mail, Search, Settings as Gear, Users, CalendarDays, CheckCircle2, X, Zap, Timer, Moon, Camera, Lock, LayoutGrid, Trash2, NotebookPen, CalendarPlus, ListPlus, Layers, FolderPlus, ScanSearch } from 'lucide-react';
import { useSystem, type SpotlightMode } from '../stores/system';
import { useSettings } from '../stores/settings';
import { useFs, pathString, DESKTOP } from '../stores/fs';
import { useApps, isInstalled, launchableApps } from '../stores/apps';
import { useNotes, noteTitle, useContacts, contactName, useCalendar, useReminders, useMail } from '../stores/data';
import { useSiri, type SiriAttachment } from '../stores/siri';
import { useClipboard } from '../stores/clipboard';
import { allApps, storeMatch } from '../lib/appRegistry';
import { AppIcon } from '../icons/AppIcon';
import { FileIcon } from '../icons/FileIcon';
import { evaluate, formatNumber, looksLikeMath } from '../lib/calc';
import { convert, tidy } from '../lib/units';
import { isQuestion } from '../lib/siri/intents';
import { askSiri } from '../lib/siri/engine';
import { refreshAi } from '../lib/ai';
import { useLinger } from '../lib/presence';
import { useLiquid } from '../lib/liquid';
import { deskSize, pt } from '../lib/screen';
import { PANES } from '../apps/settingsPanes';
import { Conversation, MicButton, SiriGlyph } from '../apps/siri/Conversation';
import { startVision } from './VisualIntelligence';
import { emptyTrash, lockScreen, missionControl, openApp, openFile, openSettings, takeScreenshot } from './actions';
import { copyText } from '../lib/download';

interface Result {
  key: string;
  category: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  run: () => void;
  preview?: ReactNode;
}

function score(name: string, q: string): number {
  const n = name.toLowerCase();
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(/\s+/).some((w) => w.startsWith(q))) return 60;
  if (n.includes(q)) return 40;
  // initials match ("ss" → System Settings)
  const initials = n.split(/\s+/).map((w) => w[0]).join('');
  if (initials.startsWith(q)) return 50;
  return 0;
}


const MODES: { id: Exclude<SpotlightMode, 'search' | 'siri'>; label: string; icon: ReactNode }[] = [
  { id: 'apps', label: 'Applications', icon: <AppWindow size={21} /> },
  { id: 'files', label: 'Files', icon: <Files size={20} /> },
  { id: 'actions', label: 'Actions', icon: <Zap size={20} /> },
  { id: 'clipboard', label: 'Clipboard', icon: <ClipboardList size={20} /> },
];

/** Things to do without opening an app first. */
function quickActions(): { key: string; title: string; hint: string; icon: ReactNode; color: string; run: () => void; ask?: string }[] {
  const s = useSettings.getState();
  return [
    { key: 'timer', title: 'Start a Timer', hint: '5 minutes', icon: <Timer size={16} />, color: '#ff9500', run: () => undefined, ask: 'Set a timer for 5 minutes' },
    { key: 'note', title: 'New Note', hint: 'Notes', icon: <NotebookPen size={16} />, color: '#e5a800', run: () => openApp('notes', { newNote: Date.now() }) },
    { key: 'reminder', title: 'New Reminder…', hint: 'Reminders', icon: <ListPlus size={16} />, color: '#007aff', run: () => undefined, ask: 'Remind me to ' },
    { key: 'event', title: 'New Event…', hint: 'Calendar', icon: <CalendarPlus size={16} />, color: '#ff3b30', run: () => undefined, ask: 'Schedule ' },
    { key: 'folder', title: 'New Folder on Desktop', hint: 'Finder', icon: <FolderPlus size={16} />, color: '#1a73ee', run: () => void useFs.getState().createFolder(DESKTOP) },
    { key: 'dark', title: s.appearance === 'dark' ? 'Turn Off Dark Mode' : 'Turn On Dark Mode', hint: 'Appearance', icon: <Moon size={16} />, color: '#3a3a44', run: () => s.set({ appearance: s.appearance === 'dark' ? 'light' : 'dark' }) },
    { key: 'stage', title: s.desktop.stageManager ? 'Turn Off Stage Manager' : 'Turn On Stage Manager', hint: 'Desktop', icon: <Layers size={16} />, color: '#5e5ce6', run: () => s.patch('desktop', { stageManager: !s.desktop.stageManager }) },
    { key: 'mission', title: 'Mission Control', hint: 'Desktop', icon: <LayoutGrid size={16} />, color: '#30b0c7', run: () => setTimeout(() => missionControl('all'), 240) },
    { key: 'vision', title: 'Visual Intelligence', hint: 'Screen', icon: <ScanSearch size={16} />, color: '#e0588f', run: () => setTimeout(startVision, 260) },
    { key: 'shot', title: 'Take a Screenshot', hint: 'Screenshot', icon: <Camera size={16} />, color: '#8e8e93', run: () => setTimeout(() => void takeScreenshot('screen'), 420) },
    { key: 'trash', title: 'Empty Trash', hint: 'Finder', icon: <Trash2 size={16} />, color: '#8e8e93', run: () => void emptyTrash() },
    { key: 'lock', title: 'Lock Screen', hint: 'System', icon: <Lock size={16} />, color: '#1c1c1e', run: () => setTimeout(lockScreen, 200) },
  ];
}

const BAR = 58;

/**
 * Search or Ask. One bar that finds things, runs actions, keeps a clipboard history, and turns into
 * a conversation with Siri when what you typed is a question.
 */
export function Spotlight() {
  const open = useSystem((s) => s.spotlight);
  const mode = useSystem((s) => s.spotlightMode);
  const handed = useSystem((s) => s.siriAttachment);
  const prompt = useSystem((s) => s.siriPrompt);
  const set = useSystem((s) => s.set);
  const shown = useLinger(open, 200);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [chat, setChat] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<SiriAttachment | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ w: 0, h: 400 });
  const inputRef = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cats = useSettings((s) => s.spotlight);
  const siriOn = useSettings((s) => s.siri.enabled);
  const nodes = useFs((s) => s.nodes);
  const appsState = useApps();
  const notes = useNotes((s) => s.notes);
  const contacts = useContacts((s) => s.contacts);
  const events = useCalendar((s) => s.events);
  const reminders = useReminders((s) => s.items);
  const mail = useMail((s) => s.messages);
  const clips = useClipboard((s) => s.items);
  const thinking = useSiri((s) => !!s.thinking);
  const listening = useSiri((s) => s.listening);
  const hasMessages = useSiri((s) => !!s.chats.find((c) => c.id === chat)?.messages.length);
  useLiquid(panel, { edge: 16, bend: 18 }, shown);

  // before anything else can happen, so that no key pressed right after the shortcut gets lost
  useLayoutEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      setOffset({ x: 0, y: 0 });
      setChat(null);
      setAttachment(null);
      inputRef.current?.focus();
      void refreshAi();
      return;
    }
    // wait for the closing animation, unless Spotlight is opened again first
    const t = setTimeout(() => set({ spotlightMode: 'search', siriAttachment: null, siriPrompt: null }), 210);
    return () => clearTimeout(t);
  }, [open, set]);

  const ask_ = (text: string, a: SiriAttachment | null = attachment) => {
    if (!text || useSiri.getState().thinking) return;
    const id = chat ?? useSiri.getState().newChat();
    setChat(id);
    useSiri.setState({ current: id });
    set({ spotlightMode: 'siri' });
    setQ('');
    setAttachment(null);
    void askSiri(id, text, a ?? undefined).then((r) => {
      if (r.dismiss) setTimeout(() => useSystem.getState().spotlight && set({ spotlight: false }), 650);
    });
  };
  useEffect(() => {
    if (!open || mode !== 'siri') return;
    if (handed) setAttachment(handed);
    if (prompt) ask_(prompt, handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, handed, prompt]);

  const results = useMemo<Result[]>(() => {
    const query = q.trim().toLowerCase();
    if (!query) return [];
    const out: Result[] = [];
    const close = () => set({ spotlight: false });
    const askFirst = siriOn && isQuestion(q);
    const ask: Result = {
      key: 'siri', category: 'Siri', title: q.trim(), subtitle: 'Ask Siri', icon: <SiriGlyph size={22} />, run: () => ask_(q.trim()),
      preview: (
        <>
          <SiriGlyph size={64} live />
          <div className="text-[16px] font-semibold mt-4 max-w-[280px]">{q.trim()}</div>
          <div className="text-[12px] muted">Press Return to ask Siri</div>
        </>
      ),
    };
    if (askFirst) out.push(ask);
    const conv = cats.calculator ? convert(q) : null;
    if (conv) {
      const txt = `${tidy(conv.result)} ${conv.to}`;
      out.push({ key: 'conv', category: 'Conversion', title: `= ${txt}`, subtitle: `${tidy(conv.value)} ${conv.from} — press Return to copy`, icon: <Calculator size={22} />, run: () => void copyText(txt, `Copied ${txt}`) });
    }
    if (!conv && cats.calculator && looksLikeMath(query.replace(/^calc\s+/, '')) ) {
      try {
        const v = evaluate(query.replace(/^calc\s+/, ''));
        const txt = formatNumber(v);
        out.push({ key: 'calc', category: 'Calculator', title: `= ${txt}`, subtitle: `${q} — press Return to copy`, icon: <Calculator size={22} />, run: () => void copyText(txt, `Copied ${txt}`) });
      } catch {
        /* not a valid expression */
      }
    }
    if (cats.apps) {
      allApps()
        .filter((a) => !a.hidden && isInstalled(a.id, appsState))
        .map((a) => ({ a, s: score(a.name, query) }))
        .filter((x) => x.s > 0)
        .sort((x, y) => y.s - x.s)
        .slice(0, 6)
        .forEach(({ a }) =>
          out.push({ key: `app:${a.id}`, category: 'Applications', title: a.name, subtitle: 'Application', icon: <AppIcon id={a.id} size={26} />, run: () => { close(); openApp(a.id); }, preview: <AppPreview id={a.id} /> }),
        );
    }
    if (cats.settings) {
      PANES.filter((p) => score(p.label, query) > 0 || p.keywords.includes(query))
        .slice(0, 4)
        .forEach((p) =>
          out.push({ key: `pane:${p.id}`, category: 'System Settings', title: p.label, subtitle: 'System Settings', icon: <div className="w-[24px] h-[24px] rounded-[6px] grid place-items-center text-white" style={{ background: p.color }}><Gear size={14} /></div>, run: () => { close(); openSettings(p.id); } }),
        );
    }
    if (cats.files || cats.folders) {
      Object.values(nodes)
        .filter((n) => !n.trashed && n.parentId !== null && ((n.kind === 'file' && cats.files) || (n.kind === 'folder' && cats.folders)))
        .map((n) => ({ n, s: score(n.name, query) }))
        .filter((x) => x.s > 0)
        .sort((x, y) => y.s - x.s || y.n.modifiedAt - x.n.modifiedAt)
        .slice(0, 8)
        .forEach(({ n }) =>
          out.push({
            key: `fs:${n.id}`,
            category: n.kind === 'folder' ? 'Folders' : 'Documents',
            title: n.name,
            subtitle: pathString(nodes, n.parentId!),
            icon: <FileIcon node={n} size={26} />,
            run: () => { close(); openFile(n.id); },
            preview: <FilePreview id={n.id} />,
          }),
        );
    }
    if (cats.notes)
      notes
        .filter((n) => !n.deletedAt)
        .map((n) => ({ n, t: noteTitle(n.html) }))
        .filter(({ n, t }) => t.title.toLowerCase().includes(query) || n.html.toLowerCase().includes(query))
        .slice(0, 4)
        .forEach(({ n, t }) => out.push({ key: `note:${n.id}`, category: 'Notes', title: t.title, subtitle: t.preview || 'No additional text', icon: <FileText size={20} className="text-[#ffc400]" />, run: () => { close(); openApp('notes', { noteId: n.id }); } }));
    if (cats.contacts)
      contacts
        .filter((c) => contactName(c).toLowerCase().includes(query) || c.emails.some((e) => e.value.includes(query)))
        .slice(0, 4)
        .forEach((c) => out.push({ key: `contact:${c.id}`, category: 'Contacts', title: contactName(c), subtitle: c.emails[0]?.value ?? c.phones[0]?.value ?? 'Contact', icon: <Users size={20} className="text-[#a2845e]" />, run: () => { close(); openApp('contacts', { contactId: c.id }); } }));
    if (cats.events)
      events
        .filter((e) => e.title.toLowerCase().includes(query))
        .slice(0, 4)
        .forEach((e) => out.push({ key: `ev:${e.id}`, category: 'Events', title: e.title, subtitle: new Date(e.start).toLocaleString(), icon: <CalendarDays size={20} className="text-[#ff3b30]" />, run: () => { close(); openApp('calendar', { date: e.start, eventId: e.id }); } }));
    if (cats.reminders)
      reminders
        .filter((r) => r.title.toLowerCase().includes(query))
        .slice(0, 4)
        .forEach((r) => out.push({ key: `rem:${r.id}`, category: 'Reminders', title: r.title, subtitle: r.completed ? 'Completed' : 'Reminder', icon: <CheckCircle2 size={20} className="text-[#007aff]" />, run: () => { close(); openApp('reminders', { reminderId: r.id }); } }));
    if (cats.mail)
      mail
        .filter((m) => m.mailbox !== 'trash' && (m.subject.toLowerCase().includes(query) || m.from.name.toLowerCase().includes(query)))
        .slice(0, 3)
        .forEach((m) => out.push({ key: `mail:${m.id}`, category: 'Mail', title: m.subject || '(No Subject)', subtitle: m.from.name, icon: <Mail size={20} className="text-[#1670ef]" />, run: () => { close(); openApp('mail', { messageId: m.id }); } }));
    if (cats.store)
      allApps()
        .filter((a) => a.store && !isInstalled(a.id, appsState) && storeMatch(a, query) > 0)
        .sort((x, y) => storeMatch(y, query) - storeMatch(x, query))
        .slice(0, 6)
        .forEach((a) => out.push({ key: `store:${a.id}`, category: 'App Store', title: a.name, subtitle: `Get on the App Store · ${a.store!.subtitle}`, icon: <AppIcon id={a.id} size={26} />, run: () => { close(); openApp('appstore', { appId: a.id }); } }));
    if (siriOn && !askFirst) out.push(ask);
    out.push({
      key: 'web',
      category: 'Web',
      title: `Search the web for “${q.trim()}”`,
      subtitle: 'Opens Safari',
      icon: <Globe size={20} className="text-[#007aff]" />,
      run: () => { close(); openApp('safari', { url: `golden-gate://search?q=${encodeURIComponent(q.trim())}` }); },
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, cats, nodes, appsState, notes, contacts, events, reminders, mail, set, siriOn]);


  useEffect(() => setSel(0), [q, mode]);

  /** Rows for the Apps, Files, Actions and Clipboard views. */
  const browse = useMemo<Result[]>(() => {
    const query = q.trim().toLowerCase();
    const close = () => set({ spotlight: false });
    if (mode === 'apps')
      return launchableApps(appsState)
        .filter((a) => !query || score(a.name, query) > 0)
        .sort((a, b) => (query ? score(b.name, query) - score(a.name, query) : a.name.localeCompare(b.name)))
        .map((a) => ({ key: a.id, category: 'Applications', title: a.name, icon: <AppIcon id={a.id} size={52} />, run: () => { close(); openApp(a.id); } }));
    if (mode === 'files')
      return Object.values(nodes)
        .filter((n) => !n.trashed && n.kind === 'file' && !n.appId && (!query || n.name.toLowerCase().includes(query)))
        .sort((a, b) => b.modifiedAt - a.modifiedAt)
        .slice(0, 40)
        .map((n) => ({ key: n.id, category: query ? 'Files' : 'Recent Files', title: n.name, subtitle: pathString(nodes, n.parentId!), icon: <FileIcon node={n} size={26} />, run: () => { close(); openFile(n.id); } }));
    if (mode === 'actions')
      return quickActions()
        .filter((a) => !query || a.title.toLowerCase().includes(query))
        .map((a) => ({
          key: a.key, category: 'Actions', title: a.title, subtitle: a.hint,
          icon: <span className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-white" style={{ background: a.color }}>{a.icon}</span>,
          run: () => {
            if (a.ask?.endsWith(' ')) {
              // needs a few more words: hand the sentence over to be finished
              set({ spotlightMode: 'siri' });
              setQ(a.ask);
              inputRef.current?.focus();
            } else if (a.ask) ask_(a.ask);
            else {
              close();
              a.run();
            }
          },
        }));
    if (mode === 'clipboard')
      return clips
        .filter((c) => !query || c.text.toLowerCase().includes(query))
        .map((c) => ({ key: String(c.id), category: 'Clipboard', title: c.text.replace(/\s+/g, ' ').slice(0, 140), subtitle: `${c.from} · ${new Date(c.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, icon: <Copy size={17} className="muted" />, run: () => { close(); void copyText(c.text, 'Copied. Press Ctrl+V (⌘V) to paste.'); } }));
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, q, nodes, appsState, clips, set]);

  if (!shown) return null;
  const siri = mode === 'siri';
  const browsing = mode !== 'search' && !siri;
  const rows = browsing ? browse : siri ? [] : results;
  const current = rows[sel];
  const cols = mode === 'apps' ? 6 : 1;
  const grouped: { category: string; items: { r: Result; i: number }[] }[] = [];
  rows.forEach((r, i) => {
    let g = grouped.find((x) => x.category === r.category);
    if (!g) grouped.push((g = { category: r.category, items: [] }));
    g.items.push({ r, i });
  });
  const bodyH = siri ? (hasMessages ? size.h : attachment ? 0 : 0) : browsing ? 372 : results.length ? 380 : 0;
  const setMode = (m: SpotlightMode) => {
    set({ spotlightMode: m });
    setQ('');
    inputRef.current?.focus();
  };
  const width = siri && size.w ? size.w : 680;

  /** Drag the bar to move Spotlight; drag the corner to resize a conversation. */
  const track = (e: React.PointerEvent, fn: (dx: number, dy: number) => void) => {
    e.preventDefault();
    const p0 = pt(e);
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      fn(p.x - p0.x, p.y - p0.y);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="absolute inset-0 z-[9300]" style={{ pointerEvents: open ? 'auto' : 'none' }} onPointerDown={() => set({ spotlight: false })}>
      <div className="spot" data-open={open} style={{ width: Math.min(width, deskSize().w - 40) + (q || siri || browsing ? 0 : 268), transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)` }} onPointerDown={(e) => e.stopPropagation()}>
        <div ref={panel} className="spot-panel lg lg-panel" data-siri={siri} data-live={siri && (thinking || listening)} style={{ height: BAR + bodyH }}>
          <div className="spot-aura" aria-hidden="true" />
          <div
            className="spot-bar"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('input,button')) return;
              const o = offset;
              track(e, (dx, dy) => setOffset({ x: o.x + dx, y: Math.max(-deskSize().h * 0.16, o.y + dy) }));
            }}
          >
            {siri ? <SiriGlyph size={26} live={thinking || listening} /> : browsing ? <span className="spot-pill">{MODES.find((m) => m.id === mode)?.label}</span> : <Search size={22} className="opacity-60 flex-none" />}
            {siri && attachment && (
              <span className="siri-attach flex-none max-w-[190px]">
                <FileText size={13} /> <span className="truncate">{attachment.name}</span>
                <button aria-label="Remove attachment" onClick={() => setAttachment(null)}><X size={11} strokeWidth={3} /></button>
              </span>
            )}
            <input
              ref={inputRef}
              aria-label="Spotlight Search"
              className="spot-input"
              spellCheck={false}
              placeholder={siri ? (attachment ? 'Ask about this' : hasMessages ? 'Ask a follow-up' : 'Ask Siri anything') : browsing ? `Search ${MODES.find((m) => m.id === mode)?.label}` : siriOn ? 'Search or Ask' : 'Spotlight Search'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                const n = rows.length;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSel((s) => Math.min(n - 1, s + cols));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSel((s) => Math.max(0, s - cols));
                } else if (cols > 1 && !q && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
                  e.preventDefault();
                  setSel((s) => Math.max(0, Math.min(n - 1, s + (e.key === 'ArrowRight' ? 1 : -1))));
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  if (siriOn && q.trim() && !siri) ask_(q.trim());
                } else if (e.key === 'Backspace' && !q && mode !== 'search') {
                  setMode('search');
                  setChat(null);
                } else if ((e.metaKey || e.ctrlKey) && /^[1-4]$/.test(e.key)) {
                  e.preventDefault();
                  setMode(MODES[Number(e.key) - 1].id);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (siri) ask_(q.trim() || (attachment ? 'Summarise this' : ''));
                  else current?.run();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  if (q) setQ('');
                  else set({ spotlight: false });
                }
              }}
            />
            {siri && !q && <MicButton onText={setQ} onDone={(t) => ask_(t)} />}
            {siri && chat && hasMessages && (
              <button className="btn pill flex-none" onClick={() => { set({ spotlight: false }); openApp('siri', { chatId: chat }); }}>
                Open in Siri
              </button>
            )}
            {!siri && siriOn && !browsing && !q && (
              <button className="siri-round" aria-label="Ask Siri" title="Ask Siri" onClick={() => setMode('siri')}>
                <SiriGlyph size={20} />
              </button>
            )}
          </div>
          {siri && hasMessages && <Conversation chatId={chat} onAsk={(t) => ask_(t)} className="spot-chat" />}
          {browsing && (
            <div className="hairline-t scroll" style={{ height: 372 }}>
              {mode === 'apps' ? (
                <div className="grid grid-cols-6 gap-1 p-3">
                  {rows.map((r, i) => (
                    <button key={r.key} className="spot-app" data-sel={i === sel} onPointerEnter={() => setSel(i)} onClick={() => r.run()}>
                      {r.icon}
                      <span className="truncate w-full">{r.title}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="py-2">
                  {rows.map((r, i) => (
                    <button key={r.key} className="spot-row" data-sel={i === sel} onPointerEnter={() => setSel(i)} onClick={() => r.run()}>
                      <span className="w-[28px] flex-none grid place-items-center">{r.icon}</span>
                      <span className="truncate flex-1 text-left">{r.title}</span>
                      <span className="spot-sub">{r.subtitle}</span>
                    </button>
                  ))}
                </div>
              )}
              {!rows.length && <div className="h-[300px] grid place-items-center muted text-center px-10">{mode === 'clipboard' ? 'Text you copy in Golden Gate appears here until you close the tab.' : 'No Results'}</div>}
              {mode === 'clipboard' && rows.length > 0 && <button className="btn ghost mx-auto block mb-3" onClick={() => useClipboard.getState().clear()}>Clear Clipboard History</button>}
            </div>
          )}
          {!siri && !browsing && results.length > 0 && (
            <div className="flex hairline-t" style={{ height: 380 }}>
              <div className="w-[310px] scroll py-1 hairline-r flex-none">
                {grouped.map((g) => (
                  <div key={g.category}>
                    <div className="text-[11px] font-semibold px-4 pt-2 pb-1" style={{ color: 'var(--text-2)' }}>
                      {g.category}
                    </div>
                    {g.items.map(({ r, i }) => (
                      <button key={r.key} className="spot-row" data-sel={i === sel} onPointerEnter={() => setSel(i)} onClick={() => r.run()}>
                        <span className="w-[26px] flex-none grid place-items-center">{r.icon}</span>
                        <span className="truncate">{r.title}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <div key={current?.key} className="flex-1 min-w-0 p-5 flex flex-col items-center justify-center text-center gap-2 anim-fade">
                {current?.preview ?? (
                  <>
                    <div className="scale-[1.6] mb-3">{current?.icon}</div>
                    <div className="text-[16px] font-semibold">{current?.title}</div>
                    <div className="text-[12px] muted break-all">{current?.subtitle}</div>
                  </>
                )}
              </div>
            </div>
          )}
          {siri && hasMessages && (
            <div
              className="spot-resize"
              onPointerDown={(e) => {
                e.stopPropagation();
                const s0 = { w: Math.min(width, deskSize().w - 40), h: size.h };
                track(e, (dx, dy) => setSize({ w: Math.max(460, Math.min(deskSize().w - 60, s0.w + dx * 2)), h: Math.max(180, Math.min(deskSize().h * 0.72, s0.h + dy)) }));
              }}
            />
          )}
        </div>
        {!q && !siri && !browsing && (
          <div className="spot-modes">
            {MODES.map((m, i) => (
              <button key={m.id} className="lg lg-panel" title={m.label} aria-label={m.label} style={{ animationDelay: `${40 + i * 28}ms` }} onClick={() => setMode(m.id)}>
                {m.icon}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AppPreview({ id }: { id: string }) {
  const def = allApps().find((a) => a.id === id);
  return (
    <>
      <AppIcon id={id} size={96} />
      <div className="text-[17px] font-semibold mt-1">{def?.name}</div>
      <div className="text-[12px] muted">{def?.category} · Application</div>
      {def?.store?.subtitle && <div className="text-[12px] muted max-w-[260px]">{def.store.subtitle}</div>}
    </>
  );
}

function FilePreview({ id }: { id: string }) {
  const n = useFs((s) => s.nodes[id]);
  const nodes = useFs((s) => s.nodes);
  if (!n) return null;
  return (
    <>
      <FileIcon node={n} size={110} />
      <div className="text-[15px] font-semibold mt-1 break-all">{n.name}</div>
      <div className="text-[11.5px] muted">{pathString(nodes, n.id)}</div>
      <div className="text-[11.5px] muted">Modified {new Date(n.modifiedAt).toLocaleString()}</div>
    </>
  );
}
