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
  /** Hands the block key to the sealer, for a transfer that may outlive the unlocked app. */
  lend(app: App, id: string, as?: string): void;
  decryptBlock(app: App, id: string, index: number, length: number, data: ArrayBuffer): Bytes;
  /** Seals what a link leads to. The key for the files goes to the sealer. */
  newShare(content: ShareContent, password: string | null): SealedShare;
}

export interface SealedShare {
  id: string;
  /** Belongs behind the `#` and never to the server. */
  secret: string;
  header: string;
  manifest: string;
  proofHash: string;
}

export interface ShareFile {
  name: string;
  size: number;
  /** Where it begins in the stream of all files. */
  at: number;
}

export type ShareContent = { kind: 'text'; text: string } | { kind: 'files'; files: ShareFile[] };

export interface ShareLook {
  kind: ShareContent['kind'];
  password: boolean;
}

/** Opens one link. Needs no account and knows nothing but this link. */
export interface Recipient {
  /** Reads the header, which tells what to expect before the link is opened. */
  look(id: string, secret: string, header: string): ShareLook;
  prove(password: string | null): string;
  read(manifest: string): ShareContent;
  decryptBlock(index: number, data: ArrayBuffer): Bytes;
}

export interface Sealer {
  encrypt(id: string, index: number, last: boolean, data: ArrayBuffer): Bytes;
  decrypt(id: string, index: number, length: number, data: ArrayBuffer): Bytes;
  release(id: string): void;
}

export interface Hasher {
  add(id: string, data: ArrayBuffer): void;
  finish(id: string): string;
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
