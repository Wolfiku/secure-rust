import {
  deriveAppKeys,
  generateAccountKey,
  passwordCredentials,
  recoveryCredentials,
  unwrapAccountKey,
  wrapAccountKey,
  type AppKeys,
  type Credentials,
} from './account';
import { fromBase64Url, fromHex, randomBytes, toBase64Url, toHex, type Bytes } from './bytes';
import { DecryptError, ID_SIZE, decodeJson, encodeJson } from './format';
import { DEFAULT_KDF, type KdfModule } from './kdf';
import { openMeta, sealMeta } from './objects';
import type { LockedAccount, PasswordKeys, RecoveryKeys, Vault } from './protocol';
import { formatRecovery, generateRecovery, parseRecovery } from './recovery';

type Async<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never;
};

export class LockedError extends Error {
  constructor() {
    super('no key in memory');
    this.name = 'LockedError';
  }
}

/** Holds the keys. Runs inside the worker, terminating the worker is what locks the app. */
export function createVault(kdf: KdfModule): Async<Vault> {
  let keys: AppKeys | null = null;
  let userId: Bytes | null = null;
  /** Kept between proving the password to the server and receiving the wrapped key. */
  let pending: Credentials | null = null;

  async function unlock(id: Bytes, accountKey: Bytes): Promise<void> {
    keys = await deriveAppKeys(accountKey);
    userId = id;
    accountKey.fill(0);
  }

  async function passwordKeys(
    password: string,
    id: Bytes,
    accountKey: Bytes,
  ): Promise<PasswordKeys> {
    const salt = randomBytes(16);
    const { auth, wrap } = await passwordCredentials(kdf, password, salt, DEFAULT_KDF);
    return {
      salt: toBase64Url(salt),
      kdf: DEFAULT_KDF,
      auth: toBase64Url(auth),
      wrappedKey: toBase64Url(await wrapAccountKey(wrap, accountKey, id, 'password-wrap')),
    };
  }

  async function recoveryKeys(
    id: Bytes,
    accountKey: Bytes,
  ): Promise<RecoveryKeys & { recovery: string }> {
    const secret = generateRecovery();
    const { auth, wrap } = await recoveryCredentials(secret);
    return {
      recoveryAuth: toBase64Url(auth),
      recoveryKey: toBase64Url(await wrapAccountKey(wrap, accountKey, id, 'recovery-wrap')),
      recovery: formatRecovery(secret),
    };
  }

  const credentials = (account: LockedAccount, password: string): Promise<Credentials> =>
    passwordCredentials(kdf, password, fromBase64Url(account.salt), account.kdf);

  const unwrap = (account: LockedAccount, wrap: CryptoKey): Promise<Bytes> =>
    unwrapAccountKey(wrap, fromBase64Url(account.wrappedKey), fromHex(account.id), 'password-wrap');

  function opened(): { keys: AppKeys; userId: Bytes } {
    if (!keys || !userId) throw new LockedError();
    return { keys, userId };
  }

  return {
    async register(password) {
      const id = randomBytes(ID_SIZE);
      const accountKey = generateAccountKey();
      const result = {
        id: toHex(id),
        ...(await passwordKeys(password, id, accountKey)),
        ...(await recoveryKeys(id, accountKey)),
      };
      await unlock(id, accountKey);
      return result;
    },

    async loginProof(password, salt, params) {
      pending = await passwordCredentials(kdf, password, fromBase64Url(salt), params);
      return toBase64Url(pending.auth);
    },

    async open(id, wrappedKey) {
      if (!pending) throw new LockedError();
      const user = fromHex(id);
      await unlock(
        user,
        await unwrapAccountKey(pending.wrap, fromBase64Url(wrappedKey), user, 'password-wrap'),
      );
      pending = null;
    },

    async changePassword(account, current, next) {
      const { auth, wrap } = await credentials(account, current);
      const accountKey = await unwrap(account, wrap);
      const fresh = await passwordKeys(next, fromHex(account.id), accountKey);
      accountKey.fill(0);
      return { currentAuth: toBase64Url(auth), ...fresh };
    },

    async newRecovery(account, current) {
      const { auth, wrap } = await credentials(account, current);
      const accountKey = await unwrap(account, wrap);
      const fresh = await recoveryKeys(fromHex(account.id), accountKey);
      accountKey.fill(0);
      return { currentAuth: toBase64Url(auth), ...fresh };
    },

    async confirm(account, current) {
      return toBase64Url((await credentials(account, current)).auth);
    },

    async recoverProof(recovery) {
      const secret = parseRecovery(recovery);
      if (!secret) return null;
      pending = await recoveryCredentials(secret);
      return toBase64Url(pending.auth);
    },

    async recoverFinish(id, recoveryKey, next) {
      if (!pending) throw new LockedError();
      const user = fromHex(id);
      const accountKey = await unwrapAccountKey(
        pending.wrap,
        fromBase64Url(recoveryKey),
        user,
        'recovery-wrap',
      );
      const result = {
        proof: toBase64Url(pending.auth),
        ...(await passwordKeys(next, user, accountKey)),
        ...(await recoveryKeys(user, accountKey)),
      };
      await unlock(user, accountKey);
      pending = null;
      return result;
    },

    async seal(app, id, value) {
      const open = opened();
      const ref = { userId: open.userId, objectId: fromHex(id), app };
      return toBase64Url(await sealMeta(open.keys[app], ref, encodeJson(value)));
    },

    async openMany(app, items) {
      const open = opened();
      return Promise.all(
        items.map(async ({ id, meta }) => {
          try {
            const ref = { userId: open.userId, objectId: fromHex(id), app };
            const plain = await openMeta(open.keys[app], ref, fromBase64Url(meta));
            return { ok: true as const, value: decodeJson(plain) };
          } catch (error) {
            if (error instanceof DecryptError) return { ok: false as const };
            throw error;
          }
        }),
      );
    },
  };
}
