import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { unzipSync } from 'fflate';
import {
  device,
  expect,
  go,
  invite,
  login,
  reach,
  saved,
  setup,
  toolsTest as test,
  unlock,
} from './fixtures';
import { picture } from './pictures';
import { TestServer } from './server';

const SECRET = 'Quittenmus-Losung-58';

const pane = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const panes = (page: Page) => page.locator('.pane');
const apps = (page: Page) => page.getByRole('navigation', { name: 'Apps' });

async function note(page: Page, title: string, text: string): Promise<void> {
  await go(page, '/notes/notiz/neu');
  await page.getByLabel('Titel', { exact: true }).fill(title);
  await page.getByLabel('Text der Notiz').fill(text);
  await saved(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function store(page: Page, name: string, content: string): Promise<void> {
  await go(page, '/');
  const waiting = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei ablegen' }).click();
  await (await waiting).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(content) });
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 20_000 });
}

test('two apps next to each other, locking locks both', async ({ page, server }) => {
  await setup(page, server);
  await store(page, 'Vertrag.txt', SECRET);
  await note(page, 'Umzug', SECRET);
  await page.getByRole('button', { name: 'Zweite App daneben' }).click();
  await expect(pane(page, 'Files')).toContainText('Vertrag.txt');
  await expect(pane(page, 'Notes')).toContainText(SECRET);
  expect(new URL(page.url()).search).toBe('?neben=files');

  // Each app goes its own way, back undoes only the last step.
  await pane(page, 'Files').getByRole('link', { name: 'Papierkorb' }).click();
  await expect(pane(page, 'Files')).toContainText('Der Papierkorb ist leer');
  await expect(pane(page, 'Notes')).toContainText(SECRET);
  await page.goBack();
  await expect(pane(page, 'Files')).toContainText('Vertrag.txt');

  // The navigation changes the app that was used last.
  await pane(page, 'Files').getByText('Meine Dateien').last().click();
  await expect(apps(page).getByRole('link', { name: 'Files' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await apps(page).getByRole('link', { name: 'Gallery' }).click();
  await expect(pane(page, 'Gallery')).toBeVisible();
  await expect(pane(page, 'Files')).toHaveCount(0);
  await expect(pane(page, 'Notes')).toContainText(SECRET);

  await page.getByRole('button', { name: 'Sperren' }).click();
  await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  await expect(panes(page)).toHaveCount(0);
  await unlock(page);
  await expect(pane(page, 'Notes')).toContainText(SECRET);
  await expect(pane(page, 'Gallery')).toBeVisible();

  await page.getByRole('button', { name: 'Gallery schließen' }).click();
  await expect(panes(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Zweite App daneben' })).toBeVisible();
});

test('the search finds titles of every app and sends nothing', async ({ page, server }) => {
  await setup(page, server);
  await note(page, `Notiz ${SECRET}`, 'x');
  await store(page, `Datei ${SECRET}.txt`, 'x');
  await go(page, '/gallery/hochladen');
  await page
    .locator('input[type=file]')
    .setInputFiles([picture('a01', `Bild ${SECRET}`, '2026-12-12')]);
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });
  await go(page, '/');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url() + (request.postData() ?? '')));
  await page.getByLabel('In allen Apps suchen').fill('quittenmus');
  await expect(page.locator('.results h2')).toHaveText(['Notes', 'Gallery', 'Files']);
  expect(requests.filter((text) => /quittenmus/i.test(text))).toEqual([]);
  await page.getByRole('link', { name: new RegExp(`^Bild ${SECRET}`) }).click();
  await expect(page.locator('.stage > img')).toBeVisible();

  // What was opened last is on top, on other devices as well and never readable on the server.
  await go(page, '/');
  await page.getByLabel('In allen Apps suchen').fill('');
  await expect(page.locator('.hits li').first()).toContainText(`Bild ${SECRET}`);
  await server.stop();
  expect(server.log).not.toContain(SECRET);
  expect(readFileSync(`${server.data}/data.db`).includes(SECRET)).toBe(false);
});

test('shares a note, a picture and a file without leaving the app', async ({
  page,
  server,
  browser,
}) => {
  await setup(page, server);
  await note(page, 'Umzug', SECRET);
  const guest = await device(browser);
  const share = async (): Promise<string> => {
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Link erstellen' }).click();
    await expect(dialog.locator('.link-parts')).toBeVisible({ timeout: 20_000 });
    const link = (await dialog.locator('.link-parts .mono').allInnerTexts()).join('');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const { pathname, hash } = new URL(link);
    expect(hash.length).toBeGreaterThan(20);
    return server.url + pathname + hash;
  };
  await page.getByRole('button', { name: 'Teilen' }).click();
  const text = await share();
  await expect(page.getByRole('heading', { name: 'Umzug', level: 1 })).toBeVisible();
  await guest.goto(text);
  await guest.getByRole('button', { name: 'Jetzt öffnen' }).click();
  await expect(guest.getByText(SECRET)).toBeVisible();

  await store(page, 'Vertrag.txt', SECRET);
  await page.getByRole('button', { name: /^Vertrag\.txt teilen|^Teilen: Vertrag\.txt/ }).click();
  const file = await share();
  await guest.goto(file);
  await guest.getByRole('button', { name: 'Jetzt öffnen' }).click();
  await expect(guest.getByText('Vertrag.txt')).toBeVisible();

  await go(page, '/gallery/hochladen');
  await page.locator('input[type=file]').setInputFiles([picture('a01', 'Tal', '2026-12-12')]);
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });
  await go(page, '/gallery');
  await page.getByRole('button', { name: 'Öffnen: Tal' }).click();
  await page.getByRole('button', { name: 'Teilen' }).click();
  const image = await share();
  await guest.goto(image);
  await guest.getByRole('button', { name: 'Jetzt öffnen' }).click();
  await expect(guest.getByText('Tal.jpg')).toBeVisible();

  await go(page, '/share');
  await expect(page.getByRole('row')).toHaveCount(4);
  await guest.context().close();
});

