import { expect, galleryTest as test, go, setup } from './fixtures';
import { LANGUAGE, say } from './language';
import { DESIGN, picture } from './pictures';
import { Tour } from './tour';

const WORDS = {
  empty: say('Noch keine Bilder.'),
  continue: say('Weiter zu den Bildern'),
};

test('every page of Gallery', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'gallery', WORDS);
  try {
    await tour.begin();
    await go(page, '/alben');
    await tour.visit('Alben-Leer');
    await go(page, '/favoriten');
    await expect(page.getByText(say('Noch keine Favoriten.'))).toBeVisible();
    await tour.visit('Favoriten-Leer');
    for (const name of ['Berge', 'Küste', 'Bei Nacht', 'Dünen']) {
      await go(page, '/alben');
      await page.getByRole('button', { name: say('Neues Album') }).click();
      await page.getByLabel(say('Name des Albums')).fill(name);
      if (name === 'Berge') await tour.visit('Alben-Neu');
      await page.getByRole('button', { name: say('Anlegen') }).click();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      if (name === 'Berge') await tour.visit('Album-Leer');
      await page
        .locator('main')
        .getByRole('link', { name: say('Hochladen') })
        .click();
      const own = DESIGN.filter(([, , , album]) => album === name);
      await page
        .locator('input[type=file]')
        .setInputFiles(own.map(([file, title, day]) => picture(file, title, day, { place: true })));
    }
    await expect(page.getByText(say('17 von 17 gespeichert'))).toBeVisible({ timeout: 60_000 });
    await go(page, '/hochladen');
    await page
      .locator('input[type=file]')
      .setInputFiles([
        picture('a08', 'Morgennebel im Tal', '2026-12-20', { place: true }),
        { name: 'Text.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('kein Bild, nur Text') },
      ]);
    await expect(page.getByText(say('Kein Bild, das Gallery speichern kann'))).toBeVisible();
    await expect(page.getByText(say('Schon vorhanden'))).toBeVisible();
    await tour.visit('Hochladen');

    await go(page, '/');
    const tile = (title: string) => page.getByRole('button', { name: say(`Öffnen: ${title}`) });
    await page.getByRole('button', { name: say('Auswählen') }).click();
    for (const [, title, , , favorite] of DESIGN) {
      if (favorite) await page.getByRole('button', { name: say(`Auswählen: ${title}`) }).click();
    }
    await page.getByRole('button', { name: say('Favorit') }).click();
    await expect(page.getByLabel(say('Favorit'), { exact: true })).toHaveCount(6);
    await page.getByRole('button', { name: say('Auswahl beenden') }).click();
    await tour.visit('Bilder');
    await go(page, '/favoriten');
    await expect(page.locator('.tile')).toHaveCount(6);
    await tour.visit('Favoriten');
    await go(page, '/');

    await page.getByRole('button', { name: say('Auswählen') }).click();
    for (const title of [
      'Hochhäuser, spät abends',
      'Lichter im Regen',
      'Milchstraße über dem Hügel',
    ]) {
      await page.getByRole('button', { name: say(`Auswählen: ${title}`) }).click();
    }
    await tour.visit('Auswahl');
    await page.getByRole('button', { name: say('Zu Album') }).click();
    await tour.visit('Auswahl-Album');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: say('Löschen') }).click();
    await tour.visit('Auswahl-Loeschen');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await page.getByLabel(say('Bilder durchsuchen')).fill('gibt es nicht');
    await expect(page.getByText(say('Kein Bild gefunden.'))).toBeVisible();
    await tour.visit('Suche-leer');
    await page.getByLabel(say('Bilder durchsuchen')).fill('');

    await tile('Waldkamm im Dunst').click();
    await expect(page.getByText(say('4 von 17'))).toBeVisible();
    await expect(page.locator('.stage > img')).toBeVisible();
    await tour.visit('Bild');
    await page.getByRole('button', { name: say('Löschen') }).click();
    await tour.visit('Bild-Loeschen');
    await page.getByRole('button', { name: say('Abbrechen') }).click();

    await page.getByRole('link', { name: say('Bearbeiten') }).click();
    await page.getByRole('button', { name: '1:1' }).click();
    await page.getByLabel(say('Helligkeit')).fill('8');
    await page.getByLabel(say('Kontrast')).fill('12');
    await tour.visit('Bearbeiten');
    await page.getByRole('link', { name: say('Zurück'), exact: true }).click();

    await page.getByRole('link', { name: say('Bilder') }).click();
    await page.getByRole('link', { name: say('Alben') }).click();
    await expect(page.locator('.album-cover img')).toHaveCount(11);
    await tour.visit('Alben');
    await page.getByRole('link', { name: /^Berge/ }).click();
    await expect(
      page
        .getByText(LANGUAGE === 'de' ? '6 Bilder, Oktober bis Dezember 2026' : say('6 Bilder'))
        .first(),
    ).toBeVisible();
    await tour.visit('Album');
    await page.getByRole('button', { name: say('Umbenennen') }).click();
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
