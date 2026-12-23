import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_SIZE,
  DecryptError,
  META_MAX,
  TooLargeError,
  WeakKdfError,
  blockCount,
  checkKdfParams,
  decryptBlock,
  deriveAppKeys,
  deriveShareKeys,
  encodeAad,
  encryptBlock,
  formatRecovery,
  fromBase64Url,
  fromHex,
  fromUtf8,
  generateRecovery,
  openManifest,
  openMeta,
  openShareHeader,
  parseRecovery,
  parseShareFragment,
  passwordCredentials,
  randomBytes,
  recoveryCredentials,
  sealManifest,
  sealMeta,
  sealShareHeader,
  storedSize,
  toBase64Url,
  toHex,
  unpadMessage,
  unwrapAccountKey,
  utf8,
  wrapAccountKey,
  type App,
  type Bytes,
  type ObjectRef,
  type ShareHeader,
} from '../src';
import { importAes, open } from '../src/primitives';
import { loadKdf } from './load-kdf';

const vectors = JSON.parse(
  readFileSync(new URL('../../../tests/vectors/v1.json', import.meta.url), 'utf8'),
);
const kdf = await loadKdf();
const hex = fromHex;
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const userId = hex(vectors.userId);
const objectId = hex(vectors.objectId);
const nonce = hex(vectors.nonce);
const accountKey = hex(vectors.accountKey);
const kdfParams = { m: 65536, t: 3, p: 1 };

function flip(data: Bytes, index: number): Bytes {
  const copy = data.slice();
  copy[index]! ^= 1;
  return copy;
}

describe('test vectors shared with Rust', () => {
  it('derives login and wrapping key from the password', async () => {
    const { password } = vectors;
    // Decomposed input has to give the same key, keyboards differ in what they send.
    for (const text of [password.text, password.text.normalize('NFD')]) {
      const credentials = await passwordCredentials(kdf, text, hex(password.salt), kdfParams);
      expect(toHex(credentials.auth)).toBe(password.auth);
      const wrapped = await wrapAccountKey(
        credentials.wrap,
        accountKey,
        userId,
        'password-wrap',
        nonce,
      );
      expect(toHex(wrapped)).toBe(password.wrapped);
    }
  });

  it('derives login and wrapping key from the recovery key', async () => {
    const { recovery } = vectors;
    expect(formatRecovery(hex(recovery.secret))).toBe(recovery.text);
    const credentials = await recoveryCredentials(parseRecovery(recovery.text)!);
    expect(toHex(credentials.auth)).toBe(recovery.auth);
    const opened = await unwrapAccountKey(
      credentials.wrap,
      hex(recovery.wrapped),
      userId,
      'recovery-wrap',
    );
    expect(toHex(opened)).toBe(vectors.accountKey);
  });

  it('derives one key per app', async () => {
    const keys = await deriveAppKeys(accountKey);
    for (const [app, probe] of Object.entries(vectors.appProbes) as [App, string][]) {
      const plain = await open(keys[app], hex(probe), {
        userId,
        objectId,
        app,
        purpose: 'meta-key',
      });
      expect(fromUtf8(plain)).toBe('probe');
    }
  });

  it('writes and reads meta', async () => {
    const keys = await deriveAppKeys(accountKey);
    const ref: ObjectRef = { userId, objectId, app: 'notes' };
    const blob = await sealMeta(keys.notes, ref, utf8(vectors.meta.json), {
      key: hex(vectors.meta.key),
      nonce,
    });
    expect(toHex(blob)).toBe(vectors.meta.blob);
    expect(fromUtf8(await openMeta(keys.notes, ref, blob))).toBe(vectors.meta.json);
  });

  it('writes and reads blocks', async () => {
    const { blocks } = vectors;
    const content = new Uint8Array(blocks.length);
    for (let i = 0; i < content.length; i++) content[i] = (i * 31 + Math.floor(i / 251)) % 256;
    expect(sha256(content)).toBe(blocks.plainSha256);
    const key = await importAes(hex(blocks.key));
    const ref: ObjectRef = { userId, objectId, app: 'files' };
    const first = await encryptBlock(key, ref, 0, false, content.subarray(0, BLOCK_SIZE));
    const second = await encryptBlock(key, ref, 1, true, content.subarray(BLOCK_SIZE));
    expect([sha256(first), sha256(second)]).toEqual(blocks.sha256);
    expect(first.length + second.length).toBe(storedSize(content.length));
    expect(sha256(await decryptBlock(key, ref, 1, content.length, second))).toBe(
      sha256(content.subarray(BLOCK_SIZE)),
    );
    const empty = await encryptBlock(key, ref, 0, true, new Uint8Array(0));
    expect(sha256(empty)).toBe(blocks.emptySha256);
    expect((await decryptBlock(key, ref, 0, 0, empty)).length).toBe(0);
  });

  it('writes and reads shares with and without a password', async () => {
    const { share } = vectors;
    const id = hex(share.id);
    const secret = hex(share.secret);
    const header = JSON.parse(share.headerJson) as ShareHeader;
    expect(toHex(await sealShareHeader(secret, id, header, nonce))).toBe(share.header);
    expect(await openShareHeader(secret, id, hex(share.header))).toEqual(header);

    const plain = await deriveShareKeys(secret, id);
    expect(toHex(plain.proof)).toBe(share.proof);
    const manifest = utf8(share.manifestJson);
    expect(toHex(await sealManifest(plain.content, id, manifest, nonce))).toBe(share.manifest);

    const { linkPassword } = share;
    const locked = await deriveShareKeys(secret, id, {
      kdf,
      text: linkPassword.text,
      salt: hex(linkPassword.salt),
      params: kdfParams,
    });
    expect(toHex(locked.proof)).toBe(linkPassword.proof);
    expect(fromUtf8(await openManifest(locked.content, id, hex(linkPassword.manifest)))).toBe(
      share.manifestJson,
    );
    await expect(
      openManifest(plain.content, id, hex(linkPassword.manifest)),
    ).rejects.toBeInstanceOf(DecryptError);
  });
});

