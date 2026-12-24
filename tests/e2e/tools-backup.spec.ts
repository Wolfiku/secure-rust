import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, go, login, saved, setup, toolsTest as test } from './fixtures';
import { picture } from './pictures';

test('one backup brings back the contents of all apps', async ({ page, server }) => {
  await setup(page, server);
  await go(page, '/notes/notiz/neu');
  await page.getByLabel('Titel', { exact: true }).fill('Gesichert');
  await page.getByLabel('Text der Notiz').fill('steht in der Sicherung');
  await saved(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await go(page, '/gallery/hochladen');
  await page.locator('input[type=file]').setInputFiles([picture('a01', 'Tal', '2026-12-12')]);
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });
  await go(page, '/files');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'Liste.txt', mimeType: 'text/plain', buffer: Buffer.from('eins') });
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });

  const output = server.run('backup');
  await server.stop();
  const file = readdirSync(server.data, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .find((path) => output.includes(path));
  await server.moveToEmptyFolder(file!);
  await login(page, server);
  await go(page, '/notes');
  await page.locator('.note-item').first().click();
  await expect(page.locator('.md')).toHaveText('steht in der Sicherung');
  await go(page, '/gallery');
  await page.getByRole('button', { name: 'Öffnen: Tal' }).click();
  await expect(page.locator('.stage > img')).toBeVisible();
  await go(page, '/files');
  await page.getByRole('link', { name: 'Liste.txt' }).click();
  await expect(page.locator('main').getByText('eins', { exact: true })).toBeVisible();
});
