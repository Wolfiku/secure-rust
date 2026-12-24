import { expect, test as base, type Browser, type Page } from '@playwright/test';
import { TestServer } from './server';
import { oneOf, say } from './language';

export const PASSWORD = 'nur fuer diesen Test 4711';

/** Every test gets a server of its own. WebKit keeps secure cookies only with HTTPS. */
const testFor = (short: string) =>
  base.extend<{ server: TestServer }>({
    server: async ({ browserName }, use) => {
      const server = await TestServer.create(short, browserName === 'webkit');
      await use(server);
      await server.destroy();
    },
  });

export const test = testFor('srn');
export const galleryTest = testFor('srg');
export const shareTest = testFor('srs');
export const filesTest = testFor('srf');
export const toolsTest = testFor('srt');

/** What the first page of each app offers, visible as soon as the app is open. */
const opened = (page: Page) =>
  expect(
    page
      .locator('main')
      .getByText(oneOf('Neue Notiz', 'Hochladen', 'Link erstellen'))
      .first(),
  ).toBeVisible();

export { expect };

/** The button below the recovery key, with the words of every app. */
const ONWARD = [
  'Weiter zu den Notizen',
  'Weiter zu den Bildern',
  'Weiter zu den Dateien',
  'Weiter zum Teilen',
  'Weiter zur Übersicht',
  'Zurück zum Konto',
];

async function fillNewPassword(page: Page, password: string): Promise<void> {
  await page.getByLabel(say('Passwort'), { exact: true }).fill(password);
  await page.getByLabel(say('Passwort wiederholen')).fill(password);
  await page.getByRole('button', { name: say('Konto anlegen') }).click();
}

/** Confirms the page with the recovery key and returns the key. */
export async function keepRecoveryKey(page: Page): Promise<string> {
  const box = page.getByRole('group', { name: say('Wiederherstellungsschlüssel') });
  await expect(box).toBeVisible({ timeout: 20_000 });
  const key = (await box.locator('span').allInnerTexts()).join('-');
  await page.getByLabel(say('Ich habe den Schlüssel sicher aufbewahrt')).check();
  await page.getByRole('button', { name: oneOf(...ONWARD) }).click();
  return key;
}

export async function setup(page: Page, server: TestServer, name = 'mira'): Promise<string> {
  await page.goto(server.url);
  await page.getByLabel(say('Einrichtungscode')).fill(server.run('code'));
  await page.getByLabel(say('Benutzername')).fill(name);
  await fillNewPassword(page, PASSWORD);
  const key = await keepRecoveryKey(page);
  await opened(page);
  return key;
}

export async function login(
  page: Page,
  server: TestServer,
  name = 'mira',
  password = PASSWORD,
): Promise<void> {
  await page.goto(server.url);
  await page.getByLabel(say('Benutzername')).fill(name);
  await page.getByLabel(say('Passwort'), { exact: true }).fill(password);
  await page.getByRole('button', { name: say('Anmelden') }).click();
}

export async function unlock(page: Page, password = PASSWORD): Promise<void> {
  await page.getByLabel(say('Passwort'), { exact: true }).fill(password);
  await page.getByRole('button', { name: say('Entsperren') }).click();
}

/** Another browser with cookies of its own. */
export async function device(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'de-DE', ignoreHTTPSErrors: true });
  return context.newPage();
}

export async function invite(admin: Page, browser: Browser, name: string): Promise<Page> {
  await go(admin, '/verwaltung');
  await admin.getByLabel(say('Benutzername')).fill(name);
  await admin.getByRole('button', { name: say('Einladungslink erstellen') }).click();
  const link = new URL(await admin.locator('.link-box .mono').innerText());
  const guest = await device(browser);
  await guest.goto(new URL(link.pathname + link.hash, admin.url()).href);
  await expect(guest.getByLabel(say('Benutzername'))).toHaveValue(name);
  await fillNewPassword(guest, PASSWORD);
  await keepRecoveryKey(guest);
  await opened(guest);
  return guest;
}

/** Changes the page without loading, because loading locks the app. */
export const go = (page: Page, path: string): Promise<unknown> =>
  page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);

export async function write(page: Page, title: string, text: string): Promise<void> {
  await page.getByRole('button', { name: say('Neue Notiz') }).click();
  await page.getByLabel(say('Titel'), { exact: true }).fill(title);
  await page.getByLabel(say('Text der Notiz')).fill(text);
  await saved(page);
  await page.getByRole('button', { name: say('Fertig') }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

export const saved = (page: Page): Promise<void> =>
  expect(page.getByText(say('Verschlüsselt gespeichert'), { exact: true })).toBeVisible();

export const item = (page: Page, title: string) =>
  page.locator('.note-item').filter({ hasText: title });

/** Presses Tab until something with this name has the focus. */
export async function reach(page: Page, name: RegExp, back = false): Promise<void> {
  for (let step = 0; step < 40; step++) {
    const label = await page.evaluate(() => {
      const { activeElement: active } = document;
      const labels = (active as HTMLInputElement | null)?.labels;
      return (
        active?.getAttribute('aria-label') ??
        labels?.[0]?.textContent ??
        active?.textContent ??
        ''
      ).trim();
    });
    if (name.test(label)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`not reachable: ${name}`);
}
