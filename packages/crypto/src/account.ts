import type { Bytes } from './bytes';
import { randomBytes } from './bytes';
import { KEY_SIZE, ZERO_ID, type AadFields, type App } from './format';
import { stretchPassword, type KdfModule, type KdfParams } from './kdf';
import { deriveAes, deriveBytes, importHkdf, open, seal } from './primitives';

const APPS: App[] = ['notes', 'gallery', 'share', 'files', 'tools'];

/** One secret split into the half the server may check and the half that stays here. */
export interface Credentials {
  auth: Bytes;
  wrap: CryptoKey;
}

export async function passwordCredentials(
  kdf: KdfModule,
  password: string,
  salt: Bytes,
  params: KdfParams,
): Promise<Credentials> {
  const root = stretchPassword(kdf, password, salt, params);
  const key = await importHkdf(root);
  root.fill(0);
  return {
    auth: await deriveBytes(key, 'secure-rust/v1/auth'),
    wrap: await deriveAes(key, 'secure-rust/v1/wrap'),
  };
}

export async function recoveryCredentials(secret: Bytes): Promise<Credentials> {
  const key = await importHkdf(secret);
  return {
    auth: await deriveBytes(key, 'secure-rust/v1/recovery-auth'),
    wrap: await deriveAes(key, 'secure-rust/v1/recovery-wrap'),
  };
}

export type WrapPurpose = 'password-wrap' | 'recovery-wrap';

const wrapAad = (userId: Bytes, purpose: WrapPurpose): AadFields => ({
  userId,
  objectId: ZERO_ID,
  app: 'account',
  purpose,
});

export const generateAccountKey = (): Bytes => randomBytes(KEY_SIZE);

export const wrapAccountKey = (
  wrap: CryptoKey,
  accountKey: Bytes,
  userId: Bytes,
  purpose: WrapPurpose,
  nonce?: Bytes,
): Promise<Bytes> => seal(wrap, accountKey, wrapAad(userId, purpose), nonce);

export const unwrapAccountKey = (
  wrap: CryptoKey,
  wrapped: Bytes,
  userId: Bytes,
  purpose: WrapPurpose,
): Promise<Bytes> => open(wrap, wrapped, wrapAad(userId, purpose));

export type AppKeys = Record<App, CryptoKey>;

export async function deriveAppKeys(accountKey: Bytes): Promise<AppKeys> {
  const key = await importHkdf(accountKey);
  const entries = await Promise.all(
    APPS.map(async (app) => [app, await deriveAes(key, `secure-rust/v1/${app}`)] as const),
  );
  return Object.fromEntries(entries) as AppKeys;
}
