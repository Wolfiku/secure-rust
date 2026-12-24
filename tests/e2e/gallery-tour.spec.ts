import { expect, galleryTest as test, go, setup } from './fixtures';
import { DESIGN, picture } from './pictures';
import { Tour } from './tour';

const WORDS = {
  empty: 'Noch keine Bilder.',
  continue: 'Weiter zu den Bildern',
};

test('every page of Gallery', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'gallery', WORDS);
  try {
    await tour.begin();
    await go(page, '/alben');
    await tour.visit('Alben-Leer');
    await go(page, '/favoriten');
    await expect(page.getByText('Noch keine Favoriten.')).toBeVisible();
    await tour.visit('Favoriten-Leer');
    for (const name of ['Berge', 'Küste', 'Bei Nacht', 'Dünen']) {
      await go(page, '/alben');
      await page.getByRole('button', { name: 'Neues Album' }).click();
      await page.getByLabel('Name des Albums').fill(name);
      if (name === 'Berge') await tour.visit('Alben-Neu');
      await page.getByRole('button', { name: 'Anlegen' }).click();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      if (name === 'Berge') await tour.visit('Album-Leer');
      await page.locator('main').getByRole('link', { name: 'Hochladen' }).click();
      const own = DESIGN.filter(([, , , album]) => album === name);
      await page
        .locator('input[type=file]')
        .setInputFiles(own.map(([file, title, day]) => picture(file, title, day, { place: true })));
    }
    await expect(page.getByText('17 von 17 gespeichert')).toBeVisible({ timeout: 60_000 });
    await go(page, '/hochladen');
    await page
      .locator('input[type=file]')
      .setInputFiles([
        picture('a08', 'Morgennebel im Tal', '2026-12-20', { place: true }),
        { name: 'Text.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('kein Bild, nur Text') },
      ]);
    await expect(page.getByText('Kein Bild, das Gallery speichern kann')).toBeVisible();
    await expect(page.getByText('Schon vorhanden')).toBeVisible();
    await tour.visit('Hochladen');

    await go(page, '/');
    const tile = (title: string) => page.getByRole('button', { name: `Öffnen: ${title}` });
    await page.getByRole('button', { name: 'Auswählen' }).click();
    for (const [, title, , , favorite] of DESIGN) {
      if (favorite) await page.getByRole('button', { name: `Auswählen: ${title}` }).click();
    }
    await page.getByRole('button', { name: 'Favorit' }).click();
    await expect(page.getByLabel('Favorit', { exact: true })).toHaveCount(6);
    await page.getByRole('button', { name: 'Auswahl beenden' }).click();
    await tour.visit('Bilder');
    await go(page, '/favoriten');
    await expect(page.locator('.tile')).toHaveCount(6);
    await tour.visit('Favoriten');
    await go(page, '/');

    await page.getByRole('button', { name: 'Auswählen' }).click();
    for (const title of [
      'Hochhäuser, spät abends',
      'Lichter im Regen',
      'Milchstraße über dem Hügel',
    ]) {
      await page.getByRole('button', { name: `Auswählen: ${title}` }).click();
    }
    await tour.visit('Auswahl');
    await page.getByRole('button', { name: 'Zu Album' }).click();
    await tour.visit('Auswahl-Album');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Löschen' }).click();
    await tour.visit('Auswahl-Loeschen');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await page.getByLabel('Bilder durchsuchen').fill('gibt es nicht');
    await expect(page.getByText('Kein Bild gefunden.')).toBeVisible();
    await tour.visit('Suche-leer');
    await page.getByLabel('Bilder durchsuchen').fill('');

    await tile('Waldkamm im Dunst').click();
    await expect(page.getByText('4 von 17')).toBeVisible();
    await expect(page.locator('.stage > img')).toBeVisible();
    await tour.visit('Bild');
    await page.getByRole('button', { name: 'Löschen' }).click();
    await tour.visit('Bild-Loeschen');
    await page.getByRole('button', { name: 'Abbrechen' }).click();

    await page.getByRole('link', { name: 'Bearbeiten' }).click();
    await page.getByRole('button', { name: '1:1' }).click();
    await page.getByLabel('Helligkeit').fill('8');
    await page.getByLabel('Kontrast').fill('12');
    await tour.visit('Bearbeiten');
    await page.getByRole('link', { name: 'Zurück', exact: true }).click();

    await page.getByRole('link', { name: 'Bilder' }).click();
    await page.getByRole('link', { name: 'Alben' }).click();
    await expect(page.locator('.album-cover img')).toHaveCount(11);
    await tour.visit('Alben');
    await page.getByRole('link', { name: /^Berge/ }).click();
    await expect(page.getByText('6 Bilder, Oktober bis Dezember 2026')).toBeVisible();
    await tour.visit('Album');
    await page.getByRole('button', { name: 'Umbenennen' }).click();
    await tour.visit('Album-Umbenennen');
    await page.keyboard.press('Escape');
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});

test('account and administration of Gallery', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'gallery', WORDS);
  try {
    await setup(page, server);
    await tour.end();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});
