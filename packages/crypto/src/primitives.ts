import { concat, randomBytes, utf8, type Bytes } from './bytes';
import {
  DecryptError,
  FORMAT_VERSION,
  KEY_SIZE,
  NONCE_SIZE,
  TAG_SIZE,
  encodeAad,
  type AadFields,
} from './format';

const EMPTY: Bytes = new Uint8Array(0);

/** Imports key material for HKDF. The result cannot be exported again. */
export function importHkdf(material: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveKey', 'deriveBits']);
}

export function importAes(raw: Bytes): Promise<CryptoKey> {
  if (raw.length !== KEY_SIZE) return Promise.reject(new RangeError('key length'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const hkdfParams = (info: string, salt: Bytes): HkdfParams => ({
  name: 'HKDF',
  hash: 'SHA-256',
  salt,
  info: utf8(info),
});

export function deriveAes(key: CryptoKey, info: string, salt: Bytes = EMPTY): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    hkdfParams(info, salt),
    key,
    { name: 'AES-GCM', length: KEY_SIZE * 8 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function deriveBytes(
  key: CryptoKey,
  info: string,
  salt: Bytes = EMPTY,
): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.deriveBits(hkdfParams(info, salt), key, KEY_SIZE * 8));
}

export async function aesEncrypt(
  key: CryptoKey,
  nonce: Bytes,
  data: Bytes,
  aad: AadFields,
): Promise<Bytes> {
  return new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: encodeAad(aad) },
      key,
      data,
    ),
  );
}

export async function aesDecrypt(
  key: CryptoKey,
  nonce: Bytes,
  data: Bytes,
  aad: AadFields,
): Promise<Bytes> {
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: nonce, additionalData: encodeAad(aad) },
        key,
        data,
      ),
    );
  } catch {
    throw new DecryptError();
  }
}

/** `nonce` is a parameter only so that test vectors can be reproduced. */
export async function seal(
  key: CryptoKey,
  data: Bytes,
  aad: AadFields,
  nonce: Bytes = randomBytes(NONCE_SIZE),
): Promise<Bytes> {
  return concat(Uint8Array.of(FORMAT_VERSION), nonce, await aesEncrypt(key, nonce, data, aad));
}

export async function open(key: CryptoKey, envelope: Bytes, aad: AadFields): Promise<Bytes> {
  if (envelope.length < 1 + NONCE_SIZE + TAG_SIZE || envelope[0] !== FORMAT_VERSION) {
    throw new DecryptError();
  }
  return aesDecrypt(key, envelope.slice(1, 1 + NONCE_SIZE), envelope.slice(1 + NONCE_SIZE), aad);
}
