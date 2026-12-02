const CACHE_NAME = "bbea-offline-v1";
const APP_FILES = [
	"./",
	"./index.html",
	"./style.css",
	"./main.js",
	"./core.js",
	"./worker.js"
];

self.addEventListener("install", event => {
	event.waitUntil((async () => {
		const cache = await caches.open(CACHE_NAME);
		const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
		let loaded = 0;

		for (const file of APP_FILES) {
			const response = await fetch(file, { cache: "reload" });
			if (!response.ok) throw new Error("Не удалось скачать " + file + ": HTTP " + response.status);
			await cache.put(file, response);
			loaded++;

			for (const client of clients) {
				client.postMessage({
					type: "PRECACHE_PROGRESS",
					loaded,
					total: APP_FILES.length,
					file: file.replace("./", "")
				});
			}
		}

		await self.skipWaiting();
	})());
});

self.addEventListener("activate", event => {
	event.waitUntil((async () => {
		const keys = await caches.keys();
		await Promise.all(keys.filter(key => key.startsWith("bbea-offline-") && key !== CACHE_NAME).map(key => caches.delete(key)));
		await self.clients.claim();
	})());
});

self.addEventListener("fetch", event => {
	const request = event.request;
	if (request.method !== "GET") return;

	event.respondWith((async () => {
		const cache = await caches.open(CACHE_NAME);
		const cached = await cache.match(request);
		if (cached) return cached;

		try {
			const response = await fetch(request);
			if (response.ok && new URL(request.url).origin === self.location.origin) {
				cache.put(request, response.clone());
			}
			return response;
		} catch (error) {
			if (request.mode === "navigate") {
				const fallback = await cache.match("./index.html");
				if (fallback) return fallback;
			}
			throw error;
		}
	})());
});
