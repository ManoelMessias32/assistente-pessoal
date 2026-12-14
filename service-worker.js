// Meu Negócio IA — service worker
// Cache apenas do app shell (arquivos do próprio app). Nenhum dado do
// usuário ou resposta de API é cacheado aqui; os dados ficam no
// localStorage do aparelho.

const CACHE_VERSION = 'v12';
const CACHE_NAME = 'meu-negocio-ia-' + CACHE_VERSION;

// Caminhos relativos: funcionam na raiz e em subpasta (GitHub Pages).
const APP_SHELL = [
  './',
  './index.html',
  './privacidade.html',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Só GET da própria origem entra no cache. O resto (CDNs, APIs,
  // fontes) segue direto para a rede, sem cache.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Chamadas de IA na nuvem (/api/*) nunca entram no cache.
  if (url.pathname.includes('/api/')) return;

  const isNavigation = request.mode === 'navigate'
    || url.pathname.endsWith('/')
    || url.pathname.endsWith('/index.html');

  if (isNavigation) {
    // Network-first: versão nova aparece assim que houver internet;
    // sem internet, abre a cópia guardada.
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true })
          .then((cached) => cached || caches.match('./', { ignoreSearch: true })))
    );
    return;
  }

  const isAppShellFile = url.pathname.endsWith('/manifest.webmanifest')
    || url.pathname.endsWith('/privacidade.html')
    || url.pathname.endsWith('/icon.svg');

  if (isAppShellFile) {
    // Cache-first com atualização em segundo plano.
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
  // Qualquer outro arquivo da origem: rede normal, sem cache.
});
