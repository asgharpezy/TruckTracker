self.importScripts("./service-worker-assets.js");

const prefix = "trucktracker-";
const cacheName = prefix + self.assetsManifest.version;
const scope = self.registration.scope;
const assets = new Map(self.assetsManifest.assets
    .filter(asset => !asset.url.endsWith(".map"))
    .map(asset => [new URL(asset.url, scope).href, asset]));

self.addEventListener("install", event => {
    event.waitUntil(caches.open(cacheName).then(cache =>
        cache.addAll([...assets].map(([url, asset]) => new Request(url, {
            integrity: asset.hash, cache: "reload"
        })))));
});
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => key.startsWith(prefix) && key !== cacheName)
        .map(key => caches.delete(key)))));
});
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = event.request.mode === "navigate" && event.request.url.startsWith(scope)
        ? new URL("index.html", scope).href : event.request.url;
    if (!assets.has(url)) return;
    event.respondWith(caches.open(cacheName).then(async cache =>
        await cache.match(url) ?? fetch(event.request)));
});
