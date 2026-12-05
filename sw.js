/* Service worker: guarda la app para abrirla sin conexión.
   Al cambiar cualquier archivo de la app, subir VERSION (y "version" en config.json). */
var VERSION = 'inventario-v1.0.0';
var APP = [
  './',
  './index.html',
  './css/app.css',
  './js/iconos.js',
  './js/db.js',
  './js/api.js',
  './js/xlsx.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(APP); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (claves) {
      return Promise.all(claves.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* Actualización controlada: la app pide activar la versión nueva cuando la persona toca "Actualizar" */
self.addEventListener('message', function (e) {
  if (e.data === 'activar') self.skipWaiting();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // el Apps Script va siempre por la red

  // config.json: red primero, copia guardada como respaldo
  if (url.pathname.slice(-12) === '/config.json') {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then(function (r) {
        var copia = r.clone();
        caches.open(VERSION).then(function (c) { c.put('./config.json', copia); });
        return r;
      }).catch(function () { return caches.match('./config.json'); })
    );
    return;
  }

  // Resto de la app: primero la copia guardada
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (r) {
      if (r) return r;
      if (req.mode === 'navigate') return caches.match('./index.html').then(function (i) { return i || fetch(req); });
      return fetch(req);
    })
  );
});
