/**
 * ============================================================================
 * ATEST PLATFORMASI — SERVICE WORKER (PWA VA OFFLINE KESHLASH TIZIMI v9.1)
 * ============================================================================
 * Network-First (Avval Tarmoq, Offline bo'lganda Kesh) strategiyasi:
 * Netlify hostingida kod yangilanganda foydalanuvchilarga doimo eng yangi
 * HTML/CSS/JS fayllar yetib borishini va eski kesh sababli oq ekran
 * yuzaga kelmasligini kafolatlaydi. Internet uzilganda esa keshdan ishlaydi.
 * ============================================================================
 */

const CACHE_NAME = "atest-static-cache-v9.3";
const STATIC_ASSETS = [
    "./",
    "./index.html",
    "./css/style.css",
    "./js/config.js",
    "./js/sound.js",
    "./js/storage.js",
    "./js/importer.js",
    "./js/state.js",
    "./js/app.js"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(STATIC_ASSETS).catch(() => {});
        })
    );
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys
                    .filter((key) => key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            );
        })
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    let url;
    try {
        url = new URL(req.url);
    } catch (e) {
        return;
    }

    // Supabase API, Auth va Realtime so'rovlarini hech qachon Service Worker keshidan o'tkazmaymiz
    if (url.hostname.includes("supabase.co")) {
        return;
    }

    // Network-First strategiyasi: avval tarmoqdan eng yangi faylni olamiz va keshni yangilaymiz,
    // faqat internet uzilgan (offline) holatdagina keshdagi nusxani qaytaramiz.
    event.respondWith(
        fetch(req)
            .then((networkResponse) => {
                if (
                    networkResponse &&
                    networkResponse.status === 200 &&
                    (networkResponse.type === "basic" || networkResponse.type === "cors")
                ) {
                    const copy = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(req, copy).catch(() => {});
                    });
                }
                return networkResponse;
            })
            .catch(() => {
                return caches.match(req).then((cachedResponse) => {
                    if (cachedResponse) return cachedResponse;
                    if (req.mode === "navigate") {
                        return caches.match("./index.html");
                    }
                    return new Response("Offline", { status: 503, statusText: "Offline" });
                });
            })
    );
});
