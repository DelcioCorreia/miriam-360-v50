// Service worker: guarda a aplicação (não os dados) para funcionar offline.
// Pedidos ao Supabase nunca passam pela cache.
const VERSION = 'miriam360-v50.0.39';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './css/tema.css', './css/print.css', './fonts/inter.woff2',
  './icons/rh360-192.png', './icons/rh360-512.png', './icons/rh360-maskable-512.png',
  './js/app.js', './js/config.js',
  './js/core/api.js', './js/core/dom.js', './js/core/format.js', './js/core/idb.js', './js/core/store.js',
  './js/domain/catalog.js', './js/domain/documents.js', './js/domain/logic.js', './js/domain/stores.js',
  './js/ui/icons.js', './js/ui/shell.js', './js/ui/widgets.js',
  './js/views/analytics.js', './js/views/backoffice.js', './js/views/common.js', './js/views/dashboard.js', './js/views/gemini.js', './js/views/login.js',
  './js/views/overview.js', './js/views/payroll.js', './js/views/people.js', './js/views/person.js', './js/views/records.js', './js/views/revenue.js',
  './js/views/rh.js', './js/views/schedule.js',
  './vendor/html2canvas.min.js', './vendor/jspdf.umd.min.js'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Rede primeiro (versão mais recente), cache como recurso offline.
// cache: 'no-cache' obriga o navegador a confirmar com o servidor se há versão nova
// (o GitHub Pages deixa os ficheiros 10 minutos em cache, o que atrasava as atualizações).
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: 'no-cache' }).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(VERSION).then(c => c.put(event.request, copy)); }
    return response;
  }).catch(() => caches.match(event.request, { ignoreSearch: true }).then(hit => hit || caches.match('./index.html'))));
});
