import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { pdf, text } from './documents';
import {
  device,
  expect,
  filesTest as test,
  go,
  invite,
  login,
  reach,
  setup,
  unlock,
} from './fixtures';
import { picture, type TestFile } from './pictures';
import type { TestServer } from './server';

const SECRET = 'Zwetschgenknoedel-Losung-93';

const choose = (page: Page, files: TestFile[]): Promise<void> =>
  page.locator('.files-tools input[type=file]').setInputFiles(files);

const finished = (page: Page, amount: number, timeout = 40_000): Promise<void> =>
  expect(page.getByText(`${amount} von ${amount} gespeichert`)).toBeVisible({ timeout });

async function upload(page: Page, files: TestFile[], timeout?: number): Promise<void> {
  await choose(page, files);
  await finished(page, files.length, timeout);
  await page.getByRole('button', { name: 'Liste schließen' }).click();
}

const entry = (page: Page, name: string) =>
  page.locator('.listing-rows').getByRole('link', { name: new RegExp(`^${escape(name)}`) });

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function newFolder(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Neuer Ordner' }).click();
  await page.getByLabel('Name des Ordners').fill(name);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(entry(page, name)).toBeVisible();
}

const mark = (page: Page, name: string) => page.getByLabel(`${name} auswählen`, { exact: true });

const download = async (page: Page, action: () => Promise<void>): Promise<[string, Buffer]> => {
  const waiting = page.waitForEvent('download');
  await action();
  const file = await waiting;
  return [file.suggestedFilename(), readFileSync(await file.path())];
};

const load = (page: Page) =>
  download(page, () => page.getByRole('button', { name: 'Laden', exact: true }).click());

function everyFile(folder: string): [string, Buffer][] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name))
    .map((path) => [path, readFileSync(path)]);
}

const openDatabase = (server: TestServer, readOnly = true): DatabaseSync => {
  const name = readdirSync(server.data).find((one) => one.endsWith('.db'))!;
  return new DatabaseSync(join(server.data, name), { readOnly });
};

/** The files with encrypted content, without the database. */
const blocks = (server: TestServer): string[] =>
  everyFile(server.data)
    .map(([path]) => path)
    .filter((path) => !/\.(db|db-wal|db-shm|toml|lock)$/.test(path));

/** What the server holds of this kind. */
function amount(server: TestServer, where: string): number {
  const db = openDatabase(server);
  const row = db.prepare(`SELECT count(*) AS n FROM objects WHERE ${where}`).get();
  db.close();
  return Number(row?.n);
}

test('nothing readable on the server, content comes back unchanged', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, `Ordner ${SECRET}`);
  await entry(page, `Ordner ${SECRET}`).click();
  const middle = randomBytes(32);
  const buffer = Buffer.concat([
    Buffer.from(SECRET),
    randomBytes(5_000_000),
    middle,
    randomBytes(400_000),
  ]);
  const name = `Datei ${SECRET}.bin`;
  await upload(page, [{ name, mimeType: 'application/octet-stream', buffer }]);
  await entry(page, name).click();
  await expect(page.getByText('Keine Vorschau für diese Datei')).toBeVisible();
  const [saved, data] = await load(page);
  expect(saved).toBe(name);
  expect(data.equals(buffer)).toBe(true);

  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const cache of await caches.keys()) {
      for (const request of await (await caches.open(cache)).keys()) urls.push(request.url);
    }
    return { local: localStorage.length + sessionStorage.length, urls };
  });
  expect(kept.local).toBe(0);
  expect(kept.urls.filter((url) => /\/(api|laden)\//.test(url))).toEqual([]);

  await server.stop();
  const needles = [Buffer.from(SECRET), Buffer.from(SECRET, 'utf16le'), middle];
  const leaks = [...everyFile(server.data), ['log', Buffer.from(server.log)] as const]
    .filter(([, content]) => needles.some((needle) => content.includes(needle)))
    .map(([path]) => path);
  expect(leaks).toEqual([]);
});

