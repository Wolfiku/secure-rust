import { newId } from './objects';

/** Safari starts such downloads, but is known to lose them. It moves large blobs to the disk. */
const isSafari = (): boolean => /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);

/** Whether `saveStream` works here. Needs the service worker, which is missing on the first visit
 *  until it has taken over. */
export const canStream = (): boolean => !!navigator.serviceWorker?.controller && !isSafari();

let passing = false;

/** Whether the page seems to be left, but only a download begins. */
export const isDownloading = (): boolean => passing;

/** Hands content to the browser's own download piece by piece. The service worker only passes it
 *  on, nothing is stored and nothing reaches the server. */
export async function saveStream(
  name: string,
  size: number,
  pieces: AsyncIterator<Uint8Array<ArrayBuffer>>,
  onStop: () => void,
): Promise<void> {
  const worker = navigator.serviceWorker.controller;
  if (!worker) throw new Error('no service worker');
  const id = newId();
  const { port1, port2 } = new MessageChannel();
  // Browsers end a service worker that seems idle.
  const awake = setInterval(() => worker.postMessage({ type: 'awake' }), 10_000);
  const end = () => {
    clearInterval(awake);
    port1.close();
  };
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      end();
      reject(new Error('service worker does not answer'));
    }, 5000);
    port1.onmessage = ({ data }: MessageEvent<'ready' | 'next' | 'cancel'>) => {
      if (data === 'ready') {
        clearTimeout(timer);
        resolve();
      } else if (data === 'cancel') {
        end();
        onStop();
      } else {
        pieces.next().then(
          ({ done, value }) => {
            if (done) {
              port1.postMessage('done');
              end();
            } else port1.postMessage(value, [value.buffer]);
          },
          () => {
            port1.postMessage('failed');
            end();
          },
        );
      }
    };
  });
  worker.postMessage({ type: 'download', id, name, size }, [port2]);
  await ready;
  // Chromium asks no service worker for links with `download`. This is a navigation that ends as a
  // download, the page stays.
  passing = true;
  setTimeout(() => {
    passing = false;
  }, 2000);
  location.assign(`/laden/${id}`);
}
