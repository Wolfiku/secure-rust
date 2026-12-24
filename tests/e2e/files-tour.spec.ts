import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { pdf, text } from './documents';
import { expect, filesTest as test, go, setup } from './fixtures';
import { say, sayPattern } from './language';
import { picture } from './pictures';
import { Tour } from './tour';

const WORDS = {
  empty: say('Hier ist noch nichts.'),
  continue: say('Weiter zu den Dateien'),
};

const CHECKLIST = pdf('Umzug-Checkliste.pdf', [
  [
    ['Checkliste für den Umzug', 26, true],
    ['Umzugstag ist Samstag, 16. Januar. Der Transporter ist ab 8 Uhr reserviert.', 12],
    ['Zwei Wochen vorher', 17, true],
    ['Internet und Strom ummelden', 13],
    ['Halteverbotszone beantragen', 13],
    ['Kartons besorgen, etwa 40 Stück', 13],
    ['Am Tag davor', 17, true],
    ['Kühlschrank abtauen', 13],
    ['Werkzeug und Lampen griffbereit packen', 13],
  ],
]);

const PACKING = `# Packliste

Zwei Taschen, eine davon Handgepäck.

## Technik

- Ladegerät
- Kopfhörer

## Papiere

1. Ausweis
2. Fahrkarten

\`\`\`
rsync -a dokumente/ sicherung/
\`\`\`
`;

/** The files of the designs with their dates. */
function designs(): Buffer {
  const files: Zippable = {};
  const add = (path: string, size: number | Buffer, month: number, day: number) => {
    const data = typeof size === 'number' ? randomBytes(size) : size;
    files[path] = [data, { mtime: new Date(2026, month - 1, day, 14, 20), level: 0 }];
  };
  add('Dokumente/Steuer/Steuerbescheid 2025.pdf', 90_000, 8, 16);
  add('Dokumente/Verträge/Internet-Kündigung.odt', 28_000, 10, 2);
  add('Dokumente/Verträge/Mietvertrag.pdf', 1_800_000, 12, 21);
  add('Dokumente/Verträge/Stromvertrag.pdf', 320_000, 10, 4);
  add('Dokumente/Verträge/Alter-Mietvertrag.pdf', 1_600_000, 3, 4);
  add('Dokumente/Lebenslauf.odt', 41_000, 11, 28);
  add('Dokumente/Zeugnis.pdf', 710_000, 12, 8);
  add('Projekte/Funkuhr/Schaltplan.pdf', 220_000, 12, 19);
  add('Projekte/Website/Entwürfe/Start.html', 4000, 12, 10);
  add('Projekte/Website/Entwürfe/Kontakt.html', 4000, 12, 10);
  add('Projekte/Website/Entwürfe/Farben.txt', 400, 12, 10);
  add('Technik/Router.cfg', 46_000, 11, 2);
  add('Technik/Router-Sicherung-alt.cfg', 46_000, 5, 2);
  add('Technik/Netzwerkplan.png', 180_000, 11, 2);
  add('Adressen.csv', 14_000, 12, 18);
  add('Packliste.md', Buffer.from(strToU8(PACKING)), 12, 23);
  add('Umzug-Checkliste.pdf', CHECKLIST.buffer, 12, 12);
  return Buffer.from(zipSync(files));
}

const entry = (page: Page, name: string) =>
  page.locator('.listing-rows').getByRole('link', { name: new RegExp(`^${name}`) });

const choose = (page: Page, files: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) =>
  page.locator('.files-tools input[type=file]').setInputFiles(files);

const closeList = (page: Page) =>
  page.getByRole('button', { name: say('Liste schließen') }).click();

