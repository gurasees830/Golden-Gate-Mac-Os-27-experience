import { useWindows } from '../stores/windows';
import { useSystem, showDialog, confirmDialog } from '../stores/system';
import { useSettings } from '../stores/settings';
import { useFs, trashItems } from '../stores/fs';
import { isInstalled, useApps } from '../stores/apps';
import { appForMime, appName, getApp } from '../lib/appRegistry';
import { playStartup, playUi } from '../lib/sound';
import type { AppId } from '../types';
import { kvStorage } from '../lib/db';
import type { SiriAttachment } from '../stores/siri';
import { setOpenOrigin } from '../lib/screen';

export function openApp(appId: AppId, args?: Record<string, unknown>, opts?: { forceNew?: boolean }) {
  const def = getApp(appId);
  if (!def) return null;
  if (appId === 'launchpad') {
    const sys = useSystem.getState();
    sys.set({ launchpad: !sys.launchpad, spotlight: false });
    return null;
  }
  if (!isInstalled(appId)) {
    useSystem.getState().showToast(`${def.name} isn't installed. Get it from the App Store.`);
    useWindows.getState().open('appstore', { appId });
    return null;
  }
  const sys = useSystem.getState();
  sys.set({ launchpad: false, spotlight: false, mission: null, showDesktop: false });
  const running = useWindows.getState().running.includes(appId) || useWindows.getState().windows.some((w) => w.appId === appId);
  if (!running && useSettings.getState().dock.animateOpening) {
    sys.set({ dockBounce: { ...sys.dockBounce, [appId]: Date.now() } });
  }
  // A running app with only minimized windows: restore the most recent one.
  if (!args && !opts?.forceNew) {
    const wins = useWindows.getState().windows.filter((w) => w.appId === appId);
    if (wins.length) {
      const visible = wins.filter((w) => !w.minimized);
      if (visible.length) useWindows.getState().showApp(appId);
      // prefer a window on this desktop before travelling to another Space
      const here = visible.filter((w) => w.space === useWindows.getState().space);
      const target = (here.length ? here : visible.length ? visible : wins).reduce((a, b) => (a.z > b.z ? a : b));
      useWindows.getState().restore(target.id);
      return target.id;
    }
  }
  return useWindows.getState().open(appId, args, opts);
}

export function openFile(nodeId: string, withApp?: AppId, from?: Element | null) {
  setOpenOrigin(from);
  const fs = useFs.getState();
  const node = fs.nodes[nodeId];
  if (!node) return;
  if (node.kind === 'folder') {
    openApp('finder', { folderId: nodeId }, { forceNew: true });
    return;
  }
  if (node.appId) {
    openApp(node.appId);
    return;
  }
  const app = withApp ?? appForMime(node.mime, node.name);
  useApps.getState().addRecentDoc(nodeId);
  const target = isInstalled(app) ? app : node.mime.startsWith('text/') || app === 'codepad' ? 'textedit' : app === 'tv' ? 'preview' : app;
  if (!isInstalled(target)) {
    useSystem.getState().showToast(`No installed app can open “${node.name}”.`);
    return;
  }
  openApp(target, { fileId: nodeId }, { forceNew: getApp(target)?.window.singleton ? false : true });
}

export function openSettings(pane?: string) {
  openApp('settings', pane ? { pane } : undefined);
}

export function aboutThisMac() {
  openApp('about');
}

export async function moveToTrash(ids: string[]) {
  if (!ids.length) return;
  await useFs.getState().trash(ids);
  playUi('trash');
}

export async function emptyTrash() {
  const items = trashItems(useFs.getState().nodes);
  if (!items.length) return;
  if (useSettings.getState().finder.warnEmptyTrash) {
    const ok = await confirmDialog(
      `Are you sure you want to permanently erase the ${items.length === 1 ? 'item' : `${items.length} items`} in the Trash?`,
      "You can't undo this action.",
      'Empty Trash',
      { icon: 'warning' },
    );
    if (!ok) return;
  }
  await useFs.getState().emptyTrash();
  playUi('trash');
}

// ---------------------------------------------------------------- power
/** Arguments that ask an app to do something once, and must not run again when its window reopens. */
const ONE_TIME = new Set(['_nonce', 'newNote', 'compose', 'to', 'tab', 'reminderId', 'eventId', 'place']);
const lasting = (args?: Record<string, unknown>) => args && Object.fromEntries(Object.entries(args).filter(([k]) => !ONE_TIME.has(k)));

