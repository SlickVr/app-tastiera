// Service worker: rende l'app utilizzabile offline una volta aperta.
// Strategia "prima la rete": se c'è connessione si prende sempre la versione aggiornata,
// altrimenti si usa la copia in cache. Cambiare VERSION a ogni rilascio.
const VERSION = 'tastiera-0.1.4';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/midifile.js',
  'js/song.js',
  'js/player.js',
  'js/renderer.js',
  'js/midi-io.js',
  'js/synth.js',
  'js/storage.js',
  'js/backup.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })),
  );
});
