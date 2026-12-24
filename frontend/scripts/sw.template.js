/* Golden Gate service worker: makes the desktop start instantly and work offline.
   Generated at build time from scripts/sw.template.js. */
const CACHE = 'gg-__CACHE_ID__';
const RUNTIME = 'gg-runtime';
const SHELL = /*__SHELL__*/ [];
// Hosts add Vary headers (Origin, Accept-Encoding) that would make a cached file look like a miss.
const ANY = { ignoreSearch: true, ignoreVary: true };

self.addEventListener('install', (e) => {
  // Fetch past the HTTP cache so an update never mixes old and new files.
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      const reuse = await caches.keys();
      for (let i = 0; i < SHELL.length; i += 8)
        await Promise.all(
          SHELL.slice(i, i + 8).map(async (f) => {
            // hashed files never change: copy them from the previous version instead of downloading again
            if (f.startsWith('assets/')) for (const k of reuse) {
              const hit = k !== CACHE && (await (await caches.open(k)).match(f, ANY));
              if (hit) return c.put(f, hit);
            }
            const r = await fetch(f, { cache: 'reload' });
            if (r.ok) await c.put(f, r);
          }),
        );
    }),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gg-') && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k))))
      // files that keep their name between versions, such as wallpapers, must be fetched afresh
      .then(() => caches.open(RUNTIME))
      .then(async (c) => Promise.all((await c.keys()).filter((r) => !new URL(r.url).pathname.includes('/assets/')).map((r) => c.delete(r))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for this from Software Update, so files never change under a running desktop.
self.addEventListener('message', (e) => {
  if (e.data === 'install-update') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || request.headers.has('range')) return;
  if (url.pathname.endsWith('/version.json') || url.pathname.includes('/__/') || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate') {
    // The page itself: what is installed, or the network the first time.
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match('index.html', ANY)) ?? fetch(request)));
    return;
  }
  e.respondWith(
    (async () => {
      const hit = (await (await caches.open(CACHE)).match(request, ANY)) ?? (await (await caches.open(RUNTIME)).match(request, { ignoreVary: true }));
      if (hit) return hit;
      const r = await fetch(request);
      if (r.ok && r.status === 200) {
        const copy = r.clone();
        e.waitUntil(caches.open(RUNTIME).then((c) => c.put(request, copy)));
      }
      return r;
    })(),
  );
});
