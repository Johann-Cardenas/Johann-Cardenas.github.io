/* Cutline service worker: keeps the app shell usable offline.
   Scope is this directory only. Network first for the app's own files
   (so a deploy is picked up on the next load), cache as the fallback;
   CDN model weights are left to the browser's HTTP cache and the
   libraries' own caches. Media never passes through here: it lives in
   IndexedDB. */
const CACHE = 'cutline-v1.12';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('cutline-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== location.origin) return;
    const scope = new URL(self.registration.scope);
    const shared = /\/assets\/(css|js|webfonts)\//.test(url.pathname) || /\/e-labs\/(shared|stride-lab\/src\/engine\/decode|road-bike\/assets\/fonts)\//.test(url.pathname);
    if (!url.pathname.startsWith(scope.pathname) && !shared) return;
    e.respondWith(fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
    }).catch(() => caches.match(req).then((r) => r || Response.error())));
});
