// Service worker: deixa o app instalável e abre mais rápido.
// Guarda SÓ os arquivos do aplicativo (telas, estilos, imagens). Dados (/api) vêm sempre do servidor.
// Ao publicar uma versão nova, altere VERSAO (igual a public/js/versao.js).
const VERSAO = '1.2.13';
const CACHE = 'ms-oficina-' + VERSAO;
const ESSENCIAIS = ['/', '/app.css', '/js/app.js', '/js/comum.js', '/js/versao.js', '/logo.webp', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ESSENCIAIS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'atualizar') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const chave = req.mode === 'navigate' ? '/' : req;
  // stale-while-revalidate: responde do cache na hora e atualiza em segundo plano
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const guardado = await cache.match(chave);
    const daRede = fetch(req).then((r) => { if (r.ok && r.type === 'basic') cache.put(chave, r.clone()); return r; }).catch(() => null);
    if (guardado) { e.waitUntil(daRede); return guardado; }
    return (await daRede) || new Response('Sem conexão', { status: 503 });
  })());
});
