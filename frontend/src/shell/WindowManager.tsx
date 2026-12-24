import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useFocusedWindowId, useWindows } from '../stores/windows';
import { Window, tilePreviewBus } from './Window';

type Preview = Parameters<typeof tilePreviewBus.set>[0];

/** The glass outline showing where a dragged window will land. It grows out of the window itself. */
function TilePreview({ rect }: { rect: Preview }) {
  const [shown, setShown] = useState<Preview>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rect) {
      setShown(rect);
      return;
    }
    const t = setTimeout(() => setShown(null), 180);
    return () => clearTimeout(t);
  }, [rect]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !rect?.from || el.dataset.on) return;
    const f = rect.from;
    el.animate([{ left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px`, opacity: 0 }, {}], { duration: 260, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring-snappy') || 'ease-out' });
    el.dataset.on = '1';
  }, [rect, shown]);
  const r = rect ?? shown;
  if (!r) return null;
  return <div ref={ref} className="tile-preview" style={{ left: r.x, top: r.y, width: r.w, height: r.h, opacity: rect ? 1 : 0 }} />;
}

export function WindowManager() {
  const windows = useWindows((s) => s.windows);
  const [preview, setPreview] = useState<Preview>(null);
  useEffect(() => {
    tilePreviewBus.set = setPreview;
    return () => {
      tilePreviewBus.set = () => {};
    };
  }, []);
  const focusedId = useFocusedWindowId();
  return (
    <div className="windows-layer">
      <TilePreview rect={preview} />
      <AnimatePresence>
        {windows.map((w) => (
          <Window key={w.id} win={w} focused={w.id === focusedId} />
        ))}
      </AnimatePresence>
    </div>
  );
}
