<div align="center">

# 🌉 Golden Gate — a macOS‑style desktop that runs in your browser

**Try a Mac‑like desktop from Windows, Linux or a Chromebook. No install, no account.**

[**▶ Live demo — golden-gate-os-gs4827.web.app**](https://golden-gate-os-gs4827.web.app)

![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite_8-646cff?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-0f172a?logo=tailwindcss&logoColor=38bdf8)
![Python](https://img.shields.io/badge/Python_3-in_the_browser-3776ab?logo=python&logoColor=white)
![WebGL](https://img.shields.io/badge/WebGL_2-genie_effect-990000?logo=webgl&logoColor=white)
![Monaco](https://img.shields.io/badge/Monaco-editor-0078d4?logo=visualstudiocode&logoColor=white)
![Firebase Hosting](https://img.shields.io/badge/Firebase-Hosting-ffca28?logo=firebase&logoColor=black)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

[![Deploy and verify](https://github.com/gurasees830/Golden-Gate-Mac-Os-27-experience/actions/workflows/deploy.yml/badge.svg)](https://github.com/gurasees830/Golden-Gate-Mac-Os-27-experience/actions/workflows/deploy.yml)

![Golden Gate desktop with widgets](docs/screenshots/desktop.jpg)

</div>

Golden Gate is a **browser‑based desktop simulator** inspired by macOS 27. It has windows, a Dock, Mission Control, Siri, desktop widgets, a Terminal with real Python and more than 40 working apps. Everything runs inside your browser, in a tab or installed as an app of its own. Your files stay in the browser's own storage (IndexedDB), and nothing on your real computer changes unless you choose a file or folder to bring in.

> It is an independent, open-source project and is **not affiliated with or endorsed by Apple**. No Apple artwork, wallpapers, icons or sounds are included. The Golden Gate wallpapers are ray-traced from a 3D model of the bridge built for this project (`tools/golden-gate`), the icons are hand-written SVG, and the sounds are synthesised with Web Audio.

---

## ✨ Highlights

| | |
|---|---|
| 🫧 **Liquid Glass** | The Dock, menus, widgets and windows blur *and bend* what is behind them, with lens maps drawn for each shape. One slider goes from Clear to Tinted. App icons come in Default, Dark, Clear and Tinted. |
| 🌉 **A living wallpaper** | The Golden Gate Bridge by day, at sunset and at night, ray-traced from a 3D model made for this project. The fog drifts behind the towers on the Lock Screen and on an empty desktop, and settles when you open a window. |
| 🪟 **Mission Control, Spaces, Stage Manager** | F3 lays out your live windows. Add desktops, drag windows between them, swipe from one to the next. Full-screen apps get their own Space. The green button tiles windows. |
| 💬 **Siri** | Ask in Spotlight or in the Siri app: open and arrange apps, set timers, reminders and events, convert units, do maths, translate, look things up. Open questions use your browser's own on-device AI model where there is one. |
| 🔍 **Visual Intelligence** | Press Ctrl+Shift+6 and draw around anything on the screen to copy its text, hear it, translate it, add a date to Calendar or a number to Contacts, or ask about it. |
| ✍️ **Writing Tools** | Right-click text in any app to proofread it, make it friendlier, more professional or shorter, or pull out the key points. The changes are marked before you accept them, and Undo brings the original back. It uses your browser's on-device model where there is one and plain rules where there isn't. |
| 🐍 **Real Python** | `python` in Terminal and Run in Code Studio use CPython compiled to WebAssembly. Programs read and write your files, ask for input, and show matplotlib charts. numpy and pandas load when imported. `node` runs JavaScript in a sandbox. |
| 🧩 **Desktop widgets** | Calendar, weather, reminders you can tick off, clocks, countdowns, music, photos, battery and quick actions. They fade back while you work in a window. |
| 📲 **Installs like an app** | Add it to your computer from Settings ▸ Software Update. It opens in its own window, starts full screen if you like, and works offline. |
| 🧑‍💻 **Code Studio** | A VS Code‑style editor built on Monaco, the editor component inside VS Code. It has an explorer, tabs, IntelliSense, live TypeScript errors, quick open (⌘P), project search, and Run (⌘R / F5) for JS and TS. Web projects get a live preview. You can create projects from templates, open real folders from your computer and download projects as ZIP. |
| 🗺️ **Maps on Google Maps** | An interactive Google map with Places search, place details (rating, opening hours, phone, website), and turn-by-turn directions for driving with live traffic, walking, cycling and transit, via the Routes API. It shows your precise location with its real accuracy radius and falls back to an offline vector map. |
| 🧭 **Safari** | Tabs, a Tab Overview, Reopen Closed Tab, history, bookmarks and a Reading List. **YouTube search and playback** use the official embedded player. Sites that allow embedding load inside the window; the rest open in a new tab. |
| 🛍️ **App Store with 40+ web apps** | Search “social media” to find Instagram, WhatsApp, LinkedIn, X, Reddit, TikTok, Discord and more. Installing one adds it to Launchpad; opening it launches the real service in its own window, signed in with your own account. VS Code for the Web, GitHub, ChatGPT, Claude, Notion, Figma and Spotify are there too. |
| ⚡ **Motion with real physics** | Windows, the Dock and Spaces move on springs that can be interrupted at any point and keep their speed. Minimising uses a WebGL genie effect on a picture of the real window. If your computer can't keep up, the light-bending is switched off by itself. |
| 📂 **Your files, with permission** | Finder can import files or whole folders from your computer after asking first, using the File System Access API. Real ZIP archives, Quick Look, tags and screenshots saved to the Desktop. |
| 📶 **Honest system info** | Wi‑Fi status, link type and bandwidth come from your browser. Battery uses the Battery Status API. About This Mac shows only what the browser reports, and anything it doesn't is labelled. |

<table>
<tr>
<td><img src="docs/screenshots/mission-control.jpg" alt="Mission Control with five windows and two desktops" /></td>
<td><img src="docs/screenshots/siri.jpg" alt="Siri setting a timer and doing a sum" /></td>
</tr>
<tr>
<td align="center"><b>Mission Control</b> — live windows and desktops</td>
<td align="center"><b>Siri</b> — with the timer live in the menu bar</td>
</tr>
<tr>
<td><img src="docs/screenshots/visual-intelligence.jpg" alt="Visual Intelligence reading a note" /></td>
<td><img src="docs/screenshots/python.jpg" alt="A Python program running in Code Studio" /></td>
</tr>
<tr>
<td align="center"><b>Visual Intelligence</b> — draw around text to act on it</td>
<td align="center"><b>Real Python</b> — input, files and modules</td>
</tr>
<tr>
<td><img src="docs/screenshots/writing-tools.jpg" alt="Writing Tools correcting a note" /></td>
<td><img src="docs/screenshots/lock-screen.jpg" alt="The lock screen with its glass clock over the bridge" /></td>
</tr>
<tr>
<td align="center"><b>Writing Tools</b> — see the changes, then replace</td>
<td align="center"><b>Lock Screen</b> — a glass clock over drifting fog</td>
</tr>
<tr>
<td><img src="docs/screenshots/stage-manager.jpg" alt="Stage Manager" /></td>
<td><img src="docs/screenshots/control-center.jpg" alt="Control Center in Dark Mode" /></td>
</tr>
<tr>
<td align="center"><b>Stage Manager</b></td>
<td align="center"><b>Control Center</b> in Dark Mode</td>
</tr>
<tr>
<td><img src="docs/screenshots/code-studio.jpg" alt="Code Studio with a live web preview" /></td>
<td><img src="docs/screenshots/maps.jpg" alt="Maps on Google Maps" /></td>
</tr>
<tr>
<td align="center"><b>Code Studio</b> — Monaco editor, explorer and live preview</td>
<td align="center"><b>Maps</b> — Google Maps, Places and directions</td>
</tr>
<tr>
<td><img src="docs/screenshots/safari-youtube.jpg" alt="YouTube search in Safari" /></td>
<td><img src="docs/screenshots/app-store.jpg" alt="App Store search for social media apps" /></td>
</tr>
<tr>
<td align="center"><b>Safari</b> — YouTube search and playback</td>
<td align="center"><b>App Store</b> — social and web apps</td>
</tr>
</table>

## 📦 What's inside

**Desktop shell:** boot chime, first-run setup, a lock screen with a clock cut from glass (optional passcode, SHA‑256 + salt), sleep, restart and shut down, screen saver, hot corners. Also a menu bar with per-app menus and Live Activities, Control Center, Notification Center, desktop widgets, Spotlight (apps, files, actions, clipboard history, settings, maths and App Store results), Launchpad, Mission Control, App Exposé, Spaces and Stage Manager. The Dock has magnification, launch bounce, running indicators, drag-to-reorder, live thumbnails of minimised windows, a Downloads stack and Trash.

**Apps (40+ built in, plus 40 web apps):** Finder, Siri, Safari (with vertical tabs), Code Studio, Maps, Messages, Mail, Photos, FaceTime (your own camera), Calendar (natural-language quick add), Contacts (vCard), Reminders, Notes, Music, App Store and System Settings (30 panes). Also Terminal (a zsh-style shell over the virtual disk, with pipes, redirection, tab completion, Python, pip and JavaScript), Activity Monitor, TextEdit, Preview (images and PDFs), Calculator, Clock and Weather (live Open-Meteo). Podcasts, TV, Voice Memos, Font Book, Sketchbook, Codepad, Archive Utility (real ZIP), Chess, Mines, Photo Booth and Stickies round it out.

## 🚀 Quick start

```bash
git clone https://github.com/gurasees830/Golden-Gate-Mac-Os-27-experience.git
cd Golden-Gate-Mac-Os-27-experience/frontend
npm install
npm run dev          # http://localhost:5173
```

Production build: `npm run build`. The output goes to `frontend/dist` with relative paths, so any static host works. `npm run preview` serves the production build locally; it is much faster than the dev server.

### Optional API keys

Create `frontend/.env.local`. It's git-ignored; keys only ever go there.

```bash
VITE_YOUTUBE_API_KEY=...        # YouTube Data API v3: search YouTube inside Safari
VITE_GOOGLE_MAPS_API_KEY=...    # Maps JavaScript, Places (New), Routes and Geocoding APIs
```

Without keys everything still works: Safari plays pasted YouTube links, and Maps uses its offline map. Keys built into the frontend are visible to visitors, so **restrict them** in Google Cloud Console: limit each key to its APIs and to your site's address.

### Deploy, and prove it is live

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. **Build and test:** type-check, unit tests, and the browser tests in Chrome.
2. **Deploy** to Firebase Hosting.
3. **Verify the live site:** waits until the site reports this exact commit, downloads every file and compares it with the build byte for byte, then uses the published desktop in a real browser (glass, Mission Control, the genie, Siri, offline start).

The run only turns green when the live site really has what you pushed. Check it yourself at any time:

```bash
node frontend/scripts/verify-live.mjs https://golden-gate-os-gs4827.web.app $(git rev-parse HEAD)
```

**One-time setup**, on the computer you deploy from:

1. Let GitHub deploy to Firebase. Run this, choose this repository and answer **No** to the questions about workflows:

   ```bash
   cd frontend
   firebase init hosting:github
   ```

   It creates a service account for Hosting and saves its key as the secret `FIREBASE_SERVICE_ACCOUNT_GOLDEN_GATE_OS_GS4827`. If it also writes `firebase-hosting-*.yml` files into `.github/workflows`, delete them: `deploy.yml` already does that job.

2. Give GitHub your two API keys, so that Maps and YouTube search keep working. `gh secret set -f .env.local` copies them from your file, or add `VITE_YOUTUBE_API_KEY` and `VITE_GOOGLE_MAPS_API_KEY` by hand under [Settings ▸ Secrets ▸ Actions](https://github.com/gurasees830/Golden-Gate-Mac-Os-27-experience/settings/secrets/actions).

Until that is done the workflow doesn't deploy. It waits ten minutes for you to deploy from your computer instead, then checks the live site the same way:

```bash
cd frontend
npm ci && npm run build
firebase deploy --only hosting   # uses frontend/firebase.json and .firebaserc
```

### Full stack (optional accounts and sync)

```bash
cp infrastructure/.env.example infrastructure/.env      # set a real POSTGRES_PASSWORD
docker compose -f infrastructure/docker-compose.yml --env-file infrastructure/.env up --build
# open http://localhost:8081
```

The desktop works fully without the backend; the API only adds accounts and preference sync.

## ⌨️ Keyboard shortcuts

On a Mac, shortcuts use ⌘. On Windows and Linux, ⌘ maps to **Ctrl** and ⌥ to **Alt**.

| Action | Mac | Windows / Linux | Works anywhere |
|---|---|---|---|
| Spotlight and Siri | ⌘Space | Ctrl+Space | Ctrl+K |
| Mission Control | F3 or ⌃↑ | F3 or Ctrl+↑ | F3 |
| Next / previous desktop | ⌃→ / ⌃← | Ctrl+→ / Ctrl+← | two-finger swipe on the desktop |
| Show Desktop | ⌘F3 | Ctrl+F3 | click the wallpaper |
| Visual Intelligence | ⇧⌘6 | Ctrl+Shift+6 | Spotlight ▸ Actions |
| Quick Look | Space | Space | Space |
| App Switcher | ⌘Tab | Alt+Tab (full screen) | Alt+` |
| Close window / tab | ⌘W | Ctrl+W (full screen) | Alt+W |
| Quit app | ⌘Q | Ctrl+Q | Alt+Q |
| Safari: next / previous tab | ⌃Tab · ⇧⌘] / ⇧⌘[ | Ctrl+Tab (full screen) | Alt+] / Alt+[ |
| Safari: tab 1–9 | ⌘1…⌘9 | Ctrl+1…9 (full screen) | Alt+1…9 |
| Safari: Tab Overview / reopen tab | ⇧⌘\ · ⇧⌘T | Ctrl+Shift+\ · Ctrl+Shift+T | Alt+\ |
| Code Studio: quick open / run | ⌘P · ⌘R / F5 | Ctrl+P · Ctrl+R / F5 | — |
| Screenshot | ⇧⌘3 / ⇧⌘4 | Ctrl+Shift+3 / 4 | — |
| All shortcuts | ⌘/ | Ctrl+/ | Help menu |

Browsers keep some keys for themselves (Ctrl+Tab, Ctrl+W, Alt+Tab…). For the most realistic experience, turn on **Full Screen in Control Center**. Chromium browsers then use the Keyboard Lock API, so those keys reach Golden Gate instead of your browser. Trackpad swipe‑back and pinch‑zoom are blocked so they don't navigate away from the desktop.

## 🏗️ Architecture

```
frontend/        React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS 4 + Zustand + Dexie
  src/shell/     desktop, menu bar, Dock, window manager, Spotlight, Mission Control, widgets, Visual Intelligence
    stage.ts     flies the real window elements for Mission Control, Spaces and Stage Manager
  src/apps/      one folder per app, lazy-loaded and registered in src/apps/index.ts
    code/        Code Studio (Monaco + language workers, templates, run/preview)
    maps/        Google Maps view, Places / Routes / Geocoding clients, offline map
    webapps/     App Store catalogue of real web services
  src/stores/    Zustand stores persisted to IndexedDB (settings, windows, apps, file system, data)
  src/lib/       spring physics, glass lens maps, WebGL genie, Siri, shell, file access, sounds, ZIP…
    python/      CPython (Pyodide) in a worker, with the virtual disk copied in and out
  src/tests/     Vitest + Testing Library unit tests
  e2e/           Playwright end-to-end tests; live.spec.ts also runs against the published site
  scripts/       service worker template, build check, live-site verifier
.github/         build, test, deploy and verify on every push
backend/         Spring Boot 3 (Java 21): accounts, sessions, CSRF, preference sync, Flyway, OpenAPI
infrastructure/  docker-compose for nginx + API + PostgreSQL
tools/           wallpaper renderers
  golden-gate/   ray tracer in C for the bridge, fog, sea and sky, plus the layers that let the fog drift
docs/            status report, known limitations and screenshots
```

**Performance notes:** each app is its own lazy chunk, and all chunks are fetched one by one during browser idle time after boot, so first launches don't wait on the network. The heavy Monaco and TypeScript workers load only when Code Studio opens, and Python only when you first run it. Window animations move only transform and opacity.

## 🧪 Testing

```bash
cd frontend
npm test              # Vitest unit tests: Siri, springs, window layout, widgets, calculator, shell, dates, virtual FS, UI
npm run test:e2e      # Playwright against a production build
cd ../backend
mvn test              # JUnit + MockMvc: CSRF, register/login/logout, lockout, preferences validation
```

## 🔒 Privacy

- No tracking or analytics.
- Files, settings and history live only in your browser's IndexedDB. Export them any time with Settings ▸ Time Machine.
- Location, camera, microphone and computer files are used only after you allow them, both in Golden Gate and in your browser.
- Web apps open the real services in their own windows. Golden Gate never sees your passwords.
- Siri works on your computer, and so do translations and open answers, using the AI built into recent versions of Chrome. When you ask it to look something up, that question goes to Wikipedia, a free dictionary or Open-Meteo (weather). Turn that off in Settings ▸ Siri.
- Python itself is downloaded from jsDelivr the first time you use it. Your programs and files never leave your browser.

## ⚠️ Honest limits

A web page can't install or run native programs, read your Wi‑Fi network's name, or browse your whole drive. Golden Gate says so where it matters instead of faking it. Read more in [`docs/STATUS.md`](docs/STATUS.md).

## 🤝 Contributing

Issues and pull requests are welcome. Good first contributions: a new app in `src/apps/`, a web app in `src/apps/webapps/catalog.ts`, a System Settings pane, or tests. Run `npx tsc -b && npm test` before opening a PR.

## 📄 License

[MIT](LICENSE). Product names such as macOS, Safari, Finder, Visual Studio Code, Instagram and WhatsApp belong to their owners and are used descriptively only.
