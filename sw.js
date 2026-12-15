/* BCBA study coach service worker: offline cache + pop-quiz notifications */
const CACHE = 'bcba-v2';
const FILES = ['/', '/index.html', '/config.js', '/content1.js', '/content2.js', '/content3.js', '/manifest.webmanifest', '/icon-192.png', '/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  /* network first so updates arrive; cache as fallback for offline */
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(u.pathname === '/' ? '/' : e.request, copy)); return r; }).catch(() => caches.match(u.pathname.startsWith('/?') ? '/' : e.request).then(r => r || caches.match('/'))));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (x) { d = {title: 'BCBA pop quiz', body: 'Got 20 seconds?'}; }
  e.waitUntil(self.registration.showNotification(d.title || 'BCBA pop quiz', {body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'bcba-quiz', renotify: true, data: {url: d.url || '/'}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(cs => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({open: url}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