test('folders, renaming, moving, search and undoing', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, 'Dokumente');
  await newFolder(page, 'Technik');
  await page.getByRole('button', { name: 'Neuer Ordner' }).click();
  await page.getByLabel('Name des Ordners').fill('dokumente');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText('Diesen Namen gibt es hier schon.')).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await entry(page, 'Dokumente').click();
  await newFolder(page, 'Verträge');
  await upload(page, [text('Miete.txt', 'Kaltmiete'), text('Strom.txt', 'Abschlag')]);

  await mark(page, 'Miete.txt').click();
  await page.getByRole('button', { name: 'Umbenennen' }).click();
  await page.getByLabel('Name', { exact: true }).fill('STROM.txt');
  await page.getByRole('dialog').getByRole('button', { name: 'Umbenennen' }).click();
  await expect(page.getByText('Diesen Namen gibt es hier schon.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Mietvertrag.txt');
  await page.getByRole('dialog').getByRole('button', { name: 'Umbenennen' }).click();
  await expect(entry(page, 'Mietvertrag.txt')).toBeVisible();

  await mark(page, 'Mietvertrag.txt').click();
  await mark(page, 'Strom.txt').click();
  await expect(page.getByText('2 ausgewählt')).toBeVisible();
  await expect(mark(page, 'Mietvertrag.txt')).toBeChecked();
  await expect(mark(page, 'Strom.txt')).toBeChecked();
  await page.getByRole('button', { name: 'Verschieben', exact: true }).click();
  await page.getByRole('radio', { name: 'Verträge' }).check();
  await page.getByRole('button', { name: 'Hierher verschieben' }).click();
  await expect(page.getByText('Nach „Verträge“ verschoben.')).toBeVisible();
  await expect(entry(page, 'Strom.txt')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(entry(page, 'Strom.txt')).toBeVisible();

  // A folder cannot go into itself, so it is not offered.
  await go(page, '/');
  await mark(page, 'Dokumente').click();
  await page.getByRole('button', { name: 'Verschieben', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Verträge' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Technik' }).check();
  await page.getByRole('button', { name: 'Hierher verschieben' }).click();
  await expect(entry(page, 'Dokumente')).toHaveCount(0);

  await page.getByLabel('Alle Dateien durchsuchen').fill('miet');
  await expect(page.getByText('In Technik/Dokumente')).toBeVisible();
  await entry(page, 'Mietvertrag.txt').click();
  await expect(page.locator('.sheet')).toHaveText('Kaltmiete');
  await page.reload();
  await unlock(page);
  await expect(page.locator('.sheet')).toHaveText('Kaltmiete');
  await page.getByRole('link', { name: 'Dokumente' }).click();
  await expect(page.getByRole('heading', { name: 'Dokumente' })).toBeVisible();
  const crumbs = page.getByRole('navigation', { name: 'Pfad' });
  await expect(crumbs.getByRole('link')).toHaveText(['Meine Dateien', 'Technik']);
});

