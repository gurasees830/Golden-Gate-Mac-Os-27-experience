import { useEffect, useRef, useState } from 'react';
import { useWindows } from '../stores/windows';
import { create } from 'zustand';
import { useSettings, resolvedTheme } from '../stores/settings';
import { fileUrl, useFs } from '../stores/fs';
import { useClock } from '../lib/clock';
import { hasLiveFog, paintFog, wakeFog, type FogPainter } from '../lib/fog';
import { useSystem } from '../stores/system';
import { useBattery } from '../lib/battery';

export interface WallpaperDef {
  id: string;
  name: string;
  file?: string;
  dynamic?: { light: string; dark: string; golden?: string };
  group: 'dynamic' | 'landscape' | 'abstract';
}

export const WALLPAPERS: WallpaperDef[] = [
  { id: 'gg-dynamic', name: 'Golden Gate', dynamic: { light: 'gg-day', dark: 'gg-night', golden: 'gg-golden' }, group: 'dynamic' },
  { id: 'folds-dynamic', name: 'Silk Folds', dynamic: { light: 'folds-light', dark: 'folds-dark' }, group: 'dynamic' },
  { id: 'glass-dynamic', name: 'Bay Glass', dynamic: { light: 'glass-light', dark: 'glass-dark' }, group: 'dynamic' },
  { id: 'gg-golden', name: 'Golden Gate · Golden Hour', file: 'gg-golden', group: 'landscape' },
  { id: 'gg-day', name: 'Golden Gate · Day', file: 'gg-day', group: 'landscape' },
  { id: 'gg-night', name: 'Golden Gate · Night', file: 'gg-night', group: 'landscape' },
  { id: 'folds-light', name: 'Silk Folds · Light', file: 'folds-light', group: 'abstract' },
  { id: 'folds-dark', name: 'Silk Folds · Dark', file: 'folds-dark', group: 'abstract' },
  { id: 'glass-light', name: 'Bay Glass · Dawn', file: 'glass-light', group: 'abstract' },
  { id: 'glass-dark', name: 'Bay Glass · Dusk', file: 'glass-dark', group: 'abstract' },
];

export const WALLPAPER_COLORS = ['#1f4e8c', '#2f6f4f', '#8a2f3c', '#4b3f7a', '#c4612b', '#1c1c1e', '#d8d2c8', '#5b7c8d', '#b28a3a', '#3a3f4a'];

export function thumbUrl(file: string) {
  return `./wallpapers/${file}-thumb.jpg`;
}
export function fullUrl(file: string) {
  return `./wallpapers/${file}.jpg`;
}

export const useWallpaperInfo = create<{ dark: boolean; url: string | null }>(() => ({ dark: true, url: null }));

/** Resolve the current wallpaper to a concrete image URL or colour. */
export function useResolvedWallpaper(): { url: string | null; color: string | null } {
  const id = useSettings((s) => s.wallpaper.id);
  const appearance = useSettings((s) => s.appearance);
  const now = useClock(60000);
  const nodes = useFs((s) => s.nodes);
  const [custom, setCustom] = useState<string | null>(null);

  useEffect(() => {
    if (!id.startsWith('custom:')) return;
    let alive = true;
    void fileUrl(id.slice(7)).then((u) => alive && setCustom(u));
    return () => {
      alive = false;
    };
  }, [id, nodes]);

  if (id.startsWith('color:')) return { url: null, color: id.slice(6) };
  if (id.startsWith('custom:')) return { url: custom, color: custom ? null : '#1c1c1e' };
  const def = WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0];
  if (def.file) return { url: fullUrl(def.file), color: null };
  const d = def.dynamic!;
  let file: string;
  if (appearance === 'auto' && d.golden) {
    const h = now.getHours() + now.getMinutes() / 60;
    file = h >= 6.5 && h < 17 ? d.light : h >= 17 && h < 19.5 ? d.golden : d.dark;
  } else {
    file = resolvedTheme(appearance) === 'dark' ? d.dark : d.light;
  }
  return { url: fullUrl(file), color: null };
}

function measureLuma(url: string): Promise<number> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 4;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, img.width, img.height * 0.05, 0, 0, 64, 4);
        const d = ctx.getImageData(0, 0, 64, 4).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        resolve(sum / (d.length / 4) / 255);
      } catch {
        resolve(0.3);
      }
    };
    img.onerror = () => resolve(0.3);
    img.src = url;
  });
}