test('every page of Files', async ({ page, server }) => {
  test.setTimeout(360_000);
  const tour = new Tour(page, server, 'files', WORDS);
  try {
    await tour.begin();
    await go(page, '/konto');
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: designs() });
    await expect(page.getByText(say('17 von 17 gespeichert'))).toBeVisible({ timeout: 40_000 });
    await closeList(page);

    const discard = async (path: string[], name: string) => {
      await go(page, '/');
      for (const part of path) await entry(page, part).click();
      await page.getByLabel(say(`${name} auswählen`), { exact: true }).click();
      await page.getByRole('button', { name: say('Löschen') }).click();
      await expect(page.getByText(say(`„${name}“ liegt im Papierkorb.`))).toBeVisible();
    };
    await discard(['Technik'], 'Router-Sicherung-alt.cfg');
    await discard(['Projekte', 'Website'], 'Entwürfe');
    await discard(['Dokumente', 'Verträge'], 'Alter-Mietvertrag.pdf');
    // Two older contents of the checklist.
    await go(page, '/');
    for (const title of ['Entwurf', 'Zweiter Entwurf', '']) {
      const file = title
        ? pdf(CHECKLIST.name, [[[title, 20]]])
        : { ...CHECKLIST, buffer: Buffer.concat([CHECKLIST.buffer, Buffer.from('\n')]) };
      await choose(page, file);
      await page.getByRole('button', { name: say('Weiter'), exact: true }).click();
      await expect(page.getByText(say('1 von 1 gespeichert'))).toBeVisible();
      await closeList(page);
    }
    await page.waitForTimeout(4500);
    await tour.visit('Dateien');

    await page.getByRole('button', { name: say('Neuer Ordner') }).click();
    await tour.visit('NeuerOrdner');
    await page.getByRole('button', { name: say('Anlegen') }).click();
    await expect(page.getByText(say('Gib einen Namen ein.'))).toBeVisible();
    await tour.visit('NeuerOrdner-Fehler');
    await page.getByRole('button', { name: say('Abbrechen') }).click();

    for (const name of ['Packliste.md', 'Umzug-Checkliste.pdf']) {
      await page.getByLabel(say(`${name} auswählen`)).click();
    }
    await tour.visit('Auswahl');
    await page.getByRole('button', { name: say('Verschieben'), exact: true }).click();
    await page.getByRole('radio', { name: 'Dokumente' }).check();
    await tour.visit('Verschieben');
    await page.keyboard.press('Escape');
    await page.getByLabel(say('Packliste.md auswählen')).click();
    await page.getByRole('button', { name: say('Umbenennen') }).click();
    await tour.visit('Umbenennen');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: say('Auswahl aufheben') }).click();

    await choose(page, [text('Packliste.md', 'neu'), text('Adressen.csv', 'neu')]);
    await expect(
      page.getByRole('heading', { name: say('2 Dateien gibt es hier schon') }),
    ).toBeVisible();
    await tour.visit('Konflikt');
    await page.keyboard.press('Escape');

    await page.getByLabel(say('Alle Dateien durchsuchen')).fill('vertrag');
    await expect(page.getByText(sayPattern('In {0}', 'Dokumente/Verträge')).first()).toBeVisible();
    await tour.visit('Suche');
    await page.getByLabel(say('Alle Dateien durchsuchen')).fill('gibt es nicht');
    await tour.visit('Suche-leer');
    await page.getByLabel(say('Alle Dateien durchsuchen')).fill('');

    await entry(page, 'Dokumente').click();
    await entry(page, 'Verträge').click();
    await tour.visit('Ordner');
    await entry(page, 'Internet-Kündigung.odt').click();
    await expect(page.getByText(say('Keine Vorschau für diese Datei'))).toBeVisible();
    await tour.visit('Datei-OhneVorschau');

    await go(page, '/');
    await entry(page, 'Umzug-Checkliste.pdf').click();
    await expect(page.getByRole('group', { name: say('Seite 1 von 1') })).toContainText(
      'Checkliste',
      {
        timeout: 20_000,
      },
    );
    await tour.visit('Datei');
    await page.getByRole('button', { name: say('Löschen') }).click();
    await tour.visit('Datei-Loeschen');
    await page.getByRole('button', { name: say('Abbrechen') }).click();
    await go(page, '/');
    await entry(page, 'Packliste.md').click();
    await expect(page.locator('.sheet h2').first()).toBeVisible();
    await tour.visit('Datei-Markdown');
    await go(page, '/');
    await entry(page, 'Adressen.csv').click();
    await tour.visit('Datei-Unlesbar');

    await go(page, '/papierkorb');
    await tour.visit('Papierkorb');
    await page.getByRole('button', { name: say('Papierkorb leeren') }).click();
    await tour.visit('Papierkorb-Leeren');
    await page.getByRole('button', { name: say('Abbrechen') }).click();
    await page.getByRole('button', { name: say('Entwürfe endgültig löschen') }).click();
    await tour.visit('Papierkorb-Loeschen');
    await page.keyboard.press('Escape');
    await go(page, '/datei/00000000000000000000000000000000');
    await tour.visit('Datei-Weg');
    await go(page, '/ordner/00000000000000000000000000000000');
    await tour.visit('Ordner-Weg');
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});

test.describe(() => {
  // Requests of a service worker pass the interception by in WebKit.
  test.use({ serviceWorkers: 'block' });

  test('uploads on every width', async ({ page, server }) => {
    test.setTimeout(120_000);
    const tour = new Tour(page, server, 'files', WORDS);
    try {
      await setup(page, server);
      await page.route('**/api/objects/*/chunks/*', async (route) => {
        const block = Number(route.request().url().split('/').at(-1));
        if (route.request().method() !== 'PUT' || block < 2) await route.continue();
      });
      await choose(page, [
        { name: 'Belege-Dezember.zip', mimeType: '', buffer: randomBytes(90_000) },
        picture('a01', 'Wohnung-Grundriss', '2026-12-12'),
        { name: 'Backup-Notebook.zip', mimeType: '', buffer: randomBytes(22_000_000) },
        text('ein ziemlich langer Name für ein Protokoll aus dem Dezember.odt', 'Protokoll'),
        { name: 'geht/nicht.txt', mimeType: '', buffer: Buffer.from('x') },
      ]);
      await expect(page.getByText(sayPattern('{0} % von {1}', '\\d\\d', '22.MB'))).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByText(sayPattern('{0} von {1} gespeichert', '[34]', '5')),
      ).toBeVisible();
      await tour.visit('Hochladen');
      await page.getByRole('button', { name: say('Liste ausblenden') }).click();
      await tour.visit('Hochladen-Ausgeblendet');
      page.once('dialog', (dialog) => void dialog.accept());
      await page.reload();
      await page.getByLabel(say('Passwort'), { exact: true }).fill('nur fuer diesen Test 4711');
      await page.getByRole('button', { name: say('Entsperren') }).click();
      await expect(
        page.getByText(
          sayPattern(
            '„{0}“ ist noch nicht vollständig hochgeladen. Läuft das nicht gerade auf einem anderen Gerät, dann wähle dieselbe Datei noch einmal, und es geht an derselben Stelle weiter.',
            '.+',
          ),
        ),
      ).toBeVisible();
      await tour.visit('Unterbrochen');
    } finally {
      console.log(tour.problems.join('\n'));
    }
    tour.report();
  });
});

test('account and administration of Files', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'files', WORDS);
  try {
    await setup(page, server);
    await tour.end();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});