let sessionLive = false; // true between logging in and logging out
export async function saveSession() {
  const reopen = useSettings.getState().reopenWindows;
  const wins = useWindows.getState().windows;
  // which desktop each window was on, by position
  const desks = useWindows.getState().spaces.filter((s) => s.kind === 'desktop').map((s) => s.id);
  const session = reopen ? wins.map((w) => ({ appId: w.appId, bounds: w.fullscreen ? w.prevBounds ?? w.bounds : w.bounds, args: lasting(w.args), desk: Math.max(0, desks.indexOf(w.homeSpace ?? w.space)) })) : [];
  await kvStorage.setItem('session', JSON.stringify(session));
}

/** Remember open windows as they change, so a refresh or a crash brings the desktop back as it was. */
export function installSessionSaving() {
  let timer = 0;
  const save = () => sessionLive && void saveSession();
  const off = useWindows.subscribe((s, p) => {
    if (s.windows === p.windows || !sessionLive) return;
    clearTimeout(timer);
    timer = window.setTimeout(save, 900);
  });
  const hidden = () => document.visibilityState === 'hidden' && save();
  document.addEventListener('visibilitychange', hidden);
  return () => {
    off();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', hidden);
  };
}

export async function restoreSession() {
  const raw = await kvStorage.getItem('session');
  sessionLive = true;
  const loginItems = useSettings.getState().loginItems;
  const opened = new Set<string>();
  if (raw && useSettings.getState().reopenWindows) {
    try {
      const list = JSON.parse(raw) as { appId: AppId; bounds: { x: number; y: number; w: number; h: number }; args?: Record<string, unknown>; desk?: number }[];
      const first = useWindows.getState().space;
      for (const w of list) {
        if (!getApp(w.appId) || !isInstalled(w.appId) || getApp(w.appId)?.hidden) continue;
        const ws = useWindows.getState();
        while (useWindows.getState().spaces.length <= Math.min(w.desk ?? 0, 15)) ws.addSpace();
        const id = ws.open(w.appId, w.args, { forceNew: true, bounds: w.bounds });
        const desk = useWindows.getState().spaces[w.desk ?? 0];
        if (id && desk && desk.id !== useWindows.getState().space) ws.moveToSpace(id, desk.id);
        opened.add(w.appId);
      }
      useWindows.getState().setSpace(first);
    } catch {
      /* ignore corrupt session */
    }
  }
  for (const id of loginItems) if (!opened.has(id) && isInstalled(id)) openApp(id);
  // started from a taskbar shortcut ("Terminal", "Notes"…)
  const wanted = new URLSearchParams(location.search).get('open');
  if (wanted && getApp(wanted) && isInstalled(wanted)) {
    openApp(wanted);
    history.replaceState(history.state, '', location.pathname);
  }
}

/** Fill the screen at login when that's how the person likes it. Must run inside a click or key press. */
export function enterImmersive() {
  if (useSettings.getState().immersive && !document.fullscreenElement && document.fullscreenEnabled) toggleBrowserFullscreen();
}

export function lockScreen() {
  useSystem.getState().closeOverlays();
  useSystem.getState().set({ power: 'locked' });
}

export function sleep() {
  useSystem.getState().closeOverlays();
  useSystem.getState().set({ power: 'sleep' });
}

export function wake() {
  const s = useSettings.getState();
  const needsPass = s.lockScreen.requirePasswordAfterSleep && !!s.user.passcodeHash;
  useSystem.getState().set({ power: needsPass ? 'locked' : 'desktop', screensaver: false });
}

async function quitEverything(): Promise<boolean> {
  await saveSession();
  sessionLive = false; // the windows about to close are the ones to bring back
  const ok = await useWindows.getState().closeAll();
  if (!ok) {
    sessionLive = true;
    useSystem.getState().showToast('An app with unsaved changes cancelled the request.');
    return false;
  }
  return true;
}

export async function restart(reason: 'restart' | 'update' = 'restart') {
  useSystem.getState().closeOverlays();
  if (!(await quitEverything())) return;
  useSystem.getState().set({ power: 'restarting', bootReason: reason });
  setTimeout(() => {
    playStartup();
    useSystem.getState().set({ power: 'booting' });
  }, 1600);
}

export async function shutDown() {
  useSystem.getState().closeOverlays();
  if (!(await quitEverything())) return;
  useSystem.getState().set({ power: 'shuttingdown' });
  setTimeout(() => useSystem.getState().set({ power: 'off' }), 1400);
}

