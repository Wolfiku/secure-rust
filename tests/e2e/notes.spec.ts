import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync, strFromU8 } from 'fflate';
import {
  PASSWORD,
  device,
  expect,
  go,
  invite,
  item,
  keepRecoveryKey,
  login,
  saved,
  reach,
  setup,
  test,
  unlock,
  write,
} from './fixtures';

const SECRET = 'Zwetschgenknoedel-Losung-93';

function everyFile(folder: string): [string, Buffer][] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => [path, readFileSync(path)]);
}

test('nothing readable on the server or left behind in the browser', async ({ page, server }) => {
  const key = await setup(page, server);
  await write(page, `Titel ${SECRET}`, `Text ${SECRET}`);
  await go(page, '/verwaltung/server');
  await page.getByRole('button', { name: 'Jetzt sichern' }).click();
  await expect(page.getByText('Sicherung abgeschlossen').first()).toBeVisible();

  const stored = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const name of names) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    }
    return {
      local: localStorage.length + sessionStorage.length,
      databases: (await indexedDB.databases()).length,
      urls,
      cookie: document.cookie,
    };
  });
  expect(stored.local).toBe(0);
  expect(stored.databases).toBe(0);
  expect(stored.cookie).toBe('');
  expect(stored.urls.filter((url) => url.includes('/api/'))).toEqual([]);

  await server.stop();
  const files = everyFile(server.data);
  expect(files.some(([path]) => /backup/.test(path))).toBe(true);
  const needles = [SECRET, PASSWORD, key, key.replaceAll('-', ''), key.replaceAll('-', ' ')];
  const variants = needles.flatMap((text) => [
    Buffer.from(text, 'utf8'),
    Buffer.from(text, 'utf16le'),
    Buffer.from(Buffer.from(text).toString('base64').replace(/=+$/, '').slice(0, -2)),
  ]);
  const leaks = [...files, ['log', Buffer.from(server.log)] as const]
    .filter(([, data]) => variants.some((needle) => data.includes(needle)))
    .map(([path]) => path);
  expect(leaks).toEqual([]);
});

test('a new note appears in the list and is written next to it', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Alt', 'steht schon da');
  await page.getByLabel('Notizen durchsuchen').fill('alt');
  await page.getByRole('button', { name: 'Neue Notiz' }).click();
  const items = page.locator('.note-item');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText('Neue Notiz');
  await expect(items.first()).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
  await page.keyboard.type('Frisch');
  await expect(items.first()).toContainText('Frisch');
  await page.keyboard.press('Enter');
  await page.keyboard.type('getippt');
  await expect(items.first()).toContainText('getippt');
  // Clicking the note that is open changes nothing.
  await items.first().click();
  await expect(page.getByLabel('Text der Notiz')).toHaveValue('getippt');

  // One more without leaving first. Another one that stays empty is not kept.
  await page.getByRole('button', { name: 'Neue Notiz' }).click();
  await expect(items).toHaveCount(3);
  await expect(page.getByLabel('Titel', { exact: true })).toHaveValue('');
  await item(page, 'Frisch').click();
  await expect(page.locator('.md')).toHaveText('getippt');
  await expect(items).toHaveCount(2);
  await page.reload();
  await unlock(page);
  await expect(items).toHaveCount(2);
  await expect(item(page, 'Frisch')).toContainText('getippt');
});

test('two devices change the same note', async ({ page, server, browser }) => {
  await setup(page, server);
  await write(page, 'Einkauf', 'Milch');
  const other = await device(browser);
  await login(other, server);
  await item(other, 'Einkauf').click();
  await other.getByRole('link', { name: 'Bearbeiten' }).click();
  await expect(other.getByLabel('Text der Notiz')).toHaveValue('Milch');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Text der Notiz').fill('Milch und Brot');
  await saved(page);

  await other.getByLabel('Text der Notiz').fill('Milch und Käse');
  const dialog = other.getByRole('dialog', { name: 'Zwei Fassungen dieser Notiz' });
  await expect(dialog).toContainText('Milch und Brot');
  await expect(dialog).toContainText('Milch und Käse');
  await dialog.getByRole('button', { name: 'Beide behalten' }).click();
  await saved(other);
  await other.getByRole('button', { name: 'Fertig' }).click();
  await expect(item(other, 'Einkauf')).toHaveCount(2);

  // The other choice: only the own version stays.
  await item(other, 'andere Fassung').click();
  await other.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.reload();
  await unlock(page);
  await item(page, 'andere Fassung').click();
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Text der Notiz').fill('von eins');
  await saved(page);
  await other.getByLabel('Text der Notiz').fill('von zwei');
  await dialog.getByRole('button', { name: 'Nur diese behalten' }).first().click();
  await saved(other);
  await page.reload();
  await unlock(page);
  await expect(page.getByLabel('Text der Notiz')).toHaveValue('von zwei');
});

