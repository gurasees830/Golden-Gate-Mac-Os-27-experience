import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { AlignLeft, Briefcase, Check, Copy, List, ListChecks, RefreshCw, Smile, SpellCheck, TextQuote, Undo2, X } from 'lucide-react';
import { useAi } from '../lib/ai';
import { changes, countChanges, TOOLS, write, type Tool, type Written } from '../lib/writing';
import { copyText } from '../lib/download';
import { plural } from '../lib/format';
import { deskSize } from '../lib/screen';
import { useDismiss } from '../lib/presence';
import type { MenuItem } from '../types';
import { SiriGlyph } from '../apps/siri/Conversation';
import { openSettings } from './actions';

/**
 * Writing Tools: proofread, change the tone or shorten the selected text in any app, look at the
 * result, then put it in place of the original. Undo brings the original back.
 */
interface Job {
  id: number;
  tool: Tool;
  text: string;
  /** Where the selection is, in desktop coordinates. */
  at: { x: number; y: number; w: number; h: number };
  /** Puts new text in place of the selection; missing when the text can't be edited. */
  replace?: (text: string) => void;
}
export const useWriting = create<{ job: Job | null }>(() => ({ job: null }));
let jobs = 0;
export const openWritingTools = (job: Omit<Job, 'id'>) => useWriting.setState({ job: { ...job, id: ++jobs } });

const ICONS: Record<Tool, React.ReactNode> = {
  proofread: <SpellCheck size={15} />,
  rewrite: <RefreshCw size={14} />,
  friendly: <Smile size={15} />,
  professional: <Briefcase size={14} />,
  concise: <AlignLeft size={15} />,
  summary: <TextQuote size={15} />,
  points: <ListChecks size={15} />,
  list: <List size={15} />,
};

export function WritingTools() {
  const job = useWriting((s) => s.job);
  return job ? <Panel key={job.id} job={job} /> : null;
}

function Panel({ job }: { job: Job }) {
  const [tool, setTool] = useState(job.tool);
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<Written | 'working' | 'none'>('working');
  const [original, setOriginal] = useState(false);
  const model = useAi((s) => s.model);
  const box = useRef<HTMLDivElement>(null);
  const close = () => useWriting.setState({ job: null });
  useDismiss(true, '.wt', close);

  useEffect(() => {
    const stop = new AbortController();
    setResult('working');
    setDraft('');
    setOriginal(false);
    const least = new Promise((ok) => setTimeout(ok, 420)); // long enough to see that something happened
    Promise.all([write(tool, job.text, (t) => !stop.signal.aborted && setDraft(t), stop.signal), least])
      .then(([r]) => !stop.signal.aborted && setResult(r ?? 'none'))
      .catch(() => !stop.signal.aborted && setResult('none'));
    return () => stop.abort();
  }, [tool, job.text]);

  // below the selection, or above it when there is more room there
  useLayoutEffect(() => {
    const el = box.current!;
    const d = deskSize();
    const h = el.offsetHeight;
    const below = job.at.y + job.at.h + 10;
    const y = below + h < d.h - 14 ? below : Math.max(36, job.at.y - h - 10);
    el.style.left = `${Math.max(12, Math.min(d.w - el.offsetWidth - 12, job.at.x + job.at.w / 2 - el.offsetWidth / 2))}px`;
    el.style.top = `${Math.min(y, d.h - h - 14)}px`;
  }, [job, result, draft, original]);

  const done = typeof result === 'object' ? result : null;
  const same = done?.text === job.text;
  const edits = tool === 'proofread' || tool === 'concise' || tool === 'professional' || tool === 'friendly';
  const pieces = useMemo(() => (done && edits ? changes(job.text, done.text) : null), [done, edits, job.text]);
  const count = pieces ? countChanges(pieces) : 0;
  const info = TOOLS.find((t) => t.id === tool)!;
  const use = () => {
    if (!done || !job.replace) return;
    close();
    job.replace(done.text);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !done || same || !job.replace) return;
      e.preventDefault();
      e.stopPropagation();
      use();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  return (
    <div ref={box} className="wt lg lg-panel" role="dialog" aria-label="Writing Tools">
      <div className="flex items-center gap-2 mb-2">
        <SiriGlyph size={18} />
        <div className="font-semibold text-[13.5px]">{result === 'working' ? 'Writing Tools' : done ? info.done : info.name}</div>
        <div className="text-[11.5px] muted ml-1" role="status">
          {result === 'working' ? 'Working…' : done && (edits ? (same ? 'No changes needed' : plural(count, 'change')) : '')}
        </div>
        <button className="ml-auto w-[22px] h-[22px] rounded-full border-0 grid place-items-center" style={{ background: 'var(--hover)' }} aria-label="Close" onClick={close}><X size={12} strokeWidth={2.6} /></button>
      </div>
      <div className="wt-text scroll" data-working={result === 'working'}>
        {result === 'working' && (draft || job.text)}
        {result === 'none' && (
          <span className="muted">
            Rewriting needs the language model that comes with your browser. {model === 'unavailable' ? 'This browser doesn’t have one yet. Recent versions of Chrome do, on computers with enough memory.' : 'It isn’t on this computer yet.'}{' '}
            {model !== 'unavailable' && <button className="border-0 bg-transparent p-0 font-medium" style={{ color: 'var(--accent)' }} onClick={() => { close(); openSettings('siri'); }}>Set it up in Settings…</button>}
          </span>
        )}
        {done && original && job.text}
        {done && !original && (pieces ? pieces.map((p, i) => (p.kind === 'gone' ? null : p.kind === 'new' && p.text.trim() ? <ins key={i}>{p.text}</ins> : p.text)) : done.text)}
      </div>
      <div className="flex flex-wrap gap-[6px] mt-3">
        {TOOLS.map((t) => (
          <button key={t.id} className="vi-chip" aria-pressed={t.id === tool} onClick={() => setTool(t.id)}>{ICONS[t.id]} {t.name}</button>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-3">
        <div className="text-[11px] muted flex-1 leading-tight">{done && (done.by === 'browser' ? 'By your browser’s own model, on this computer.' : 'By simple rules, without AI.')}</div>
        {done && !same && edits && <button className="btn pill" onClick={() => setOriginal(!original)}><Undo2 size={13} /> {original ? 'Show Result' : 'Show Original'}</button>}
        {done && <button className="btn pill" onClick={() => void copyText(done.text)}><Copy size={13} /> Copy</button>}
        {done && job.replace && <button className="btn pill primary" disabled={same} onClick={use}><Check size={13} strokeWidth={2.8} /> Replace</button>}
      </div>
    </div>
  );
}

/** Menu items for the tools, for the right-click and Edit menus. */
export function writingMenu(start: (tool: Tool) => void, disabled = false): MenuItem {
  const item = (id: Tool, label: string): MenuItem => ({ label, icon: ICONS[id], action: () => start(id) });
  return {
    label: 'Writing Tools',
    disabled,
    submenu: [item('proofread', 'Proofread'), item('rewrite', 'Rewrite'), { separator: true }, item('friendly', 'Make Friendly'), item('professional', 'Make Professional'), item('concise', 'Make Concise'), { separator: true }, item('summary', 'Summarize'), item('points', 'Create Key Points'), item('list', 'Make List')],
  };
}
