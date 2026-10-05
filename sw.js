/* Service worker de Olivar: permite abrir la app sin cobertura.
   Cuando cambies algún archivo de la app, sube el número de VERSION. */
const VERSION = "olivar-v1";
const SHELL = [
  "/", "/app.js", "/config.js", "/manifest.webmanifest",
  "/vendor/leaflet.js", "/vendor/leaflet.css", "/vendor/supabase.js",
  "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png", "/icons/favicon-32.png"
];
const FONTS = "olivar-fuentes";
const TILES = "olivar-mapa";
const MAX_TILES = 600;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keep = [VERSION, FONTS, TILES];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", e => { if (e.data === "skipWaiting") self.skipWaiting(); });

async function trim(cacheName, max){
  const c = await caches.open(cacheName); const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Nunca guardar en caché las llamadas a Supabase (datos y sesión)
  if (url.hostname.endsWith("supabase.co") || url.hostname.endsWith("supabase.in")) return;

  // Fuentes de Google: primero caché
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req); if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res;
    }));
    return;
  }

  // Teselas del mapa (foto aérea y catastro): red y, sin cobertura, las ya vistas
  if (url.hostname.endsWith("ign.es") || url.hostname.endsWith("catastro.meh.es") || url.hostname.endsWith("catastro.hacienda.gob.es")) {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      try {
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") { c.put(req, res.clone()); trim(TILES, MAX_TILES); }
        return res;
      } catch (err) {
        const hit = await c.match(req); if (hit) return hit; throw err;
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Páginas: red primero (para recibir actualizaciones) y si no hay cobertura, la guardada
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put("/", copy)); return res;
    }).catch(() => caches.match("/")));
    return;
  }

  // Resto de archivos de la app: caché y actualización en segundo plano
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req);
    const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
