// Per-deploy build stamp — scripts/stamp-sw.mjs replaces the placeholder at
// build time so EVERY deploy changes this file's bytes. Browsers only run the
// SW update cycle (→ the "New version available" refresh toast) when sw.js
// changes; before this stamp, only manual CACHE_NAME bumps triggered it and
// most deploys shipped silently to long-lived sessions.
const BUILD_STAMP = "__TROPOS_BUILD__";
// The shell cache is one deploy's, named by its build: activate deletes
// every other name, so a deploy's chunks go with it rather than piling up
// beside the next one's, to be cut by the size trim in arbitrary order.
const CACHE_NAME = `tropos-v14-${BUILD_STAMP}`;
// Derived from the SW's own URL so the one file works whether it's served at
// /Maiin/sw.js (GitHub Pages) or /sw.js (Firebase Hosting, served at root —
// which is what makes OAuth same-origin with the auth handler on iOS Safari).
const BASE_PATH = self.location.pathname.replace(/sw\.js$/, "");

// ── FCM background push (packet 17) ──────────────────────────────────────
// This canonical worker now also handles background push, so offline caching
// and FCM share ONE registration/scope. The notificationclick listener is
// installed BEFORE importScripts so a tap is never dropped while the Firebase
// Messaging library loads. Config travels in the worker URL's query string
// (a static worker can't read import.meta.env); a build with no Firebase
// config (or a temporarily-unreachable CDN) still installs for offline caching.
const ICON = BASE_PATH + "icons/icon-192x192.png";

// Only destinations our senders use may navigate an app window: the fixed
// pages, and a post, a Space post or a person by a plain id (App1 Q18).
// src/lib/nativePushRoute.ts is the iPhone's copy of the same rule.
function pushRoute(requested) {
  if (requested === "/social" || requested === "/social?tab=together")
    return "/social?tab=together";
  if (["/program", "/review", "/league"].includes(requested)) return requested;
  const id = "[A-Za-z0-9_-]{1,128}";
  const allowed = [
    new RegExp(`^/activity/${id}(?:\\?comments=1)?$`),
    new RegExp(`^/space/${id}/post/${id}(?:\\?comments=1)?$`),
    new RegExp(`^/user/${id}$`),
  ];
  return typeof requested === "string" &&
    allowed.some((pattern) => pattern.test(requested))
    ? requested
    : "/";
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = pushRoute(event.notification.data?.route);
  const target = new URL(BASE_PATH.replace(/\/$/, "") + route, self.location.origin).href;
  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windows) => {
        for (const client of windows) {
          const url = new URL(client.url);
          if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) continue;
          if (typeof client.navigate !== "function" || typeof client.focus !== "function") continue;
          try {
            const navigated = await client.navigate(target);
            return await (navigated || client).focus();
          } catch {
            // A closing window may reject navigation; open the destination below.
          }
        }
        if (clients.openWindow) return clients.openWindow(target);
      })
  );
});

const fcmParams = new URL(self.location).searchParams;
const fcmConfig = {
  apiKey: fcmParams.get("apiKey") || "",
  authDomain: fcmParams.get("authDomain") || "",
  projectId: fcmParams.get("projectId") || "",
  storageBucket: fcmParams.get("storageBucket") || "",
  messagingSenderId: fcmParams.get("messagingSenderId") || "",
  appId: fcmParams.get("appId") || "",
};

if (
  fcmConfig.apiKey &&
  fcmConfig.projectId &&
  fcmConfig.messagingSenderId &&
  fcmConfig.appId
) {
  try {
    importScripts(
      "https://www.gstatic.com/firebasejs/12.14.0/firebase-app-compat.js"
    );
    importScripts(
      "https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging-compat.js"
    );
    firebase.initializeApp(fcmConfig);
    firebase.messaging().onBackgroundMessage((payload) => {
      const data = payload.data || {};
      const notification = payload.notification || {};
      const title = data.title || notification.title || "Tropos";
      return self.registration.showNotification(title, {
        body: data.body || notification.body || "",
        icon: ICON,
        badge: ICON,
        data,
        // A social push in the person's quiet hours arrives silently.
        silent: data.silent === "1",
      });
    });
  } catch (error) {
    // FCM setup must not make offline caching unavailable if the CDN fails.
    console.warn("[push] FCM worker setup skipped", error);
  }
}

const MAX_CACHE_ENTRIES = 150;

// Public exercise art is downloaded on demand, separately from the app shell.
// Filenames may be reused, so the build stamp invalidates old artwork caches.
const ART_CACHE_NAME = `${CACHE_NAME}-form-art-${BUILD_STAMP}`;
const ART_MAX_ENTRIES = 48;
const ART_MAX_BYTES = 24 * 1024 * 1024;
const ART_MAX_FILE_BYTES = 2 * 1024 * 1024;
let artWriteQueue = Promise.resolve();

