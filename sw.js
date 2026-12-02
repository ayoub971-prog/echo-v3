const CACHE = 'echo-shell-v17';
const CORE = [
  './', './index.html', './manifest.webmanifest',
  './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
  './fonts/Fraunces-latin.woff2', './fonts/Outfit-latin.woff2',
  './convert.js', './convert-worker.js', './lame.min.js',
  './js/ab-loop.js', './js/writeout.js',
  './reader.html', './js/reader-core.js', './js/reader-import.js', './js/reader-app.js', './vendor/fflate/fflate.min.js'
];
// Nur nice-to-have: PDF-Bibliothek (1,8 MB) – fehlschlagen darf das Update nicht verhindern.
const OPTIONAL = ['./vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE)
    .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))
      .then(() => Promise.all(OPTIONAL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))))
    .then(() => self.skipWaiting())
));
// Alte Caches (z. B. echo-shell-v1) löschen, sonst liefert caches.match() weiter die alte Version.
self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => {
      // Nur bei Seitenaufrufen auf eine Seite zurückfallen – nie ein Skript/Bild durch index.html ersetzen.
      if (e.request.mode !== 'navigate') return Response.error();
      return caches.match(u.pathname.endsWith('/reader.html') ? './reader.html' : './index.html');
    }))
  );
});
