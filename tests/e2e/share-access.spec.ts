import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { device, expect, go, login, reach, setup, shareTest as test } from './fixtures';

test('a backup brings back the list, but no contents', async ({ page, server, browser }) => {
  await setup(page, server);
  await page.getByLabel('Text, den du teilen möchtest').fill('Nicht in der Sicherung');
  await page.getByLabel('Name für deine Liste').fill('Aus der Sicherung');
  await page.getByRole('button', { name: 'Link erstellen' }).click();
  await expect(page.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible();
  const link = (await page.locator('.link-parts .mono').allInnerTexts()).join('');
  const output = server.run('backup');
  await server.stop();
  const file = readdirSync(server.data, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .find((path) => output.includes(path));
  await server.moveToEmptyFolder(file!);
  const other = await device(browser);
  await login(other, server);
  await expect(other.getByRole('button', { name: 'Link erstellen' })).toBeVisible();
  await go(other, '/links');
  await expect(other.getByRole('row', { name: /Aus der Sicherung/ })).toContainText(
    'Von dir gelöscht',
  );
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'Hier ist nichts mehr' })).toBeVisible();
});

test('sending and receiving with the keyboard alone', async ({ page, server, browser }) => {
  await setup(page, server);
  await reach(page, /^Text, den du teilen/);
  await page.keyboard.type('ohne Maus');
  await reach(page, /^Zusätzlich mit Passwort/);
  await page.keyboard.press('Space');
  await reach(page, /^Passwort für diesen Link/);
  await page.keyboard.type('ahorn');
  await reach(page, /^Name für deine Liste/);
  await page.keyboard.type('Getippt');
  await reach(page, /^Link erstellen$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible({
    timeout: 20_000,
  });
  const link = (await page.locator('.link-parts .mono').allInnerTexts()).join('');

  const guest = await device(browser);
  await guest.goto(link);
  await expect(guest.getByRole('button', { name: 'Jetzt öffnen' })).toBeVisible();
  await reach(guest, /^Passwort für diesen Link/);
  await guest.keyboard.type('ahorn');
  await guest.keyboard.press('Enter');
  await expect(guest.locator('.received-text')).toHaveText('ohne Maus', { timeout: 20_000 });
  await reach(guest, /^Schließen$/);
  await guest.keyboard.press('Enter');
  await expect(guest.getByRole('heading', { name: 'Geschlossen' })).toBeVisible();

  await reach(page, /^Zu meinen Links$/);
  await page.keyboard.press('Enter');
  await reach(page, /^Liste leeren$/);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Noch keine Links.')).toBeVisible();
});
