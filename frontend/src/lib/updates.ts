import { create } from 'zustand';
import { isFramed } from './env';
import { useSystem } from '../stores/system';
import { notify } from '../stores/notifications';

/**
 * Software Update, for real. Every deployment publishes version.json with the commit it was built
 * from; this compares it with the build that is running and installs the new one on request.
 */
declare const __BUILD__: { version: string; commit: string; modified: boolean; builtAt: string } | undefined;
export const BUILD = typeof __BUILD__ !== 'undefined' && __BUILD__ ? __BUILD__ : { version: 'dev', commit: 'dev', modified: false, builtAt: new Date().toISOString() };

export interface ReleaseNote {
  title: string;
  text: string;
}
export interface Release {
  version: string;
  commit: string;
  builtAt: string;
  notes: ReleaseNote[];
}

export const useUpdates = create<{ state: 'idle' | 'checking' | 'current' | 'available' | 'installing' | 'offline'; latest: Release | null; checkedAt: number | null; offlineReady: boolean }>(() => ({
  state: 'idle',
  latest: null,
  checkedAt: null,
  offlineReady: false,
}));

export async function checkForUpdate(): Promise<Release | null> {
  useUpdates.setState({ state: 'checking' });
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const latest = (await r.json()) as Release;
    const newer = BUILD.commit !== 'dev' && latest.builtAt > BUILD.builtAt && latest.commit + latest.builtAt !== BUILD.commit + BUILD.builtAt;
    useUpdates.setState({ state: newer ? 'available' : 'current', latest, checkedAt: Date.now() });
    if (newer) void navigator.serviceWorker?.getRegistration().then((reg) => reg?.update());
    return newer ? latest : null;
  } catch {
    useUpdates.setState({ state: 'offline', checkedAt: Date.now() });
    return null;
  }
}

/** Switch to the new version: activate its service worker, then start the desktop again from it. */
export async function installUpdate() {
  useUpdates.setState({ state: 'installing' });
  sessionStorage.setItem('gg.updating', '1');
  const reload = () => location.reload();
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return reload();
    navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
    await reg.update();
    const go = (w: ServiceWorker) => w.postMessage('install-update');
    if (reg.waiting) go(reg.waiting);
    else if (reg.installing) {
      const w = reg.installing;
      w.addEventListener('statechange', () => w.state === 'installed' && go(w));
    } else return reload();
    setTimeout(reload, 20000); // never leave the desktop stuck
  } catch {
    reload();
  }
}

/** True once, right after an update restarted the desktop. */
function justUpdated(): boolean {
  const v = sessionStorage.getItem('gg.updating') === '1';
  sessionStorage.removeItem('gg.updating');
  return v;
}

/** A new version has been downloaded. Before anyone has logged in it takes over at once; otherwise it waits to be asked. */
function updateReady(w: ServiceWorker) {
  const power = useSystem.getState().power;
  if (power === 'booting' || power === 'login' || power === 'onboarding') {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    sessionStorage.setItem('gg.updating', '1');
    w.postMessage('install-update');
  } else notify({ appId: 'settings', title: 'Software Update', body: 'A new version of Golden Gate is ready to install.', open: { appId: 'settings', args: { pane: 'softwareupdate' } } });
}

export function registerOffline() {
  if (!import.meta.env.PROD || isFramed || !('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      const replacing = () => !!navigator.serviceWorker.controller; // the very first install isn't an update
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        const first = !replacing();
        w?.addEventListener('statechange', () => w.state === 'installed' && !first && useUpdates.getState().state !== 'installing' && updateReady(w));
      });
      if (reg.waiting && replacing()) updateReady(reg.waiting);
      await navigator.serviceWorker.ready;
      useUpdates.setState({ offlineReady: true });
    } catch {
      /* the site still works, just not offline */
    }
  });
}

/** Tell people about an update once they are back at the desktop. */
export function announceUpdate() {
  if (justUpdated()) notify({ appId: 'settings', title: 'Golden Gate Was Updated', body: 'Click to see what’s new in this version.', open: { appId: 'settings', args: { pane: 'softwareupdate' } } });
}

/** The browser's "install this app" offer, kept until the person asks for it. */
interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export const useInstall = create<{ offer: InstallEvent | null; installed: boolean }>(() => ({
  offer: null,
  installed: typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)').matches,
}));
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    useInstall.setState({ offer: e as InstallEvent });
  });
  window.addEventListener('appinstalled', () => useInstall.setState({ offer: null, installed: true }));
}
export async function installApp(): Promise<boolean> {
  const { offer } = useInstall.getState();
  if (!offer) return false;
  await offer.prompt();
  const { outcome } = await offer.userChoice;
  useInstall.setState({ offer: null });
  return outcome === 'accepted';
}
