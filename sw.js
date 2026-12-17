// PapusBank service worker — carga rápida
// - HTML, JS y CSS propios: red primero (siempre llega la última versión), caché si no hay red.
// - Imágenes propias: caché al tiro y se actualiza en segundo plano.
// - Fuentes / librerías de CDN (URLs con versión): caché primero.
// - API y audio: no se tocan.
const VERSION = 'papubank-v10';
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const IMAGES = `${VERSION}-img`;
const CDN = `${VERSION}-cdn`;
const SHELL_URLS = ['./', './index.html', './manifest.json', './assets/icon-192.png'];
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'images.unsplash.com'];
const MAX_IMAGES = 400;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_URLS)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith(VERSION + '-')).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.enable(); } catch (e) {} }
    await self.clients.claim();
  })());
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

async function networkFirst(event, cacheName, timeoutMs) {
  const req = event.request;
  const cache = await caches.open(cacheName);
  try {
    const netP = (async () => (event.preloadResponse && await event.preloadResponse) || fetch(req))();
    const res = timeoutMs
      ? await Promise.race([netP, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs))])
      : await netP;
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    else if (timeoutMs) netP.catch(() => {});
    return res;
  } catch (e) {
    const hit = (await cache.match(req)) || (req.mode === 'navigate' ? await caches.match('./index.html') : null);
    if (hit) return hit;
    return fetch(req);
  }
}

async function staleWhileRevalidate(event, cacheName) {
  const req = event.request;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).then(() => trim(cacheName, MAX_IMAGES)).catch(() => {});
    return res;
  }).catch(() => null);
  if (hit) { event.waitUntil(net); return hit; }
  return (await net) || Response.error();
}

async function cacheFirst(event, cacheName) {
  const req = event.request;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  // Una respuesta opaca (guardada por una petición sin CORS, p. ej. el <link> antiguo sin crossorigin)
  // no sirve para una petición CORS con integrity: el navegador la rechaza y la hoja/el script no carga.
  if (hit && !(hit.type === 'opaque' && req.mode === 'cors')) return hit;
  const res = await fetch(req);
  if (res && (res.ok || (res.type === 'opaque' && req.mode !== 'cors'))) cache.put(req, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.pathname.includes('/api/')) return;               // API: siempre directo
  if (/\.(mp3|ogg|oga|opus|wav|m4a|aac|flac|mp4|webm|lrc)$/i.test(url.pathname)) return; // audio/video/letras: directo
  if (url.pathname.includes('/v4/music/')) return;          // música servida desde la PC: nunca se guarda en caché

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
      event.respondWith(networkFirst(event, SHELL, 4000));
    } else if (/\.(js|css|json)$/i.test(url.pathname)) {
      event.respondWith(networkFirst(event, STATIC, 0));
    } else if (/\.(png|jpe?g|gif|webp|svg|ico|avif)$/i.test(url.pathname)) {
      event.respondWith(staleWhileRevalidate(event, IMAGES));
    }
    return;
  }
  if (CDN_HOSTS.includes(url.hostname)) event.respondWith(cacheFirst(event, CDN));
});
