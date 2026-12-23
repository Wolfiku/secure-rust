import init, { argon2id } from '../wasm/kdf_wasm.js';
import wasmUrl from '../wasm/kdf_wasm_bg.wasm?url';
import type { LentKey } from './sealer';
import { serve } from './serve';
import { createVault } from './vault';

let toSealer: MessagePort | null = null;

serve(
  createVault({ argon2id }, (lent: LentKey) => toSealer?.postMessage(lent, [lent.key.buffer])),
  (port) => {
    toSealer = port;
  },
  init({ module_or_path: wasmUrl }),
);
