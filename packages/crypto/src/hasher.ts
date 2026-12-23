import { toHex, type Bytes } from './bytes';
import type { Hasher } from './protocol';

/** Implemented by the kdf-wasm crate. */
export interface HashModule {
  FileHash: new () => { update(data: Uint8Array): void; finish(): Uint8Array };
}

type Async<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never;
};

/** SHA-256 of files larger than memory. Knows no keys. */
export function createHasher(module: HashModule): Async<Hasher> {
  const running = new Map<string, InstanceType<HashModule['FileHash']>>();
  return {
    async add(id, data) {
      let hash = running.get(id);
      if (!hash) running.set(id, (hash = new module.FileHash()));
      hash.update(new Uint8Array(data));
    },
    async finish(id) {
      const hash = running.get(id) ?? new module.FileHash();
      running.delete(id);
      return toHex(new Uint8Array(hash.finish()) as Bytes);
    },
  };
}