describe('tampering is noticed', () => {
  const ref: ObjectRef = { userId, objectId, app: 'files' };

  it('rejects changed, swapped, dropped and truncated blocks', async () => {
    const key = await importAes(randomBytes(32));
    const length = 2 * BLOCK_SIZE + 100;
    const block = new Uint8Array(BLOCK_SIZE);
    const stored = [
      await encryptBlock(key, ref, 0, false, block),
      await encryptBlock(key, ref, 1, false, block),
      await encryptBlock(key, ref, 2, true, new Uint8Array(100)),
    ] as const;
    const fails = (index: number, size: number, data: Bytes) =>
      expect(decryptBlock(key, ref, index, size, data)).rejects.toBeInstanceOf(DecryptError);

    expect((await decryptBlock(key, ref, 2, length, stored[2])).length).toBe(100);
    await fails(0, length, flip(stored[0], 0));
    await fails(0, length, flip(stored[0], stored[0].length - 1));
    await fails(0, length, stored[1]);
    await fails(1, length, stored[0]);
    await fails(2, length, stored[2].slice(0, -1));
    await fails(2, length, new Uint8Array(0));
    // A server that drops the end would have to pass off a middle block as the last one.
    await fails(1, 2 * BLOCK_SIZE, stored[1]);
    // Length from meta that does not match the padding.
    await fails(2, 2 * BLOCK_SIZE + 5000, stored[2]);
  });

  it('rejects blocks under another user, object or app', async () => {
    const key = await importAes(randomBytes(32));
    const data = await encryptBlock(key, ref, 0, true, utf8('x'));
    for (const other of [
      { ...ref, userId: randomBytes(16) },
      { ...ref, objectId: randomBytes(16) },
      { ...ref, app: 'gallery' as const },
    ]) {
      await expect(decryptBlock(key, other, 0, 1, data)).rejects.toBeInstanceOf(DecryptError);
    }
  });

  it('rejects changed or moved meta', async () => {
    const keys = await deriveAppKeys(randomBytes(32));
    const blob = await sealMeta(keys.files, ref, utf8('{}'));
    for (const index of [0, 1, 5, 40, 70, blob.length - 1]) {
      await expect(openMeta(keys.files, ref, flip(blob, index))).rejects.toBeInstanceOf(
        DecryptError,
      );
    }
    await expect(openMeta(keys.files, ref, blob.slice(0, 30))).rejects.toBeInstanceOf(DecryptError);
    await expect(openMeta(keys.notes, ref, blob)).rejects.toBeInstanceOf(DecryptError);
    await expect(
      openMeta(keys.files, { ...ref, objectId: randomBytes(16) }, blob),
    ).rejects.toBeInstanceOf(DecryptError);
  });

  it('does not accept a password wrap as a recovery wrap', async () => {
    const { wrap } = await recoveryCredentials(generateRecovery());
    const wrapped = await wrapAccountKey(wrap, accountKey, userId, 'password-wrap');
    await expect(unwrapAccountKey(wrap, wrapped, userId, 'recovery-wrap')).rejects.toBeInstanceOf(
      DecryptError,
    );
  });
});

