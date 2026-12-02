// Service worker mínimo: só torna o app instalável (PWA).
// Não guarda dados nem páginas em cache — tudo vem sempre do servidor, evitando dados desatualizados.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
