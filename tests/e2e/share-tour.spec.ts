import { device, expect, go, shareTest as test, setup } from './fixtures';
import { Tour } from './tour';

const TEXT = `Hallo Tom,

der Zugang zum Ferienhaus:
WLAN-Name: Haus am Hang
Passwort: moos-lampe-ufer-42

Der Schlüssel liegt im Kasten neben der Tür.`;

const WORDS = {
  empty: 'Was möchtest du teilen?',
  continue: 'Weiter zum Teilen',
};

test('every page of Share', async ({ page, server, browser }) => {
  test.setTimeout(240_000);
  const tour = new Tour(page, server, 'share', WORDS);
  const guest = await device(browser);
  const buffer = (size: number) => Buffer.alloc(size, 7);
  const files = [
    { name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: buffer(1_800_000) },
    { name: 'Grundriss.png', mimeType: 'image/png', buffer: buffer(640_000) },
  ];
  const link = async () => (await page.locator('.link-parts .mono').allInnerTexts()).join('');
  const make = async (name: string, opens: string, password?: string) => {
    await page.getByLabel('Wie oft darf der Link').selectOption({ label: opens });
    if (password) {
      await page.getByLabel('Zusätzlich mit Passwort schützen').check();
      await page.getByLabel('Passwort für diesen Link').fill(password);
    }
    await page.getByLabel('Name für deine Liste').fill(name);
  };
  const finish = async () => {
    await page.getByRole('button', { name: 'Link erstellen' }).click();
    await expect(page.getByRole('heading', { name: 'Dein Link ist fertig' })).toBeVisible({
      timeout: 20_000,
    });
  };
  const text = page.getByLabel('Text, den du teilen möchtest');
  try {
    await tour.begin();
    await go(page, '/links');
    await expect(page.getByText('Noch keine Links.')).toBeVisible();
    await tour.visit('Links-Leer');

    await go(page, '/');
    await text.fill(TEXT);
    await make('Zugang Ferienhaus', 'Einmal');
    await tour.visit('Teilen');
    await finish();
    await tour.visit('Fertig');
    const once = await link();
    await page.getByRole('link', { name: 'Vorschau ansehen' }).click();
    await expect(page.getByRole('button', { name: 'Jetzt öffnen' })).toBeVisible();
    await tour.visit('Vorschau');

    await go(page, '/');
    await page.getByRole('button', { name: 'Dateien', exact: true }).click();
    await tour.visit('TeilenDatei-Leer');
    await page.locator('input[type=file]').setInputFiles(files);
    await expect(page.getByText('Mietvertrag.pdf')).toBeVisible();
    await make('Unterlagen Wohnung', '5-mal', 'nur ein Test');
    await tour.visit('TeilenDatei');
    await finish();
    await tour.visit('Fertig-Passwort');
    const locked = await link();

    await go(page, '/');
    await page.getByRole('button', { name: 'Dateien', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles(files);
    await make('Rezepte', '5-mal');
    await finish();
    const several = await link();

    await guest.goto(once);
    await expect(guest.getByRole('button', { name: 'Jetzt öffnen' })).toBeVisible();
    await tour.visit('Empfang', guest);
    await guest.getByRole('button', { name: 'Jetzt öffnen' }).click();
    await expect(guest.getByRole('heading', { name: 'Text für dich' })).toBeVisible();
    await tour.visit('EmpfangText', guest);
    await guest.getByRole('button', { name: 'Schließen' }).click();
    await expect(guest.getByRole('heading', { name: 'Geschlossen' })).toBeVisible();
    await tour.visit('Empfang-Geschlossen', guest);
    await guest.goto(once);
    await expect(guest.getByRole('heading', { name: 'Hier ist nichts mehr' })).toBeVisible();
    await tour.visit('Abgelaufen', guest);

    await guest.goto(locked);
    await expect(guest.getByLabel('Passwort für diesen Link')).toBeVisible();
    await tour.visit('EmpfangPasswort', guest);
    await guest.goto(locked.split('#')[0]!);
    await expect(guest.getByRole('heading', { name: 'Der Link ist unvollständig' })).toBeVisible();
    await tour.visit('Empfang-Unvollstaendig', guest);
    await guest.goto(several);
    await guest.getByRole('button', { name: 'Jetzt öffnen' }).click();
    await expect(guest.getByRole('heading', { name: '2 Dateien für dich' })).toBeVisible();
    await tour.visit('EmpfangDatei', guest);

    await go(page, '/links');
    await expect(page.getByRole('row', { name: /Rezepte/ })).toContainText('1 von 5');
    await tour.visit('Links');
    await page
      .getByRole('row', { name: /Rezepte/ })
      .getByRole('button', { name: /Link löschen/ })
      .click();
    await tour.visit('Links-Loeschen');
    await page.keyboard.press('Escape');
  } finally {
    console.log(tour.problems.join('\n'));
    await guest.context().close();
  }
  tour.report();
});

test('account and administration of Share', async ({ page, server }) => {
  test.setTimeout(240_000);
  const tour = new Tour(page, server, 'share', WORDS);
  try {
    await setup(page, server);
    await tour.end();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});
