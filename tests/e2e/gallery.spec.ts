import type { Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { strFromU8, unzipSync } from 'fflate';
import { device, expect, galleryTest as test, go, login, setup, unlock } from './fixtures';
import { PLACE, picture, type TestFile } from './pictures';

const SECRET = 'Zwetschgenknoedel-Losung-93';

const upload = async (page: Page, files: TestFile[], total = files.length): Promise<void> => {
  await go(page, '/hochladen');
  await page.locator('input[type=file]').setInputFiles(files);
  await expect(page.getByText(`${total} von ${total} gespeichert`)).toBeVisible({
    timeout: 30_000,
  });
};

const tile = (page: Page, title: string) =>
  page.getByRole('button', { name: `Öffnen: ${title}`, exact: true });

function everyFile(folder: string): [string, Buffer][] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => [path, readFileSync(path)]);
}

const download = async (page: Page, action: () => Promise<void>): Promise<[string, Buffer]> => {
  const waiting = page.waitForEvent('download');
  await action();
  const file = await waiting;
  return [file.suggestedFilename(), readFileSync(await file.path())];
};

test('nothing readable on the server, the place is gone from the original', async ({
  page,
  server,
}) => {
  await setup(page, server);
  const file = picture('a01', `Titel ${SECRET}`, '2026-12-12', { place: true });
  await upload(page, [file]);
  await go(page, '/alben');
  await page.getByRole('button', { name: 'Neues Album' }).click();
  await page.getByLabel('Name des Albums').fill(`Album ${SECRET}`);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText('Dieses Album ist noch leer.')).toBeVisible();
  await go(page, '/');
  await tile(page, `Titel ${SECRET}`).click();
  await expect(page.getByText('Beim Hochladen entfernt')).toBeVisible();
  await expect(page.getByText('12. Dezember 2026')).toBeVisible();

  const [name, data] = await download(page, () =>
    page.getByRole('button', { name: 'Laden' }).click(),
  );
  expect(name).toBe(`Titel ${SECRET}.jpg`);
  expect(data.length).toBe(file.buffer.length);
  expect(file.buffer.includes(PLACE)).toBe(true);
  expect(data.includes(PLACE)).toBe(false);

  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const cache of await caches.keys()) {
      for (const request of await (await caches.open(cache)).keys()) urls.push(request.url);
    }
    return { local: localStorage.length + sessionStorage.length, urls };
  });
  expect(kept.local).toBe(0);
  expect(kept.urls.filter((url) => url.includes('/api/'))).toEqual([]);

  await server.stop();
  // A stretch from the middle of the picture, which would be there if it were stored openly.
  const middle = file.buffer.subarray(60_000, 60_032);
  const needles = [Buffer.from(SECRET), Buffer.from(SECRET, 'utf16le'), middle, PLACE];
  const leaks = [...everyFile(server.data), ['log', Buffer.from(server.log)] as const]
    .filter(([, content]) => needles.some((needle) => content.includes(needle)))
    .map(([path]) => path);
  expect(leaks).toEqual([]);
});

test('the place stays if wanted, and the page says so', async ({ page, server }) => {
  await setup(page, server);
  await go(page, '/hochladen');
  await page.getByLabel('Standortdaten entfernen').uncheck();
  await page
    .locator('input[type=file]')
    .setInputFiles([
      picture('a01', 'Mit Ort', '2026-12-12', { place: true }),
      picture('a02', 'Ohne Ort', '2026-12-11'),
    ]);
  await expect(page.getByText('2 von 2 gespeichert')).toBeVisible();
  await go(page, '/');
  await tile(page, 'Mit Ort').click();
  await expect(page.getByText('Im Original enthalten')).toBeVisible();
  await page.getByRole('button', { name: 'Nächstes Bild' }).click();
  await expect(page.getByText('Keiner im Bild')).toBeVisible();
});

