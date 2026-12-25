# Golden Gate — status report

Golden Gate is a browser-based macOS-inspired desktop simulator. This page records what is implemented, what is simulated, and what could not be done or verified.

## Verified in this build (2.0)

| Area | How it was checked |
|---|---|
| Type safety | `tsc -b` with `strict: true`, 0 errors |
| Unit tests | `npm test`, 58 passing: Siri's understanding of requests, Writing Tools' rules, spring physics, Mission Control layout, widget placement, data detection, calculator, shell, date parser, virtual file system, window lifecycle, UI controls |
| Browser tests | `npm run test:e2e`, 25 passing in Chrome against the production build. They cover glass blur (measured on real pixels), the drifting fog, small screens, typing on a slow computer, Mission Control and Spaces, the genie, Siri timers, offline start, widgets, Visual Intelligence, Writing Tools, keyboard menus, icon styles, Stage Manager, full screen, locking, Python with input and files, stopping a program, and the original eight |
| Production CSS | `scripts/check-build.mjs` fails the build if a glass surface loses its blur |
| Published site | `scripts/verify-live.mjs` compares the live site with the build, file by file, after every deployment |

Problems the tests and checks caught, now fixed: the 1.0 build shipped without any background blur, because the CSS minifier kept only a prefixed property that Chrome ignores; menus lost their blur whenever the Siri icon was in the menu bar; the offline copy didn't load on hosts that send a `Vary` header; locking the screen restarted every open app; a Dock at the side ran off short screens.

## Not verified here

- **Backend**: the Spring Boot service and its JUnit tests are written but were not compiled or run, because the build environment could not reach Maven Central. Run `mvn test` in `backend/` before relying on it.
- **Docker images** were not built for the same reason.
- **Live web content**: the test browser had no internet access. YouTube playback, Google Maps, real web pages in Safari, live weather, and Siri's Wikipedia and dictionary answers were not exercised in this round.
- **On-device AI**: open questions, summaries, translations and full rewrites use the AI built into Chrome. The test browser has the interface but no model, so only the fallbacks were tested.
- **Python packages**: Python itself, modules, files, input and numpy were tested. Charts with matplotlib, and pandas, could not be downloaded in the test environment.
- **Speed on real hardware**: tests ran on a computer without a graphics card, so frame rates were not measured.

## Simulated (by design)

- Wi‑Fi shows your browser's real connection (online state, link type, bandwidth, latency). Browsers can't read the network name or list nearby networks, so you can type the name yourself in Settings ▸ Wi‑Fi. Bluetooth devices, AirDrop, firewall and Time Machine schedules are simulations. App Store installs write real records and launchable apps, but nothing is downloaded from the internet.
- Battery uses the Battery Status API where available (Chromium); elsewhere it says so.
- The Terminal is a zsh-flavoured interpreter over the virtual disk. Python and JavaScript really run, inside your browser. It cannot run programs installed on your computer or touch its files, and says so.
- Messages talks to a local assistant bot; Mail delivers only between local mailboxes.

## Real, where it used to be simulated

- **Software Update** compares this copy with the version published on the site (commit and build time) and installs the new one.
- **Keep Awake** in Control Center holds the browser's screen wake lock.
- **The Weather widget** shows Open-Meteo's forecast for a city you choose, and says so when there is no connection. The Weather app falls back to demo data that is labelled as such.

## Known limitations

- **Browser-reserved keys**: outside full screen, browsers and the host OS keep ⌘/Alt-Tab, Ctrl-Tab, Ctrl-W/N/T. Alternatives: Alt-` (App Switcher), Alt-W/N/Q, Alt-1…9 and Alt-]/[ for Safari tabs. Turning on Full Screen (Control Center) engages Keyboard Lock on Chromium browsers so they pass through. Trackpad swipe-back and pinch-zoom are blocked.
- **Websites that forbid embedding** (X-Frame-Options / frame-ancestors) cannot be shown inside Safari; they open in a new tab. YouTube's own pages are among them, so video pages are rebuilt around YouTube's official embedded player; a few videos are restricted by their owners to youtube.com.
- **YouTube search** needs a YouTube Data API v3 key (`VITE_YOUTUBE_API_KEY`, or paste one on Safari's YouTube page). Without one, Safari can play pasted links and featured videos only.
- **Google Maps** needs `VITE_GOOGLE_MAPS_API_KEY` with Maps JavaScript, Places (New), Routes and Geocoding enabled; otherwise Maps uses its offline vector map.
- **Web apps** (Instagram, WhatsApp, LinkedIn…) forbid being embedded, so they open the real site in their own browser window. A web page cannot install or run native desktop programs.
- **Hosted preview (claude.ai artifact)**: the host's content-security policy blocks other sites in frames, network requests, downloads, camera, microphone and location. In that preview Safari shows web pages as "open in new tab", Weather uses demo data, and exports fall back to Copy. Run locally or with Docker for the full experience.
- **Hardware details**: browsers do not expose CPU model, exact RAM, serial number or disk size. About This Mac labels these as unavailable rather than guessing.
- **Storage** is per browser profile (IndexedDB). Clearing site data erases the virtual disk; use Settings ▸ Time Machine ▸ Export to back it up.
- **Refraction** (light bending at the edge of glass) needs Chrome or Edge. Other browsers show the same glass with blur only.
- **The drifting fog** needs WebGL 2 and a graphics card. Without them, or with Reduce Motion or Low Power Mode on, the wallpaper is a still picture. On battery it settles after 20 seconds.
- **Live window pictures** (the genie, minimised thumbnails, Space previews) need Chrome or Edge 157 or later. Older versions use a tilt animation and app icons.
- **Python's `input()`** needs Chrome or Edge 137 or later.
- **Visual Intelligence** reads text from Golden Gate's own windows. It can't read pages from other websites or text inside pictures.
- **Writing Tools** without the browser's model works from rules. It fixes common slips, not every mistake, and Rewrite is unavailable.
- **Siri** understands the requests listed in the Siri app. It isn't Apple's Siri and has no access to Apple services.
- **Not implemented**: iCloud, Continuity, real printing, real video calling between users, Apple Pay, multiple displays.

## Features that need credentials or services

| Feature | What to provide |
|---|---|
| Accounts + preference sync | Run the backend and PostgreSQL (docker compose), build with `VITE_API_URL` |
| YouTube search in Safari | `VITE_YOUTUBE_API_KEY` (YouTube Data API v3) |
| Google Maps, Places and directions | `VITE_GOOGLE_MAPS_API_KEY` |
| Live weather | Network access to `api.open-meteo.com` (no key needed) |
| Python | Network access to `cdn.jsdelivr.net` the first time |
| Automatic deployment | The `FIREBASE_SERVICE_ACCOUNT_GOLDEN_GATE_OS_GS4827` repository secret, from `firebase init hosting:github` |
| FaceTime / Photo Booth / Voice Memos | Camera or microphone permission in your browser |

## Licensing of assets

All wallpapers, icons, the system mark and sounds are original to this project. The Golden Gate pictures are ray-traced by `tools/golden-gate` from a model built from the bridge's published dimensions; the city, hills and fog are invented, not surveyed. Featured YouTube videos are the Blender Foundation's Creative Commons open movies, played through YouTube's embed player. "macOS", "Safari", "Finder" and other Apple product names are used descriptively; the project is not affiliated with Apple.
