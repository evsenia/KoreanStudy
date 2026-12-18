
const CACHE_PREFIX = "korean-study-";
const CACHE_NAME = "korean-study-v0.5.7-cards2";

const FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./storage.js",
    "./speech.js",
    "./training.js",
    "./grammar.js", "./listening.js", "./listening.css",
    "./training.css",
    "./flashcards.js", "./flashcards.css", "./dictionaries/defaults.js", "./audio/index.js",
    "./config.js", "./auth.js", "./sync.js", "./migration.js", "./backup.js", "./sync.css",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png"
].map(path => /\.(js|css)$/.test(path) ? path + (path === "./flashcards.js" ? "?v=0.5.7-cards2" : "?v=0.5.7-test") : path);
// Сохранение файлов приложения

self.addEventListener("install", event => {

    event.waitUntil(

        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(FILES.map(path => new Request(new URL(path, self.registration.scope), { cache: "reload" }))))
            .then(() => self.skipWaiting())

    );
});

// Удаление устаревшего кэша

self.addEventListener("activate", event => {

    event.waitUntil(

        caches.keys()
            .then(keys => Promise.all(

                keys
                    .filter(key =>
                        key.startsWith(CACHE_PREFIX) &&
                        key !== CACHE_NAME
                    )
                    .map(key => caches.delete(key))

            ))
            .then(() => self.clients.claim())

    );
});

// Загрузка файлов из интернета
// или из локального кэша

self.addEventListener("fetch", event => {

    const request = event.request;

    if (request.method !== "GET") {
        return;
    }

    if (!request.url.startsWith(
        self.registration.scope
    )) {
        return;
    }

    event.respondWith(

        fetch(request, { cache: "no-cache" })

            .then(async response => {

                if (!response.ok && response.status >= 500) throw new Error("Server unavailable");
                if (response.ok) {

                    const cache =
                        await caches.open(CACHE_NAME);

                    await cache.put(
                        request,
                        response.clone()
                    );
                }

                return response;

            })

            .catch(async () => {

                const cache =
                    await caches.open(CACHE_NAME);

                const saved = await cache.match(request);

                if (saved) {
                    return saved;
                }

                if (request.mode === "navigate") {
                    return cache.match("./index.html");
                }

                return Response.error();

            })

    );
});
