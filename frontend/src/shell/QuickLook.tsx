import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { useFs, readText, fileUrl } from '../stores/fs';
import { useSystem } from '../stores/system';
import { useSettings } from '../stores/settings';
import { FileIcon } from '../icons/FileIcon';
import { deskSize, rectToDesk } from '../lib/screen';
import { springToCss, springs } from '../lib/spring';
import { formatBytes, isTextMime, kindOf } from '../lib/format';
import { openFile, openSiri } from './actions';
import { SiriGlyph } from '../apps/siri/Conversation';
import type { FsNode } from '../types';

const open_ = springToCss(springs.window);

/** The file's icon on screen, which the panel grows out of and shrinks back into. */
function iconRect(id: string) {
  const host = [...document.querySelectorAll<HTMLElement>(`[data-item-id="${id}"],[data-node="${id}"]`)].find((e) => e.offsetParent);
  const icon = host?.querySelector('svg,img') ?? host;
  return icon ? rectToDesk(icon.getBoundingClientRect()) : null;
}

export function QuickLook() {
  const id = useSystem((s) => s.quickLook);
  const live = useFs((s) => (id ? s.nodes[id] : undefined));
  const [node, setNode] = useState<FsNode | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const set = useSystem((s) => s.set);
  const wasOpen = useRef(false);

  // The last file stays while the panel shrinks away.
  useLayoutEffect(() => {
    if (live) {
      setNode(live);
      return;
    }
    if (!node) return;
    const p = panel.current;
    wasOpen.current = false;
    if (!p || useSettings.getState().accessibility.reduceMotion) return setNode(null);
    const a = p.animate([{ transform: 'none', opacity: 1 }, { transform: towards(p, node.id), opacity: 0 }], { duration: 210, easing: 'cubic-bezier(.4,0,.7,.4)', fill: 'forwards' });
    a.onfinish = () => {
      setNode(null);
      setRatio(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  useLayoutEffect(() => {
    const p = panel.current;
    if (!node || !live || !p || wasOpen.current) return;
    wasOpen.current = true;
    if (useSettings.getState().accessibility.reduceMotion) return;
    p.getAnimations().forEach((a) => a.cancel());
    p.animate([{ transform: towards(p, node.id), opacity: 0.2 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], { duration: open_.ms, easing: open_.easing });
  }, [node, live]);

  useEffect(() => {
    if (!live) return; // keep showing the file while the panel shrinks away
    setText(null);
    setUrl(null);
    if (live.kind !== 'file') return;
    let alive = true;
    if (isTextMime(live.mime)) void readText(live.id).then((t) => alive && setText(t.slice(0, 40000)));
    else void fileUrl(live.id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [live]);

  useEffect(() => {
    if (!id) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.key === ' ' && !(e.target as HTMLElement).closest('input,textarea'))) {
        e.preventDefault();
        e.stopPropagation();
        set({ quickLook: null });
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [id, set]);

  if (!node) return null;
  const isImage = !!url && node.mime.startsWith('image/');
  // pictures and films decide the panel's shape, as in macOS
  const d = deskSize();
  const box = { w: Math.min(780, d.w * 0.82), h: Math.min(580, d.h * 0.76) };
  if (ratio && isImage) {
    const maxH = d.h * 0.78 - 44;
    const w = Math.min(d.w * 0.8, maxH * ratio);
    box.w = Math.max(340, w);
    box.h = w / ratio + 44;
  }
  return (
    <div className="ql" style={{ pointerEvents: live ? 'auto' : 'none' }} onPointerDown={() => set({ quickLook: null })}>
      <div ref={panel} className="ql-panel lg lg-panel" role="dialog" aria-label={`Quick Look: ${node.name}`} style={{ width: box.w, height: box.h }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="h-[44px] flex-none flex items-center px-3 gap-1">
          <button className="tb-btn" onClick={() => set({ quickLook: null })} aria-label="Close Quick Look"><X size={15} /></button>
          <div className="flex-1 text-center font-semibold truncate text-[13px]">{node.name}</div>
          {text != null && useSettings.getState().siri.enabled && (
            <button className="tb-btn" title="Ask Siri about this file" aria-label="Ask Siri about this file" onClick={() => { set({ quickLook: null }); openSiri({ kind: 'file', name: node.name, text: '', fileId: node.id }); }}><SiriGlyph size={16} /></button>
          )}
          <button className="btn" onClick={() => { set({ quickLook: null }); openFile(node.id); }}><Maximize2 size={12} /> Open</button>
        </div>
        <div className="flex-1 min-h-0 grid place-items-center overflow-hidden" style={{ background: isImage ? 'transparent' : 'var(--bg)' }}>
          {node.kind === 'folder' ? (
            <div className="flex flex-col items-center gap-2"><FileIcon node={node} size={128} /><div className="muted">Folder</div></div>
          ) : text != null ? (
            <pre className="w-full h-full overflow-auto m-0 p-5 text-[12.5px] selectable whitespace-pre-wrap scroll" style={{ fontFamily: node.mime === 'text/plain' ? 'var(--font)' : 'var(--mono)' }}>{text}</pre>
          ) : isImage ? (
            <img src={url!} alt={node.name} className="w-full h-full object-contain" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || null)} />
          ) : url && node.mime.startsWith('audio/') ? (
            <audio src={url} controls />
          ) : url && node.mime.startsWith('video/') ? (
            <video src={url} controls className="max-w-full max-h-full" />
          ) : (
            <div className="flex flex-col items-center gap-2">
              <FileIcon node={node} size={128} />
              <div className="font-semibold">{node.name}</div>
              <div className="muted">{kindOf(node.mime, node.name)} · {formatBytes(node.size)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function towards(panel: HTMLElement, id: string) {
  const to = iconRect(id);
  if (!to) return 'scale(.86)';
  const w = panel.offsetWidth;
  const h = panel.offsetHeight;
  const cx = panel.offsetLeft + w / 2;
  const cy = panel.offsetTop + h / 2;
  return `translate(${to.x + to.w / 2 - cx}px, ${to.y + to.h / 2 - cy}px) scale(${Math.max(0.04, to.w / w)}, ${Math.max(0.04, to.h / h)})`;
}
