import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { ArrowUp, AtSign, CalendarPlus, Copy, FileImage, Globe, Languages, MapPin, Phone, QrCode, Sigma, Sparkles, Text, UserPlus, Volume2, X } from 'lucide-react';
import { useSystem } from '../stores/system';
import { useCalendar, useContacts } from '../stores/data';
import { useSettings } from '../stores/settings';
import { useFs, DESKTOP } from '../stores/fs';
import { readScreen } from '../lib/readScreen';
import { detect, type Found } from '../lib/detect';
import { captureElement } from '../lib/capture';
import { deskSize, rectToDesk, uiScale } from '../lib/screen';
import { copyText } from '../lib/download';
import { parseEvent } from '../lib/nlDate';
import { findCity } from '../lib/weather';
import { uid } from '../lib/persist';
import { speak } from '../lib/siri/engine';
import { SiriGlyph } from '../apps/siri/Conversation';
import { openApp, openSiri } from './actions';

/**
 * Visual Intelligence: draw around anything on the screen, then read it, translate it, add it to
 * Calendar or Contacts, or ask about it. Everything happens on this computer.
 */
export const useVision = create<{ on: boolean }>(() => ({ on: false }));
export function startVision() {
  useSystem.getState().closeOverlays();
  useVision.setState({ on: true });
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Result {
  rect: Rect;
  text: string;
  blocked: boolean;
  found: Found[];
  codes: string[];
  place: { name: string; country: string; lat: number; lon: number } | null;
}
type Detector = new (o?: { formats: string[] }) => { detect: (i: ImageBitmapSource) => Promise<{ rawValue: string }[]> };

const LANGS = ['Hindi', 'Spanish', 'French', 'German', 'Japanese', 'Punjabi', 'Marathi', 'English'];
const screenEl = () => document.querySelector<HTMLElement>('#root > div > div')!;

async function look(rect: Rect): Promise<Result> {
  const s = uiScale();
  const box = { left: rect.x * s, top: rect.y * s, right: (rect.x + rect.w) * s, bottom: (rect.y + rect.h) * s };
  const { text, blocked, pictures } = readScreen(screenEl(), box);
  const codes: string[] = [];
  const BD = (window as unknown as { BarcodeDetector?: Detector }).BarcodeDetector;
  if (BD)
    for (const img of pictures.slice(0, 4)) {
      try {
        for (const c of await new BD({ formats: ['qr_code', 'ean_13', 'code_128'] }).detect(img)) if (!codes.includes(c.rawValue)) codes.push(c.rawValue);
      } catch {
        /* pictures from other sites can't be examined */
      }
    }
  const short = text.replace(/\s+/g, ' ');
  const city = short.length > 2 && short.length < 40 && /^[\p{L}\s,.'-]+$/u.test(short) ? await findCity(short.split(',')[0]) : null;
  return { rect, text, blocked, codes, found: detect(text), place: city };
}

async function saveRegion(r: Rect) {
  const root = screenEl();
  const d = deskSize();
  const layer = document.querySelector<HTMLElement>('[data-vision]');
  if (layer) layer.style.visibility = 'hidden';
  try {
    const shot: HTMLCanvasElement = (await captureElement(root, d.w, d.h)) ?? (await import('html-to-image').then((m) => m.toCanvas(root, { pixelRatio: Math.min(2, devicePixelRatio), filter: (n) => !(n instanceof HTMLElement && n.dataset?.vision !== undefined) })));
    const k = shot.width / d.w;
    const out = document.createElement('canvas');
    out.width = Math.round(r.w * k);
    out.height = Math.round(r.h * k);
    out.getContext('2d')!.drawImage(shot, -r.x * k, -r.y * k);
    const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('empty');
    await useFs.getState().createFile(DESKTOP, `Selection ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':', '.')}.png`, blob, 'image/png');
    useSystem.getState().showToast('Saved to the Desktop.');
  } catch {
    useSystem.getState().showToast('This browser couldn’t make a picture of the selection.');
  } finally {
    if (layer) layer.style.visibility = '';
  }
}

export function VisualIntelligence() {
  const on = useVision((s) => s.on);
  return on ? <Layer /> : null;
}

function Layer() {
  const [rect, setRect] = useState<Rect | null>(null);
  const [hover, setHover] = useState<Rect | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [q, setQ] = useState('');
  const [langs, setLangs] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const siriOn = useSettings((s) => s.siri.enabled);
  const close = () => useVision.setState({ on: false });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  /** Look through the overlay at what lies under the pointer. */
  const under = (x: number, y: number): HTMLElement | null => {
    const l = layer.current!;
    l.style.pointerEvents = 'none';
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    l.style.pointerEvents = '';
    return el?.closest<HTMLElement>('[data-window-id],[data-widget],.menu-panel,.dock') ?? null;
  };

  const finish = (r: Rect) => {
    setRect(r);
    setHover(null);
    const l = layer.current!;
    l.style.pointerEvents = 'none'; // so the words underneath can be found
    void look(r)
      .then(setRes)
      .finally(() => (l.style.pointerEvents = ''));
    l.style.pointerEvents = '';
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || res) return;
    const s = uiScale();
    const x0 = e.clientX / s;
    const y0 = e.clientY / s;
    let last: Rect | null = null;
    const move = (ev: PointerEvent) => {
      const x = ev.clientX / s;
      const y = ev.clientY / s;
      if (!last && Math.hypot(x - x0, y - y0) < 5) return;
      last = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      setHover(null);
      setRect(last);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (last && last.w > 12 && last.h > 8) finish(last);
      else {
        const w = under(ev.clientX, ev.clientY); // a click takes the whole window
        if (w) finish(rectToDesk(w.getBoundingClientRect()));
        else setRect(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  useLayoutEffect(() => {
    const p = panel.current;
    if (!res || !p) return;
    const d = deskSize();
    const { x, y, w, h } = res.rect;
    const pw = p.offsetWidth;
    const ph = p.offsetHeight;
    const right = x + w + 14;
    const px = right + pw < d.w - 8 ? right : x - pw - 14 > 8 ? x - pw - 14 : Math.min(d.w - pw - 12, Math.max(12, x + w / 2 - pw / 2));
    const beside = px === right || px === x - pw - 14;
    const py = beside ? y : y + h + 14 + ph < d.h - 8 ? y + h + 14 : y - ph - 14 > 36 ? y - ph - 14 : d.h - ph - 90;
    setPos({ x: px, y: Math.max(38, Math.min(d.h - ph - 12, py)) });
  }, [res, langs]);

  const act = (fn: () => void) => () => {
    close();
    fn();
  };
  const ask = (question: string) => act(() => openSiri({ kind: 'screen', name: 'Selection', text: res?.text ?? '' }, question || undefined))();
  const rows = useMemo(() => (res ? foundRows(res, act) : []), [res]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = rect ?? hover;

  return (
    <div ref={layer} data-vision className="vi" data-phase={res ? 'result' : rect ? 'drag' : 'select'} onPointerDown={(e) => (res ? close() : down(e))} onPointerMove={(e) => {
      if (rect || res || e.buttons) return;
      const w = under(e.clientX, e.clientY);
      setHover(w ? rectToDesk(w.getBoundingClientRect()) : null);
    }} onContextMenu={(e) => { e.preventDefault(); close(); }}>
      <div className="vi-edge" aria-hidden="true" />
      {!res && <div className="vi-tip lg lg-panel"><SiriGlyph size={18} live /> Drag around something, or click a window <kbd className="kbd">esc</kbd></div>}
      {r && <div className="vi-rect" data-hover={!rect} style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />}
      {res && (
        <div ref={panel} className="vi-panel lg lg-panel" role="dialog" aria-label="Visual Intelligence" style={pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0, visibility: 'hidden' }} onPointerDown={(e) => e.stopPropagation()}>
          {res.text ? (
            <div className="scroll selectable whitespace-pre-wrap text-[12.5px] leading-[1.45] max-h-[132px] pr-1">{res.text}</div>
          ) : (
            <div className="muted text-[12.5px]">{res.blocked ? 'This is a page from another website, which other pages aren’t allowed to read.' : 'No text here. You can still save it as a picture.'}</div>
          )}
          {rows.length > 0 && <div className="flex flex-col gap-[2px] mt-2 pt-2 hairline-t">{rows}</div>}
          <div className="flex flex-wrap gap-[6px] mt-3">
            {res.text && <Chip icon={<Copy size={13} />} label="Copy Text" run={act(() => void copyText(res.text, 'Text copied.'))} />}
            {res.text && siriOn && <Chip icon={<Languages size={13} />} label="Translate" run={() => setLangs(!langs)} on={langs} />}
            {res.text.length > 240 && siriOn && <Chip icon={<Text size={13} />} label="Summarize" run={() => ask('Summarise this')} />}
            {res.text && <Chip icon={<Volume2 size={13} />} label="Read Aloud" run={act(() => speak(res.text.slice(0, 2400)))} />}
            {res.text && <Chip icon={<Globe size={13} />} label="Search" run={act(() => openApp('safari', { url: `golden-gate://search?q=${encodeURIComponent(res.text.replace(/\s+/g, ' ').slice(0, 120))}` }))} />}
            <Chip icon={<FileImage size={13} />} label="Save Picture" run={() => void saveRegion(res.rect).then(close)} />
          </div>
          {langs && <div className="flex flex-wrap gap-[5px] mt-2">{LANGS.map((l) => <button key={l} className="siri-chip" onClick={act(() => openSiri(null, `translate ${res.text.replace(/\s+/g, ' ').slice(0, 600)} to ${l}`))}>{l}</button>)}</div>}
          {siriOn && res.text && (
            <form className="vi-ask" onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()); }}>
              <SiriGlyph size={18} />
              <input autoFocus aria-label="Ask about this" placeholder="Ask about this" value={q} onChange={(e) => setQ(e.target.value)} />
              {q.trim() && <button type="submit" className="siri-send siri-round" style={{ width: 24, height: 24 }} aria-label="Ask"><ArrowUp size={14} strokeWidth={3} /></button>}
            </form>
          )}
          <button className="vi-close" aria-label="Close" onClick={close}><X size={12} strokeWidth={3} /></button>
        </div>
      )}
    </div>
  );
}

function Chip({ icon, label, run, on }: { icon: React.ReactNode; label: string; run: () => void; on?: boolean }) {
  return <button className="vi-chip" aria-pressed={on} onClick={run}>{icon}{label}</button>;
}

function foundRows(res: Result, act: (fn: () => void) => () => void) {
  const row = (key: string, icon: React.ReactNode, value: string, label: string, run: () => void) => (
    <button key={key} className="vi-row" onClick={act(run)}>
      <span className="vi-ico">{icon}</span>
      <span className="truncate flex-1 text-left">{value}</span>
      <span className="text-[var(--accent)] font-medium flex-none">{label}</span>
    </button>
  );
  const addContact = (p: { phone?: string; email?: string }) => {
    // a name usually sits on the line above
    const name = res.text.split('\n').map((l) => l.trim()).find((l) => /^\p{Lu}[\p{L}.'-]+(\s+\p{Lu}[\p{L}.'-]+){1,2}$/u.test(l)) ?? '';
    const [first = '', ...last] = name.split(/\s+/);
    const id = uid('c');
    const email = p.email ?? res.found.find((f) => f.kind === 'email')?.value;
    const phone = p.phone ?? res.found.find((f) => f.kind === 'phone')?.value;
    useContacts.getState().upsert({ id, first: first || (email?.split('@')[0] ?? 'New Contact'), last: last.join(' '), company: '', phones: phone ? [{ label: 'mobile', value: phone }] : [], emails: email ? [{ label: 'home', value: email }] : [], address: '', birthday: '', notes: 'Added with Visual Intelligence', color: '#5b8def', groupIds: [] });
    openApp('contacts', { contactId: id });
  };
  const addEvent = (when: string) => {
    const line = res.text.split('\n').find((l) => l.includes(when)) ?? when;
    const e = parseEvent(line.trim().length < 90 ? line : when, new Date());
    const id = uid('e');
    useCalendar.getState().upsert({ id, title: e.title.replace(/^[\s,:–-]+|[\s,:–-]+$/g, '') || 'New Event', start: e.start.getTime(), end: e.end.getTime(), allDay: e.allDay, calendar: 'home', notes: res.text.slice(0, 500), location: '', alert: null });
    openApp('calendar', { date: e.start.getTime(), eventId: id });
  };
  const out = res.found.map((f) => {
    if (f.kind === 'email') return row(f.value, <AtSign size={14} />, f.value, 'New Message', () => openApp('mail', { compose: true, to: f.value }));
    if (f.kind === 'phone') return row(f.value, <Phone size={14} />, f.value, 'Add to Contacts', () => addContact({ phone: f.value }));
    if (f.kind === 'url') return row(f.value, <Globe size={14} />, f.value, 'Open', () => openApp('safari', { url: /^https?:/i.test(f.value) ? f.value : `https://${f.value}` }));
    if (f.kind === 'date') return row(f.value, <CalendarPlus size={14} />, f.value, 'Add to Calendar', () => addEvent(f.value));
    const { result } = f as Extract<Found, { result: string }>;
    return row(f.value, f.kind === 'math' ? <Sigma size={14} /> : <Sparkles size={14} />, `${f.value} = ${result}`, 'Copy', () => void copyText(result, `Copied ${result}`));
  });
  if (res.found.some((f) => f.kind === 'email') && !res.found.some((f) => f.kind === 'phone')) out.push(row('contact', <UserPlus size={14} />, 'Contact details', 'Add to Contacts', () => addContact({})));
  if (res.place) out.push(row('place', <MapPin size={14} />, res.place.name, 'Show in Maps', () => openApp('maps', { place: res.place! })));
  for (const c of res.codes) out.push(row(c, <QrCode size={14} />, c, /^https?:/.test(c) ? 'Open' : 'Copy', () => (/^https?:/.test(c) ? openApp('safari', { url: c }) : void copyText(c, 'Copied.'))));
  return out;
}