test('turned by the camera, edited, reset', async ({ page, server }) => {
  await setup(page, server);
  // Stored lying on its side: 1.5 becomes upright.
  await upload(page, [picture('a01', 'Hochkant', '2026-12-12', { orientation: 6 })]);
  await go(page, '/');
  await tile(page, 'Hochkant').click();
  const shape = () =>
    page
      .locator('.stage > img')
      .evaluate((image: HTMLImageElement) => image.naturalWidth / image.naturalHeight);
  await expect.poll(shape).toBeCloseTo(1 / 1.5, 1);

  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Um 90 Grad drehen' }).click();
  await page.getByRole('button', { name: '16:9' }).click();
  await page.getByLabel('Helligkeit').fill('20');
  await page.getByLabel('Titel').fill('Quer');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { name: 'Quer' })).toBeVisible();
  await expect.poll(shape).toBeCloseTo(16 / 9, 1);
  const [edited, data] = await download(page, () =>
    page.getByRole('button', { name: 'Laden', exact: true }).click(),
  );
  expect(edited).toBe('Quer.jpg');
  expect(data.subarray(0, 2).toString('hex')).toBe('ffd8');
  const [original] = await download(page, () =>
    page.getByRole('button', { name: 'Original laden' }).click(),
  );
  expect(original).toBe('Quer (Original).jpg');

  await page.reload();
  await unlock(page);
  await expect.poll(shape).toBeCloseTo(16 / 9, 1);
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Zurücksetzen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(shape).toBeCloseTo(1 / 1.5, 1);
  await expect(page.getByRole('button', { name: 'Original laden' })).toHaveCount(0);
});

test.describe(() => {
  // Requests of a service worker pass the interception by in WebKit.
  test.use({ serviceWorkers: 'block' });

  test('server goes away during an upload, the app is locked meanwhile', async ({
    page,
    server,
  }) => {
    await setup(page, server);
    await go(page, '/hochladen');
    // Large enough for several blocks, the rest behind the picture is ignored by every program.
    const base = picture('a03', 'Gross', '2026-08-21');
    const buffer = Buffer.concat([base.buffer, Buffer.alloc(18_000_000, 7)]);
    let sent = 0;
    await page.route('**/api/objects/*/chunks/*', async (route) => {
      if (route.request().method() === 'PUT' && ++sent === 4) await server.stop();
      await route.continue();
    });
    await page.locator('input[type=file]').setInputFiles([{ ...base, buffer }]);
    await expect(page.getByText('Keine Verbindung, wartet')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).not.toContainText('Gross');
    const finished = page.waitForResponse(
      (answer) => answer.url().endsWith('/finish') && answer.ok(),
      { timeout: 30_000 },
    );
    await server.start();
    await finished;
    // The original is the third object of a picture.
    await expect
      .poll(() => {
        const db = new DatabaseSync(join(server.data, database(server.data)), { readOnly: true });
        const row = db.prepare("SELECT count(*) AS n FROM objects WHERE state = 'ready'").get();
        db.close();
        return row?.n;
      })
      .toBeGreaterThanOrEqual(3);
    await unlock(page);
    await go(page, '/');
    await tile(page, 'Gross').click();
    const [, data] = await download(page, () =>
      page.getByRole('button', { name: 'Laden' }).click(),
    );
    expect(data.equals(buffer)).toBe(true);
  });
});

const database = (folder: string): string =>
  readdirSync(folder).find((name) => name.endsWith('.db'))!;

