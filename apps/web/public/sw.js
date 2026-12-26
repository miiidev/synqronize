const STATIC_CACHE_NAME = "synqronize-static-v3";
const API_CACHE_NAME = "synqronize-api-v1";
const APP_SHELL_URLS = ["/", "/manifest.webmanifest", "/icons/icon-192.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const active = new Set([STATIC_CACHE_NAME, API_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !active.has(key)).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

function classifyRequest(request, url) {
  if (request.method.toUpperCase() !== "GET") {
    return "network-only";
  }
  if (url.pathname === "/api/health" || url.pathname.startsWith("/socket.io")) {
    return "network-only";
  }
  if (url.pathname.startsWith("/api/")) {
    return "network-first-api";
  }
  if (
    request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname.endsWith(".html")
  ) {
    return "network-first-navigation";
  }
  return "cache-first-static";
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  const strategy = classifyRequest(request, url);
  if (strategy === "network-only") {
    return;
  }

  if (strategy === "network-first-api") {
    event.respondWith(
      caches.open(API_CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cached = await cache.match(request);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("X-Synqronize-Cache", "HIT");
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers,
            });
          }
          return new Response(
            JSON.stringify({ error: "Offline and no cached data available.", offline: true }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          );
        }
      })
    );
    return;
  }

  if (strategy === "network-first-navigation") {
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cached = await cache.match(request);
          if (cached) {
            return cached;
          }
          return new Response("Offline", { status: 503 });
        }
      })
    );
    return;
  }

  event.respondWith(
    caches.open(STATIC_CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) {
        return cached;
      }
      const response = await fetch(request);
      const contentType = response.headers.get("Content-Type") || "";
      if (response.ok && !contentType.includes("text/html")) {
        cache.put(request, response.clone());
      }
      return response;
    })
  );
});
