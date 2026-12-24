// Visits pages at the widths of the designs, keeps pictures for the comparison with screenshots/
// and checks accessibility, sideways scrolling, the console and requests to other servers.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PASSWORD, go } from './fixtures';
import type { TestServer } from './server';
import { LANGUAGE, say } from './language';

const SIZES = [
  ['1280', 1280, 844],
  ['390', 390, 844],
  ['320', 320, 640],
] as const;

/** Everything that scrolls on its own. */
const SCROLLERS = [
  '.main',
  '.page',
  '.notes-list',
  '.notes-pane',
  '.viewer-main',
  '.viewer-info',
  '.edit-main',
  '.edit-panel',
  '.files-main',
  '.files-side nav',
  '.sheets',
  '.tray-body',
].join(', ');

interface Words {
  empty: string;
  continue: string;
}

export class Tour {
  readonly problems: string[] = [];
  private shots: string;

  constructor(
    private page: Page,
    private server: TestServer,
    app: string,
    private words: Words,
  ) {
    this.shots = join(
      import.meta.dirname,
      '..',
      '..',
      '.dev',
      'shots',
      LANGUAGE === 'de' ? '' : LANGUAGE,
      app,
    );
    mkdirSync(this.shots, { recursive: true });
    page.on('pageerror', (error) => this.problems.push(`page error: ${error.message}`));
    page.on('console', (message) => {
      // Two uploads that end together write the same album. The second one is refused and repeated.
      const repeated =
        message.text().includes('409') && message.location().url.includes('/api/objects');
      if (message.type() === 'error' && !repeated) {
        this.problems.push(`console: ${message.text()}`);
      }
    });
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith(server.url) && !url.startsWith('blob:')) {
        this.problems.push(`foreign: ${url}`);
      }
    });
  }

  async visit(name: string, page = this.page): Promise<void> {
    for (const [label, width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(60);
      const wide = await page.evaluate(
        (scrollers) =>
          [document.documentElement, ...document.querySelectorAll(scrollers)]
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => element.className || element.tagName),
        SCROLLERS,
      );
      if (wide.length > 0) this.problems.push(`${name} ${label}: sideways ${wide.join(', ')}`);
      // Pages scroll inside the frame, so the window grows until everything is visible.
      const full = await page.evaluate(() => {
        const more = [...document.querySelectorAll('.main, .viewer-main, .edit-main')].map(
          (inner) => inner.scrollHeight - inner.clientHeight,
        );
        return Math.max(document.documentElement.scrollHeight, innerHeight + Math.max(0, ...more));
      });
      if (full > height) {
        await page.setViewportSize({ width, height: full });
        await page.waitForTimeout(250);
      }
      if (label !== '320') {
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
          .analyze();
        for (const { id, impact, nodes } of violations) {
          this.problems.push(`${name} ${label}: ${impact} ${id} ${nodes[0]?.target.join(' ')}`);
        }
      }
      if (test.info().project.name === 'chromium') {
        const path = join(this.shots, `${name}-${label}.png`);
        await page.screenshot({ path, animations: 'disabled' });
      }
    }
    await page.setViewportSize({ width: 1280, height: 844 });
  }

  /** From the empty server to the empty app. */
  async begin(): Promise<void> {
    const { page, server } = this;
    await page.goto(server.url);
    await expect(page.getByRole('heading', { name: say('Konto anlegen') })).toBeVisible();
    await this.visit('Einrichtung');
    await page.getByLabel(say('Einrichtungscode')).fill(server.run('code'));
    await page.getByLabel(say('Benutzername')).fill('mira');
    await page.getByLabel(say('Passwort'), { exact: true }).fill(PASSWORD);
    await page.getByLabel(say('Passwort wiederholen')).fill(PASSWORD);
    await page.getByRole('button', { name: say('Konto anlegen') }).click();
    await expect(
      page.getByRole('heading', { name: say('Dein Wiederherstellungsschlüssel') }),
    ).toBeVisible();
    await this.visit('Schluessel');
    await page.getByLabel(say('Ich habe den Schlüssel sicher aufbewahrt')).check();
    await page.getByRole('button', { name: this.words.continue }).click();
    await expect(page.getByText(this.words.empty)).toBeVisible();
    await this.visit('Leer');
  }

  /** Account, administration and everything around signing in. */
  async end(): Promise<void> {
    const { page, server } = this;
    await go(page, '/konto');
    await expect(page.getByText(say('Dieses Gerät'))).toBeVisible();
    await this.visit('Konto');
    await page.getByRole('button', { name: say('Konto löschen') }).click();
    await this.visit('Konto-Loeschen');
    await page.keyboard.press('Escape');

    await go(page, '/verwaltung');
    await page.getByLabel(say('Benutzername')).fill('tom');
    await page.getByRole('button', { name: say('Einladungslink erstellen') }).click();
    await expect(page.getByText(say('Einmal verwendbar'))).toBeVisible();
    const link = await page.locator('.link-box .mono').innerText();
    await this.visit('Benutzer-Einladung');

    const other = await page
      .context()
      .browser()!
      .newContext({ locale: 'de-DE', ignoreHTTPSErrors: true });
    const guest = await other.newPage();
    const { pathname, hash } = new URL(link);
    await guest.goto(server.url + pathname + hash);
    await expect(guest.getByLabel(say('Benutzername'))).toHaveValue('tom');
    expect(guest.url()).not.toContain('#');
    await this.visit('Einladung', guest);
    await guest.getByLabel(say('Passwort'), { exact: true }).fill(PASSWORD);
    await guest.getByLabel(say('Passwort wiederholen')).fill(PASSWORD);
    await guest.getByRole('button', { name: say('Konto anlegen') }).click();
    await guest.getByLabel(say('Ich habe den Schlüssel sicher aufbewahrt')).check();
    await guest.getByRole('button', { name: this.words.continue }).click();
    await expect(guest.getByText(this.words.empty)).toBeVisible();
    await expect(guest.getByRole('link', { name: say('Verwaltung') })).toHaveCount(0);

    await go(page, '/konto');
    await go(page, '/verwaltung');
    await expect(page.getByRole('rowheader', { name: 'tom' })).toBeVisible();
    await this.visit('Benutzer');
    await page
      .getByRole('button', { name: say('tom entfernen') })
      .first()
      .click();
    await this.visit('Benutzer-Entfernen');
    await page.keyboard.press('Escape');

    await go(page, '/verwaltung/server');
    await page.getByRole('button', { name: say('Jetzt sichern') }).click();
    await expect(page.getByText(say('Sicherung abgeschlossen')).first()).toBeVisible();
    await page.waitForTimeout(4500);
    await this.visit('Server');

    await page.getByRole('button', { name: say('Sperren') }).click();
    await expect(page.getByRole('heading', { name: say('Gesperrt') })).toBeVisible();
    await this.visit('Gesperrt');
    await page.getByRole('button', { name: say('Mit anderem Konto anmelden') }).click();
    await expect(page.getByRole('heading', { name: say('Anmelden') })).toBeVisible();
    await this.visit('Login');
    await page.getByRole('link', { name: say('Wiederherstellungsschlüssel') }).click();
    await this.visit('Wiederherstellen');
    await other.close();
  }

  report(): void {
    expect(this.problems).toEqual([]);
  }
}