describe('rules of the format', () => {
  it('uses a new key and nonce for every version of meta', async () => {
    const keys = await deriveAppKeys(randomBytes(32));
    const ref: ObjectRef = { userId, objectId, app: 'notes' };
    const a = await sealMeta(keys.notes, ref, utf8('{}'));
    const b = await sealMeta(keys.notes, ref, utf8('{}'));
    expect(toHex(a)).not.toBe(toHex(b));
    expect(toHex(a.slice(62, 94))).not.toBe(toHex(b.slice(62, 94)));
  });

  it('hides the length of small content', async () => {
    const keys = await deriveAppKeys(randomBytes(32));
    const ref: ObjectRef = { userId, objectId, app: 'notes' };
    const sizes = await Promise.all(
      [0, 1, 500, 1020].map(
        async (n) => (await sealMeta(keys.notes, ref, new Uint8Array(n))).length,
      ),
    );
    expect(new Set(sizes).size).toBe(1);
    await expect(sealMeta(keys.notes, ref, new Uint8Array(META_MAX + 1))).rejects.toBeInstanceOf(
      TooLargeError,
    );
  });

  it('refuses weak or absurd key derivation parameters', () => {
    expect(() => checkKdfParams({ m: 65535, t: 3, p: 1 })).toThrow(WeakKdfError);
    expect(() => checkKdfParams({ m: 65536, t: 2, p: 1 })).toThrow(WeakKdfError);
    expect(() => checkKdfParams({ m: 65536, t: 3, p: 0 })).toThrow(WeakKdfError);
    expect(() => checkKdfParams({ m: 2 ** 31, t: 3, p: 1 })).toThrow(WeakKdfError);
    expect(() => checkKdfParams({ m: 65536.5, t: 3, p: 1 })).toThrow(WeakKdfError);
    expect(() => checkKdfParams(kdfParams)).not.toThrow();
  });

  it('separates the text fields in the additional data', () => {
    const base = { userId, objectId } as const;
    const seen = new Set<string>();
    for (const app of ['notes', 'files', 'share'] as const) {
      for (const purpose of ['meta', 'meta-key', 'block'] as const) {
        for (const block of [0, 1]) seen.add(toHex(encodeAad({ ...base, app, purpose, block })));
      }
    }
    expect(seen.size).toBe(18);
  });

  it('rejects padding that is not zero', () => {
    const padded = new Uint8Array(1024);
    padded[3] = 1;
    expect(unpadMessage(padded).length).toBe(1);
    padded[900] = 1;
    expect(() => unpadMessage(padded)).toThrow(DecryptError);
  });

  it('counts blocks at the edges', () => {
    expect([0, 1, BLOCK_SIZE, BLOCK_SIZE + 1].map(blockCount)).toEqual([1, 1, 1, 2]);
  });
});

describe('recovery key input', () => {
  it('survives the round trip in any spelling', () => {
    for (let i = 0; i < 50; i++) {
      const secret = generateRecovery();
      const text = formatRecovery(secret);
      expect(text).toMatch(/^([A-HJ-NP-Z2-9]{4} ){7}[A-HJ-NP-Z2-9]{4}$/);
      for (const variant of [
        text,
        text.toLowerCase(),
        text.replace(/ /g, '-'),
        text.replace(/ /g, ''),
        ` ${text.replace(/ /g, '\n')} `,
      ]) {
        expect(toHex(parseRecovery(variant)!)).toBe(toHex(secret));
      }
    }
  });

  it('rejects wrong length and characters that are not in the alphabet', () => {
    expect(parseRecovery('H7QF')).toBeNull();
    expect(parseRecovery('0000 0000 0000 0000 0000 0000 0000 0000')).toBeNull();
    expect(parseRecovery('')).toBeNull();
  });
});

describe('text encodings', () => {
  it('round trips base64url and rejects garbage', () => {
    for (let length = 0; length < 40; length++) {
      const data = randomBytes(length);
      expect(toHex(fromBase64Url(toBase64Url(data)))).toBe(toHex(data));
    }
    expect(() => fromBase64Url('a+b/')).toThrow();
    expect(parseShareFragment('#short')).toBeNull();
    expect(parseShareFragment(`#${toBase64Url(randomBytes(16))}`)?.length).toBe(16);
  });
});
