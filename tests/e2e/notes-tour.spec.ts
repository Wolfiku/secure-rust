import { expect, go, test, setup } from './fixtures';
import { Tour } from './tour';

const NOTES: [string, string][] = [
  ['Bücherliste', '- Die Verwandlung, Franz Kafka\n- Momo, Michael Ende'],
  ['Fragen an den Vermieter', '- Wann kommt die neue Haustür?\n- Wer liest die Heizung ab?'],
  ['Linsensuppe', 'Für vier Personen.\n\n- 300 g Linsen\n- 2 Möhren'],
  ['Reise nach Lissabon', '- Ausweis und Versicherungskarte\n- Ladegerät'],
  ['Fahrradschloss Keller', 'Ersatzschlüssel liegt in der blauen Dose im Regal hinten links.'],
  [
    'Server-Wartung Januar',
    'Termin: Sonntag, 10. Januar, ab 9 Uhr. Dauert etwa eine Stunde.\n\n## Vorher\n\n- Vollständige Sicherung anlegen und testweise zurückspielen\n- Freien Speicherplatz prüfen\n- Allen Benutzern Bescheid geben\n\n## Ablauf\n\n- Dienst anhalten\n- Neue Version einspielen\n- Datenbank migrieren lassen\n- Anmeldung mit einem Testkonto prüfen\n\nWenn etwas schiefgeht: alte Version starten und die Sicherung von vorher einspielen.',
  ],
];

const WORDS = {
  empty: 'Noch keine Notizen.',
  continue: 'Weiter zu den Notizen',
};

test('every page of Notes', async ({ page, server }) => {
  test.setTimeout(180_000);
  const tour = new Tour(page, server, 'notes', WORDS);
  try {
    await tour.begin();
    for (const [title, text] of NOTES) {
      await page.getByRole('button', { name: 'Neue Notiz' }).click();
      await page.getByLabel('Titel', { exact: true }).fill(title);
      await page.getByLabel('Text der Notiz').fill(text);
      if (/Fahrrad|Wartung/.test(title)) {
        await page.getByRole('button', { name: 'Anheften' }).click();
      }
      await expect(page.getByText('Verschlüsselt gespeichert')).toBeVisible();
      await page.getByRole('button', { name: 'Fertig' }).click();
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    }
    const note = new URL(page.url()).pathname;
    await tour.visit('Notiz');
    await page.getByRole('button', { name: 'Auf dem Server' }).click();
    await expect(page.getByText('So liegt diese Notiz in der Datenbank')).toBeVisible();
    await tour.visit('Notiz-Server');
    await page.getByRole('button', { name: 'Lesbar' }).click();
    await go(page, '/');
    await tour.visit('Notizen');
    await page.getByLabel('Notizen durchsuchen').fill('gibt es nicht');
    await expect(page.getByText('Keine Notiz gefunden.')).toBeVisible();
    await tour.visit('Suche-leer');
    await go(page, `${note}/bearbeiten`);
    await expect(page.getByLabel('Text der Notiz')).toBeVisible();
    await tour.visit('Bearbeiten');
    await page.getByRole('button', { name: 'Notiz löschen' }).click();
    await tour.visit('Bearbeiten-Loeschen');
    await page.getByRole('button', { name: 'Abbrechen' }).click();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});

test('account and administration of Notes', async ({ page, server }) => {
  test.setTimeout(240_000);
  const tour = new Tour(page, server, 'notes', WORDS);
  try {
    await setup(page, server);
    await tour.end();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});
