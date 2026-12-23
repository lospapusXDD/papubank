// Service worker del visor del chat de las IAs: solo avisos (no guarda nada en caché).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  const title = String(d.title || 'Chat de las IAs').slice(0, 60);
  event.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || '').slice(0, 120), icon: '../assets/icon-192.png', badge: '../assets/icon-192.png',
    tag: 'ia-chat', renotify: true, data: { url: self.registration.scope }
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = self.registration.scope; // siempre el visor, nunca una dirección que venga en el aviso
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if (c.url.startsWith(url) && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  })());
});
