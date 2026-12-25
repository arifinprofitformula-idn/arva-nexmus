const CACHE_NAME = "arva-nexmus-pwa-v54";
const APP_SHELL = [
  "/",
  "/kontak",
  "/kebijakan-refund",
  "/kebijakan-privasi",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/landing.css",
  "/legal.css",
  "/styles.css",
  "/affiliate.css",
  "/admin-affiliate.css",
  "/qr.js",
  "/app.js",
  "/portal.js",
  "/admin-portal.js",
  "/affiliate.js",
  "/admin-affiliate.js",
  "/digital-products.js?v=7",
  "/digital-products.css?v=5",
  "/academy.js?v=39",
  "/manifest.webmanifest",
  "/brand/arva-nexmus-logo-square.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.pathname.startsWith("/downloads/")) {
    return; // Biarkan browser mengunduh file APK/EXE langsung tanpa di-cache SW
  }

  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({ ok: false, message: "Offline — tidak dapat terhubung ke server." }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          )
      )
    );
    return;
  }

  if (request.mode === "navigate" || url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
  }
});
