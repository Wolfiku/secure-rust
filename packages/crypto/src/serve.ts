import { DecryptError, TooLargeError } from './format';
import { WeakKdfError } from './kdf';
import type { VaultErrorCode, WorkerRequest, WorkerResponse } from './protocol';
import { LockedError } from './vault';

/** Only a code leaves the worker, error texts could contain parts of the content. */
function codeOf(error: unknown): VaultErrorCode {
  if (error instanceof DecryptError) return 'decrypt';
  if (error instanceof TooLargeError) return 'too_large';
  if (error instanceof WeakKdfError) return 'weak_kdf';
  if (error instanceof LockedError) return 'locked';
  return 'internal';
}

/** Answers the calls of the page. Large results are moved instead of copied. */
export function serve(
  methods: object,
  connect: (port: MessagePort) => void,
  ready: Promise<unknown> = Promise.resolve(),
): void {
  self.onmessage = async (event: MessageEvent<WorkerRequest | { port: MessagePort }>) => {
    if ('port' in event.data) {
      connect(event.data.port);
      return;
    }
    const { n, method, args } = event.data;
    let response: WorkerResponse;
    try {
      await ready;
      const call = (methods as Record<string, (...args: unknown[]) => Promise<unknown>>)[method];
      if (!call) throw new Error('unknown method');
      response = { n, ok: true, result: await call(...args) };
    } catch (error) {
      response = { n, ok: false, code: codeOf(error) };
    }
    const moved =
      response.ok && response.result instanceof Uint8Array ? [response.result.buffer] : [];
    self.postMessage(response, { transfer: moved as ArrayBuffer[] });
  };
}
