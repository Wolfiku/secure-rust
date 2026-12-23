import { randomBytes, type Bytes } from './bytes';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECOVERY_BYTES = 20;
const RECOVERY_CHARS = 32;

export const generateRecovery = (): Bytes => randomBytes(RECOVERY_BYTES);

export function formatRecovery(secret: Uint8Array): string {
  if (secret.length !== RECOVERY_BYTES) throw new RangeError('recovery key length');
  let chars = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of secret) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      chars += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  return chars.match(/.{4}/g)!.join(' ');
}

/** Returns null for anything that cannot be a recovery key, so the form can say so at once. */
export function parseRecovery(input: string): Bytes | null {
  const chars = input.replace(/[\s\-\u2010-\u2015]/g, '').toUpperCase();
  if (chars.length !== RECOVERY_CHARS) return null;
  const out = new Uint8Array(RECOVERY_BYTES);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of chars) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (buffer >> bits) & 255;
      buffer &= (1 << bits) - 1;
    }
  }
  return out;
}
