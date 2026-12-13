// Cyclecircle service worker: snel opstarten en zonder internet blijven werken
const APP = 'cc-app-v11', DATA = 'cc-data-v1', LIBS = 'cc-libs-v1';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(['./', 'index.html', 'app.css', 'manifest.webmanifest', 'icon-192.png'])).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![APP, DATA, LIBS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // bibliotheken met vaste versie: eerst uit de cache
  if (u.hostname === 'cdn.jsdelivr.net') return e.respondWith(cacheFirst(r, LIBS));
  if (u.origin !== location.origin) return; // Google, Spotify, weer: altijd rechtstreeks
  // kaartdata: meteen uit de cache, op de achtergrond verversen
  if (u.pathname.endsWith('.json') && !u.pathname.endsWith('manifest.webmanifest')) return e.respondWith(staleWhileRevalidate(r, DATA, e));
  // app-code: eerst het netwerk (zodat updates meteen binnenkomen), anders de cache
  e.respondWith(networkFirst(r, APP));
});
async function cacheFirst(r, name) {
  const c = await caches.open(name), hit = await c.match(r); if (hit) return hit;
  const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res;
}
async function networkFirst(r, name) {
  const c = await caches.open(name);
  try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; }
  catch (err) { const hit = await c.match(r, { ignoreSearch: true }); if (hit) return hit; throw err; }
}
async function staleWhileRevalidate(r, name, e) {
  const c = await caches.open(name), hit = await c.match(r);
  const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}
