import { concat, fromBase64Url, toBase64Url, type Bytes } from './bytes';
import {
  DecryptError,
  SHARE_HEADER_SIZE,
  ZERO_ID,
  decodeJson,
  encodeJson,
  padMessage,
  unpadMessage,
  type AadFields,
} from './format';
import { checkKdfParams, stretchPassword, type KdfModule, type KdfParams } from './kdf';
import { deriveAes, deriveBytes, importHkdf, open, seal } from './primitives';
import type { ObjectRef } from './objects';

export interface ShareHeader {
  v: 1;
  kind: 'text' | 'files';
  password?: { salt: string } & KdfParams;
}

export interface ShareKeys {
  content: CryptoKey;
  /** Proves to the server that link and password are right. */
  proof: Bytes;
}

const aad = (shareId: Bytes, purpose: 'share-header' | 'share-manifest'): AadFields => ({
  userId: ZERO_ID,
  objectId: shareId,
  app: 'share',
  purpose,
});

/** Blocks of a share use the regular block format with the share as object. */
export const shareRef = (shareId: Bytes): ObjectRef => ({
  userId: ZERO_ID,
  objectId: shareId,
  app: 'share',
});

export const shareFragment = (secret: Bytes): string => toBase64Url(secret);

export function parseShareFragment(fragment: string): Bytes | null {
  try {
    const secret = fromBase64Url(fragment.replace(/^#/, ''));
    return secret.length === 16 ? secret : null;
  } catch {
    return null;
  }
}

async function headerKey(secret: Bytes, shareId: Bytes): Promise<CryptoKey> {
  return deriveAes(await importHkdf(secret), 'secure-rust/v1/share/header', shareId);
}

export async function sealShareHeader(
  secret: Bytes,
  shareId: Bytes,
  header: ShareHeader,
  nonce?: Bytes,
): Promise<Bytes> {
  const padded = padMessage(encodeJson(header), [SHARE_HEADER_SIZE]);
  return seal(await headerKey(secret, shareId), padded, aad(shareId, 'share-header'), nonce);
}

export async function openShareHeader(
  secret: Bytes,
  shareId: Bytes,
  blob: Bytes,
): Promise<ShareHeader> {
  const padded = await open(await headerKey(secret, shareId), blob, aad(shareId, 'share-header'));
  const header = decodeJson(unpadMessage(padded)) as ShareHeader;
  if (header.v !== 1 || (header.kind !== 'text' && header.kind !== 'files')) {
    throw new DecryptError();
  }
  if (header.password) checkKdfParams(header.password);
  return header;
}

export async function deriveShareKeys(
  secret: Bytes,
  shareId: Bytes,
  password?: { kdf: KdfModule; text: string; salt: Bytes; params: KdfParams },
): Promise<ShareKeys> {
  const base = password
    ? concat(secret, stretchPassword(password.kdf, password.text, password.salt, password.params))
    : secret;
  const key = await importHkdf(base);
  if (password) base.fill(0);
  return {
    content: await deriveAes(key, 'secure-rust/v1/share/content', shareId),
    proof: await deriveBytes(key, 'secure-rust/v1/share/open', shareId),
  };
}

export const sealManifest = (
  content: CryptoKey,
  shareId: Bytes,
  data: Bytes,
  nonce?: Bytes,
): Promise<Bytes> => seal(content, padMessage(data), aad(shareId, 'share-manifest'), nonce);

export const openManifest = async (
  content: CryptoKey,
  shareId: Bytes,
  blob: Bytes,
): Promise<Bytes> => unpadMessage(await open(content, blob, aad(shareId, 'share-manifest')));