test('apps can be taken away from one person and from everybody', async ({
  page,
  server,
  browser,
}) => {
  await setup(page, server);
  const tom = await invite(page, browser, 'tom');
  await note(tom, 'Bleibt da', 'x');
  await go(page, '/verwaltung/server');
  await go(page, '/verwaltung');
  await page.getByRole('checkbox', { name: 'tom darf Notes benutzen' }).uncheck();
  await page.getByRole('checkbox', { name: 'tom darf Share benutzen' }).uncheck();
  const status = (guest: Page, path: string) =>
    guest.evaluate(async (to) => {
      const answer = await fetch(to);
      return [answer.status, ((await answer.json()) as { error?: string }).error];
    }, path);
  await expect
    .poll(() => status(tom, '/api/objects?module=notes'))
    .toEqual([403, 'module_unavailable']);
  await expect.poll(async () => (await status(tom, '/api/shares'))[0]).toBe(403);
  expect((await status(page, '/api/objects?module=notes'))[0]).toBe(200);

  await tom.reload();
  await unlock(tom);
  await expect(apps(tom).getByRole('link', { name: 'Files' })).toBeVisible();
  await expect(apps(tom).getByRole('link', { name: 'Notes' })).toHaveCount(0);
  await expect(tom.getByRole('heading', { name: /nicht freigeschaltet/ })).toBeVisible();
  await go(tom, '/');
  await expect(tom.getByRole('button', { name: 'Neue Notiz' })).toHaveCount(0);
  await expect(tom.getByRole('button', { name: 'Datei ablegen' })).toBeVisible();
  await go(tom, '/files');
  await expect(tom.getByRole('button', { name: 'Hochladen' }).first()).toBeVisible();

  await page.getByRole('checkbox', { name: 'tom darf Notes benutzen' }).check();
  await expect.poll(async () => (await status(tom, '/api/objects?module=notes'))[0]).toBe(200);
  await tom.reload();
  await unlock(tom);
  await expect(apps(tom).getByRole('link', { name: 'Notes' })).toBeVisible();
  await go(tom, '/notes');
  await expect(tom.locator('.note-item')).toContainText('Bleibt da');

  await go(page, '/verwaltung/apps');
  const box = (name: string) =>
    page.getByRole('listitem', { name }).getByRole('checkbox', { name: 'Eingeschaltet' });
  await box('Gallery').uncheck();
  await expect(apps(page).getByRole('link', { name: 'Gallery' })).toHaveCount(0);
  expect((await status(page, '/api/objects?module=gallery'))[0]).toBe(403);
  await box('Share').uncheck();
  await box('Files').uncheck();
  await expect(apps(page).getByRole('link', { name: 'Files' })).toHaveCount(0);
  await box('Notes').click();
  await expect(page.getByText('Mindestens eine App muss eingeschaltet bleiben.')).toBeVisible();
  await expect(box('Notes')).toBeChecked();
  await tom.context().close();
});