test.describe(() => {
  // Requests of a service worker pass the interception by in WebKit.
  test.use({ serviceWorkers: 'block' });

  test('server goes away during an upload, the app is locked meanwhile', async ({
    page,
    server,
  }) => {
    await setup(page, server);
    const buffer = randomBytes(18_000_000);
    let sent = 0;
    await page.route('**/api/objects/*/chunks/*', async (route) => {
      if (route.request().method() === 'PUT' && ++sent === 3) await server.stop();
      await route.continue();
    });
    await choose(page, [{ name: 'Gross.bin', mimeType: '', buffer }]);
    await expect(page.getByText('Keine Verbindung, wartet')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).not.toContainText('Gross');
    const done = page.waitForResponse((answer) => answer.url().endsWith('/finish') && answer.ok(), {
      timeout: 30_000,
    });
    await server.start();
    await done;
    await unlock(page);
    await entry(page, 'Gross.bin').click();
    const [, data] = await load(page);
    expect(data.equals(buffer)).toBe(true);
  });

  test('an upload goes on where it was after the page was closed', async ({ page, server }) => {
    await setup(page, server);
    const buffer = randomBytes(18_000_000);
    const file = { name: 'Film.bin', mimeType: '', buffer };
    let sent: number[] = [];
    let block = true;
    await page.route('**/api/objects/*/chunks/*', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      const n = Number(route.request().url().split('/').at(-1));
      // The rest hangs until the page is gone.
      if (block && n >= 2) return;
      sent.push(n);
      await route.continue();
    });
    await choose(page, [file]);
    await expect(page.getByText(/^(3|4)\d % von 18 MB$/)).toBeVisible({ timeout: 20_000 });
    page.once('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await unlock(page);
    await expect(
      page.getByText('„Film.bin“ ist noch nicht vollständig hochgeladen.'),
    ).toBeVisible();
    await expect(entry(page, 'Film.bin')).toHaveCount(0);
    expect(sent).toEqual([0, 1]);

    block = false;
    sent = [];
    const again = page.getByLabel('Datei für „Film.bin“ wählen');
    await again.setInputFiles({ ...file, buffer: randomBytes(18_000_000) });
    await expect(page.getByText('Das ist nicht dieselbe Datei')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Liste schließen' }).click();
    await again.setInputFiles(file);
    await finished(page, 1);
    expect(sent).toEqual([2, 3, 4]);
    await expect(page.getByText('ist noch nicht vollständig')).toHaveCount(0);
    await entry(page, 'Film.bin').click();
    const [, data] = await load(page);
    expect(data.equals(buffer)).toBe(true);
  });

  test('unfinished uploads can be given up', async ({ page, server }) => {
    await setup(page, server);
    await page.route('**/api/objects/*/chunks/*', async (route) => {
      if (route.request().method() !== 'PUT') await route.continue();
    });
    await choose(page, [text('halb.txt', 'halb')]);
    await expect(page.getByText(/^0 % von/)).toBeVisible();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await unlock(page);
    await page.getByRole('button', { name: 'Upload von „halb.txt“ verwerfen' }).click();
    await expect(page.getByText('Hier ist noch nichts.')).toBeVisible();
    await expect.poll(() => amount(server, "state = 'open'")).toBe(0);

    await choose(page, [text('halb.txt', 'halb')]);
    await expect(page.getByText(/^0 % von/)).toBeVisible();
    await page.getByRole('button', { name: 'halb.txt abbrechen' }).click();
    await expect.poll(() => amount(server, "state = 'open'")).toBe(0);
    await expect(page.getByText('ist noch nicht vollständig')).toHaveCount(0);
  });

  test('full storage stops the queue and says why', async ({ page, server }) => {
    await setup(page, server);
    await page.route('**/api/objects/batch', (route) =>
      route.fulfill({
        status: 413,
        json: { error: 'quota_exceeded', used: 990_000_000, quota: 1_000_000_000 },
      }),
    );
    await choose(page, [text('a.txt', 'a'), text('b.txt', 'b')]);
    await expect(page.getByRole('alert')).toContainText('Dein Speicher ist voll');
    await page.unroute('**/api/objects/batch');
    await page.getByRole('button', { name: 'Weiter versuchen' }).click();
    await finished(page, 2);
  });

  test('the trash ends after 30 days of server time', async ({ page, server }) => {
    await setup(page, server);
    await upload(page, [text('alt.txt', 'alt'), text('bleibt.txt', 'bleibt')]);
    await mark(page, 'alt.txt').click();
    await page.getByRole('button', { name: 'Löschen' }).click();
    await expect(page.getByText('„alt.txt“ liegt im Papierkorb.')).toBeVisible();
    await go(page, '/papierkorb');
    await expect(page.getByText('Noch 30 Tage')).toBeVisible();
    let days = 29;
    await page.route('**/api/**', async (route) => {
      const response = await route.fetch();
      const date = new Date(Date.now() + days * 86_400_000).toUTCString();
      await route.fulfill({ response, headers: { ...response.headers(), date } });
    });
    await page.reload();
    await unlock(page);
    await expect(page.getByText('Noch 1 Tag', { exact: true })).toBeVisible();
    expect(amount(server, "kind = 'content' AND state = 'ready'")).toBe(2);
    days = 31;
    await page.reload();
    await unlock(page);
    await expect(page.getByText('Der Papierkorb ist leer.')).toBeVisible();
    await expect.poll(() => amount(server, "kind = 'content' AND state = 'ready'")).toBe(1);
    await go(page, '/');
    await expect(entry(page, 'bleibt.txt')).toBeVisible();
  });
});

test('same name: new version, both or not at all', async ({ page, server }) => {
  await setup(page, server);
  await upload(page, [text('Liste.txt', 'erste Fassung')]);
  const next = page.getByRole('button', { name: 'Weiter', exact: true });
  await choose(page, [text('liste.txt', 'zweite Fassung'), text('neu.txt', 'neu')]);
  await expect(page.getByRole('heading', { name: '„liste.txt“ gibt es hier schon' })).toBeVisible();
  await next.click();
  await finished(page, 2);
  await expect(page.locator('.listing-rows .entry')).toHaveCount(2);

  await choose(page, [text('Liste.txt', 'dritte Datei')]);
  await page.getByLabel('Beide behalten').check();
  await next.click();
  await finished(page, 1);
  await expect(entry(page, 'Liste (2).txt')).toBeVisible();
  await choose(page, [text('Liste.txt', 'nie'), text('noch eine.txt', 'x')]);
  await page.getByLabel('Überspringen').check();
  await next.click();
  await finished(page, 1);
  await choose(page, [text('Liste.txt', 'zweite Fassung')]);
  await next.click();
  await expect(page.getByText('Schon vorhanden')).toBeVisible();
  await page.getByRole('button', { name: 'Liste schließen' }).click();

  await entry(page, 'Liste.txt').click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toHaveText('zweite Fassung');
  const back = page.getByRole('button', { name: /^Version vom .* wiederherstellen$/ });
  await expect(back).toHaveCount(1);
  // Earlier versions do not count as files of their own, soon after the last upload.
  await expect.poll(() => amount(server, "kind = 'content' AND state = 'ready'")).toBe(5 - 1);
  await back.click();
  await expect(sheet).toHaveText('erste Fassung');
  await expect(back).toHaveCount(1);
  await back.click();
  await expect(sheet).toHaveText('zweite Fassung');

  // Switched off by the administration.
  await go(page, '/verwaltung/server');
  await page.getByLabel('Frühere Versionen aufheben').selectOption('Gar nicht');
  await page
    .waitForResponse((answer) => answer.url().includes('/settings') && answer.ok())
    .catch(() => {});
  await page.reload();
  await unlock(page);
  await go(page, '/');
  await expect(entry(page, 'Liste.txt')).toBeVisible();
  await expect
    .poll(
      async () => {
        await page.evaluate(() => dispatchEvent(new Event('online')));
        return amount(server, "state = 'ready' AND chunks > 0");
      },
      { timeout: 15_000 },
    )
    .toBe(4);
  await choose(page, [text('Liste.txt', 'vierte')]);
  await expect(page.getByLabel('Ersetzen')).toBeChecked();
});

test('trash: back to where it was, or gone for good', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, 'Projekte');
  await entry(page, 'Projekte').click();
  await newFolder(page, 'Entwürfe');
  await upload(page, [text('plan.txt', 'Plan')]);
  await entry(page, 'plan.txt').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await page.getByRole('button', { name: 'In den Papierkorb' }).click();
  await expect(page.getByRole('heading', { name: 'Projekte' })).toBeVisible();
  await expect(entry(page, 'plan.txt')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(entry(page, 'plan.txt')).toBeVisible();

  await mark(page, 'plan.txt').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('„plan.txt“ liegt im Papierkorb.')).toBeVisible();
  await go(page, '/');
  await mark(page, 'Projekte').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Hier ist noch nichts.')).toBeVisible();

  await go(page, '/papierkorb');
  await expect(page.getByText('Ordner nicht mehr da, heute gelöscht, 1 KB')).toBeVisible();
  await page.getByRole('button', { name: 'Projekte wiederherstellen' }).click();
  await expect(page.getByText('Aus Projekte, heute gelöscht, 1 KB')).toBeVisible();
  await page.getByRole('button', { name: 'plan.txt wiederherstellen' }).click();
  await expect(page.getByText('Der Papierkorb ist leer.')).toBeVisible();
  await go(page, '/');
  await expect(page.locator('.entry-size', { hasText: '2 Elemente' })).toBeVisible();

  await mark(page, 'Projekte').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await go(page, '/papierkorb');
  await page.getByRole('button', { name: 'Papierkorb leeren' }).click();
  await expect(page.getByText('Alles endgültig löschen?')).toBeVisible();
  await page.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect(page.getByText('Der Papierkorb ist leer.').first()).toBeVisible();
  // Only the top folder and the trash itself are left.
  await expect.poll(() => amount(server, "module = 'files' AND state <> 'deleted'")).toBe(2);
});

