import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useFs, DOWNLOADS } from '../stores/fs';
import { useSettings } from '../stores/settings';
import { FileIcon } from '../icons/FileIcon';
import { dockEls, rectToDesk } from '../lib/screen';
import { openApp, openFile } from './actions';

/**
 * The Downloads stack. A few files fan out in an arc from the Dock; more than nine open as a grid.
 * Each item flies out of the folder icon with a slight delay after the one before it.
 */
export function DockStack({ onClose }: { onClose: () => void }) {
  const nodes = useFs((s) => s.nodes);
  const position = useSettings((s) => s.dock.position);
  const base = useSettings((s) => s.dock.size);
  const [open, setOpen] = useState(false);
  const closing = useRef(false);
  const items = useMemo(
    () =>
      Object.values(nodes)
        .filter((n) => n.parentId === DOWNLOADS && !n.trashed)
        .sort((a, b) => b.modifiedAt - a.modifiedAt),
    [nodes],
  );
  const origin = useMemo(() => {
    const el = dockEls.get('downloads');
    if (!el) return { x: 0, y: 0 };
    const r = rectToDesk(el.getBoundingClientRect());
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }, []);

  const leave = (then?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    setOpen(false);
    setTimeout(() => {
      onClose();
      then?.();
    }, 210);
  };
  useEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true));
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.stack-layer')) {
        if (t.closest('[aria-label="Downloads"]')) {
          // the click on the icon would open it again
          window.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
        }
        leave();
      }
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && leave();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showFinder = () => leave(() => openApp('finder', { folderId: DOWNLOADS }, { forceNew: true }));
  const fan = position === 'bottom' && items.length <= 9;

  if (!fan) {
    const w = 460;
    const pos: React.CSSProperties =
      position === 'bottom' ? { left: Math.max(10, Math.min(origin.x - w / 2, window.innerWidth - w - 10)), bottom: base + 34 } : position === 'left' ? { left: base + 34, top: Math.max(40, origin.y - 200) } : { right: base + 34, top: Math.max(40, origin.y - 200) };
    return (
      <div className="stack-layer stack-grid lg lg-panel" data-open={open} style={{ ...pos, width: w, transformOrigin: position === 'bottom' ? `${origin.x - (pos.left as number)}px 100%` : position === 'left' ? '0 50%' : '100% 50%' }}>
        <div className="grid grid-cols-4 gap-2 p-4 max-h-[380px] scroll">
          {items.slice(0, 40).map((n) => (
            <button key={n.id} className="border-0 bg-transparent flex flex-col items-center gap-1 p-2 rounded-[10px] hover:bg-[var(--hover)]" onClick={() => leave(() => openFile(n.id))}>
              <FileIcon node={n} size={56} />
              <span className="text-[11.5px] line-clamp-2 break-all text-center">{n.name}</span>
            </button>
          ))}
          {items.length === 0 && <div className="col-span-4 text-center muted py-6">Downloads is empty.</div>}
        </div>
        <button className="btn ghost w-full mb-2" onClick={showFinder}>Open in Finder</button>
      </div>
    );
  }

  const size = Math.max(44, base * 0.92);
  const step = size + 12;
  const rows = [...items.map((n) => ({ key: n.id, node: n, name: n.name })), { key: 'finder', node: null, name: items.length ? 'Open in Finder' : 'Downloads is empty — Open in Finder' }];
  return (
    <div className="stack-layer absolute z-[8200]" style={{ left: origin.x, top: origin.y }}>
      {rows.map((r, i) => {
        const k = i + 1;
        const x = 0.9 * k * k + 1.5 * k;
        const y = -(k * step + 14);
        return (
          <button
            key={r.key}
            className="stack-fan"
            style={{
              transform: open ? `translate(${x}px, ${y}px) rotate(${k * 1.35}deg)` : 'translate(0,0) scale(.5)',
              opacity: open ? 1 : 0,
              transitionDelay: `${open ? i * 14 : (rows.length - i) * 6}ms`,
              zIndex: rows.length - i,
            }}
            onClick={() => (r.node ? leave(() => openFile(r.node!.id)) : showFinder())}
          >
            <span className="stack-label">{r.name}</span>
            <span className="stack-ico" style={{ width: size, height: size }}>
              {r.node ? <FileIcon node={r.node} size={size} /> : <span className="stack-more"><ArrowUpRight size={size * 0.42} strokeWidth={2.4} /></span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