test('albums, selection and deleting on two devices', async ({ page, server, browser }) => {
  await setup(page, server);
  await upload(page, [
    picture('a01', 'Eins', '2026-12-12'),
    picture('a02', 'Zwei', '2026-12-11'),
    picture('a03', 'Drei', '2026-08-21'),
  ]);
  await go(page, '/');
  await page.getByRole('button', { name: 'Auswählen' }).click();
  await page.getByRole('button', { name: 'Auswählen: Eins' }).click();
  await page.getByRole('button', { name: 'Auswählen: Drei' }).click({ modifiers: ['Shift'] });
  await expect(page.getByText('3 Bilder ausgewählt')).toBeVisible();
  await page.getByRole('button', { name: 'Zu Album' }).click();
  await page.getByLabel('Neues Album').fill('Reise');
  await page.getByRole('button', { name: 'Anlegen und hinzufügen' }).click();
  await expect(page.getByText('Zu „Reise“ hinzugefügt.')).toBeVisible();

  const other = await device(browser);
  await login(other, server);
  await expect(tile(other, 'Eins')).toBeVisible();
  await go(other, '/alben');
  await other.getByRole('link', { name: /^Reise/ }).click();
  await expect(other.getByText('3 Bilder, August bis Dezember 2026')).toBeVisible();

  // Both change the album without knowing about each other.
  await tile(page, 'Eins').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await page.getByRole('alert').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByRole('heading', { name: 'Zwei' })).toBeVisible();
  await other.getByRole('button', { name: 'Auswählen' }).click();
  await other.getByRole('button', { name: 'Auswählen: Drei' }).click();
  await other.getByRole('button', { name: 'Aus Album' }).click();
  await expect(other.getByText('1 Bild, Dezember 2026')).toBeVisible();
  await go(other, '/');
  await expect(tile(other, 'Drei')).toBeVisible();
  await expect(tile(other, 'Eins')).toHaveCount(0);

  await other.getByLabel('Bilder durchsuchen').fill('reise');
  await expect(tile(other, 'Zwei')).toBeVisible();
  await expect(tile(other, 'Drei')).toHaveCount(0);
});

test('the pictures hold still in every size of the window', async ({
  playwright,
  server,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only here the test browser can show scrollbars');
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await device(browser);
    await setup(page, server);
    await upload(page, [
      picture('a01', 'Eins', '2026-12-12'),
      picture('a02', 'Zwei', '2026-12-11'),
      picture('a03', 'Drei', '2026-12-10'),
      picture('a04', 'Vier', '2026-12-09'),
      picture('a05', 'Fünf', '2026-10-09'),
    ]);
    await go(page, '/');
    await expect(page.locator('.tile img').first()).toBeVisible();
    const restless: number[] = [];
    // Somewhere in between the page is just as high as the window.
    for (let height = 660; height <= 800; height += 2) {
      await page.setViewportSize({ width: 1280, height });
      const sizes = await page.evaluate(async () => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const seen = new Set<string>();
        for (let n = 0; n < 14; n++) {
          await frame();
          // The first ones may still belong to the size before.
          if (n > 5) seen.add(document.querySelector<HTMLElement>('.grid')!.style.height);
        }
        return seen.size;
      });
      if (sizes > 1) restless.push(height);
    }
    expect(restless).toEqual([]);
  } finally {
    await browser.close();
  }
});