test('two devices change the same folder', async ({ page, server, browser }) => {
  await setup(page, server);
  await upload(page, [text('eins.txt', '1'), text('zwei.txt', '2'), text('drei.txt', '3')]);
  const other = await device(browser);
  await login(other, server);
  await expect(entry(other, 'eins.txt')).toBeVisible();

  await mark(page, 'eins.txt').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(entry(page, 'eins.txt')).toHaveCount(0);
  // Knows nothing of it yet, and must not bring it back.
  await mark(other, 'zwei.txt').click();
  await other.getByRole('button', { name: 'Umbenennen' }).click();
  await other.getByLabel('Name', { exact: true }).fill('zweite.txt');
  await other.getByRole('dialog').getByRole('button', { name: 'Umbenennen' }).click();
  await expect(entry(other, 'zweite.txt')).toBeVisible();
  await expect(entry(other, 'eins.txt')).toHaveCount(0);
  await upload(other, [text('vier.txt', '4')]);

  await newFolder(page, 'Ordner');
  for (const name of ['zweite.txt', 'drei.txt', 'vier.txt']) {
    await expect(entry(page, name)).toBeVisible();
  }
  await expect(entry(page, 'eins.txt')).toHaveCount(0);
});

test('export and import bring everything back', async ({ page, server, browser }) => {
  await setup(page, server);
  await newFolder(page, 'Reise');
  await newFolder(page, 'Leer');
  await entry(page, 'Reise').click();
  await newFolder(page, 'Karten');
  await upload(page, [text('Packliste.md', '# Koffer')]);
  await entry(page, 'Karten').click();
  await upload(page, [picture('a01', 'Karte', '2026-12-12')]);
  await go(page, '/');
  await upload(page, [text('ganz oben.txt', 'oben')]);

  await mark(page, 'Reise').click();
  const [part, some] = await load(page);
  expect(part).toMatch(/^Reise-\d{4}-\d\d-\d\d\.zip$/);
  expect(Object.keys(unzipSync(some)).sort()).toEqual([
    'Reise/Karten/Karte.jpg',
    'Reise/Packliste.md',
  ]);

  await go(page, '/konto');
  const [name, archive] = await download(page, () =>
    page.getByRole('button', { name: 'Alles exportieren' }).click(),
  );
  expect(name).toMatch(/^files-\d{4}-\d\d-\d\d\.zip$/);
  const content = unzipSync(archive);
  expect(Object.keys(content).sort()).toEqual([
    'Leer/',
    'Reise/Karten/Karte.jpg',
    'Reise/Packliste.md',
    'ganz oben.txt',
  ]);
  expect(strFromU8(content['Reise/Packliste.md']!)).toBe('# Koffer');

  const guest = await invite(page, browser, 'tom');
  await expect(guest.getByText('Hier ist noch nichts.')).toBeVisible();
  const bring = async () => {
    await go(guest, '/konto');
    await guest
      .locator('input[type=file]')
      .setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: archive });
    await finished(guest, 3);
  };
  await bring();
  await expect(entry(guest, 'Leer')).toBeVisible();
  // A second time changes nothing.
  await bring();
  await expect(guest.getByText('Schon vorhanden')).toHaveCount(3);
  await guest.getByRole('button', { name: 'Liste schließen' }).click();
  await entry(guest, 'Reise').click();
  await entry(guest, 'Packliste.md').click();
  await expect(guest.locator('.md h2')).toHaveText('Koffer');
});

