import { expect, test, type Page } from '@playwright/test';
import { go, login, setup, write } from '../e2e/fixtures';
import { picture } from '../e2e/pictures';
import { Box, SHORTS, type Short } from './box';

const command = process.env.SR_BOX?.split(' ');
test.skip(!command, 'needs SR_BOX, see installer/test/README.md');
test.setTimeout(300_000);

const NOTE = 'steht seit der ersten Fassung hier';

async function readNote(page: Page): Promise<void> {
  await page.locator('.note-item').first().click();
  await expect(page.locator('.md')).toHaveText(NOTE);
}

const read: Record<Short, (page: Page) => Promise<void>> = {
  srn: readNote,
  srg: async (page) => {
    await page.getByRole('button', { name: 'Öffnen: Tal' }).click();
    await expect(page.locator('.stage > img')).toBeVisible();
  },
  srs: async (page) => {
    await go(page, '/links');
    await expect(page.getByRole('row').getByText('Für Tom')).toBeVisible();
  },
  srf: async (page) => {
    await page.getByRole('link', { name: 'Liste.txt' }).click();
    await expect(page.locator('main').getByText('eins', { exact: true })).toBeVisible();
  },
  srt: async (page) => {
    await go(page, '/notes');
    await readNote(page);
  },
};

test('contents survive updates, failures, reinstalling and moving to Tools', async ({
  browser,
}) => {
  const box = await Box.start(command!);
  const fresh = async () => (await browser.newContext({ locale: 'de-DE' })).newPage();
  const check = async (short: Short) => {
    const page = await fresh();
    await login(page, await box.server(short));
    await read[short](page);
    await page.context().close();
  };
  const version = async (short: Short) => (await box.info(short)).version;

  try {
    for (const short of SHORTS) await box.run(`install ${short}`);
    const old = await version('srn');

    await test.step('fill the four apps', async () => {
      const notes = await fresh();
      await setup(notes, await box.server('srn'));
      await write(notes, 'Von Anfang an', NOTE);

      const gallery = await fresh();
      await setup(gallery, await box.server('srg'));
      await go(gallery, '/hochladen');
      await gallery
        .locator('input[type=file]')
        .setInputFiles([picture('a01', 'Tal', '2026-12-12')]);
      await expect(gallery.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });

      const share = await fresh();
      await setup(share, await box.server('srs'));
      await share.getByRole('button', { name: 'Text', exact: true }).click();
      await share.getByLabel('Text, den du teilen möchtest').fill('Hallo');
      await share.getByLabel('Name für deine Liste').fill('Für Tom');
      await share.getByRole('button', { name: 'Link erstellen' }).click();
      await expect(share.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible();

      const files = await fresh();
      await setup(files, await box.server('srf'));
      await files
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'Liste.txt', mimeType: 'text/plain', buffer: Buffer.from('eins') });
      await expect(files.getByText('1 von 1 gespeichert')).toBeVisible({ timeout: 30_000 });
    });

    await test.step('Tools takes over Notes', async () => {
      await box.program('srt', 'adopt /var/lib/srn');
      await check('srt');
      await check('srn');
      await box.program('srt', 'adopt /var/lib/srn', true);
    });

    await test.step('a failed update changes nothing', async () => {
      await box.run('release crashes');
      await box.program('srn', 'update', true);
      expect(await version('srn')).toBe(old);
      await check('srn');
    });

    await test.step('all contents after the update', async () => {
      await box.run('release new');
      for (const short of SHORTS) {
        await box.program(short, 'update');
        expect(await version(short)).not.toBe(old);
        await check(short);
      }
    });

    await test.step('kept data after removing and installing again', async () => {
      await box.run('install srn --yes --uninstall');
      await box.run('install srn');
      await check('srn');
    });
  } finally {
    await box.stop();
  }
});
