import { useEffect, useLayoutEffect, useRef } from 'react';
import { useSystem } from './stores/system';
import { useSettings, resolvedTheme, ACCENTS } from './stores/settings';
import { useWindows } from './stores/windows';
import { Wallpaper } from './shell/Wallpaper';
import { Desktop } from './shell/Desktop';
import { preloadApps } from './apps';
import { useApps } from './stores/apps';
import { installHostGuards, keyboardCaptureSupported } from './lib/hostGuard';
import { WindowManager } from './shell/WindowManager';
import { MenuBar } from './shell/MenuBar';
import { Dock } from './shell/Dock';
import { Spotlight } from './shell/Spotlight';
import { Launchpad } from './shell/Launchpad';
import { ControlCenter } from './shell/ControlCenter';
import { NotificationCenter, Banners } from './shell/NotificationCenter';
import { ContextMenuLayer, DialogLayer, DndGhost, ShortcutsPanel, Toast } from './shell/Overlays';
import { QuickLook } from './shell/QuickLook';
import { VisualIntelligence } from './shell/VisualIntelligence';
import { WritingTools } from './shell/WritingTools';
import { BootScreen, LoginScreen, Onboarding, PowerOverlay, Screensaver } from './shell/Screens';
import { useShortcuts } from './shell/useShortcuts';
import { useSystemTicker } from './shell/useSystemTicker';
import { onQuotaError } from './lib/db';
import { notify } from './stores/notifications';
import { useCloudSync } from './services/cloud';
import { ScreenshotLayer } from './lib/screenshot';
import { AppSwitcher } from './shell/AppSwitcher';
import { IconFilters } from './icons/AppIcon';
import { openTextMenu } from './shell/textMenu';
import { installCursors } from './shell/cursors';
import { installElasticScroll } from './lib/elastic';
import { announceUpdate } from './lib/updates';
import { installSessionSaving, restoreSession } from './shell/actions';
import { installSelectMenus } from './shell/selectMenu';
import { useLinger } from './lib/presence';
import { installClipboardHistory } from './stores/clipboard';
import { WidgetGallery } from './shell/widgets/DesktopWidgets';
import { MissionControl, StageStrip } from './shell/MissionControl';
import { installStage, registerDesk, registerGhostHost } from './shell/stage';

