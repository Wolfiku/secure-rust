import init, { argon2id } from '../wasm/kdf_wasm.js';
import wasmUrl from '../wasm/kdf_wasm_bg.wasm?url';
import { DecryptError, TooLargeError } from './format';
import { WeakKdfError } from './kdf';
import type { VaultErrorCode, VaultRequest, VaultResponse } from './protocol';
import { LockedError, createVault } from './vault';

const ready = init({ module_or_path: wasmUrl });
const vault = createVault({ argon2id });

/** Only a code leaves the worker, error texts could contain parts of the content. */
function codeOf(error: unknown): VaultErrorCode {
  if (error instanceof DecryptError) return 'decrypt';
  if (error instanceof TooLargeError) return 'too_large';
  if (error instanceof WeakKdfError) return 'weak_kdf';
  if (error instanceof LockedError) return 'locked';
  return 'internal';
}

self.onmessage = async (event: MessageEvent<VaultRequest>) => {
  const { n, method, args } = event.data;
  let response: VaultResponse;
  try {
    await ready;
    const call = vault[method] as (...args: unknown[]) => Promise<unknown>;
    response = { n, ok: true, result: await call(...args) };
  } catch (error) {
    response = { n, ok: false, code: codeOf(error) };
  }
  self.postMessage(response);
};
