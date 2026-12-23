import { readFile } from 'node:fs/promises';
import init, { argon2id } from '../wasm/kdf_wasm.js';
import type { KdfModule } from '../src';

export async function loadKdf(): Promise<KdfModule> {
  const file = await readFile(new URL('../wasm/kdf_wasm_bg.wasm', import.meta.url));
  await init({ module_or_path: file });
  return { argon2id };
}
