// Minimal pass-through Service Worker for PWA installability.
// Intentionally does NOT cache API routes, SSE streams, auth, or sandbox proxies.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Always let the browser handle requests normally.
});
