import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { PASSWORD, expect, item, saved, setup, shareTest, test, write } from './fixtures';
import { LANGUAGE } from './language';

// These tests change the language themselves and name the texts of every language.
test.skip(LANGUAGE !== 'de', 'starts in German');
shareTest.skip(LANGUAGE !== 'de', 'starts in German');

const WORDS = {
  en: {
    password: 'Password',
    unlock: 'Unlock',
    offline: 'No connection',
    account: 'Account',
    folder: 'Pinned',
    imported: '2 notes imported.',
  },
  zh: {
    password: '密码',
    unlock: '解锁',
    offline: '无连接',
    account: '账户',
    folder: '置顶',
    imported: '已导入 2 条笔记。',
  },
  es: {
    password: 'Contraseña',
    unlock: 'Desbloquear',
    offline: 'Sin conexión',
    account: 'Cuenta',
    folder: 'Fijadas',
    imported: 'terminada: 2 notas.',
  },
} as const;

test('another language later keeps everything', async ({ page, server }) => {
  test.setTimeout(180_000);
  await setup(page, server);
  await write(page, 'Bleibt', 'in jeder Sprache');
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Anheften' }).click();
  await saved(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await write(page, 'Zweite', 'b');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const address = page.url();
  let archive: Buffer | null = null;

  for (const language of ['en', 'zh', 'es'] as const) {
    const words = WORDS[language];
    await server.stop();
    server.language = language;
    await server.start();
    // The old address still leads to the note.
    await page.goto(address);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await page.getByLabel(words.password, { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: words.unlock }).click();
    await expect(page.getByRole('heading', { name: 'Zweite', level: 1 })).toBeVisible();
    await expect(item(page, 'Bleibt').first()).toContainText('in jeder Sprache');
    const manifest = await page.evaluate(() =>
      fetch('/manifest.webmanifest').then((answer) => answer.json() as Promise<{ lang: string }>),
    );
    expect(manifest.lang).toBe(language);

    await page.getByRole('link', { name: words.account }).click();
    if (archive) {
      // The archive comes from the language before, its folder has another name.
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: archive });
      await expect(page.getByText(words.imported)).toBeVisible();
    }
    const waiting = page.waitForEvent('download');
    await page
      .locator('button', { hasText: { en: /^Export/, zh: /导出/, es: /^Exportar/ }[language] })
      .click();
    archive ??= readFileSync(await (await waiting).path());
    const names = Object.keys(unzipSync(readFileSync(await (await waiting).path())));
    // Everything pinned lies in one folder, an imported note is pinned again.
    expect(names.filter((name) => name.startsWith(`${words.folder}/`))).toHaveLength(
      { en: 1, zh: 2, es: 3 }[language],
    );
    if (language === 'en') {
      expect(strFromU8(unzipSync(archive)['Pinned/Bleibt.md']!)).toContain('in jeder Sprache');
    }

    // Also the page the browser keeps for times without a connection.
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).join()))
      .toMatch(new RegExp(`^program-${language}-\\w+$`));
    await server.stop();
    await page.reload();
    await expect(page.getByRole('heading', { name: words.offline })).toBeVisible();
    await server.start();
  }
});

shareTest('recipients read the language of the server', async ({ page, server, browser }) => {
  await setup(page, server);
  await page.getByLabel('Text, den du teilen möchtest').fill('Moos und Lampe');
  await page.getByRole('button', { name: 'Link erstellen' }).click();
  await expect(page.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible({
    timeout: 20_000,
  });
  const link = (await page.locator('.link-parts .mono').allInnerTexts()).join('');
  await server.stop();
  server.language = 'es';
  await server.start();
  // The browser of the recipient has another language, the server decides.
  const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
  const guest = await context.newPage();
  const { pathname, hash } = new URL(link);
  await guest.goto(server.url + pathname + hash);
  await guest.getByRole('button', { name: 'Abrir ahora' }).click();
  await expect(guest.getByRole('heading', { name: 'Texto para ti' })).toBeVisible();
  await expect(guest.getByText('Moos und Lampe')).toBeVisible();
  await context.close();
});
