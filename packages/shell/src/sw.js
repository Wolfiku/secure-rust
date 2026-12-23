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

/** Downloads that a page has announced and that come from it piece by piece. */
const downloads = new Map();

self.addEventListener('message', ({ data, ports }) => {
  // Any other message only keeps this worker running.
  if (data?.type !== 'download') return;
  downloads.set(data.id, { name: data.name, size: data.size, port: ports[0] });
  ports[0].postMessage('ready');
});

function passOn({ name, size, port }) {
  let settle = () => {};
  port.onmessage = ({ data }) => settle(data);
  const stream = new ReadableStream(
    {
      async pull(controller) {
        const piece = await new Promise((resolve) => {
          settle = resolve;
          port.postMessage('next');
        });
        if (piece === 'done') controller.close();
        else if (piece === 'failed') controller.error(new Error('failed'));
        else controller.enqueue(piece);
      },
      cancel: () => port.postMessage('cancel'),
    },
    { highWaterMark: 1 },
  );
  const escape = (sign) => `%${sign.charCodeAt(0).toString(16)}`;
  const encoded = encodeURIComponent(name).replace(/['()*]/g, escape);
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`,
      'Content-Length': String(size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/laden/')) {
    const id = url.pathname.slice('/laden/'.length);
    const download = downloads.get(id);
    downloads.delete(id);
    event.respondWith(download ? passOn(download) : new Response(null, { status: 404 }));
    return;
  }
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
