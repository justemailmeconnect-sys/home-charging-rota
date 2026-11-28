/* Home Charging Rota service worker.
   The page itself is fetched from the network first, so a new version reaches everyone the next time they
   open the app; the saved copy is used only when there is no connection. Live data never goes through here:
   it comes straight from the database. */
/* Push notifications: Firebase Cloud Messaging shows alerts sent by the server while the app is closed.
   The web config below is the same public config as firebase-config.json. */
try {
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  firebase.initializeApp({
    apiKey: 'AIzaSyDuuvh56AmUXIUpZqCtccXX0W0ohVM0wwc', authDomain: 'home-charging-rota.firebaseapp.com', projectId: 'home-charging-rota',
    storageBucket: 'home-charging-rota.firebasestorage.app', messagingSenderId: '802824197054', appId: '1:802824197054:web:840f5352a71953b22d5fef'
  });
  firebase.messaging();
} catch (e) { /* offline when the worker starts: alerts resume next time */ }
const CACHE = 'rota-shell-v3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/badge-96.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;   // database and fonts go straight to the network
  if (url.pathname.endsWith('firebase-config.json')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
});
