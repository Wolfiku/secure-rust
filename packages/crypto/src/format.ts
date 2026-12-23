import { concat, fromUtf8, u32, utf8, type Bytes } from './bytes';

/** Byte layouts from docs/FORMAT.md. Anything here is fixed for format version 1. */

export const FORMAT_VERSION = 1;
export const BLOCK_SIZE = 4 * 1024 * 1024;
export const TAG_SIZE = 16;
export const NONCE_SIZE = 12;
export const KEY_SIZE = 32;
export const ID_SIZE = 16;
export const ZERO_ID: Bytes = new Uint8Array(ID_SIZE);

const KIB = 1024;
export const META_BUCKETS = [1, 4, 16, 64, 256, 1024, 4096].map((n) => n * KIB);
export const BLOCK_BUCKETS = [4 * KIB, 256 * KIB, BLOCK_SIZE];
export const SHARE_HEADER_SIZE = KIB;
/** Largest JSON that still fits into meta, the length prefix takes four bytes. */
export const META_MAX = 4096 * KIB - 4;

export type App = 'notes' | 'gallery' | 'share' | 'files' | 'tools';
export type AadApp = App | 'account';
export type Purpose =
  | 'password-wrap'
  | 'recovery-wrap'
  | 'meta-key'
  | 'meta'
  | 'block'
  | 'share-header'
  | 'share-manifest';

export class DecryptError extends Error {
  constructor() {
    super('content is damaged or was encrypted with another key');
    this.name = 'DecryptError';
  }
}

export class TooLargeError extends Error {
  constructor() {
    super('content exceeds the format limit');
    this.name = 'TooLargeError';
  }
}

export interface AadFields {
  userId: Uint8Array;
  objectId: Uint8Array;
  app: AadApp;
  purpose: Purpose;
  block?: number;
}

export function encodeAad({ userId, objectId, app, purpose, block = 0 }: AadFields): Bytes {
  if (userId.length !== ID_SIZE || objectId.length !== ID_SIZE) throw new RangeError('id length');
  const appBytes = utf8(app);
  const purposeBytes = utf8(purpose);
  return concat(
    utf8('secure-rust/v1\0'),
    userId,
    objectId,
    u32(block),
    Uint8Array.of(appBytes.length),
    appBytes,
    Uint8Array.of(purposeBytes.length),
    purposeBytes,
  );
}

export function blockNonce(index: number, last: boolean): Bytes {
  return concat(new Uint8Array(7), u32(index), Uint8Array.of(last ? 1 : 0));
}

function bucketFor(length: number, buckets: number[]): number {
  const bucket = buckets.find((size) => length <= size);
  if (bucket === undefined) throw new TooLargeError();
  return bucket;
}

export function padMessage(data: Uint8Array, buckets: number[] = META_BUCKETS): Bytes {
  const out = new Uint8Array(bucketFor(data.length + 4, buckets));
  out.set(u32(data.length));
  out.set(data, 4);
  return out;
}

export function unpadMessage(padded: Uint8Array): Bytes {
  if (padded.length < 4) throw new DecryptError();
  const length = new DataView(padded.buffer, padded.byteOffset, 4).getUint32(0);
  if (length > padded.length - 4) throw new DecryptError();
  for (let i = 4 + length; i < padded.length; i++) if (padded[i] !== 0) throw new DecryptError();
  return padded.slice(4, 4 + length) as Bytes;
}

export function padBlock(data: Uint8Array, last: boolean): Bytes {
  if (!last && data.length !== BLOCK_SIZE) throw new RangeError('only the last block may be short');
  const size = bucketFor(data.length, BLOCK_BUCKETS);
  const out = new Uint8Array(size);
  out.set(data);
  return out;
}

export const blockCount = (length: number): number => Math.max(1, Math.ceil(length / BLOCK_SIZE));

/** Number of plaintext bytes that block `index` carries in content of the given length. */
export function blockLength(length: number, index: number): number {
  const count = blockCount(length);
  if (index < 0 || index >= count) throw new RangeError('block index');
  return index < count - 1 ? BLOCK_SIZE : length - index * BLOCK_SIZE;
}

/** What the server will charge for content of this length, including padding and tags. */
export function storedSize(length: number): number {
  const full = blockCount(length) - 1;
  const last = bucketFor(length - full * BLOCK_SIZE, BLOCK_BUCKETS);
  return full * (BLOCK_SIZE + TAG_SIZE) + last + TAG_SIZE;
}

export const encodeJson = (value: unknown): Bytes => utf8(JSON.stringify(value));

export function decodeJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(fromUtf8(bytes));
  } catch {
    // The parser error would quote decrypted text.
    throw new DecryptError();
  }
}