function useThemeAttributes() {
  const s = useSettings();
  useEffect(() => {
    const apply = () => {
      const root = document.documentElement;
      const theme = resolvedTheme(s.appearance);
      root.dataset.theme = theme;
      root.dataset.transparency = s.accessibility.reduceTransparency ? 'reduced' : 'normal';
      root.dataset.contrast = s.accessibility.increaseContrast ? 'high' : 'normal';
      root.dataset.motion = s.accessibility.reduceMotion || s.battery.lowPower ? 'reduced' : 'normal';
      root.dataset.tinting = String(s.wallpaperTinting);
      root.dataset.scrollbars = s.scrollbars;
      root.dataset.kbnav = String(s.keyboard.keyboardNavigation);
      root.dataset.bold = String(s.accessibility.boldText);
      const accent = ACCENTS[s.accent] ?? ACCENTS.blue;
      root.style.setProperty('--accent', theme === 'dark' ? accent.dark : accent.light);
      root.style.setProperty('--tint', String(s.glassTint));
      root.style.setProperty('--sidebar-icon', s.sidebarIconSize === 'small' ? '14px' : s.sidebarIconSize === 'large' ? '20px' : '16px');
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [s.appearance, s.accent, s.glassTint, s.accessibility, s.battery.lowPower, s.wallpaperTinting, s.scrollbars, s.keyboard.keyboardNavigation, s.sidebarIconSize]);
}

function DisplayFilters() {
  const d = useSettings((s) => s.display);
  return (
    <>
      {d.nightShift && <div className="fixed inset-0 pointer-events-none z-[99998]" style={{ background: `rgba(255,138,30,${0.08 + d.nightShiftWarmth * 0.2})`, mixBlendMode: 'multiply' }} />}
      {d.brightness < 1 && <div className="fixed inset-0 pointer-events-none z-[99999]" style={{ background: `rgba(0,0,0,${(1 - d.brightness) * 0.85})` }} />}
    </>
  );
}

function DesktopShell({ entering }: { entering: boolean }) {
  // the Dock rises and the menu bar drops in after logging in
  useLayoutEffect(() => {
    if (!entering) return;
    const root = document.documentElement;
    root.dataset.arrive = '1';
    const t = setTimeout(() => delete root.dataset.arrive, 1500);
    return () => {
      clearTimeout(t);
      delete root.dataset.arrive;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => preloadApps(), []);
  useEffect(() => {
    // apps that arrived with an update join existing Docks once
    for (const [id, after] of [['code', 'terminal'], ['siri', 'launchpad']]) {
      if (localStorage.getItem(`gg.dock.${id}`)) continue;
      localStorage.setItem(`gg.dock.${id}`, '1');
      const a = useApps.getState();
      if (!a.dock.includes(id)) a.addToDock(id, a.dock.includes(after) ? a.dock.indexOf(after) + 1 : undefined);
    }
  }, []);
  useEffect(() => installStage(), []);
  useEffect(() => installSessionSaving(), []);
  useEffect(() => {
    const t = setTimeout(announceUpdate, 1800);
    return () => clearTimeout(t);
  }, []);
  const fullscreen = useWindows((s) => s.spaces.find((x) => x.id === s.space)?.kind === 'fullscreen');
  const mission = useSystem((s) => !!s.mission);
  const autohide = useSettings((s) => s.menubar.autohide);
  return (
    <>
      <div ref={registerDesk} className="desk-layer">
        <Wallpaper />
        <Desktop />
      </div>
      <div ref={registerGhostHost} className="absolute inset-0 pointer-events-none" />
      <WindowManager />
      <StageStrip />
      <MenuBar hidden={(fullscreen && !mission) || autohide} />
      <Dock hidden={fullscreen && !mission} />
      <MissionControl />
      <Launchpad />
      <Spotlight />
      <ControlCenter />
      <NotificationCenter />
      <Banners />
      <WidgetGallery />
      <VisualIntelligence />
      <WritingTools />
      <QuickLook />
      <ShortcutsPanel />
      <DndGhost />
      <ContextMenuLayer />
      <DialogLayer />
      <Toast />
      <ScreenshotLayer />
      <AppSwitcher />
      <Screensaver />
      <div id="overlay-root" />
    </>
  );
}

export default function App() {
  const power = useSystem((s) => s.power);
  const set = useSystem((s) => s.set);
  const scale = useSettings((s) => s.display.scale) || 1;
  const a11y = useSettings((s) => s.accessibility);
  useThemeAttributes();
  const onDesktop = power === 'desktop' || power === 'sleep';
  // the login screen stays on top for a moment, fading away over the desktop
  const atDoor = power === 'login' || power === 'locked';
  const signingIn = useLinger(atDoor, 620);
  const last = useRef(power);
  if (power !== 'desktop') last.current = power;
  useShortcuts(onDesktop);
  useSystemTicker(onDesktop);
  useEffect(() => installHostGuards(), []);
  useEffect(() => installCursors(), []);
  useEffect(() => installClipboardHistory(), []);
  useEffect(() => installElasticScroll(), []);
  useEffect(() => installSelectMenus(), []);
  useEffect(() => {
    if (!onDesktop || !keyboardCaptureSupported() || localStorage.getItem('gg.fsHint') === '1') return;
    const t = setTimeout(() => {
      localStorage.setItem('gg.fsHint', '1');
      useSystem.getState().showToast('Tip: turn on Full Screen in Control Center. Shortcuts like Ctrl+Tab, Ctrl+W and Alt+Tab then stay inside Golden Gate instead of your browser.');
    }, 6000);
    return () => clearTimeout(t);
  }, [onDesktop]);
  useCloudSync();

  useEffect(
    () =>
      onQuotaError((msg) => {
        notify({ appId: 'settings', title: 'Storage Full', body: msg });
      }),
    [],
  );

  const filter = [a11y.invertColors ? 'invert(1) hue-rotate(180deg)' : '', a11y.grayscale ? 'grayscale(1)' : ''].filter(Boolean).join(' ') || undefined;
  const showDesktop = power === 'desktop' || power === 'locked' || power === 'sleep' || power === 'restarting' || power === 'shuttingdown' || power === 'loggingout';

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-black"
      onContextMenu={(e) => {
        if (e.defaultPrevented || openTextMenu(e)) return;
        if (!e.shiftKey && !(e.target as HTMLElement).closest('[data-own-keys]')) e.preventDefault();
      }}
    >
      <div
        className="absolute left-0 top-0 overflow-hidden"
        style={{ width: `${100 / scale}vw`, height: `${100 / scale}vh`, transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: '0 0', filter }}
      >
        {power === 'booting' && (
          <BootScreen
            onDone={() => {
              const s = useSettings.getState();
              set({ power: s.onboarded ? 'login' : 'onboarding' });
            }}
          />
        )}
        {power === 'onboarding' && <Onboarding onFinish={() => { set({ power: 'desktop' }); void restoreSession(); }} />}
        {showDesktop && (
          // apps keep running behind the lock screen, out of sight and out of reach
          <div className="contents" inert={power === 'locked'} style={power === 'locked' ? { visibility: 'hidden' } : undefined}>
            <DesktopShell entering={signingIn && power === 'desktop'} />
          </div>
        )}
        {(power === 'login' || power === 'locked' || (signingIn && power === 'desktop')) && (
          <div className="login-layer" data-leaving={power === 'desktop'}>
            <LoginScreen mode={power === 'locked' || last.current === 'locked' ? 'locked' : 'login'} />
          </div>
        )}
      </div>
      <PowerOverlay />
      <DisplayFilters />
      <IconFilters />
    </div>
  );
}
