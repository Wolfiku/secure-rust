import { fromHex, type Bytes } from './bytes';
import type { App } from './format';
import { decryptBlock, encryptBlock, type ObjectRef } from './objects';
import { importAes } from './primitives';
import type { Sealer } from './protocol';

/** The key of one object under a name of its own, handed from the vault to the sealer without passing the page. */
export interface LentKey {
  as: string;
  id: string;
  userId: Bytes;
  app: App;
  key: Bytes;
}

interface Entry {
  ref: ObjectRef;
  key: CryptoKey;
}

interface Slot {
  promise: Promise<Entry>;
  resolve(entry: Promise<Entry>): void;
}

type Async<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never;
};

/** Works on uploads and large downloads with nothing but their own keys. It keeps running while the
 *  app is locked, so that locking does not break them off. */
export function createSealer(): Async<Sealer> & { accept(lent: LentKey): void } {
  const entries = new Map<string, Slot>();

  // The key travels on another channel and may arrive after the first request for it.
  function slot(id: string): Slot {
    let entry = entries.get(id);
    if (!entry) {
      let resolve!: Slot['resolve'];
      const promise = new Promise<Entry>((done) => {
        resolve = done;
      });
      entry = { promise, resolve };
      entries.set(id, entry);
    }
    return entry;
  }

  return {
    accept({ as, id, userId, app, key }) {
      const imported = importAes(key).then((ready) => ({
        ref: { userId, objectId: fromHex(id), app },
        key: ready,
      }));
      key.fill(0);
      slot(as).resolve(imported);
    },
    async encrypt(id, index, last, data) {
      const { ref, key } = await slot(id).promise;
      return encryptBlock(key, ref, index, last, new Uint8Array(data));
    },
    async decrypt(id, index, length, data) {
      const { ref, key } = await slot(id).promise;
      return decryptBlock(key, ref, index, length, new Uint8Array(data));
    },
    async release(id) {
      entries.delete(id);
    },
  };
}
