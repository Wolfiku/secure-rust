import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, go, saved, setup, toolsTest as test } from './fixtures';
import { oneOf, say, sayPattern } from './language';
import { DESIGN, picture } from './pictures';
import { Tour } from './tour';

const WORDS = {
  empty: say('Noch nichts. Was du anlegst oder öffnest, erscheint hier.'),
  continue: say('Weiter zur Übersicht'),
};

const MOVE = `Stand nach dem Telefonat mit der Hausverwaltung.

## Noch klären

- Wer trägt die Kosten für die neue Wohnungstür?
- Darf der Transporter im Hof stehen?
- Kaution: Überweisung oder Bürgschaft?

## Erledigt

- Umzugstag bestätigt, Samstag, 16. Januar
- Zweiter Kellerschlüssel liegt bereit

Die Checkliste liegt in Files unter „Umzug-Checkliste.pdf“.`;

const file = (name: string, size: number) => ({
  name,
  mimeType: '',
  buffer: Buffer.from(randomBytes(size)),
});

async function note(page: Page, title: string, text: string): Promise<void> {
  await go(page, '/notes/notiz/neu');
  await page.getByLabel(say('Titel'), { exact: true }).fill(title);
  await page.getByLabel(say('Text der Notiz')).fill(text);
  await saved(page);
  await page.getByRole('button', { name: say('Fertig') }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

test('every page of Tools', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'tools', WORDS);
  try {
    await tour.begin();
    for (const [title, text] of [
      ['Linsensuppe', 'Linsen, Möhren, Sellerie'],
      ['Reise nach Lissabon', 'Zug bis Paris'],
      ['Server-Wartung Januar', 'Platten prüfen'],
      ['Umzug: offene Fragen', MOVE],
    ] as const) {
      await note(page, title, text);
    }
    await tour.visit('Notes');

    await go(page, '/gallery/hochladen');
    await page
      .locator('input[type=file]')
      .setInputFiles(DESIGN.slice(0, 6).map(([name, title, day]) => picture(name, title, day)));
    await expect(page.getByText(say('6 von 6 gespeichert'))).toBeVisible({ timeout: 30_000 });
    await go(page, '/gallery');
    await expect(page.getByRole('button', { name: sayPattern('Öffnen: {0}', '.+') })).toHaveCount(
      6,
    );
    await tour.visit('Gallery');

    await go(page, '/files');
    for (const name of ['Dokumente', 'Projekte', 'Technik']) {
      await page
        .getByRole('button', { name: say('Neuer Ordner') })
        .first()
        .click();
      await page.getByLabel(say('Name'), { exact: false }).last().fill(name);
      await page.getByRole('button', { name: say('Anlegen') }).click();
      await expect(page.locator('main').getByText(name, { exact: true }).last()).toBeVisible();
    }
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles([
        file('Adressen.csv', 14_000),
        file('Mietvertrag.pdf', 1_800_000),
        file('Packliste.md', 2_000),
        file('Umzug-Checkliste.pdf', 180_000),
      ]);
    await expect(page.getByText(say('4 von 4 gespeichert'))).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: oneOf('Liste ausblenden', 'Liste schließen') }).click();
    await tour.visit('Files');

    await go(page, '/share/neu');
    await page.getByLabel(say('Text, den du teilen möchtest')).fill('Passwort: moos-lampe-ufer-42');
    await page.getByLabel(say('Name für deine Liste')).fill('WLAN für Besuch');
    await page.getByRole('button', { name: say('Link erstellen') }).click();
    await expect(page.getByRole('heading', { name: say('Dein Link ist fertig') })).toBeVisible({
      timeout: 20_000,
    });
    await go(page, '/share');
    await expect(page.getByText('WLAN für Besuch').first()).toBeVisible();
    await tour.visit('Share');

    await go(page, '/');
    await expect(page.locator('.new-pictures img')).toHaveCount(4);
    await expect(page.locator('.hits li')).toHaveCount(6);
    await tour.visit('Start');

    await page.getByLabel(say('In allen Apps suchen')).fill('u');
    await expect(page.locator('.results h2')).toHaveCount(4);
    await tour.visit('Suche');
    await page.getByLabel(say('In allen Apps suchen')).fill('gibt es nicht');
    await tour.visit('Suche-Leer');
    await page.getByLabel(say('In allen Apps suchen')).fill('');

    await page.getByRole('link', { name: /^Umzug: offene Fragen/ }).click();
    await page.getByRole('button', { name: say('Zweite App daneben') }).click();
    await expect(page.getByRole('region', { name: 'Files' })).toContainText('Adressen.csv');
    await tour.visit('Nebeneinander');

    await page
      .getByRole('region', { name: 'Notes' })
      .getByRole('button', { name: say('Teilen') })
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await tour.visit('Teilen');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: say('Link erstellen') })
      .click();
    await expect(page.getByRole('dialog').locator('.link-parts')).toBeVisible({ timeout: 20_000 });
    await tour.visit('Teilen-Fertig');
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});

test('account and administration of Tools', async ({ page, server }) => {
  test.setTimeout(480_000);
  const tour = new Tour(page, server, 'tools', WORDS);
  try {
    await setup(page, server);
    await go(page, '/verwaltung/apps');
    await expect(page.getByRole('checkbox', { name: say('Eingeschaltet') })).toHaveCount(4);
    await tour.visit('Apps');
    await tour.end();
  } finally {
    console.log(tour.problems.join('\n'));
  }
  tour.report();
});
