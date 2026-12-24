// Takes the pictures of the README: npx playwright test -c tests/readme
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { strToU8, zipSync, type Zippable } from 'fflate';
import {
  expect,
  filesTest,
  galleryTest,
  go,
  item,
  setup,
  shareTest,
  test as notesTest,
  toolsTest,
  write,
} from '../e2e/fixtures';
import { DESIGN, picture } from '../e2e/pictures';

const MAINTENANCE = `Date: Sunday, 10 January, from 9 a.m. Takes about an hour.

## Before

- Make a full backup and test restoring it
- Check free disk space
- Tell all users

## Steps

- Stop the service
- Install the new version
- Let the database migrate
- Check the login with a test account

If something goes wrong: start the old version and restore the backup from before.`;

const MOVING = '- Who pays for the new front door?\n- May the van park in the yard?';

async function shoot(page: Page, name: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.mouse.move(0, 0);
  // Messages at the bottom disappear on their own.
  await page.waitForTimeout(5000);
  await page.screenshot({
    path: join(import.meta.dirname, '..', '..', 'docs', 'bilder', name),
    animations: 'disabled',
    ...(name.endsWith('.jpg') && { quality: 88 }),
  });
}

async function upload(page: Page, path: string, count: number): Promise<void> {
  await go(page, path);
  await page
    .locator('input[type=file]')
    .setInputFiles(DESIGN.slice(0, count).map(([file, title, day]) => picture(file, title, day)));
  await expect(page.getByText(`${count} of ${count} saved`)).toBeVisible({ timeout: 40_000 });
}

notesTest('Notes', async ({ page, server }) => {
  await setup(page, server);
  await write(page, 'Book list', 'The Metamorphosis, Franz Kafka');
  await write(page, 'Questions for the landlord', 'When is the new front door coming?');
  await write(page, 'Lentil soup', 'Serves four.');
  await write(page, 'Trip to Lisbon', 'Passport and insurance card');
  await write(page, 'Bike lock, basement', 'The spare key is in the blue tin on the shelf.');
  await write(page, 'Server maintenance in January', MAINTENANCE);
  await expect(item(page, 'Server maintenance')).toBeVisible();
  await shoot(page, 'notes.png');
});

galleryTest('Gallery', async ({ page, server }) => {
  await setup(page, server);
  await upload(page, '/hochladen', 10);
  await go(page, '/');
  await expect(page.locator('main img')).toHaveCount(10);
  await shoot(page, 'gallery.jpg');
});

shareTest('Share', async ({ page, server }) => {
  await setup(page, server);
  await page
    .getByLabel('Text you would like to share')
    .fill(
      'Hi Tom,\n\nhere is the access for the holiday home:\nWi-Fi name: House on the Hill\nPassword: moss-lamp-shore-42\n\nThe key is in the box next to the door.',
    );
  await page.getByLabel('Name for your list').fill('Holiday home access');
  await shoot(page, 'share.png');
});

filesTest('Files', async ({ page, server }) => {
  await setup(page, server);
  const files: Zippable = {};
  const add = (path: string, size: number, month: number, day: number) => {
    files[path] = [
      path.endsWith('.md') ? strToU8('# Packing list\n') : randomBytes(size),
      { mtime: new Date(2026, month - 1, day, 14, 20) },
    ];
  };
  add('Documents/Contracts/Lease.pdf', 1_800_000, 11, 21);
  add('Documents/Contracts/Electricity.pdf', 320_000, 10, 4);
  add('Documents/Taxes/Assessment 2025.pdf', 90_000, 8, 16);
  add('Documents/CV.odt', 41_000, 11, 28);
  add('Projects/Radio clock/Circuit.pdf', 220_000, 11, 19);
  add('Projects/Website/Start.html', 4000, 11, 10);
  add('Tech/Router.cfg', 46_000, 11, 2);
  add('Tech/Network plan.png', 180_000, 11, 2);
  add('Addresses.csv', 14_000, 11, 18);
  add('Moving checklist.pdf', 180_000, 11, 12);
  add('Packing list.md', 0, 11, 23);
  await go(page, '/konto');
  await page.locator('input[type=file]').setInputFiles({
    name: 'files.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files)),
  });
  await expect(page.getByText('11 of 11 saved')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Close list' }).click();
  await go(page, '/');
  await expect(page.locator('.listing-rows')).toContainText('Packing list.md');
  await shoot(page, 'files.png');
});

toolsTest('Tools', async ({ page, server }) => {
  notesTest.setTimeout(120_000);
  await setup(page, server);
  await upload(page, '/gallery/hochladen', 6);
  await go(page, '/notes');
  await write(page, 'Moving: open questions', MOVING);
  await go(page, '/files');
  const file = (name: string, size: number) => ({
    name,
    mimeType: '',
    buffer: Buffer.from(randomBytes(size)),
  });
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      file('Moving checklist.pdf', 180_000),
      file('Addresses.csv', 14_000),
      file('Lease.pdf', 1_800_000),
      file('Packing list.md', 2000),
    ]);
  await expect(page.getByText('4 of 4 saved')).toBeVisible({ timeout: 30_000 });
  await go(page, '/share/neu');
  await page.getByLabel('Text you would like to share').fill('Password: moss-lamp-shore-42');
  await page.getByLabel('Name for your list').fill('Wi-Fi for guests');
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('heading', { name: 'Your link is ready' })).toBeVisible();
  await go(page, '/');
  await expect(page.locator('.new-pictures img')).toHaveCount(4);
  await expect(page.locator('.hits li')).toHaveCount(6);
  await shoot(page, 'tools.png');
});
