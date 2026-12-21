
const CACHE_NAME = "nebenkosten-app-v4";

// Install: Neue Version sofort aktivieren
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

// Activate: Alte App-Caches löschen
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();

      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith("nebenkosten-app-") && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );

      await self.clients.claim();
    })()
  );
});

// Fetch: Immer aktuelle App-Seite vom Server laden
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Nur eigene GET-Anfragen behandeln
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  // HTML-Seiten: Netzwerk zuerst, Cache nur als Offline-Fallback
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request, { cache: "no-store" });

          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put("/", response.clone());
          }

          return response;
        } catch (error) {
          const cached = await caches.match("/");
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // Nur gebaute App-Dateien zwischenspeichern
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);

        if (cached) return cached;

        const response = await fetch(request);

        if (response.ok) {
          await cache.put(request, response.clone());
        }

        return response;
      })()
    );
  }
});