test('previews, and nothing in a file is ever executed', async ({ page, server, browserName }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await setup(page, server);
  const attack = '<script>document.title="uebernommen"</script><img src=x onerror="alert(1)">';
  const wave = Buffer.alloc(44 + 8000, 128);
  wave.write('RIFF');
  wave.writeUInt32LE(36 + 8000, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(8000, 24);
  wave.writeUInt32LE(8000, 28);
  wave.writeUInt16LE(1, 32);
  wave.writeUInt16LE(8, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(8000, 40);
  const pages = Array.from({ length: 12 }, (_, n): [string, number][] => [
    [`Seite ${n + 1} mit Übersicht`, 24],
  ]);
  await upload(page, [
    picture('a01', 'Bild', '2026-12-12'),
    text('seite.html', attack),
    text('zeichnung.svg', `<svg xmlns="http://www.w3.org/2000/svg">${attack}</svg>`),
    text('notiz.md', `# Titel\n\n${attack}\n\n- [ ] eins`),
    text('LIESMICH', 'ohne Endung'),
    text('leer.txt', ''),
    { name: 'daten.xyz', mimeType: '', buffer: Buffer.from([1, 2, 0, 3]) },
    { name: 'kaputt.png', mimeType: '', buffer: Buffer.from('kein Bild') },
    { name: 'ton.wav', mimeType: '', buffer: wave },
    pdf('Buch.pdf', pages),
    { ...pdf('kaputt.pdf', []), buffer: Buffer.from('%PDF-1.4 abgebrochen') },
  ]);
  const show = async (name: string) => {
    await go(page, '/');
    await entry(page, name).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  };
  const sheet = page.locator('.sheet');
  await show('Bild.jpg');
  await expect
    .poll(() =>
      page.locator('.stage > img').evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(100);
  await show('seite.html');
  await expect(sheet).toHaveText(attack);
  await show('zeichnung.svg');
  await expect(sheet).toContainText(attack);
  await show('notiz.md');
  await expect(sheet.locator('h2')).toHaveText('Titel');
  await expect(sheet).toContainText(attack);
  await expect(sheet.locator('img, script')).toHaveCount(0);
  await show('LIESMICH');
  await expect(sheet).toHaveText('ohne Endung');
  await show('leer.txt');
  await expect(page.getByText('Diese Datei ist leer.')).toBeVisible();
  await show('daten.xyz');
  await expect(page.getByText('Keine Vorschau für diese Datei')).toBeVisible();
  await show('kaputt.png');
  await expect(page.getByText('Dieser Browser kann das Format nicht anzeigen.')).toBeVisible();
  await show('ton.wav');
  // The WebKit of Playwright for Windows fails with every sound, so this checks the way out.
  if (browserName === 'webkit' && process.platform === 'win32') {
    await expect(page.getByText('Dieser Browser kann das Format nicht anzeigen.')).toBeVisible();
  } else {
    await expect
      .poll(() => page.locator('audio').evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBeCloseTo(1, 1);
  }

  await show('Buch.pdf');
  const first = page.getByRole('group', { name: 'Seite 1 von 12' });
  await expect(first).toContainText('Seite 1 mit Übersicht', { timeout: 20_000 });
  const ink = () =>
    first.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let dark = 0;
      for (let at = 0; at < data.length; at += 4) if (data[at]! < 100) dark++;
      return dark;
    });
  expect(await ink()).toBeGreaterThan(500);
  // Pages far away take no memory.
  const last = page.getByRole('group', { name: 'Seite 12 von 12' });
  expect(await last.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(
    300,
  );
  await last.scrollIntoViewIfNeeded();
  await expect(last).toContainText('Seite 12 mit Übersicht');
  await expect
    .poll(() => first.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width))
    .toBe(0);
  await show('kaputt.pdf');
  await expect(page.getByText('Das PDF ließ sich nicht darstellen.')).toBeVisible();

  await expect(page).not.toHaveTitle('uebernommen');
  expect(problems).toEqual([]);
});

test('damage stays where it is', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, 'Kaputt');
  await entry(page, 'Kaputt').click();
  await upload(page, [text('darin.txt', 'noch da')]);
  const folder = new URL(page.url()).pathname.split('/')[2]!;
  await go(page, '/');
  await upload(page, [text('heil.txt', 'heil')]);
  const before = new Set(blocks(server));
  await upload(page, [text('block.txt', 'weg')]);
  const added = blocks(server).filter((path) => !before.has(path));
  expect(added).toHaveLength(1);

  await server.stop();
  const db = openDatabase(server, false);
  const row = db.prepare('SELECT meta FROM objects WHERE lower(hex(id)) = ?').get(folder) as {
    meta: Uint8Array;
  };
  const meta = Uint8Array.from(row.meta);
  meta[meta.length - 5]! ^= 1;
  db.prepare('UPDATE objects SET meta = ? WHERE lower(hex(id)) = ?').run(meta, folder);
  db.close();
  const content = readFileSync(added[0]!);
  content[content.length - 20]! ^= 1;
  writeFileSync(added[0]!, content);
  await server.start();

  await go(page, '/');
  await page.reload();
  await unlock(page);
  await expect(page.locator('.entry').filter({ hasText: 'Kaputt' })).toContainText('Beschädigt');
  await entry(page, 'Kaputt').click();
  await expect(page.getByText('Das Verzeichnis dieses Ordners ist beschädigt.')).toBeVisible();
  await go(page, '/');
  await entry(page, 'Wiedergefunden').click();
  await mark(page, 'darin.txt').click();
  await page.getByRole('button', { name: 'Verschieben', exact: true }).click();
  await page.getByRole('radio', { name: 'Meine Dateien' }).check();
  await page.getByRole('button', { name: 'Hierher verschieben' }).click();
  await go(page, '/');
  await expect(entry(page, 'Wiedergefunden')).toHaveCount(0);
  await entry(page, 'darin.txt').click();
  await expect(page.locator('.sheet')).toHaveText('noch da');
  await go(page, '/');
  await entry(page, 'block.txt').click();
  await expect(page.locator('.stage').getByRole('alert')).toContainText('beschädigt');
  await go(page, '/');
  await entry(page, 'heil.txt').click();
  await expect(page.locator('.sheet')).toHaveText('heil');
});