test('everything can be exported and imported again', async ({ page, server, browser }) => {
  await setup(page, server);
  await note(page, 'Umzug', SECRET);
  await store(page, 'Vertrag.txt', SECRET);
  await go(page, '/gallery/hochladen');
  await page.locator('input[type=file]').setInputFiles([picture('a01', 'Tal', '2026-12-12')]);
  await expect(page.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });
  await go(page, '/konto');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Alles exportieren' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/^tools-\d{4}-\d\d-\d\d\.zip$/);
  const archive = readFileSync(await download.path());
  expect(Object.keys(unzipSync(archive)).sort()).toEqual([
    'Files/Vertrag.txt',
    'Gallery/2026-12/Tal.jpg',
    'Gallery/gallery.json',
    'Notes/Umzug.md',
  ]);
  await expect(page.getByText(/1 Notiz exportiert\. 1 Bild exportiert\. 1 Datei/)).toBeVisible();

  const guest = await invite(page, browser, 'tom');
  await go(guest, '/konto');
  await guest.getByRole('button', { name: 'Importieren' }).click();
  const choosing = guest.waitForEvent('filechooser');
  await guest.getByRole('button', { name: 'Dateien auswählen' }).click();
  await (
    await choosing
  ).setFiles({ name: 'tools.zip', mimeType: 'application/zip', buffer: archive });
  await expect(guest.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Öffnen: Tal' })).toBeVisible({ timeout: 30_000 });
  for (const title of ['Umzug', 'Vertrag.txt']) {
    await expect(guest.locator('.hits').getByText(title, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
  }
  await guest.context().close();
});

test('takes over an installation of Notes', async ({ page, browserName }) => {
  const secure = browserName === 'webkit';
  const old = await TestServer.create('srn', secure);
  const next = await TestServer.create('srt', secure);
  try {
    await setup(page, old);
    await page.getByRole('button', { name: 'Neue Notiz' }).click();
    await page.getByLabel('Titel', { exact: true }).fill('Umzug');
    await page.getByLabel('Text der Notiz').fill(SECRET);
    await saved(page);
    await next.stop();
    // The old program keeps running.
    const said = execFileSync(next.binary, ['adopt', '--data', next.data, old.data], {
      encoding: 'utf8',
    });
    expect(said).toContain('Übernommen: 1 Konto');
    await next.start();
    await login(page, next);
    await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
    await page.getByRole('link', { name: /^Umzug/ }).click();
    await expect(page.getByRole('article').getByText(SECRET)).toBeVisible();
    await store(page, 'Neu.txt', 'x');
    expect((await fetch(`http://localhost:${old.port}/api/info`)).status).toBe(200);
  } finally {
    await old.destroy();
    await next.destroy();
  }
});

test('asks for new versions only when told to', async ({ page, server }) => {
  const asked: string[] = [];
  const releases = createServer((request, answer) => {
    asked.push(`${request.url} ${JSON.stringify(request.headers)}`);
    answer.end('00  srn-7.0.0-x86_64\n11  srt-9.1.0-x86_64\n');
  });
  await new Promise<void>((resolve) => releases.listen(0, '127.0.0.1', resolve));
  try {
    await setup(page, server);
    await server.stop();
    process.env.SR_BASE_URL = `http://127.0.0.1:${(releases.address() as AddressInfo).port}`;
    await server.start();
    delete process.env.SR_BASE_URL;
    await page.reload();
    await unlock(page);
    await go(page, '/verwaltung/apps');
    const box = page.getByLabel('Nach neuen Versionen suchen');
    await expect(box).not.toBeChecked();
    await page.waitForTimeout(2000);
    expect(asked).toEqual([]);
    await box.check();
    await expect(page.getByText('Gespeichert').first()).toBeVisible();
    // Housekeeping runs right after the start and then every minute.
    await server.stop();
    process.env.SR_BASE_URL = `http://127.0.0.1:${(releases.address() as AddressInfo).port}`;
    await server.start();
    delete process.env.SR_BASE_URL;
    await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(1);
    expect(asked[0]).toMatch(/^\/SHA256SUMS /);
    expect(asked[0]).not.toContain(new URL(server.url).port);
    await expect(async () => {
      await go(page, '/verwaltung');
      await go(page, '/verwaltung/apps');
      await expect(page.getByText(/Version 9\.1\.0 ist da/)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(page.getByText('sudo srt update')).toBeVisible();
    await page.getByLabel('Nach neuen Versionen suchen').uncheck();
    await expect(page.getByText(/ist da, installiert/)).toHaveCount(0);
  } finally {
    delete process.env.SR_BASE_URL;
    releases.close();
  }
});

test('with the keyboard alone', async ({ page, server, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari leaves out links unless the user turns that on');
  await setup(page, server);
  await note(page, 'Umzug', 'x');
  await reach(page, /^Zweite App daneben$/);
  await page.keyboard.press('Enter');
  await expect(panes(page)).toHaveCount(2);
  await reach(page, /^Files schließen$/);
  await expect(page.locator('.pane.active')).toHaveAttribute('aria-label', 'Files');
  await page.keyboard.press('Enter');
  await expect(panes(page)).toHaveCount(1);
});