export async function logOut() {
  useSystem.getState().closeOverlays();
  if (!(await quitEverything())) return;
  useSystem.getState().set({ power: 'loggingout' });
  setTimeout(() => useSystem.getState().set({ power: 'login' }), 900);
}

export async function confirmPower(kind: 'restart' | 'shutdown' | 'logout') {
  const name = useSettings.getState().user.fullName;
  const titles = {
    restart: 'Are you sure you want to restart your computer now?',
    shutdown: 'Are you sure you want to shut down your computer now?',
    logout: `Are you sure you want to quit all applications and log out now?`,
  };
  const btn = { restart: 'Restart', shutdown: 'Shut Down', logout: 'Log Out' };
  const r = await showDialog({
    title: titles[kind],
    message: kind === 'logout' ? `${name}'s open windows will close.` : 'Open windows will close. Unsaved changes will ask before closing.',
    icon: 'about',
    checkbox: { label: 'Reopen windows when logging back in', checked: useSettings.getState().reopenWindows },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: btn[kind], value: 'ok', primary: true },
    ],
  });
  if (r.value !== 'ok') return;
  useSettings.getState().set({ reopenWindows: !!r.checked });
  if (kind === 'restart') void restart();
  else if (kind === 'shutdown') void shutDown();
  else void logOut();
}

export async function forceQuitDialog() {
  const apps = [...new Set(useWindows.getState().windows.map((w) => w.appId))];
  if (!apps.length) {
    useSystem.getState().showToast('No apps are running.');
    return;
  }
  const r = await showDialog({
    title: 'Force Quit Applications',
    message: 'If an app doesn’t respond for a while, select its name and click Force Quit.',
    icon: 'warning',
    buttons: [{ label: 'Cancel', value: 'cancel' }, ...apps.map((a) => ({ label: `Force Quit ${appName(a)}`, value: a, danger: true }))],
  });
  if (r.value !== 'cancel') await useWindows.getState().quitApp(r.value, true);
}

export function showDesktopToggle() {
  const sys = useSystem.getState();
  if (sys.showDesktop) return sys.set({ showDesktop: false });
  const ws = useWindows.getState();
  if (ws.windows.some((w) => !w.minimized && !w.hidden && !w.fullscreen && w.space === ws.space)) sys.set({ showDesktop: true, mission: null });
}

/** Open or close Spotlight in its plain search mode. */
export function toggleSpotlight() {
  const sys = useSystem.getState();
  sys.set(sys.spotlight ? { spotlight: false } : { spotlight: true, spotlightMode: 'search', siriAttachment: null, siriPrompt: null, activeMenu: null, contextMenu: null, controlCenter: false, notificationCenter: false, launchpad: false });
}

/** Open Siri in Spotlight, optionally with something to talk about and a first question. */
export function openSiri(attachment?: SiriAttachment | null, prompt?: string) {
  if (!useSettings.getState().siri.enabled) return openSettings('siri');
  useSystem.getState().set({ spotlight: true, spotlightMode: 'siri', siriAttachment: attachment ?? null, siriPrompt: prompt ?? null, activeMenu: null, contextMenu: null, controlCenter: false, notificationCenter: false, launchpad: false, mission: null });
}

export function missionControl(kind: 'all' | 'app' = 'all') {
  const sys = useSystem.getState();
  sys.set({ mission: sys.mission === kind ? null : kind, launchpad: false, spotlight: false, showDesktop: false });
}

/** ⌃← and ⌃→: step to the next desktop or full-screen app. */
export function stepSpace(delta: number) {
  useSystem.getState().set({ showDesktop: false });
  useWindows.getState().stepSpace(delta);
}

export async function takeScreenshot(mode: 'screen' | 'window' = 'screen') {
  const { captureScreenshot } = await import('../lib/screenshot');
  await captureScreenshot(mode);
}

export function toggleBrowserFullscreen() {
  try {
    // In full screen, Keyboard Lock (Chromium) lets ⌘/Alt-Tab, Ctrl-W/N/T and Esc reach the simulator.
    const kb = (navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
    if (document.fullscreenElement) {
      kb?.unlock?.();
      void document.exitFullscreen();
    } else
      void document.documentElement
        .requestFullscreen()
        .then(() => kb?.lock?.().catch(() => undefined))
        .catch(() => {
        useSystem.getState().showToast('Full screen isn’t allowed here. Press F11 in your browser instead.');
      });
  } catch {
    useSystem.getState().showToast('Full screen isn’t available here. Press F11 in your browser instead.');
  }
}