function storeFormArtwork(request, response) {
  // Serialize writes and eviction so parallel preloads cannot exceed the budget.
  artWriteQueue = artWriteQueue.catch(() => {}).then(async () => {
    if (response.status !== 200 || response.redirected ||
        !response.headers.get("content-type")?.startsWith("image/")) return;
    const data = await response.arrayBuffer();
    if (!data.byteLength || data.byteLength > ART_MAX_FILE_BYTES) return;
    const cache = await caches.open(ART_CACHE_NAME);
    const headers = new Headers(response.headers);
    headers.delete("content-encoding");
    headers.set("content-length", String(data.byteLength));
    headers.set("x-tropos-art-bytes", String(data.byteLength));
    await cache.delete(request);
    await cache.put(request, new Response(data, { status: 200, headers }));
    const keys = await cache.keys();
    const sizes = await Promise.all(keys.map(async (key) => {
      const entry = await cache.match(key);
      const size = Number(entry?.headers.get("x-tropos-art-bytes"));
      return Number.isFinite(size) && size > 0 ? size : ART_MAX_FILE_BYTES;
    }));
    let total = sizes.reduce((sum, size) => sum + size, 0);
    let count = keys.length;
    for (let i = 0; count > ART_MAX_ENTRIES || total > ART_MAX_BYTES; i++) {
      await cache.delete(keys[i]);
      total -= sizes[i];
      count--;
    }
  }).catch(() => {
    // Quota/storage failures must not prevent displaying a network response.
  });
  return artWriteQueue;
}

const STATIC_ASSETS = [
  BASE_PATH,
  BASE_PATH + "index.html",
  BASE_PATH + "manifest.json",
];

// Install: cache static assets. The HTML entries are fetched no-store so
// the precached SPA shell (the offline fallback) can't be a stale index
// pointing at deleted asset hashes — same staleness that blanks the app
// online (see the navigation handler).
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        STATIC_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: "no-store" }))
        )
      )
    )
  );
  self.skipWaiting();
});

// Activate: clean old caches and limit cache size
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== ART_CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => {
      // Trim cache to MAX_CACHE_ENTRIES
      return caches.open(CACHE_NAME).then((cache) => {
        return cache.keys().then((requests) => {
          if (requests.length > MAX_CACHE_ENTRIES) {
            const toDelete = requests.slice(0, requests.length - MAX_CACHE_ENTRIES);
            return Promise.all(toDelete.map((req) => cache.delete(req)));
          }
        });
      });
    })
  );
  self.clients.claim();
});

