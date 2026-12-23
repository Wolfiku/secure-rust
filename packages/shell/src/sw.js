// Keeps the program files, so that the app opens without a connection and can say so. Answers of
// the server are never stored here.
const CACHE = `program-${'__VERSION__'}`;
const FILES = ['__FILES__'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (FILES.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
  } else if (request.mode === 'navigate') {
    // Always asks the server first, an update must not wait for the next visit.
    // A proxy in front of a stopped server answers with a page of its own.
    event.respondWith(
      fetch(request).then(
        async (answer) =>
          answer.status >= 502 && answer.status <= 504
            ? ((await caches.match('/')) ?? answer)
            : answer,
        async () => (await caches.match('/')) ?? Response.error(),
      ),
    );
  }
});
