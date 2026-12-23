import type { Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { device, expect, go, login, setup, shareTest as test, unlock } from './fixtures';
import type { TestServer } from './server';

const SECRET = 'Zwetschgenknoedel-Losung-93';

const file = (name: string, buffer: Buffer) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer,
});

interface Wish {
  text?: string;
  files?: ReturnType<typeof file>[];
  opens?: string;
  password?: string;
  name?: string;
}

/** Makes a link and returns it whole, as the page shows it. */
async function create(page: Page, wish: Wish): Promise<string> {
  await go(page, '/');
  if (wish.files) {
    await page.getByRole('button', { name: 'Dateien', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles(wish.files);
  } else {
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByLabel('Text, den du teilen möchtest').fill(wish.text ?? 'Hallo');
  }
  await page.getByLabel('Wie oft darf der Link').selectOption({ label: wish.opens ?? 'Einmal' });
  if (wish.password) {
    await page.getByLabel('Zusätzlich mit Passwort schützen').check();
    await page.getByLabel('Passwort für diesen Link').fill(wish.password);
  }
  if (wish.name) await page.getByLabel('Name für deine Liste').fill(wish.name);
  await page.getByRole('button', { name: 'Link erstellen' }).click();
  await expect(page.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible({
    timeout: 30_000,
  });
  return (await page.locator('.link-parts .mono').allInnerTexts()).join('');
}

const openIt = (page: Page) => page.getByRole('button', { name: 'Jetzt öffnen' }).click();
const gone = (page: Page) =>
  expect(page.getByRole('heading', { name: 'Hier ist nichts mehr' })).toBeVisible();

const download = async (page: Page, name: string): Promise<[string, Buffer]> => {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name, exact: true }).click();
  const got = await waiting;
  return [got.suggestedFilename(), readFileSync(await got.path())];
};

const everyFile = (server: TestServer): [string, Buffer][] =>
  readdirSync(server.data, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => [path, readFileSync(path)]);

test('a text opens once, the key never reaches the server', async ({ page, server, browser }) => {
  await setup(page, server);
  const link = await create(page, { text: `Hallo ${SECRET}`, name: `Name ${SECRET}` });
  const key = link.split('#')[1]!;
  expect(key).toMatch(/^[\w-]{22}$/);

  const guest = await device(browser);
  const asked: string[] = [];
  guest.on('request', (request) => asked.push(request.url() + (request.postData() ?? '')));
  await guest.goto(link);
  await expect(guest.getByText('Du kannst ihn nur einmal öffnen.')).toBeVisible();
  // Out of the address bar and the history as soon as it was read.
  expect(guest.url()).not.toContain('#');
  await guest.waitForTimeout(300);
  expect(asked.join('\n')).not.toContain(key);

  const second = await device(browser);
  await second.goto(link);
  await expect(second.getByRole('button', { name: 'Jetzt öffnen' })).toBeVisible();

  await openIt(guest);
  await expect(guest.locator('.received-text')).toHaveText(`Hallo ${SECRET}`);
  await expect(guest.getByText('Auf dem Server ist dieser Text schon gelöscht.')).toBeVisible();
  expect(asked.join('\n')).not.toContain(key);
  const kept = await guest.evaluate(() => localStorage.length + sessionStorage.length);
  expect(kept).toBe(0);

  await openIt(second);
  await gone(second);
  await guest.getByRole('button', { name: 'Schließen' }).click();
  await expect(guest.getByText('Der Inhalt ist vom Server gelöscht.')).toBeVisible();
  await expect(guest.getByText(SECRET)).toHaveCount(0);

  await go(page, '/links');
  await expect(page.getByRole('row', { name: new RegExp(`Name ${SECRET}`) })).toContainText(
    'Nach dem Öffnen gelöscht',
  );
  await server.stop();
  const needles = [Buffer.from(SECRET), Buffer.from(SECRET, 'utf16le'), Buffer.from(key)];
  const leaks = [...everyFile(server), ['log', Buffer.from(server.log)] as const]
    .filter(([, content]) => needles.some((needle) => content.includes(needle)))
    .map(([path]) => path);
  expect(leaks).toEqual([]);
});

test('files arrive unchanged, several blocks and an empty one', async ({
  page,
  server,
  browser,
}) => {
  await setup(page, server);
  const large = randomBytes(9_500_000);
  const small = Buffer.from('nur ein paar Zeichen');
  const link = await create(page, {
    files: [file('gross.bin', large), file('klein.txt', small), file('leer.dat', Buffer.alloc(0))],
    opens: '5-mal',
  });
  const guest = await device(browser);
  await guest.goto(link);
  await expect(guest.getByText('Der Link lässt sich noch 5-mal öffnen.')).toBeVisible();
  await openIt(guest);
  await expect(guest.getByRole('heading', { name: '3 Dateien für dich' })).toBeVisible();
  await expect(guest.getByText('Der Link lässt sich noch 4-mal öffnen')).toBeVisible();

  const [name, data] = await download(guest, 'gross.bin laden');
  expect(name).toBe('gross.bin');
  expect(data.equals(large)).toBe(true);
  expect((await download(guest, 'leer.dat laden'))[1].length).toBe(0);
  const [zip, packed] = await download(guest, 'Alle laden');
  expect(zip).toMatch(/\.zip$/);
  const inside = unzipSync(packed);
  expect(Object.keys(inside).sort()).toEqual(['gross.bin', 'klein.txt', 'leer.dat']);
  expect(Buffer.from(inside['gross.bin']!).equals(large)).toBe(true);
  expect(strFromU8(inside['klein.txt']!)).toBe(small.toString());

  await server.stop();
  const middle = large.subarray(5_000_000, 5_000_032);
  expect(everyFile(server).some(([, content]) => content.includes(middle))).toBe(false);
});

test('a used-up link keeps its files until they are loaded', async ({ page, server, browser }) => {
  await setup(page, server);
  const link = await create(page, { files: [file('bericht.pdf', randomBytes(400_000))] });
  const guest = await device(browser);
  await guest.goto(link);
  await openIt(guest);
  await expect(guest.getByRole('heading', { name: 'Eine Datei für dich' })).toBeVisible();
  await guest.getByRole('button', { name: 'Schließen' }).click();
  await expect(guest.getByRole('dialog')).toContainText('Du hast noch nicht alles geladen.');
  await guest.getByRole('button', { name: 'Zurück' }).click();
  expect((await download(guest, 'Datei laden'))[1].length).toBe(400_000);
  await guest.getByRole('button', { name: 'Schließen' }).click();
  await expect(guest.getByText('Der Inhalt ist vom Server gelöscht.')).toBeVisible();
  await guest.goto(link);
  await gone(guest);
});

test('a wrong password uses nothing up', async ({ page, server, browser }) => {
  await setup(page, server);
  const link = await create(page, { text: 'Nur mit Passwort', password: 'birne kahn 7' });
  await expect(page.getByText('Der Link braucht zusätzlich dein Passwort.')).toBeVisible();
  const guest = await device(browser);
  await guest.goto(link);
  const field = guest.getByLabel('Passwort für diesen Link');
  await field.fill('falsch');
  await openIt(guest);
  await expect(guest.getByText('Dieses Passwort stimmt nicht.')).toBeVisible({ timeout: 20_000 });
  await field.fill('birne kahn 7');
  await openIt(guest);
  await expect(guest.locator('.received-text')).toHaveText('Nur mit Passwort', {
    timeout: 20_000,
  });
});

test('incomplete, changed and unknown links are told apart', async ({ page, server, browser }) => {
  await setup(page, server);
  const link = await create(page, { text: 'Hallo' });
  const [visible, key] = link.split('#') as [string, string];
  const guest = await device(browser);
  const broken = guest.getByRole('heading', { name: 'Der Link ist unvollständig' });
  await guest.goto(visible);
  await expect(broken).toBeVisible();
  await guest.goto('about:blank');
  await guest.goto(`${visible}#${key.slice(0, -5)}`);
  await expect(broken).toBeVisible();
  await guest.goto('about:blank');
  await guest.goto(`${visible}#${randomBytes(32).toString('base64url')}`);
  await expect(broken).toBeVisible();
  await guest.goto(`${server.url}/s/${randomBytes(16).toString('base64url')}#${key}`);
  await gone(guest);
  await guest.goto(`${server.url}/s/unsinn#${key}`);
  await gone(guest);
  // None of this used the link up.
  await guest.goto(link);
  await openIt(guest);
  await expect(guest.locator('.received-text')).toHaveText('Hallo');
});

test('the preview counts nothing, a withdrawn link is gone at once', async ({
  page,
  server,
  browser,
}) => {
  await setup(page, server);
  const link = await create(page, { text: 'Zum Ansehen', name: 'Probe', password: 'pw 1' });
  await page.getByRole('link', { name: 'Vorschau ansehen' }).click();
  await page.getByLabel('Passwort für diesen Link').fill('anders');
  await openIt(page);
  await expect(page.getByText('Dieses Passwort stimmt nicht.')).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Passwort für diesen Link').fill('pw 1');
  await openIt(page);
  await expect(page.locator('.received-text')).toHaveText('Zum Ansehen', { timeout: 20_000 });
  await expect(page.getByText('Sie zählt nicht als Öffnung.')).toBeVisible();

  await go(page, '/links');
  const row = page.getByRole('row', { name: /Probe/ });
  await expect(row).toContainText('0 von 1');
  await row.getByRole('button', { name: /Link löschen/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link löschen' }).click();
  await expect(row).toContainText('Von dir gelöscht');
  const guest = await device(browser);
  await guest.goto(link);
  await gone(guest);
  await page.getByRole('button', { name: 'Liste leeren' }).click();
  await expect(page.getByText('Noch keine Links.')).toBeVisible();
});

test('an unsent text survives locking, encrypted', async ({ page, server }) => {
  await setup(page, server);
  await page.getByLabel('Text, den du teilen möchtest').fill('Noch nicht fertig');
  await page.getByLabel('Name für deine Liste').fill('Entwurf');
  await page.getByRole('button', { name: 'Sperren' }).click();
  await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
  await expect(page.getByText('Noch nicht fertig')).toHaveCount(0);
  await unlock(page);
  await expect(page.getByLabel('Text, den du teilen möchtest')).toHaveValue('Noch nicht fertig');
  await expect(page.getByLabel('Name für deine Liste')).toHaveValue('Entwurf');
});

test('links appear on a second device, limits of the server apply', async ({
  page,
  server,
  browser,
}) => {
  await setup(page, server);
  const link = await create(page, { text: 'Von hier', name: 'Vom Rechner' });
  const other = await device(browser);
  await login(other, server);
  await expect(other.getByRole('button', { name: 'Link erstellen' })).toBeVisible();
  await go(other, '/links');
  await other.getByRole('link', { name: 'Vom Rechner' }).first().click();
  await expect(other.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible();
  expect((await other.locator('.link-parts .mono').allInnerTexts()).join('')).toBe(link);

  await go(page, '/verwaltung/server');
  await page.getByLabel('Größe pro Link').selectOption('50000000');
  await page.getByLabel('Längste Laufzeit').selectOption('1');
  await page.getByLabel('Links ohne Öffnungsgrenze verbieten').check();
  await page.getByRole('button', { name: 'Jetzt aufräumen' }).click();
  await expect(page.getByText('nichts zu löschen')).toBeVisible();
  await page.getByRole('button', { name: 'Sperren' }).click();
  await unlock(page);
  await go(page, '/');
  await expect(page.getByLabel('Wie oft darf der Link').locator('option')).toHaveText([
    'Einmal',
    '5-mal',
  ]);
  await expect(page.getByLabel('Spätestens gelöscht nach').locator('option')).toHaveText([
    '1 Stunde',
    '1 Tag',
  ]);
  await page.getByRole('button', { name: 'Dateien', exact: true }).click();
  await expect(page.getByText('Zusammen bis 50 MB')).toBeVisible();
});

test.describe(() => {
  // Requests of a service worker pass the interception by in WebKit.
  test.use({ serviceWorkers: 'block' });

  test('an interrupted upload goes on, a cancelled one leaves nothing', async ({
    page,
    server,
  }) => {
    await setup(page, server);
    let failures = 2;
    await page.route('**/chunks/1', (route) => (failures-- > 0 ? route.abort() : route.continue()));
    await create(page, { files: [file('a.bin', randomBytes(9_000_000))], name: 'Mit Pause' });
    expect(failures).toBeLessThan(0);
    await page.unroute('**/chunks/1');

    await page.route('**/chunks/1', () => {});
    await go(page, '/');
    await page.getByRole('button', { name: 'Dateien', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles([file('b.bin', randomBytes(9_000_000))]);
    await page.getByLabel('Name für deine Liste').fill('Abgebrochen');
    await page.getByRole('button', { name: 'Link erstellen' }).click();
    await expect(page.getByText('Wird verschlüsselt und hochgeladen.')).toBeVisible();
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(page.getByRole('button', { name: 'Link erstellen' })).toBeVisible();
    await go(page, '/links');
    await expect(page.getByRole('row', { name: /Mit Pause/ })).toBeVisible();
    await expect(page.getByText('Abgebrochen')).toHaveCount(0);
  });
});