test('a large file goes to the disk in pieces', async ({ page, server, browserName }) => {
  test.setTimeout(120_000);
  await setup(page, server);
  const name = "Sicherung (alt) 'x' Größe.bin";
  // The service worker takes over with the second visit at the latest.
  await page.reload();
  await unlock(page);
  await expect(page.getByLabel('Alle Dateien durchsuchen')).toBeVisible();
  // Playwright takes no files above 50 MB, so this one is made in the page.
  await page.evaluate(
    async ([wanted]) => {
      const data = new Uint8Array(61_000_000);
      for (let n = 0; n < data.length; n += 1000) data[n] = n / 1000;
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], wanted!));
      const input = document.querySelector<HTMLInputElement>('.files-tools input[type=file]')!;
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [name],
  );
  await finished(page, 1);
  await entry(page, 'Sicherung').click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Laden', exact: true }).click();
  const file = await waiting;
  if (browserName !== 'webkit') expect(file.url()).toContain('/laden/');
  expect(file.suggestedFilename()).toContain('Größe.bin');
  const data = readFileSync(await file.path());
  expect(data.length).toBe(61_000_000);
  let wrong = 0;
  for (let n = 0; n < data.length; n += 1000) if (data[n] !== ((n / 1000) & 255)) wrong++;
  expect(wrong).toBe(0);
});