function hexLuma(hex: string) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The fog in the bridge wallpaper drifts, as the moving wallpapers do on a Mac: always on the lock
 * screen, and on the desktop until a window opens, when the wind dies down. (Moving pixels under the
 * glass surfaces would make them blur again on every frame.) On battery it settles after a while.
 */
function LiveFog({ file, desktop }: { file: string; desktop: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<FogPainter | null>(null);
  const [ready, setReady] = useState(false);
  const windows = useWindows((s) => s.windows.some((w) => !w.minimized && !w.hidden));
  const away = useSystem((s) => s.power !== 'desktop');
  const battery = useBattery();
  const saving = desktop && battery.supported && !battery.charging;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setSettled(false);
    if (!saving || windows || away) return;
    const t = setTimeout(() => setSettled(true), 20_000);
    return () => clearTimeout(t);
  }, [saving, windows, away]);
  const playing = desktop ? !windows && !away && !settled : true;
  const now = useRef(playing);
  useEffect(() => {
    now.current = playing;
    if (!painter.current) return;
    painter.current.playing = playing;
    wakeFog();
  }, [playing]);
  useEffect(() => {
    let off = false;
    // let the desktop appear first
    const wait = setTimeout(() => {
      void paintFog(canvas.current!, file).then((p) => {
        if (off || !p) return p?.dispose();
        painter.current = p;
        p.playing = now.current;
        p.wind = desktop ? 1 : 1.7;
        setReady(true);
        wakeFog();
      });
    }, 500);
    return () => {
      off = true;
      clearTimeout(wait);
      painter.current?.dispose();
      painter.current = null;
    };
  }, [file, desktop]);
  return <canvas ref={canvas} data-live-fog={ready ? 'on' : 'off'} className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: ready ? 1 : 0, transition: 'opacity 1.4s' }} />;
}

/** Without `blur` this is the plain desktop picture; with it (even 0) blur changes are animated. */
export function Wallpaper({ blur, dim = 0 }: { blur?: number; dim?: number }) {
  const { url, color } = useResolvedWallpaper();
  const fit = useSettings((s) => s.wallpaper.fit);
  const animated = useSettings((s) => s.wallpaper.animated && !s.accessibility.reduceMotion && !s.battery.lowPower);
  const [shown, setShown] = useState<string | null>(url);
  const [prev, setPrev] = useState<string | null>(null);

  useEffect(() => {
    if (url) {
      void measureLuma(url).then((l) => useWallpaperInfo.setState({ dark: l < 0.62, url }));
    } else if (color) {
      useWallpaperInfo.setState({ dark: hexLuma(color) < 0.6, url: null });
    }
    if (url !== shown) {
      // cross-fade between wallpapers once the new one has decoded
      if (!url) {
        setShown(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        setPrev(shown);
        setShown(url);
        setTimeout(() => setPrev(null), 900);
      };
      img.src = url;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, color]);

  const file = shown?.match(/wallpapers\/([\w-]+)\.jpg$/)?.[1] ?? '';
  const live = animated && !blur && fit === 'fill' && hasLiveFog(file) ? file : null;

  const size = fit === 'fill' ? 'cover' : fit === 'fit' ? 'contain' : 'auto';
  const layer = (u: string, extra: React.CSSProperties = {}) => (
    <div
      className="absolute inset-0"
      style={{
        backgroundImage: `url("${u}")`,
        backgroundSize: size,
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        filter: blur === undefined ? undefined : `blur(${blur}px)`,
        transform: blur ? 'scale(1.06)' : undefined,
        transition: blur === undefined ? undefined : 'filter .5s, transform .6s var(--ease-out)',
        ...extra,
      }}
    />
  );
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: color ?? '#111' }} aria-hidden="true">
      {prev && layer(prev)}
      {shown && layer(shown, { animation: prev ? 'gg-fade-in .8s ease-out' : undefined })}
      {live && <LiveFog key={live} file={live} desktop={blur === undefined} />}
      {blur !== undefined && <div className="absolute inset-0 bg-black transition-opacity duration-500" style={{ opacity: dim }} />}
    </div>
  );
}
