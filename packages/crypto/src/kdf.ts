import { utf8, type Bytes } from './bytes';
import { KEY_SIZE } from './format';

export interface KdfParams {
  /** Memory in KiB. */
  m: number;
  /** Passes. */
  t: number;
  /** Parallelism. */
  p: number;
}

export const DEFAULT_KDF: KdfParams = { m: 64 * 1024, t: 3, p: 1 };

/** Upper bounds keep a hostile server from freezing the browser. */
const MAX_KDF: KdfParams = { m: 1024 * 1024, t: 20, p: 4 };

export class WeakKdfError extends Error {
  constructor() {
    super('key derivation parameters are outside the allowed range');
    this.name = 'WeakKdfError';
  }
}

export function checkKdfParams(params: KdfParams): void {
  for (const name of ['m', 't', 'p'] as const) {
    const value = params[name];
    if (!Number.isInteger(value) || value < DEFAULT_KDF[name] || value > MAX_KDF[name]) {
      throw new WeakKdfError();
    }
  }
}

/** Implemented by the kdf-wasm crate, injected so tests can load the module from disk. */
export interface KdfModule {
  argon2id(password: Uint8Array, salt: Uint8Array, m: number, t: number, p: number): Uint8Array;
}

export function stretchPassword(
  kdf: KdfModule,
  password: string,
  salt: Bytes,
  params: KdfParams,
): Bytes {
  checkKdfParams(params);
  if (salt.length !== 16) throw new RangeError('salt length');
  const input = utf8(password.normalize('NFKC'));
  try {
    const out = new Uint8Array(kdf.argon2id(input, salt, params.m, params.t, params.p));
    if (out.length !== KEY_SIZE) throw new Error('unexpected key length');
    return out;
  } finally {
    input.fill(0);
  }
}
