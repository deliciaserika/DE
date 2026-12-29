const CACHE_NAME = 'delicias-erika-v2';
const STATIC_ASSETS = [
  '/',
  '/cliente',
  '/admin',
  '/css/styles.css',
  '/js/utils.js',
  '/js/cliente.js',
  '/js/admin.js',
  '/assets/icon.jpg',
  '/assets/hero.jpg',
  '/assets/latte.jpg',
  '/assets/frappe.jpg',
  '/assets/matcha.jpg',
  '/assets/reposteria.jpg',
  '/assets/chilaquiles.jpg',
  '/assets/panini.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/') || event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
