/* Rozia CRM: service worker len na upozornenia (push). Zámerne BEZ cache a bez fetch handlera,
 * aby v telefóne neostávali údaje klientov. Text upozornenia neobsahuje osobné údaje. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 80) : 'Rozia';
  const url = typeof data.url === 'string' && /^\/crm\/[a-z0-9/_-]*$/i.test(data.url) ? data.url : '/crm/';
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body.slice(0, 160) : '',
    tag: typeof data.tag === 'string' ? data.tag.slice(0, 60) : 'rozia',
    renotify: true,
    icon: '/pwa/icon-192.png',
    badge: '/pwa/icon-192.png',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : '/crm/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(self.location.origin + '/crm/') && 'focus' in c) return c.navigate(url).then((w) => (w || c).focus());
    }
    return self.clients.openWindow(url);
  }));
});