test('deleted on another device while being edited', async ({ page, server, browser }) => {
  await setup(page, server);
  await write(page, 'Kurzlebig', 'eins');
  const other = await device(browser);
  await login(other, server);
  await item(other, 'Kurzlebig').click();
  await other.getByRole('link', { name: 'Bearbeiten' }).click();
  await expect(other.getByLabel('Text der Notiz')).toHaveValue('eins');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Notiz löschen' }).click();
  await page.getByRole('alert').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
  await other.getByLabel('Text der Notiz').fill('eins und zwei');
  await saved(other);
  await other.getByRole('button', { name: 'Fertig' }).click();
  await expect(other.getByRole('heading', { name: 'Kurzlebig', level: 1 })).toBeVisible();
  await expect(other.locator('.md')).toHaveText('eins und zwei');
});

test('server goes away while writing, then the app is locked', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Vorher', 'alt');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await server.stop();
  await page.getByLabel('Text der Notiz').fill('ohne Verbindung getippt');
  await expect(page.getByText('Keine Verbindung, noch nicht gespeichert')).toBeVisible();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(item(page, 'Vorher')).toContainText('Noch nicht gespeichert');
  await page.getByRole('button', { name: 'Sperren' }).click();
  await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('body')).not.toContainText('ohne Verbindung getippt');
  await server.start();
  await unlock(page);
  await expect(item(page, 'Vorher')).not.toContainText('Noch nicht gespeichert');

  await page.reload();
  await expect(page.getByText('Nach dem Laden der Seite braucht die App')).toBeVisible();
  await unlock(page, 'falsches Passwort hier');
  await expect(page.getByRole('alert')).toHaveText('Das Passwort stimmt nicht.');
  await unlock(page);
  await expect(page.locator('.md')).toHaveText('ohne Verbindung getippt');
});

test('locks after the chosen time, in every tab', async ({ page, server, context }) => {
  await page.clock.install();
  await setup(page, server);
  await go(page, '/konto');
  await page.getByLabel('Sperren nach').selectOption({ label: '1 Minute' });
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
  const second = await context.newPage();
  await second.goto(server.url);
  await unlock(second);
  await expect(second.getByRole('button', { name: 'Neue Notiz' })).toBeVisible();
  await page.clock.fastForward(70_000);
  await expect(page.getByText('Nach 1 Minute ohne Eingabe')).toBeVisible();
  await expect(second.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
});

test('wrong passwords lead to a pause', async ({ page, server, browser }) => {
  await setup(page, server);
  const other = await device(browser);
  await login(other, server, 'mira', 'ganz sicher falsch 1');
  await expect(other.getByRole('alert')).toHaveText('Benutzername oder Passwort stimmt nicht.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const answer = other.waitForResponse('**/api/login');
    await other.getByRole('button', { name: 'Anmelden' }).click();
    await answer;
  }
  await other.getByRole('button', { name: 'Anmelden' }).click();
  await expect(other.getByRole('alert')).toContainText(/Zu viele Fehlversuche\. In \d+ Minuten?/);
  await go(page, '/verwaltung/server');
  await expect(page.getByText(/5 Fehlversuche bei mira/)).toBeVisible();
});

test('new password, recovery key and devices', async ({ page, server, browser }) => {
  const first = await setup(page, server);
  await write(page, 'Bleibt', 'erhalten');
  const other = await device(browser);
  await login(other, server);
  await expect(item(other, 'Bleibt')).toBeVisible();

  const changed = 'ein anderes Testwort 0815';
  await go(page, '/konto');
  await page.getByLabel('Aktuelles Passwort').fill(PASSWORD);
  await page.getByLabel('Neues Passwort').fill(changed);
  await page.getByRole('button', { name: 'Passwort ändern' }).click();
  await expect(page.getByText('Passwort geändert.')).toBeVisible();
  await other.getByRole('button', { name: 'Neue Notiz' }).click();
  await other.getByLabel('Titel', { exact: true }).fill('zu spät');
  await expect(other.getByText('Deine Sitzung wurde beendet.')).toBeVisible();

  await other.getByRole('link', { name: 'Wiederherstellungsschlüssel' }).click();
  await other.getByLabel('Benutzername').fill('mira');
  await other.getByLabel('Wiederherstellungsschlüssel').fill('ABCD-EFGH');
  await other.getByLabel('Neues Passwort').fill(PASSWORD);
  await other.getByRole('button', { name: 'Passwort neu setzen' }).click();
  await expect(other.getByText('Das ist kein vollständiger Schlüssel.')).toBeVisible();
  await other
    .getByLabel('Wiederherstellungsschlüssel')
    .fill(first.toLowerCase().replaceAll('-', ' '));
  await other.getByRole('button', { name: 'Passwort neu setzen' }).click();
  const second = await keepRecoveryKey(other);
  expect(second).not.toBe(first);
  await item(other, 'Bleibt').click();
  await expect(other.locator('.md')).toHaveText('erhalten');

  // Unsaved work of the ended session is kept for the same person.
  await expect(item(other, 'zu spät')).toBeVisible();
  await go(page, '/');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();

  await go(other, '/konto');
  await other.getByRole('button', { name: 'Neuen Schlüssel erstellen' }).click();
  const dialog = other.getByRole('dialog');
  await dialog.getByLabel('Passwort').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Schlüssel erstellen' }).click();
  expect(await keepRecoveryKey(other)).not.toBe(second);
});

test('a damaged note leaves the others readable', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Heil', 'lesbar');
  await write(page, 'Kaputt', 'gleich nicht mehr');
  const id = new URL(page.url()).pathname.split('/')[2]!;
  await server.stop();
  const database = readdirSync(server.data).find((name) => name.endsWith('.db'))!;
  const db = new DatabaseSync(join(server.data, database));
  const row = db.prepare('SELECT meta FROM objects WHERE lower(hex(id)) = ?').get(id) as {
    meta: Uint8Array;
  };
  const meta = Uint8Array.from(row.meta);
  meta[meta.length - 5]! ^= 1;
  db.prepare('UPDATE objects SET meta = ? WHERE lower(hex(id)) = ?').run(meta, id);
  db.close();
  await server.start();
  await page.reload();
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Nicht lesbar' })).toBeVisible();
  await item(page, 'Heil').click();
  await expect(page.locator('.md')).toHaveText('lesbar');
});

