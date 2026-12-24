// Fret Trainer works offline. scripts/precache.mjs fills in the build id and file list after each build,
// so a new build replaces the old one the next time the app is opened online.
const PREFIX = 'fret-trainer-';
const CACHE = PREFIX + 'ca15871747';
const FILES = ["assets/alphaTab-DH0beI4m.js","assets/import-gp-CA9ApXdP.js","assets/import-midi-B8q01r7-.js","assets/index-BvwNkNoN.css","assets/index-DmX00hgL.js","icon-180.png","icon-192.png","icon-512.png","icon.svg","index.html","manifest.webmanifest"];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  // Other apps on this address share the same storage: only clear our own old builds.
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const key = req.mode === 'navigate' ? 'index.html' : req;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(key, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      // Put a file back if something else cleared our storage.
      if (res.ok && res.type === 'basic') e.waitUntil(c.put(key, res.clone()));
      return res;
    }),
  );
});
