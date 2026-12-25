import { useEffect, useRef, useState } from 'react';
import { ArrowUp, BookOpen, Check, FileText, Mic, NotebookPen, Paperclip, Square, X } from 'lucide-react';
import { useSiri, type SiriAttachment, type SiriCard, type SiriMessage, type SiriSource } from '../../stores/siri';
import { useClockData } from '../../stores/clockData';
import { useReminders } from '../../stores/data';
import { useSettings } from '../../stores/settings';
import { useFs } from '../../stores/fs';
import { showDialog, useSystem } from '../../stores/system';
import { useClock } from '../../lib/clock';
import { showTemp, wxEmoji, WX_LABEL } from '../../lib/weather';
import { FileIcon } from '../../icons/FileIcon';
import { openApp, openFile } from '../../shell/actions';
import { askSiri, type Reply } from '../../lib/siri/engine';
import { ProgressRing } from '../../components/ui';

export function SiriGlyph({ size = 18, live = false }: { size?: number; live?: boolean }) {
  return (
    <span className="siri-glyph" data-live={live} style={{ width: size, height: size }} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

const SOURCE: Record<SiriSource, string> = {
  mac: '', none: '',
  wikipedia: 'From Wikipedia',
  dictionary: 'From dictionaryapi.dev',
  'open-meteo': 'Weather from Open‑Meteo',
  'browser-ai': 'Generated on this computer by your browser’s AI model. Check important facts.',
  summary: 'Key sentences picked on this computer',
};

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function TimerCard({ id }: { id: string }) {
  useClock(250);
  const t = useClockData((s) => s.timers.find((x) => x.id === id));
  const set = useClockData((s) => s.set);
  if (!t) return <div className="siri-card muted">Timer cancelled</div>;
  const left = t.endsAt ? t.endsAt - Date.now() : 0;
  return (
    <div className="siri-card flex items-center gap-3">
      <ProgressRing value={Math.max(0, Math.min(1, left / t.duration))} size={42} stroke={4} />
      <div className="flex-1">
        <div className="text-[24px] font-light tabular-nums leading-none">{t.done ? 'Done' : fmt(left)}</div>
        <div className="text-[11.5px] muted mt-1">{t.label || 'Timer'}</div>
      </div>
      {!t.done && (
        <button className="btn pill" onClick={() => set({ timers: useClockData.getState().timers.filter((x) => x.id !== id) })}>
          Cancel
        </button>
      )}
    </div>
  );
}

function Card({ card }: { card: SiriCard }) {
  const nodes = useFs((s) => s.nodes);
  const unit = useSettings((s) => s.region.tempUnit);
  const reminder = useReminders((s) => (card.kind === 'reminder' ? s.items.find((r) => r.id === card.id) : undefined));
  const close = () => useSystem.getState().set({ spotlight: false });
  switch (card.kind) {
    case 'timer':
      return <TimerCard id={card.id} />;
    case 'big':
      return (
        <div className="siri-card">
          <div className="text-[26px] font-semibold tracking-tight leading-tight selectable">{card.value}</div>
          {card.caption && <div className="text-[12px] muted mt-1">{card.caption}</div>}
        </div>
      );
    case 'reminder':
      return (
        <div className="siri-card flex items-center gap-3">
          <button
            aria-label="Complete"
            className="w-[20px] h-[20px] rounded-full border-0 p-0 grid place-items-center flex-none"
            style={reminder?.completed ? { background: 'var(--accent)', color: '#fff' } : { background: 'transparent', boxShadow: 'inset 0 0 0 1.5px var(--text-3)' }}
            onClick={() => reminder && useReminders.getState().upsert({ ...reminder, completed: !reminder.completed, completedAt: Date.now() })}
          >
            {reminder?.completed && <Check size={12} strokeWidth={3.4} />}
          </button>
          <div className="min-w-0">
            <div className="font-semibold truncate">{card.title}</div>
            {card.due && <div className="text-[12px] muted">{new Date(card.due).toLocaleString(undefined, card.hasTime ? { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { weekday: 'long', month: 'long', day: 'numeric' })}</div>}
          </div>
        </div>
      );
    case 'event':
      return (
        <button className="siri-card siri-tap flex gap-3" onClick={() => { close(); openApp('calendar', { date: card.start, eventId: card.id }); }}>
          <span className="w-[4px] rounded-full self-stretch" style={{ background: '#007aff' }} />
          <span className="min-w-0 text-left">
            <span className="block font-semibold truncate">{card.title}</span>
            <span className="block text-[12px] muted">{new Date(card.start).toLocaleString(undefined, card.allDay ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
          </span>
        </button>
      );
    case 'agenda':
      return (
        <div className="siri-card !p-1">
          {card.items.map((e) => (
            <button key={e.id} className="siri-row" onClick={() => { close(); openApp('calendar', { date: e.start, eventId: e.id }); }}>
              <span className="w-[4px] h-[26px] rounded-full" style={{ background: '#007aff' }} />
              <span className="truncate flex-1 text-left">{e.title}</span>
              <span className="muted text-[12px]">{e.allDay ? 'All day' : new Date(e.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
            </button>
          ))}
        </div>
      );
    case 'files':
      return (
        <div className="siri-card !p-1">
          {card.ids.map((id) => nodes[id]).filter(Boolean).map((n) => (
            <button key={n.id} className="siri-row" onClick={() => { close(); openFile(n.id); }}>
              <FileIcon node={n} size={26} />
              <span className="truncate flex-1 text-left">{n.name}</span>
            </button>
          ))}
        </div>
      );
    case 'note':
    case 'notes':
      return (
        <div className="siri-card !p-1">
          {(card.kind === 'note' ? [{ id: card.id, title: card.title }] : card.items).map((n) => (
            <button key={n.id} className="siri-row" onClick={() => { close(); openApp('notes', { noteId: n.id }); }}>
              <NotebookPen size={18} className="text-[#e5a800]" />
              <span className="truncate flex-1 text-left">{n.title}</span>
            </button>
          ))}
        </div>
      );
    case 'weather':
      return (
        <div className="siri-card siri-weather" data-day={card.isDay}>
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold">{card.place}</div>
              <div className="text-[40px] font-light leading-none mt-1">{showTemp(card.temp, unit)}</div>
            </div>
            <div className="text-right">
              <div className="text-[34px] leading-none">{wxEmoji(card.code, card.isDay)}</div>
              <div className="text-[12.5px] mt-2 opacity-90">{WX_LABEL[card.code] ?? 'Cloudy'}</div>
            </div>
          </div>
          <div className="flex justify-between mt-3 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,.22)' }}>
            {card.days.map((d, i) => (
              <div key={d.date} className="text-center text-[11.5px]">
                <div className="opacity-80">{i === 0 ? 'Today' : new Date(`${d.date}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })}</div>
                <div className="text-[17px] my-1">{wxEmoji(d.code)}</div>
                <div className="font-semibold">{showTemp(d.max, unit)}</div>
                <div className="opacity-70">{showTemp(d.min, unit)}</div>
              </div>
            ))}
          </div>
        </div>
      );
    case 'wiki':
      return (
        <button className="siri-card siri-tap flex items-center gap-3" onClick={() => { close(); openApp('safari', { url: card.url }); }}>
          {card.image ? <img src={card.image} alt="" className="w-[46px] h-[46px] rounded-[10px] object-cover" /> : <BookOpen size={26} className="muted" />}
          <span className="min-w-0 text-left">
            <span className="block font-semibold truncate">{card.title}</span>
            <span className="block text-[12px] muted">Read the article on Wikipedia</span>
          </span>
        </button>
      );
  }
}

function Message({ m, last, onAsk }: { m: SiriMessage; last: boolean; onAsk: (t: string) => void }) {
  if (m.role === 'user')
    return (
      <div className="flex flex-col items-end gap-1 siri-in">
        {m.attachment && (
          <span className="siri-attach">
            <FileText size={13} /> <span className="truncate">{m.attachment.name}</span>
          </span>
        )}
        <div className="siri-me selectable">{m.text}</div>
      </div>
    );
  return (
    <div className="siri-in">
      <div className="siri-say selectable">{m.text}</div>
      {m.card && <Card card={m.card} />}
      {m.source && SOURCE[m.source] && <div className="siri-source">{SOURCE[m.source]}</div>}
      {last && !!m.chips?.length && (
        <div className="flex flex-wrap gap-[6px] mt-[10px]">
          {m.chips.map((c) => (
            <button key={c} className="siri-chip" onClick={() => onAsk(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Conversation({ chatId, onAsk, className = '' }: { chatId: string | null; onAsk: (t: string) => void; className?: string }) {
  const chat = useSiri((s) => s.chats.find((c) => c.id === chatId));
  const thinking = useSiri((s) => s.thinking === chatId && !!chatId);
  const box = useRef<HTMLDivElement>(null);
  const len = chat?.messages.length ?? 0;
  const lastText = chat?.messages[len - 1]?.text.length ?? 0;
  const lastIsSiri = chat?.messages[len - 1]?.role === 'siri';
  useEffect(() => {
    const el = box.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: lastText < 40 ? 'smooth' : 'auto' });
  }, [len, lastText, thinking]);
  return (
    <div ref={box} className={`scroll flex flex-col gap-4 ${className}`} aria-live="polite">
      {chat?.messages.map((m, i) => (
        <Message key={m.id} m={m} last={i === len - 1} onAsk={onAsk} />
      ))}
      {thinking && !lastIsSiri && (
        <div className="siri-in flex items-center gap-2 muted">
          <SiriGlyph size={20} live /> <span className="siri-shimmer">Thinking</span>
        </div>
      )}
    </div>
  );
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
const RecognitionCtor = (typeof window !== 'undefined' ? ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) : undefined) as (new () => Recognition) | undefined;

/** Speak instead of typing. Asks first, because the browser may send the audio to its own service. */
export function MicButton({ onText, onDone }: { onText: (t: string) => void; onDone: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const rec = useRef<Recognition | null>(null);
  useEffect(() => () => rec.current?.stop(), []);
  if (!RecognitionCtor) return null;
  const start = async () => {
    if (on) return rec.current?.stop();
    if (localStorage.getItem('gg.voice') !== '1') {
      const r = await showDialog({
        title: 'Use your voice with Siri?',
        message: 'Your browser turns speech into text. In Chrome and Edge the recording is sent to the browser maker’s speech service to do that. Golden Gate doesn’t keep it.',
        icon: 'siri',
        buttons: [{ label: 'Not Now', value: 'cancel' }, { label: 'Continue', value: 'ok', primary: true }],
      });
      if (r.value !== 'ok') return;
      localStorage.setItem('gg.voice', '1');
    }
    const r = new RecognitionCtor();
    rec.current = r;
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    let said = '';
    r.onresult = (e) => {
      said = Array.from(e.results).map((x) => x[0].transcript).join('');
      onText(said);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed') useSystem.getState().showToast('Microphone access is off for this site in your browser.');
      else if (e.error === 'network') useSystem.getState().showToast('Speech recognition isn’t reachable right now.');
    };
    r.onend = () => {
      setOn(false);
      useSiri.setState({ listening: false });
      if (said.trim()) onDone(said.trim());
    };
    try {
      r.start();
      setOn(true);
      useSiri.setState({ listening: true });
    } catch {
      setOn(false);
    }
  };
  return (
    <button className="siri-round" data-on={on} aria-label={on ? 'Stop listening' : 'Speak'} onClick={() => void start()}>
      {on ? <Square size={12} fill="currentColor" /> : <Mic size={16} />}
    </button>
  );
}

export function Composer({ chatId, attachment, setAttachment, ensureChat, onReply, autoFocus = true }: { chatId: string | null; attachment: SiriAttachment | null; setAttachment: (a: SiriAttachment | null) => void; ensureChat: () => string; onReply?: (r: Reply) => void; autoFocus?: boolean }) {
  const [v, setV] = useState('');
  const busy = useSiri((s) => !!s.thinking);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [chatId, autoFocus]);
  const send = (text = v) => {
    const q = text.trim() || (attachment ? 'Summarise this' : '');
    if (!q || busy) return;
    setV('');
    void askSiri(ensureChat(), q, attachment ?? undefined).then(onReply);
    setAttachment(null);
  };
  return (
    <div className="siri-composer">
      {attachment && (
        <span className="siri-attach">
          <Paperclip size={12} /> <span className="truncate">{attachment.name}</span>
          <button aria-label="Remove attachment" onClick={() => setAttachment(null)}>
            <X size={11} strokeWidth={3} />
          </button>
        </span>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          rows={1}
          aria-label="Message Siri"
          placeholder="Ask Siri"
          value={v}
          onChange={(e) => {
            setV(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
              e.currentTarget.style.height = 'auto';
            }
          }}
        />
        {!v && <MicButton onText={setV} onDone={(t) => send(t)} />}
        {(v || attachment) && (
          <button className="siri-round siri-send" aria-label="Send" disabled={busy} onClick={() => send()}>
            <ArrowUp size={16} strokeWidth={2.6} />
          </button>
        )}
      </div>
    </div>
  );
}