test('backup opens on an empty system', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Gesichert', 'steht in der Sicherung');
  const output = server.run('backup');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Text der Notiz').fill('danach geändert');
  await saved(page);
  await server.stop();
  const file = everyFile(server.data).find(([path]) => output.includes(path))![0];
  await server.moveToEmptyFolder(file);
  await login(page, server);
  await page.locator('.note-item').first().click();
  await expect(page.locator('.md')).toHaveText('steht in der Sicherung');
});

test('export and import', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Erste', '- a\n- b');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Anheften' }).click();
  await saved(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await write(page, 'Zweite', 'c');
  await go(page, '/konto');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Notizen exportieren' }).click();
  const download = await waiting;
  const path = await download.path();
  const files = unzipSync(readFileSync(path));
  expect(Object.keys(files).sort()).toEqual(['Angeheftet/Erste.md', 'Zweite.md']);
  expect(strFromU8(files['Angeheftet/Erste.md']!)).toBe('# Erste\n\n- a\n- b\n');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: readFileSync(path) });
  await expect(page.getByText('2 Notizen importiert.')).toBeVisible();
  await go(page, '/');
  await expect(item(page, 'Erste')).toHaveCount(2);
});

test('hostile text stays text', async ({ page, server }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  await setup(page, server);
  await write(
    page,
    '<img src=x onerror=alert(1)>',
    '<script>alert(1)</script>\n\n[klick](javascript:alert(1))\n\n![bild](https://fremd.example/x.png)\n\n[gut](https://gut.example)',
  );
  await expect(page.locator('.md script, .md img, .notes img')).toHaveCount(0);
  await expect(page.locator('.md a')).toHaveCount(2);
  await expect(page.locator('.md a').last()).toHaveAttribute('rel', 'noopener noreferrer');
  expect(dialogs).toEqual([]);
});

