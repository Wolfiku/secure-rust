import { concat, randomBytes, type Bytes } from './bytes';
import {
  BLOCK_BUCKETS,
  BLOCK_SIZE,
  DecryptError,
  FORMAT_VERSION,
  KEY_SIZE,
  NONCE_SIZE,
  TAG_SIZE,
  blockCount,
  blockLength,
  blockNonce,
  padBlock,
  padMessage,
  unpadMessage,
  type App,
} from './format';
import { aesDecrypt, aesEncrypt, importAes, open, seal } from './primitives';

export interface ObjectRef {
  userId: Bytes;
  objectId: Bytes;
  app: App;
}

const WRAPPED_KEY_SIZE = 1 + NONCE_SIZE + KEY_SIZE + TAG_SIZE;

export async function sealMeta(
  appKey: CryptoKey,
  ref: ObjectRef,
  data: Bytes,
  fixed?: { key: Bytes; nonce: Bytes },
): Promise<Bytes> {
  const raw = fixed?.key ?? randomBytes(KEY_SIZE);
  const metaKey = await importAes(raw);
  const wrapped = await seal(appKey, raw, { ...ref, purpose: 'meta-key' }, fixed?.nonce);
  // The key is used exactly once, so the fixed nonce never repeats.
  const body = await aesEncrypt(metaKey, blockNonce(0, true), padMessage(data), {
    ...ref,
    purpose: 'meta',
  });
  return concat(Uint8Array.of(FORMAT_VERSION), wrapped, body);
}

export async function openMeta(appKey: CryptoKey, ref: ObjectRef, blob: Bytes): Promise<Bytes> {
  if (blob.length < 1 + WRAPPED_KEY_SIZE + TAG_SIZE || blob[0] !== FORMAT_VERSION) {
    throw new DecryptError();
  }
  const raw = await open(appKey, blob.slice(1, 1 + WRAPPED_KEY_SIZE), {
    ...ref,
    purpose: 'meta-key',
  });
  if (raw.length !== KEY_SIZE) throw new DecryptError();
  const padded = await aesDecrypt(
    await importAes(raw),
    blockNonce(0, true),
    blob.slice(1 + WRAPPED_KEY_SIZE),
    { ...ref, purpose: 'meta' },
  );
  return unpadMessage(padded);
}

export function encryptBlock(
  blockKey: CryptoKey,
  ref: ObjectRef,
  index: number,
  last: boolean,
  data: Uint8Array,
): Promise<Bytes> {
  return aesEncrypt(blockKey, blockNonce(index, last), padBlock(data, last), {
    ...ref,
    purpose: 'block',
    block: index,
  });
}

/** `length` is the true content length from meta. It decides which block has to be the last one. */
export async function decryptBlock(
  blockKey: CryptoKey,
  ref: ObjectRef,
  index: number,
  length: number,
  data: Bytes,
): Promise<Bytes> {
  const last = index === blockCount(length) - 1;
  const plain = await aesDecrypt(blockKey, blockNonce(index, last), data, {
    ...ref,
    purpose: 'block',
    block: index,
  });
  const expected = blockLength(length, index);
  const validSize = last ? BLOCK_BUCKETS.includes(plain.length) : plain.length === BLOCK_SIZE;
  if (!validSize || expected > plain.length) throw new DecryptError();
  for (let i = expected; i < plain.length; i++) if (plain[i] !== 0) throw new DecryptError();
  return plain.subarray(0, expected);
}