test('favourites have a page of their own', async ({ page, server }) => {
  await setup(page, server);
  await upload(page, [
    picture('a01', 'Eins', '2026-12-12'),
    picture('a02', 'Zwei', '2026-12-11'),
    picture('a03', 'Drei', '2026-12-10'),
  ]);
  await go(page, '/');
  await page.getByRole('button', { name: 'Auswählen' }).click();
  for (const name of ['Eins', 'Drei']) {
    await page.getByRole('button', { name: `Auswählen: ${name}` }).click();
  }
  await page.getByRole('button', { name: 'Favorit' }).click();
  await expect(page.getByLabel('Favorit', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Auswahl beenden' }).click();

  await page.getByRole('link', { name: 'Favoriten' }).click();
  await expect(page.locator('.tile')).toHaveCount(2);
  await tile(page, 'Eins').click();
  await expect(page.getByText('1 von 2')).toBeVisible();
  await page.getByRole('button', { name: 'Nächstes Bild' }).click();
  await expect(page.getByRole('heading', { name: 'Drei' })).toBeVisible();
  // It keeps its place until another one is opened.
  const favorite = page.getByRole('button', { name: 'Favorit' });
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('2 von 2')).toBeVisible();
  await page.getByRole('link', { name: 'Favoriten' }).click();
  await expect(page.locator('.tile')).toHaveCount(1);
  await expect(tile(page, 'Eins')).toBeVisible();
});

test('export and import bring everything back', async ({ page, server, browser }) => {
  await setup(page, server);
  await upload(page, [
    picture('a01', 'Eins', '2026-12-12', { place: true }),
    picture('a02', 'Zwei', '2026-12-11'),
  ]);
  await go(page, '/');
  await tile(page, 'Eins').click();
  await page.getByRole('button', { name: 'Favorit' }).click();
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: '1:1' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/^(\d+) × \1$/)).toBeVisible();
  await go(page, '/');
  await page.getByRole('button', { name: 'Auswählen' }).click();
  await page.getByRole('button', { name: 'Auswählen: Eins' }).click();
  await page.getByRole('button', { name: 'Zu Album' }).click();
  await page.getByLabel('Neues Album').fill('Berge');
  await page.getByRole('button', { name: 'Anlegen und hinzufügen' }).click();
  await expect(page.getByText('Zu „Berge“ hinzugefügt.')).toBeVisible();

  await go(page, '/konto');
  const [name, archive] = await download(page, () =>
    page.getByRole('button', { name: 'Bilder exportieren' }).click(),
  );
  expect(name).toMatch(/^gallery-\d{4}-\d\d-\d\d\.zip$/);
  const files = unzipSync(archive);
  expect(Object.keys(files).sort()).toEqual([
    '2026-12/Eins (bearbeitet).jpg',
    '2026-12/Eins.jpg',
    '2026-12/Zwei.jpg',
    'gallery.json',
  ]);
  expect(strFromU8(files['gallery.json']!)).toContain('"Berge"');

  const guest = await device(browser);
  await go(page, '/verwaltung');
  await page.getByLabel('Benutzername').fill('tom');
  await page.getByRole('button', { name: 'Einladungslink erstellen' }).click();
  const link = new URL(await page.locator('.link-box .mono').innerText());
  await guest.goto(server.url + link.pathname + link.hash);
  await guest.getByLabel('Passwort', { exact: true }).fill('noch ein Testwort 0815');
  await guest.getByLabel('Passwort wiederholen').fill('noch ein Testwort 0815');
  await guest.getByRole('button', { name: 'Konto anlegen' }).click();
  await guest.getByLabel('Ich habe den Schlüssel sicher aufbewahrt').check();
  await guest.getByRole('button', { name: 'Weiter zu den Bildern' }).click();
  await go(guest, '/konto');
  await guest
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: archive });
  await expect(guest.getByText('2 von 2 gespeichert')).toBeVisible({ timeout: 30_000 });
  await go(guest, '/alben');
  await guest.getByRole('link', { name: /^Berge/ }).click();
  await tile(guest, 'Eins').click();
  await expect(guest.getByRole('button', { name: 'Favorit' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(guest.getByText(/^(\d+) × \1$/)).toBeVisible();
  await expect(guest.getByText('Beim Hochladen entfernt')).toBeVisible();
});

test('a format the browser cannot read and damaged pictures', async ({ page, server }) => {
  await setup(page, server);
  const box = Buffer.alloc(3000, 1);
  box.writeUInt32BE(24, 0);
  box.write('ftypheic\0\0\0\0mif1heic', 4, 'latin1');
  await upload(page, [
    { name: 'Handy.heic', mimeType: 'image/heic', buffer: box },
    picture('a01', 'Heil', '2026-12-12'),
    picture('a02', 'Kaputt', '2026-12-11'),
  ]);
  await expect(page.getByText('Gespeichert, ohne Vorschau')).toBeVisible();
  await go(page, '/');
  await tile(page, 'Kaputt').click();
  const id = new URL(page.url()).pathname.split('/')[2]!;
  await go(page, '/');
  await tile(page, 'Handy').click();
  await page.getByRole('button', { name: 'Vorschau erzeugen' }).click();
  await expect(page.getByText('Auch dieser Browser kann das Bild nicht lesen.')).toBeVisible();
  const [, data] = await download(page, () => page.getByRole('button', { name: 'Laden' }).click());
  expect(data.equals(box)).toBe(true);

  await server.stop();
  const db = new DatabaseSync(join(server.data, database(server.data)));
  const row = db.prepare('SELECT meta FROM objects WHERE lower(hex(id)) = ?').get(id) as {
    meta: Uint8Array;
  };
  const meta = Uint8Array.from(row.meta);
  meta[meta.length - 5]! ^= 1;
  db.prepare('UPDATE objects SET meta = ? WHERE lower(hex(id)) = ?').run(meta, id);
  db.close();
  await server.start();
  await go(page, '/');
  await page.reload();
  await unlock(page);
  await expect(page.getByText('Ein Bild ist beschädigt')).toBeVisible();
  await tile(page, 'Heil').click();
  await expect(page.locator('.stage > img')).toBeVisible();
});

test.describe(() => {
  // Requests of a service worker pass the interception by in WebKit.
  test.use({ serviceWorkers: 'block' });

  test('full storage stops the queue and says why', async ({ page, server }) => {
    await setup(page, server);
    await page.route('**/api/objects/batch', (route) =>
      route.fulfill({
        status: 413,
        json: { error: 'quota_exceeded', used: 990_000_000, quota: 1_000_000_000 },
      }),
    );
    await go(page, '/hochladen');
    await page
      .locator('input[type=file]')
      .setInputFiles([picture('a01', 'Eins', '2026-12-12'), picture('a02', 'Zwei', '2026-12-11')]);
    await expect(page.getByRole('alert')).toContainText('Dein Speicher ist voll');
    await page.unroute('**/api/objects/batch');
    await page.getByRole('button', { name: 'Weiter versuchen' }).click();
    await expect(page.getByText('2 von 2 gespeichert')).toBeVisible();
  });
});

test('backup opens on an empty system', async ({ page, server, browser }) => {
  await setup(page, server);
  const file = picture('a01', 'Aus der Sicherung', '2026-12-12');
  await upload(page, [file]);
  const output = server.run('backup');
  await server.stop();
  const backup = everyFile(server.data).find(([path]) => output.includes(path))![0];
  await server.moveToEmptyFolder(backup);
  const other = await device(browser);
  await login(other, server);
  await tile(other, 'Aus der Sicherung').click();
  await expect(other.locator('.stage > img')).toBeVisible();
  const [, data] = await download(other, () =>
    other.getByRole('button', { name: 'Laden' }).click(),
  );
  expect(data.equals(file.buffer)).toBe(true);
});

test('with the keyboard alone', async ({ page, server }) => {
  await setup(page, server);
  await upload(page, [
    picture('a01', 'Eins', '2026-12-12'),
    picture('a02', 'Zwei', '2026-12-11'),
    picture('a03', 'Drei', '2026-08-21'),
  ]);
  await go(page, '/');
  const focused = page.locator(':focus');
  await expect(tile(page, 'Eins')).toBeVisible();
  await page.getByLabel('Bilder durchsuchen').focus();
  for (let n = 0; n < 12; n++) {
    await page.keyboard.press('Tab');
    if ((await focused.getAttribute('aria-label')) === 'Öffnen: Eins') break;
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Eins' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'Drei' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('heading', { name: 'Zwei' })).toBeVisible();

  await page.getByRole('link', { name: 'Bearbeiten' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '1:1' }).focus();
  await page.keyboard.press('Space');
  const frame = page.getByRole('group', { name: 'Ausschnitt, mit den Pfeiltasten verschieben' });
  await frame.focus();
  const before = await frame.boundingBox();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await frame.boundingBox())!.y).toBeGreaterThan(before!.y);
  await page.getByRole('button', { name: 'Speichern' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^(\d+) × \1$/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tile(page, 'Zwei')).toBeVisible();
});
