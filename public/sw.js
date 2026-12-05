/* Service worker de Voz Miskito (v3). Sin dependencias, ~3 KB.
 *
 * Qué guarda:
 *  - Estáticos versionados de Next (`/_next/static/*`, nombre con hash): caché primero, máx. 120 entradas.
 *  - Página del grabador `/grabar/<token>`: red primero (con tiempo límite) y respaldo en caché para
 *    abrir sin conexión con las frases ya cargadas. Solo respuestas 200 propias. Si el servidor dice
 *    404/410 (enlace revocado) se borra la copia. Máx. 3 enlaces guardados en este teléfono.
 *  - Icono y manifiesto.
 * Qué NUNCA guarda: `/api/*` (subidas, sesiones, audios), `/admin*`, otros dominios (R2/Blob),
 *  peticiones que no sean GET, peticiones con Range (audio) ni navegaciones internas de React (RSC).
 * Actualización segura: cachés con versión; al activar se borran las de versiones anteriores.
 *  La página siempre se pide primero a la red, así una versión nueva trae sus propios archivos.
 */
const VERSION = "v3";
const STATIC_CACHE = `vm-static-${VERSION}`;
const PAGES_CACHE = `vm-pages-${VERSION}`;
const KEEP = [STATIC_CACHE, PAGES_CACHE];
const MAX_STATIC = 120;
const MAX_PAGES = 3;
const NETWORK_TIMEOUT_MS = 9000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(["/icon.svg", "/manifest.webmanifest"]).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  // cache.keys() conserva el orden de inserción: se borran las más antiguas
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function offlineResponse() {
  return new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>" +
      "<title>Sin conexión</title><body style='font:17px system-ui;padding:24px'>" +
      "<h1 style='font-size:24px'>Sin conexión.</h1><p>Vuelve a abrir el enlace cuando tengas señal. " +
      "Tus grabaciones guardadas siguen en el teléfono.</p>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function recorderPage(event) {
  const req = event.request;
  const cache = await caches.open(PAGES_CACHE);
  // Clave sin query: nunca se guarda la misma página con parámetros distintos
  const key = new URL(req.url);
  key.search = "";
  const network = fetch(req);
  try {
    const res = await withTimeout(network, NETWORK_TIMEOUT_MS);
    if (res.ok && res.type === "basic") {
      const copy = res.clone();
      event.waitUntil(cache.put(key.href, copy).then(() => trimCache(PAGES_CACHE, MAX_PAGES)));
    } else if (res.status === 404 || res.status === 410) {
      event.waitUntil(cache.delete(key.href));
    }
    return res;
  } catch {
    const cached = await cache.match(key.href);
    if (cached) return cached;
    // Sin copia: seguir esperando a la red (red muy lenta) o mostrar aviso
    try {
      return await network;
    } catch {
      return offlineResponse();
    }
  }
}

async function staticAsset(event) {
  const req = event.request;
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok && res.type === "basic") {
      const copy = res.clone();
      event.waitUntil(cache.put(req, copy).then(() => trimCache(STATIC_CACHE, MAX_STATIC)));
    }
    return res;
  } catch {
    return new Response("", { status: 503 });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path === "/api" || path.startsWith("/admin")) return;
  if (req.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  if (path.startsWith("/_next/static/") || path === "/icon.svg" || path === "/manifest.webmanifest") {
    event.respondWith(staticAsset(event));
    return;
  }
  if (path.startsWith("/grabar/") && req.mode === "navigate") {
    event.respondWith(recorderPage(event));
  }
});

// Background Sync (Chrome Android): al volver la red, avisar a la página para que envíe la cola.
self.addEventListener("sync", (event) => {
  if (event.tag !== "vm-upload") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      clients.forEach((c) => c.postMessage("vm-sync"));
    })
  );
});
