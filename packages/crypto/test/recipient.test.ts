import { beforeAll, describe, expect, test } from 'vitest';
import { fromBase64Url, toBase64Url } from '../src/bytes';
import { DecryptError } from '../src/format';
import type { KdfModule } from '../src/kdf';
import type { ShareContent } from '../src/protocol';
import { createRecipient } from '../src/recipient';
import { createSealer } from '../src/sealer';
import { LockedError, createVault } from '../src/vault';
import { loadKdf } from './load-kdf';

let kdf: KdfModule;
beforeAll(async () => {
  kdf = await loadKdf();
});

async function send(content: ShareContent, password: string | null) {
  const sealer = createSealer();
  const vault = createVault(kdf, (lent) => sealer.accept(lent));
  await vault.register('korrekt pferd batterie');
  return { sealer, share: await vault.newShare(content, password) };
}

const hash = async (proof: string) =>
  toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64Url(proof))));

describe('links', () => {
  test('a text arrives and the server can check the proof', async () => {
    const { share } = await send({ kind: 'text', text: 'WLAN: Größe 7' }, null);
    const recipient = createRecipient(kdf);
    expect(await recipient.look(share.id, share.secret, share.header)).toEqual({
      kind: 'text',
      password: false,
    });
    expect(await hash(await recipient.prove(null))).toBe(share.proofHash);
    expect(await recipient.read(share.manifest)).toEqual({ kind: 'text', text: 'WLAN: Größe 7' });
  });

  test('a wrong password gives a wrong proof and opens nothing', async () => {
    const { share } = await send({ kind: 'text', text: 'geheim' }, 'am Telefon gesagt');
    const recipient = createRecipient(kdf);
    const seen = await recipient.look(share.id, share.secret, share.header);
    expect(seen.password).toBe(true);
    await expect(recipient.prove(null)).rejects.toThrow(DecryptError);
    expect(await hash(await recipient.prove('geraten'))).not.toBe(share.proofHash);
    await expect(recipient.read(share.manifest)).rejects.toThrow(DecryptError);
    expect(await hash(await recipient.prove('am Telefon gesagt'))).toBe(share.proofHash);
    expect(await recipient.read(share.manifest)).toEqual({ kind: 'text', text: 'geheim' });
  });

  test('files travel as one stream and names stay out of everything the server gets', async () => {
    const files = [
      { name: 'Mietvertrag.pdf', size: 3, at: 0 },
      { name: 'leer.txt', size: 0, at: 3 },
      { name: 'Übergabe.txt', size: 2, at: 3 },
    ];
    const { sealer, share } = await send({ kind: 'files', files }, null);
    const block = await sealer.encrypt(share.id, 0, true, Uint8Array.of(1, 2, 3, 4, 5).buffer);
    const recipient = createRecipient(kdf);
    await recipient.look(share.id, share.secret, share.header);
    await recipient.prove(null);
    expect(await recipient.read(share.manifest)).toEqual({ kind: 'files', files });
    expect([...(await recipient.decryptBlock(0, block.slice().buffer))]).toEqual([1, 2, 3, 4, 5]);
    const sent = [share.header, share.manifest, share.proofHash].map((text) =>
      new TextDecoder('latin1').decode(fromBase64Url(text)),
    );
    expect(sent.join('')).not.toContain('Mietvertrag');
    expect(sent.join('')).not.toContain(share.secret);
  });

  test('a changed or foreign link opens nothing', async () => {
    const { share } = await send({ kind: 'text', text: 'a' }, null);
    const { share: other } = await send({ kind: 'text', text: 'b' }, null);
    const recipient = createRecipient(kdf);
    for (const [id, secret, header] of [
      [share.id, other.secret, share.header],
      [other.id, share.secret, share.header],
      [share.id, share.secret, other.header],
      [share.id, share.secret.slice(0, -1), share.header],
      [share.id, '', share.header],
    ] as const) {
      await expect(recipient.look(id, secret, header)).rejects.toThrow(DecryptError);
    }
    await recipient.look(share.id, share.secret, share.header);
    await recipient.prove(null);
    await expect(recipient.read(other.manifest)).rejects.toThrow(DecryptError);
  });

  test('a locked vault makes no links', async () => {
    const vault = createVault(kdf);
    await expect(vault.newShare({ kind: 'text', text: 'a' }, null)).rejects.toThrow(LockedError);
  });
});
