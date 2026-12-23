import type { Bytes } from './bytes';
import type { App } from './format';
import type { KdfParams } from './kdf';

export type { KdfParams };

/** Strings are base64url, ids are hex. Everything in here may leave the browser. */
export interface PasswordKeys {
  salt: string;
  kdf: KdfParams;
  auth: string;
  wrappedKey: string;
}

export interface RecoveryKeys {
  recoveryAuth: string;
  recoveryKey: string;
}

export interface LockedAccount {
  id: string;
  salt: string;
  kdf: KdfParams;
  wrappedKey: string;
}

export interface SealedItem {
  id: string;
  meta: string;
}

export type Opened = { ok: true; value: unknown } | { ok: false };

/** `recovery` is the readable key. It is shown to the user and never sent anywhere. */
export interface Vault {
  register(password: string): PasswordKeys & RecoveryKeys & { id: string; recovery: string };
  loginProof(password: string, salt: string, kdf: KdfParams): string;
  open(id: string, wrappedKey: string): void;
  changePassword(
    account: LockedAccount,
    current: string,
    next: string,
  ): PasswordKeys & { currentAuth: string };
  newRecovery(
    account: LockedAccount,
    current: string,
  ): RecoveryKeys & { currentAuth: string; recovery: string };
  confirm(account: LockedAccount, current: string): string;
  recoverProof(recovery: string): string | null;
  recoverFinish(
    id: string,
    recoveryKey: string,
    next: string,
  ): PasswordKeys & RecoveryKeys & { proof: string; recovery: string };
  seal(app: App, id: string, value: unknown): string;
  openMany(app: App, items: SealedItem[]): Opened[];
  /** Creates the key for the blocks of a new object. `seal` puts it into meta from then on. */
  newBlockKey(id: string): void;
  /** Hands the block key to the sealer, for an upload that may outlive the unlocked app. */
  lend(app: App, id: string): void;
  decryptBlock(app: App, id: string, index: number, length: number, data: ArrayBuffer): Bytes;
}

export interface Sealer {
  encrypt(id: string, index: number, last: boolean, data: ArrayBuffer): Bytes;
  release(id: string): void;
}

export type VaultErrorCode = 'decrypt' | 'too_large' | 'weak_kdf' | 'locked' | 'internal';

export interface WorkerRequest {
  n: number;
  method: string;
  args: unknown[];
}

export type WorkerResponse = { n: number } & (
  { ok: true; result: unknown } | { ok: false; code: VaultErrorCode }
);
