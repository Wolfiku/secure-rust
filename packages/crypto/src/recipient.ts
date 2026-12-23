import { fromBase64Url, fromHex, randomBytes, toBase64Url, toHex, type Bytes } from './bytes';
import { DecryptError, ID_SIZE, KEY_SIZE, ZERO_ID, decodeJson, encodeJson } from './format';
import { DEFAULT_KDF, type KdfModule } from './kdf';
import { decryptBlock } from './objects';
import { importAes } from './primitives';
import type { Recipient, SealedShare, ShareContent, ShareFile } from './protocol';
import type { LentKey } from './sealer';
import {
  deriveShareKeys,
  openManifest,
  openShareHeader,
  parseShareFragment,
  sealManifest,
  sealShareHeader,
  shareFragment,
  shareRef,
  type ShareHeader,
  type ShareKeys,
} from './share';

type Async<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never;
};

type Manifest = { v: 1; text: string } | { v: 1; key: string; files: ShareFile[] };

const whole = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/** The files have to follow each other without gaps, anything else was not written by us. */
function checkFiles(files: unknown): ShareFile[] {
  if (!Array.isArray(files) || files.length === 0) throw new DecryptError();
  let next = 0;
  return files.map(({ name, size, at }: Partial<ShareFile>) => {
    if (typeof name !== 'string' || !whole(size) || at !== next) throw new DecryptError();
    next += size;
    return { name, size, at };
  });
}

export async function createShare(
  kdf: KdfModule,
  content: ShareContent,
  password: string | null,
  handOver: (lent: LentKey) => void,
): Promise<SealedShare> {
  const id = randomBytes(ID_SIZE);
  const secret = randomBytes(ID_SIZE);
  const salt = randomBytes(16);
  const header: ShareHeader = {
    v: 1,
    kind: content.kind,
    ...(password !== null && { password: { salt: toBase64Url(salt), ...DEFAULT_KDF } }),
  };
  const keys = await deriveShareKeys(
    secret,
    id,
    password === null ? undefined : { kdf, text: password, salt, params: DEFAULT_KDF },
  );
  let manifest: Manifest;
  let blockKey: Bytes | null = null;
  if (content.kind === 'text') {
    manifest = { v: 1, text: content.text };
  } else {
    blockKey = randomBytes(KEY_SIZE);
    manifest = { v: 1, key: toBase64Url(blockKey), files: checkFiles(content.files) };
  }
  const sealed = {
    id: toHex(id),
    secret: shareFragment(secret),
    header: toBase64Url(await sealShareHeader(secret, id, header)),
    manifest: toBase64Url(await sealManifest(keys.content, id, encodeJson(manifest))),
    proofHash: toBase64Url(
      new Uint8Array(await crypto.subtle.digest('SHA-256', keys.proof)) as Bytes,
    ),
  };
  if (blockKey)
    handOver({
      as: sealed.id,
      id: sealed.id,
      app: 'share',
      userId: ZERO_ID.slice(),
      key: blockKey,
    });
  return sealed;
}

export function createRecipient(kdf: KdfModule): Async<Recipient> {
  let link: { id: Bytes; secret: Bytes; header: ShareHeader } | null = null;
  let keys: ShareKeys | null = null;
  let files: { key: CryptoKey; length: number } | null = null;

  return {
    async look(id, secret, header) {
      const raw = parseShareFragment(secret);
      if (!raw) throw new DecryptError();
      const shareId = fromHex(id);
      const opened = await openShareHeader(raw, shareId, fromBase64Url(header));
      link = { id: shareId, secret: raw, header: opened };
      return { kind: opened.kind, password: opened.password !== undefined };
    },

    async prove(password) {
      if (!link) throw new DecryptError();
      const needed = link.header.password;
      if (needed && password === null) throw new DecryptError();
      keys = await deriveShareKeys(
        link.secret,
        link.id,
        needed && password !== null
          ? { kdf, text: password, salt: fromBase64Url(needed.salt), params: needed }
          : undefined,
      );
      return toBase64Url(keys.proof);
    },

    async read(manifest) {
      if (!link || !keys) throw new DecryptError();
      const plain = await openManifest(keys.content, link.id, fromBase64Url(manifest));
      const content = decodeJson(plain) as {
        v?: unknown;
        text?: unknown;
        key?: unknown;
        files?: unknown;
      };
      if (content.v !== 1) throw new DecryptError();
      if (link.header.kind === 'text') {
        if (typeof content.text !== 'string') throw new DecryptError();
        return { kind: 'text', text: content.text };
      }
      const list = checkFiles(content.files);
      if (typeof content.key !== 'string') throw new DecryptError();
      const key = fromBase64Url(content.key);
      if (key.length !== KEY_SIZE) throw new DecryptError();
      files = {
        key: await importAes(key),
        length: list.reduce((sum, { size }) => sum + size, 0),
      };
      return { kind: 'files', files: list };
    },

    async decryptBlock(index, data) {
      if (!link || !files) throw new DecryptError();
      return decryptBlock(files.key, shareRef(link.id), index, files.length, new Uint8Array(data));
    },
  };
}
