const CACHE_NAME = "vm-shell-v2";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(["/icon.svg"]).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function offlineFallbackResponse() {
  return new Response("Sin conexión. Vuelve a intentarlo cuando tengas señal.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Nunca cachear API, admin ni dominios externos (como R2 o Vercel Blob)
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/admin")
  ) {
    return;
  }

  // Para /grabar/*: Network-First con respaldo en caché para reflejar enlaces
  // revocados o frases editadas cuando hay señal, y limpiar caché si devuelve 404/410.
  if (url.pathname.startsWith("/grabar/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const res = await fetch(req);
          if (res && res.ok && res.type === "basic") {
            cache.put(req, res.clone());
          } else if (res && (res.status === 404 || res.status === 410)) {
            await cache.delete(req);
          }
          return res;
        } catch {
          const cached = await cache.match(req);
          return cached || offlineFallbackResponse();
        }
      })
    );
    return;
  }

  // Solo cachear estáticos de _next y recursos locales (Cache-First con revalidación)
  const shouldCache =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.webmanifest";

  if (!shouldCache) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const networkPromise = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() => cached || offlineFallbackResponse());

      return cached || networkPromise;
    })
  );
});
