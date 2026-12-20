/*
 * AdvancePocket — Service Worker
 * 1) Fonctionnement hors-ligne (cache de tous les fichiers de l'app)
 * 2) Isolation cross-origin (COOP/COEP) ajoutée à chaque réponse :
 *    le cœur mGBA utilise des threads (SharedArrayBuffer), ce qui l'exige.
 *    Cela permet d'héberger l'app sur GitHub Pages, qui ne permet pas
 *    de définir ces en-têtes.
 */
const VERSION = 'advance-pocket-v1.2.0';

const FICHIERS_APP = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/controls.js',
  './js/storage.js',
  './js/zip.js',
  './js/catalogue.js',
  './js/icones.js',
  './js/ui.js',
  './core/mgba.wrapper.js',
  './core/mgba.js',
  './core/mgba.wasm',
  './core/mgba.data',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(FICHIERS_APP))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

function avecIsolation(reponse) {
  if (!reponse || reponse.status === 0) return reponse;
  const entetes = new Headers(reponse.headers);
  entetes.set('Cross-Origin-Opener-Policy', 'same-origin');
  entetes.set('Cross-Origin-Embedder-Policy', 'require-corp');
  entetes.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(reponse.body, {
    status: reponse.status,
    statusText: reponse.statusText,
    headers: entetes,
  });
}

self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET') return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return;
  if (requete.cache === 'only-if-cached' && requete.mode !== 'same-origin') return;

  // Stratégie : réseau d'abord (pour recevoir les mises à jour), cache en secours.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const reseau = await fetch(requete);
      if (reseau && reseau.ok) cache.put(requete, reseau.clone()).catch(() => {});
      return avecIsolation(reseau);
    } catch (e) {
      const enCache = await cache.match(requete, { ignoreSearch: true });
      if (enCache) return avecIsolation(enCache);
      if (requete.mode === 'navigate') {
        const index = await cache.match('./index.html');
        if (index) return avecIsolation(index);
      }
      return new Response('Hors ligne', { status: 503 });
    }
  })());
});
