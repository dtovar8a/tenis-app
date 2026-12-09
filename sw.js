// Service worker: cachea la "cáscara" de la app (HTML, CSS, JS, iconos) para que
// arranque como una app y funcione sin conexión. Los datos (API de GitHub) NO se
// cachean aquí: necesitan el token y deben ir siempre frescos.

const CACHE = 'tenis-app-v3';
const SHELL = [
  './', './index.html', './css/estilos.css',
  './js/app.js', './js/github.js', './js/datos.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Solo gestionamos los ficheros propios (mismo origen). Todo lo demás (GitHub, iSquad) va directo a la red.
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // Red primero: así cualquier actualización de la app se ve al recargar. Si no hay
  // conexión, se usa la copia cacheada (modo app sin conexión).
  e.respondWith(
    fetch(e.request).then(res => {
      const copia = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request))
  );
});
