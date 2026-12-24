// Fret Trainer works offline. scripts/precache.mjs fills in the build id and file list after each build,
// so a new build replaces the old one the next time the app is opened online.
const PREFIX = 'fret-trainer-';
const CACHE = PREFIX + '__BUILD__';
const FILES = __FILES__;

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