test('files and folders dragged onto a folder', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, 'Test');
  await newFolder(page, 'Unten');
  await upload(page, [text('eins.txt', '1'), text('zwei.txt', '2'), text('drei.txt', '3')]);
  const row = (name: string) => page.locator('.entry').filter({ hasText: name });
  const side = (name: string) =>
    page.getByRole('navigation', { name: 'Ordner' }).getByRole('link', { name });

  // Everything chosen goes along.
  await mark(page, 'eins.txt').click();
  await mark(page, 'zwei.txt').click();
  await row('eins.txt').dragTo(row('Test'));
  await expect(page.getByText('Nach „Test“ verschoben.')).toBeVisible();
  await expect(page.locator('.entry')).toHaveCount(3);
  await expect(page.getByLabel('Alle Dateien durchsuchen')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.entry')).toHaveCount(5);

  // One that is not chosen goes alone, also to the folders at the side.
  await mark(page, 'eins.txt').click();
  await row('drei.txt').dragTo(side('Test'));
  await expect(row('drei.txt')).toHaveCount(0);
  await expect(row('eins.txt')).toBeVisible();
  await row('Unten').dragTo(row('Test'));
  await expect(row('Unten')).toHaveCount(0);

  await entry(page, 'Test').click();
  await expect(page.locator('.entry')).toHaveCount(2);
  // A folder does not go into itself, and nothing is uploaded by accident.
  await row('Unten').dragTo(side('Unten'));
  await expect(page.locator('.entry')).toHaveCount(2);
  await row('drei.txt').dragTo(
    page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Meine Dateien' }),
  );
  await expect(page.locator('.entry')).toHaveCount(1);
  await go(page, '/');
  await expect(row('drei.txt')).toBeVisible();
});

