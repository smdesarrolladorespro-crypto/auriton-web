// Auriton Music — Service Worker (shell offline; el catálogo y el audio usan la red)
const VERSION = 'auriton-v2.0.0';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/api.js', './js/config.js', './js/store.js', './js/player.js', './js/icons.js',
  './icons/icon-192.png', './icons/maskable-192.png', './icons/maskable-512.png', './icons/icon-512.png', './icons/favicon-32.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // catálogo/audio: siempre red

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((r) => {
        const copy = r.clone(); caches.open(VERSION).then((c) => c.put('./index.html', copy)); return r;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((r) => {
        if (r && r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return r;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