// Fetch handler
self.addEventListener("fetch", (event) => {
  // Skip non-GET requests
  if (event.request.method !== "GET") return;

  // Skip Firebase/API and external API requests
  const url = new URL(event.request.url);
  // Run before the broad Firebase-host skip: these are our own public files,
  // even on Firebase Hosting. No API, account data or external origin is cached.
  if (url.origin === self.location.origin &&
      url.pathname.startsWith(BASE_PATH + "form-frames/") &&
      /\.(webp|png|avif)$/.test(url.pathname)) {
    const task = (async () => {
      const cached = await caches.open(ART_CACHE_NAME)
        .then((cache) => cache.match(event.request)).catch(() => undefined);
      return { response: cached || await fetch(event.request, { cache: "no-cache" }), cached: Boolean(cached) };
    })();
    const write = task.then(({ response, cached }) =>
      cached ? undefined : storeFormArtwork(event.request, response.clone())
    ).catch(() => {});
    event.waitUntil(write);
    event.respondWith(task.then(({ response }) => response));
    return;
  }
  // Hosting serves Firebase's auth/config helpers from the app's own origin.
  // Let the browser handle those reserved endpoints, including OAuth replies.
  if (url.origin === self.location.origin && url.pathname.startsWith("/__/")) {
    return;
  }
  // The unsubscribe link in an email (App1 Q55) is a function's page, not a
  // route of the app: taken by the rule below it would be kept as the shell
  // and open offline in place of the app, and its address holds the
  // person's unsubscribe token. The browser has it, uncached.
  if (url.origin === self.location.origin &&
      url.pathname.startsWith(BASE_PATH + "email/")) {
    return;
  }
  // A firebaseapp.com hostname can also be the app itself. Only external API
  // requests belong in this skip-list; same-origin assets and routes need the
  // offline cache just as they do on web.app, a custom domain, or Pages.
  if (url.origin !== self.location.origin && (
    url.hostname.includes("firebaseio.com") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("firebase") ||
    url.hostname.includes("identitytoolkit") ||
    url.hostname.includes("openfoodfacts.org") ||
    url.hostname.includes("stripe.com") ||
    url.hostname.includes("generativelanguage") ||
    // The basemap (src/lib/basemap.ts's BASEMAP_ORIGIN): its styles, tiles
    // and glyphs carry long-lived HTTP caching of their own. Taken by the
    // network-first rule below, each would be fetched no-store, past
    // that caching, and kept here: hundreds of tiles for one run's map.
    url.hostname === "tiles.openfreemap.org" ||
    // Firebase EMULATOR suite (auth 9099 / firestore 8080 / storage
    // 9199): a loopback origin that is NOT the app's own origin. The
    // production skip-list above matches production hostnames only, so
    // emulator traffic used to fall through to the network-first branch
    // below — whose cache.put(clone) never resolves on a Firestore
    // WebChannel long-poll (an infinite stream), pinning that
    // connection until Chrome's 6-per-origin pool is exhausted and
    // every later emulator request hangs. Surfaced by the two-account
    // offline-queue E2E, the first spec to drive one browser context
    // through enough page sessions to drain the pool.
    url.hostname === "127.0.0.1" || url.hostname === "localhost"
  )) {
    return;
  }

  // Video is the browser's, not the worker's. A <video> fetches with a
  // Range header and expects a 206 back; a cached 200 body handed to a
  // Range request is what makes Safari refuse to play at all. The
  // browser's own HTTP cache handles repeat visits.
  if (url.pathname.match(/\.(mp4|webm)$/)) return;

  // Cache-first for Vite-hashed assets (immutable — URL changes when content
  // changes). Before the image and font rule below: the hashed fonts and
  // images under assets/ are as immutable as the scripts, and that rule
  // would refetch each one on every visit.
  if (url.pathname.startsWith(BASE_PATH + "assets/")) {
    const task = caches.match(event.request).then((cached) =>
      cached
        ? { response: cached, clone: null }
        : fetch(event.request).then((response) => ({
            response,
            clone: response.status === 200 ? response.clone() : null,
          }))
    );
    const write = task
      .then(({ clone }) => {
        if (!clone) return;
        return caches.open(CACHE_NAME).then(async (cache) => {
          await cache.put(event.request, clone);
          const requests = await cache.keys();
          if (requests.length > MAX_CACHE_ENTRIES) {
            const pinned = new Set(
              STATIC_ASSETS.map((p) => new URL(p, self.location.origin).href)
            );
            let excess = requests.length - MAX_CACHE_ENTRIES;
            for (const req of requests) {
              if (excess <= 0) break;
              if (pinned.has(req.url)) continue;
              await cache.delete(req);
              excess--;
            }
          }
        });
      })
      .catch(() => {});
    event.waitUntil?.(write);
    event.respondWith(task.then(({ response }) => response));
    return;
  }

  // Stale-while-revalidate for fonts and images
  if (url.pathname.match(/\.(woff2?|ttf|otf|png|jpe?g|gif|svg|webp|ico|avif)$/)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        const fetchPromise = fetch(event.request).then((response) => {
          if (response.status === 200) cache.put(event.request, response.clone());
          return response;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    );
    return;
  }

  // Network-first for everything else (HTML navigations included). Use
  // `cache: "no-store"` so the browser HTTP cache can NEVER hand back a
  // stale index.html: a stale index references Vite asset hashes that the
  // latest deploy already replaced, so the entry chunk 404s and the app
  // boots to a blank screen (unrecoverable — the entry script isn't a lazy
  // chunk, so lazyRetry can't catch it). Always fetching a fresh document
  // guarantees its asset refs exist on the server. Falls back to the
  // cached index only when truly offline.
  event.respondWith(
    fetch(event.request, { cache: "no-store" })
      .then((response) => {
        if (response.status === 200) {
          const responseClone = response.clone();
          // A route of the app is the shell itself (Hosting answers every
          // one with index.html), so it is kept as the shell the offline
          // fallback below reads, not once per route visited. That also
          // puts the shell back after anything cleared the cache. A real
          // page (legal/*.html) is kept under its own address.
          const isShell =
            event.request.mode === "navigate" &&
            !url.pathname.endsWith(".html") &&
            url.origin === self.location.origin &&
            (response.headers.get("content-type") || "").includes("text/html");
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(isShell ? BASE_PATH + "index.html" : event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;

          // For navigation requests, return the cached index.html (SPA)
          if (event.request.mode === "navigate") {
            return caches.match(BASE_PATH + "index.html");
          }

          return new Response("Offline", {
            status: 503,
            statusText: "Offline",
          });
        });
      })
  );
});

