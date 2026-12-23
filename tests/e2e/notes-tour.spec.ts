// Visits every page of Notes at the widths of the designs, keeps a picture of each for the
// comparison with screenshots/notes and checks accessibility and sideways scrolling.
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, go, test } from './fixtures';

const PASSWORD = 'nur fuer diesen Test 4711';
const shots = join(import.meta.dirname, '..', '..', '.dev', 'shots', 'notes');
const keep = () => test.info().project.name === 'chromium';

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

const SIZES = [
  ['1280', 1280, 844],
  ['390', 390, 844],
  ['320', 320, 640],
] as const;

const problems: string[] = [];

async function visit(page: Page, name: string): Promise<void> {
  for (const [label, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(60);
    const wide = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll('.main, .notes-list, .notes-pane, .editor-main, .page'),
      ]
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => element.className || element.tagName),
    );
    if (wide.length > 0) problems.push(`${name} ${label}: sideways ${wide.join(', ')}`);
    // Pages scroll inside the frame, so the window grows until everything is visible.
    const full = await page.evaluate(() => {
      const inner = document.querySelector('.main');
      const more = inner ? inner.scrollHeight - inner.clientHeight : 0;
      return Math.max(document.documentElement.scrollHeight, innerHeight + more);
    });
    if (full > height) await page.setViewportSize({ width, height: full });
    if (label !== '320') {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      for (const { id, impact, nodes } of violations) {
        problems.push(`${name} ${label}: ${impact} ${id} ${nodes[0]?.target.join(' ')}`);
      }
    }
    if (keep())
      await page.screenshot({ path: join(shots, `${name}-${label}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1280, height: 844 });
}

test('every page of Notes', async ({ page, server }) => {
  test.setTimeout(180_000);
  mkdirSync(shots, { recursive: true });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(server.url) && !url.startsWith('blob:')) problems.push(`foreign: ${url}`);
  });
  try {
    await page.goto(server.url);
    await expect(page.getByRole('heading', { name: 'Konto anlegen' })).toBeVisible();
    await visit(page, 'Einrichtung');
    await page.getByLabel('Einrichtungscode').fill(server.run('code'));
    await page.getByLabel('Benutzername').fill('mira');
    await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Passwort wiederholen').fill(PASSWORD);
    await page.getByRole('button', { name: 'Konto anlegen' }).click();
    await expect(
      page.getByRole('heading', { name: 'Dein Wiederherstellungsschlüssel' }),
    ).toBeVisible();
    await visit(page, 'Schluessel');
    await page.getByLabel('Ich habe den Schlüssel sicher aufbewahrt').check();
    await page.getByRole('button', { name: 'Weiter zu den Notizen' }).click();
    await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
    await visit(page, 'Leer');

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
    await visit(page, 'Notiz');
    await page.getByRole('button', { name: 'Auf dem Server' }).click();
    await expect(page.getByText('So liegt diese Notiz in der Datenbank')).toBeVisible();
    await visit(page, 'Notiz-Server');
    await page.getByRole('button', { name: 'Lesbar' }).click();
    await go(page, '/');
    await visit(page, 'Notizen');
    await page.getByLabel('Notizen durchsuchen').fill('gibt es nicht');
    await expect(page.getByText('Keine Notiz gefunden.')).toBeVisible();
    await visit(page, 'Suche-leer');
    await go(page, `${note}/bearbeiten`);
    await expect(page.getByLabel('Text der Notiz')).toBeVisible();
    await visit(page, 'Bearbeiten');
    await page.getByRole('button', { name: 'Notiz löschen' }).click();
    await visit(page, 'Bearbeiten-Loeschen');
    await page.getByRole('button', { name: 'Abbrechen' }).click();

    await go(page, '/konto');
    await expect(page.getByText('Dieses Gerät')).toBeVisible();
    await visit(page, 'Konto');
    await page.getByRole('button', { name: 'Konto löschen' }).click();
    await visit(page, 'Konto-Loeschen');
    await page.keyboard.press('Escape');

    await go(page, '/verwaltung');
    await page.getByLabel('Benutzername').fill('tom');
    await page.getByRole('button', { name: 'Einladungslink erstellen' }).click();
    await expect(page.getByText('Einmal verwendbar')).toBeVisible();
    const link = await page.locator('.link-box .mono').innerText();
    await visit(page, 'Benutzer-Einladung');

    const other = await page
      .context()
      .browser()!
      .newContext({ locale: 'de-DE', ignoreHTTPSErrors: true });
    const guest = await other.newPage();
    const { pathname, hash } = new URL(link);
    await guest.goto(server.url + pathname + hash);
    await expect(guest.getByLabel('Benutzername')).toHaveValue('tom');
    expect(guest.url()).not.toContain('#');
    await visit(guest, 'Einladung');
    await guest.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
    await guest.getByLabel('Passwort wiederholen').fill(PASSWORD);
    await guest.getByRole('button', { name: 'Konto anlegen' }).click();
    await guest.getByLabel('Ich habe den Schlüssel sicher aufbewahrt').check();
    await guest.getByRole('button', { name: 'Weiter zu den Notizen' }).click();
    await expect(guest.getByText('Noch keine Notizen.')).toBeVisible();
    await expect(guest.getByRole('link', { name: 'Verwaltung' })).toHaveCount(0);

    await go(page, '/konto');
    await go(page, '/verwaltung');
    await expect(page.getByRole('rowheader', { name: 'tom' })).toBeVisible();
    await visit(page, 'Benutzer');
    await page.getByRole('button', { name: 'tom entfernen' }).first().click();
    await visit(page, 'Benutzer-Entfernen');
    await page.keyboard.press('Escape');

    await go(page, '/verwaltung/server');
    await page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(page.getByText('Sicherung abgeschlossen').first()).toBeVisible();
    await page.waitForTimeout(4500);
    await visit(page, 'Server');

    await page.getByRole('button', { name: 'Sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Gesperrt' })).toBeVisible();
    await visit(page, 'Gesperrt');
    await page.getByRole('button', { name: 'Mit anderem Konto anmelden' }).click();
    await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
    await visit(page, 'Login');
    await page.getByRole('link', { name: 'Wiederherstellungsschlüssel' }).click();
    await visit(page, 'Wiederherstellen');
    await other.close();
  } finally {
    console.log(problems.join('\n') || 'no problems');
  }
  expect(problems).toEqual([]);
});
