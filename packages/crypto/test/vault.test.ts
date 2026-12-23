import { beforeAll, describe, expect, test } from 'vitest';
import { createVault, LockedError } from '../src/vault';
import { DecryptError } from '../src/format';
import { createSealer, type LentKey } from '../src/sealer';
import { WeakKdfError, type KdfModule } from '../src/kdf';
import { loadKdf } from './load-kdf';

const PASSWORD = 'korrekt pferd batterie';
const NOTE = 'ab'.repeat(16);

let kdf: KdfModule;
beforeAll(async () => {
  kdf = await loadKdf();
});

describe('vault', () => {
  test('register, lock, log in again', async () => {
    const first = createVault(kdf);
    const account = await first.register(PASSWORD);
    const meta = await first.seal('notes', NOTE, { title: 'Hallo' });

    const second = createVault(kdf);
    await expect(second.openMany('notes', [{ id: NOTE, meta }])).rejects.toThrow(LockedError);
    const auth = await second.loginProof(PASSWORD, account.salt, account.kdf);
    expect(auth).toBe(account.auth);
    await second.open(account.id, account.wrappedKey);
    expect(await second.openMany('notes', [{ id: NOTE, meta }])).toEqual([
      { ok: true, value: { title: 'Hallo' } },
    ]);
  });

  test('a wrong password neither proves nor opens anything', async () => {
    const vault = createVault(kdf);
    const account = await vault.register(PASSWORD);
    const other = createVault(kdf);
    expect(await other.loginProof('falsch falsch', account.salt, account.kdf)).not.toBe(
      account.auth,
    );
    await expect(other.open(account.id, account.wrappedKey)).rejects.toThrow(DecryptError);
    await expect(other.changePassword(account, 'falsch falsch', 'neu')).rejects.toThrow(
      DecryptError,
    );
  });

  test('content survives a new password and a recovery', async () => {
    const vault = createVault(kdf);
    const account = await vault.register(PASSWORD);
    const meta = await vault.seal('notes', NOTE, 1);
    const changed = await vault.changePassword(account, PASSWORD, 'ein neues passwort');
    expect(changed.currentAuth).toBe(account.auth);

    const recovering = createVault(kdf);
    // Typed by hand: lower case, dashes instead of spaces.
    const typed = account.recovery.toLowerCase().replaceAll(' ', '-');
    expect(await recovering.recoverProof(typed)).toBe(account.recoveryAuth);
    const recovered = await recovering.recoverFinish(account.id, account.recoveryKey, 'drittes pw');
    expect(recovered.recovery).not.toBe(account.recovery);

    for (const [keys, password] of [
      [changed, 'ein neues passwort'],
      [recovered, 'drittes pw'],
    ] as const) {
      const device = createVault(kdf);
      await device.loginProof(password, keys.salt, keys.kdf);
      await device.open(account.id, keys.wrappedKey);
      expect(await device.openMany('notes', [{ id: NOTE, meta }])).toEqual([
        { ok: true, value: 1 },
      ]);
    }
  });

  test('one damaged object does not hide the others', async () => {
    const vault = createVault(kdf);
    await vault.register(PASSWORD);
    const good = await vault.seal('notes', NOTE, 'gut');
    const other = 'cd'.repeat(16);
    expect(
      await vault.openMany('notes', [
        { id: NOTE, meta: good },
        // Delivered under a foreign id, as a hostile server might try.
        { id: other, meta: good },
      ]),
    ).toEqual([{ ok: true, value: 'gut' }, { ok: false }]);
    expect(await vault.openMany('files', [{ id: NOTE, meta: good }])).toEqual([{ ok: false }]);
  });

  test('refuses weakened parameters and unreadable recovery keys', async () => {
    const vault = createVault(kdf);
    const account = await vault.register(PASSWORD);
    await expect(vault.loginProof(PASSWORD, account.salt, { m: 1024, t: 1, p: 1 })).rejects.toThrow(
      WeakKdfError,
    );
    expect(await vault.recoverProof('ABCD')).toBeNull();
  });

  test('block keys stay inside, also when meta is written again', async () => {
    const lent: LentKey[] = [];
    const vault = createVault(kdf, (key) => lent.push(key));
    const account = await vault.register(PASSWORD);
    await vault.newBlockKey(NOTE);
    const meta = await vault.seal('gallery', NOTE, { title: 'Bild' });
    await vault.lend('gallery', NOTE);
    const secret = Buffer.from(lent[0]!.key).toString('base64url');

    const sealer = createSealer();
    // Asked for before the key has arrived.
    const waiting = sealer.encrypt(NOTE, 0, true, new Uint8Array([1, 2, 3]).buffer);
    sealer.accept(lent[0]!);
    const block = await waiting;

    const device = createVault(kdf);
    await device.loginProof(PASSWORD, account.salt, account.kdf);
    await device.open(account.id, account.wrappedKey);
    const opened = await device.openMany('gallery', [{ id: NOTE, meta }]);
    expect(opened).toEqual([{ ok: true, value: { title: 'Bild' } }]);
    expect(JSON.stringify(opened)).not.toContain(secret);
    expect([...(await device.decryptBlock('gallery', NOTE, 0, 3, block.slice().buffer))]).toEqual([
      1, 2, 3,
    ]);

    const renamed = await device.seal('gallery', NOTE, { title: 'Neu' });
    const third = createVault(kdf);
    await third.loginProof(PASSWORD, account.salt, account.kdf);
    await third.open(account.id, account.wrappedKey);
    await third.openMany('gallery', [{ id: NOTE, meta: renamed }]);
    expect((await third.decryptBlock('gallery', NOTE, 0, 3, block.slice().buffer)).length).toBe(3);
    await expect(third.decryptBlock('files', NOTE, 0, 3, block.slice().buffer)).rejects.toThrow(
      DecryptError,
    );
    await expect(
      third.decryptBlock('gallery', 'cd'.repeat(16), 0, 3, block.slice().buffer),
    ).rejects.toThrow(DecryptError);
  });
});