test('files dropped into the window', async ({ page, server }) => {
  await setup(page, server);
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['gezogen'], 'gezogen.txt', { type: 'text/plain' }));
    return data;
  });
  await expect(page.getByText('Hier ist noch nichts.')).toBeVisible();
  const hint = page.getByText('Loslassen, um hier hochzuladen');
  const drag = (type: string, target: string) =>
    page.dispatchEvent(target, type, { dataTransfer: transfer });
  await drag('dragenter', '.files-main');
  await expect(hint).toBeVisible();
  // On the way to another element the new one is entered before the old one is left.
  await drag('dragenter', '.files-tools');
  await drag('dragleave', '.files-main');
  await page.waitForTimeout(200);
  await expect(hint).toBeVisible();
  await drag('dragleave', '.files-tools');
  await expect(hint).toHaveCount(0);
  await drag('dragenter', '.files-main');
  await expect(hint).toBeVisible();
  await drag('drop', '.files-main');
  await finished(page, 1);
  await expect(hint).toHaveCount(0);
  await entry(page, 'gezogen.txt').click();
  await expect(page.locator('.sheet')).toHaveText('gezogen');
});

test('many small files at once', async ({ page, server }) => {
  // About 15 seconds on its own, several times that next to other browsers.
  test.setTimeout(180_000);
  await setup(page, server);
  const files = Array.from({ length: 150 }, (_, n) =>
    text(`Datei ${n + 1}.txt`, `Inhalt ${n + 1}`),
  );
  await upload(page, files, 120_000);
  await expect(page.locator('.entry')).toHaveCount(150);
  await expect(page.locator('.entry-link').nth(9)).toContainText('Datei 10.txt');
  await mark(page, 'Datei 1.txt').click();
  await mark(page, 'Datei 150.txt').click({ modifiers: ['Shift'] });
  await expect(page.getByText('150 ausgewählt')).toBeVisible();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Hier ist noch nichts.')).toBeVisible();
  await go(page, '/papierkorb');
  await page.getByRole('button', { name: 'Papierkorb leeren' }).click();
  await page.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect(page.getByText('Der Papierkorb ist leer.').first()).toBeVisible();
  expect(amount(server, "module = 'files' AND state <> 'deleted'")).toBe(2);
});

test('backup opens on an empty system', async ({ page, server, browser }) => {
  await setup(page, server);
  await newFolder(page, 'Wichtig');
  await entry(page, 'Wichtig').click();
  const buffer = randomBytes(5_000_000);
  await upload(page, [{ name: 'daten.bin', mimeType: '', buffer }]);
  const output = server.run('backup');
  await server.stop();
  const backup = everyFile(server.data).find(([path]) => output.includes(path))![0];
  await server.moveToEmptyFolder(backup);
  const other = await device(browser);
  await login(other, server);
  await entry(other, 'Wichtig').click();
  await entry(other, 'daten.bin').click();
  const [, data] = await load(other);
  expect(data.equals(buffer)).toBe(true);
});

test('with the keyboard alone', async ({ page, server }) => {
  await setup(page, server);
  await newFolder(page, 'Ziel');
  await upload(page, [text('brief.txt', 'Hallo')]);
  await page.getByLabel('Alle Dateien durchsuchen').focus();
  await reach(page, /^brief\.txt auswählen$/);
  await page.keyboard.press('Space');
  await expect(page.getByText('1 ausgewählt')).toBeVisible();
  await reach(page, /^Verschieben$/, true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await reach(page, /^Meine Dateien$/);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Ziel' })).toBeChecked();
  await reach(page, /^Hierher verschieben$/);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nach „Ziel“ verschoben.')).toBeVisible();
  await page.locator('.listing-rows').getByRole('link', { name: /^Ziel/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Ziel' })).toBeVisible();
  await entry(page, 'brief.txt').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet')).toHaveText('Hallo');
  await page.keyboard.press('Escape');
  await expect(entry(page, 'brief.txt')).toBeVisible();
});