test('blocked, removed and deleted accounts', async ({ page, server, browser }) => {
  await setup(page, server);
  const tom = await invite(page, browser, 'tom');
  await write(tom, 'Von Tom', 'privat');
  await expect(tom.getByRole('link', { name: 'Verwaltung' })).toHaveCount(0);
  await go(page, '/');
  await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
  await go(page, '/verwaltung');
  await page.getByRole('button', { name: 'tom: Zugang sperren' }).first().click();
  await expect(page.getByRole('button', { name: 'tom: Zugang freigeben' }).first()).toBeVisible();
  await tom.getByRole('link', { name: 'Bearbeiten' }).click();
  await tom.getByLabel('Text der Notiz').fill('noch etwas');
  await expect(tom.getByText('Deine Sitzung wurde beendet.')).toBeVisible();
  await login(tom, server, 'tom');
  await expect(tom.getByRole('alert')).toContainText('Dieses Konto ist gesperrt.');
  await page.getByRole('button', { name: 'tom entfernen' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('1 Notiz');
  await page.getByRole('button', { name: 'Endgültig entfernen' }).click();
  await expect(page.getByRole('rowheader', { name: 'tom' })).toHaveCount(0);

  // The only administrator cannot leave, a second one can.
  const lena = await invite(page, browser, 'lena');
  await go(page, '/konto');
  const remove = async () => {
    await page.getByRole('button', { name: 'Konto löschen' }).first().click();
    await page.getByRole('dialog').getByLabel('Passwort').fill(PASSWORD);
    await page.getByRole('dialog').getByRole('button', { name: 'Konto löschen' }).click();
  };
  await remove();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('niemand mehr');
  await page.keyboard.press('Escape');
  await go(page, '/verwaltung');
  await page.getByLabel('Benutzer', { exact: true }).selectOption({ label: 'lena' });
  await page.getByRole('button', { name: 'Zur Verwaltung machen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zur Verwaltung machen' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await go(page, '/konto');
  await remove();
  await expect(page.getByText('Dein Konto und alle Inhalte sind gelöscht.')).toBeVisible();
  await lena.reload();
  await unlock(lena);
  await expect(lena.getByRole('link', { name: 'Verwaltung' })).toBeVisible();
});

test('open registration', async ({ page, server, browser }) => {
  await setup(page, server);
  await go(page, '/verwaltung/server');
  await page.getByRole('radio', { name: /Offen/ }).check();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
  const other = await device(browser);
  await other.goto(server.url);
  await other.getByRole('link', { name: 'Konto anlegen' }).click();
  await other.getByLabel('Benutzername').fill('neu');
  await other.getByLabel('Passwort', { exact: true }).fill('kurz');
  await other.getByLabel('Passwort wiederholen').fill('anders');
  await other.getByRole('button', { name: 'Konto anlegen' }).click();
  await expect(other.getByText('Das Passwort braucht mindestens 12 Zeichen.')).toBeVisible();
  await expect(other.getByText('Die Passwörter sind verschieden.')).toBeVisible();
  await other.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await other.getByLabel('Passwort wiederholen').fill(PASSWORD);
  await other.getByRole('button', { name: 'Konto anlegen' }).click();
  await keepRecoveryKey(other);
  await go(other, '/konto');
  await other.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(other.getByRole('link', { name: 'Konto anlegen' })).toBeVisible();
});

test('with the keyboard alone', async ({ page, server, browserName }) => {
  await page.goto(server.url);
  await reach(page, /^Einrichtungscode/);
  await page.keyboard.type(server.run('code'));
  await reach(page, /^Benutzername/);
  await page.keyboard.type('mira');
  await reach(page, /^Passwort$/);
  await page.keyboard.type(PASSWORD);
  await reach(page, /^Passwort wiederholen/);
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Wiederherstellungsschlüssel' })).toBeVisible({
    timeout: 20_000,
  });
  await reach(page, /^Ich habe den Schlüssel/);
  await page.keyboard.press('Space');
  await reach(page, /^Weiter zu den Notizen/);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
  await reach(page, /^Neue Notiz/);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
  await page.keyboard.type('Getippt');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Text der Notiz')).toBeFocused();
  await page.keyboard.type('ohne Maus');
  await saved(page);
  await reach(page, /^Fertig/, true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Getippt', level: 1 })).toBeVisible();
  // The menu comes before the note. Past the end of the page, some browsers leave the page.
  // Safari skips links unless a setting is on, which the test build does not offer.
  if (browserName === 'webkit') await page.getByRole('link', { name: 'Konto' }).focus();
  else await reach(page, /^Konto$/, true);
  await page.keyboard.press('Enter');
  await reach(page, /^Konto löschen/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('Passwort')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Konto löschen' })).toBeFocused();
  await reach(page, /^Sperren$/, true);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Passwort', { exact: true })).toBeFocused();
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Konto', level: 1 })).toBeVisible();
});

test('opens without a connection and says so', async ({ page, server }) => {
  await setup(page, server);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await server.stop();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Keine Verbindung' })).toBeVisible();
  await server.start();
  await page.getByRole('button', { name: 'Noch einmal versuchen' }).click();
  await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
});
