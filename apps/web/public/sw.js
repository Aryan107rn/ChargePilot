const CACHE_NAME = 'chargepilot-shell-v2';
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('chargepilot-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const navigation = event.request.mode === 'navigate';
  const asset = url.pathname.startsWith('/assets/') || ['/mark.svg'].includes(url.pathname);
  if (!navigation && !asset) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (asset) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
    }
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        event.waitUntil(cache.put(navigation ? '/index.html' : event.request, copy));
      }
      return response;
    } catch {
      const cached = await cache.match(navigation ? '/index.html' : event.request);
      return cached || new Response(navigation ? 'You are offline. Open ChargePilot online once to save the trip screen.' : '', { status: 503, headers: { 'Content-Type': navigation ? 'text/plain' : 'application/octet-stream' } });
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_ASSETS' || !Array.isArray(event.data.assets)) return;
  const assets = event.data.assets.filter((asset) => {
    try { const url = new URL(asset); return url.origin === self.location.origin && url.pathname.startsWith('/assets/'); }
    catch { return false; }
  }).slice(0, 80);
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.all(assets.map((asset) => cache.add(asset).catch(() => undefined)))));
});
