// Hält die App ohne Netz startbereit. Gilt nur für den Ordner der Montage-App.
const N = 'mps-montage-cf528d4cdb20', D = ['./', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(N).then(c => c.addAll(D)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('mps-montage-') && x !== N).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  if (/\/buero(\.html)?\/?$/.test(u.pathname)) return; // Vercel kürzt buero.html zu buero
  if (e.request.mode === 'navigate') {
    // Neueste Fassung, aber höchstens 3 Sekunden darauf warten
    e.respondWith((async () => {
      const alt = await caches.match('./', { cacheName: N }), netz = fetch(e.request).then(async r => { if (r.ok) (await caches.open(N)).put('./', r.clone()); return r; });
      if (!alt) return netz; netz.catch(() => {});
      return Promise.race([netz.then(r => r.ok ? r : alt), new Promise(ok => setTimeout(ok, 3000, alt))]).catch(() => alt);
    })()); return;
  }
  e.respondWith(caches.match(e.request, { cacheName: N }).then(r => r || fetch(e.request)));
});
