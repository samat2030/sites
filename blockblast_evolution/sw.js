self.addEventListener("install", event => {
	event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
	event.waitUntil((async () => {
		const keys = await caches.keys();
		await Promise.all(keys.filter(key => key.startsWith("bbea-offline-")).map(key => caches.delete(key)));
		await self.registration.unregister();
		const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
		for (const client of clients) {
			client.postMessage({ type: "BBEA_SW_REMOVED" });
			client.navigate(client.url);
		}
	})());
});
